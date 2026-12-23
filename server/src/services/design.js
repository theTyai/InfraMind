/**
 * Written implementation detail.
 *
 * The engine already derives every module and function from the blueprint. What
 * it cannot derive is judgement: the order of steps, what happens when two
 * requests meet, how to undo half-finished work. The model writes only that,
 * for functions that already exist, and everything it writes is stored as
 * “recommended” together with the state of the design it was written from.
 */
import { applyPatch, collectionOf, dataOps, designModules, endpointOf, outsideCalls, stampModules } from "@systemwright/engine";
import * as P from "./ai/prompts.js";

const MAX_FUNCTIONS = 14;

/** Functions worth writing about, most important first: several writes, outside calls, retries, flow steps. */
export function pickTargets(bp, ids = null) {
  const weight = (ep) => {
    const writes = dataOps(bp, ep).filter(o => o.op !== "read").length;
    const inFlow = (bp.workflows || []).some(w => (w.transitions || []).some(t => t.endpoint === ep.id));
    return writes * 2 + outsideCalls(bp, ep).length * 3 + (ep.idempotent ? 3 : 0) + (inFlow ? 2 : 0) - (ep.method === "GET" ? 4 : 0);
  };
  const all = designModules(bp).filter(m => m.layer === "service" && (!ids || ids.includes(m.id))).flatMap(module => module.methods.filter(m => m.endpoint).map(method => ({ module, method, endpoint: endpointOf(bp, method.endpoint) }))).filter(x => x.endpoint);
  const worth = ids ? all : all.filter(x => weight(x.endpoint) > 0);
  const kept = new Set(worth.sort((a, b) => weight(b.endpoint) - weight(a.endpoint)).slice(0, MAX_FUNCTIONS));
  const grouped = new Map();
  for (const x of kept) grouped.set(x.module.id, { module: x.module, functions: [...(grouped.get(x.module.id)?.functions || []), x] });
  return [...grouped.values()];
}

function describe(bp, targets) {
  const flows = (ep) => (bp.workflows || []).flatMap(w => (w.transitions || []).filter(t => t.endpoint === ep.id).map(t => `${w.name}: ${t.from} -> ${t.to} on ${t.event}${t.guard ? ` if ${t.guard}` : ""}${t.action ? `, then ${t.action}` : ""}`));
  const used = new Set();
  const modules = targets.map(({ module, functions }) => [
    `${module.id} ${module.name} (${module.component}): ${module.responsibility}`,
    ...functions.map(({ method, endpoint: ep }) => {
      const ops = dataOps(bp, ep);
      ops.forEach(o => used.add(o.collection));
      return [
        `  ${ep.id} ${method.name}(${method.params.join(", ")}): ${ep.method} ${ep.path} ${ep.summary}`,
        `    data: ${ops.map(o => `${o.op} ${collectionOf(bp, o.collection)?.name}`).join(", ") || "none"}`,
        `    outside: ${outsideCalls(bp, ep).map(o => `${o.name} (${o.label})`).join(", ") || "none"}`,
        `    answers: ${(ep.responses || []).map(r => `${r.status} ${r.description}`).join("; ") || "none"}${ep.idempotent ? "; takes an Idempotency-Key" : ""}`,
        ...flows(ep).map(f => `    flow: ${f}`)
      ].join("\n");
    })
  ].join("\n"));
  const collections = [...used].map(id => collectionOf(bp, id)).filter(Boolean).map(c => `${c.name}: ${c.fields.map(f => `${f.name} ${f.type}${f.unique ? " unique" : ""}`).join(", ")}${(c.indexes || []).filter(i => i.unique).map(i => `; unique on ${i.fields.join(" + ")}`).join("")}`);
  return [
    "Modules and functions:", ...modules, "Collections:", ...collections,
    "Decisions:", ...(bp.decisions || []).map(d => `${d.title}: ${d.decision}`)
  ].join("\n");
}

const clip = (list, max = 8) => list.map(s => s.trim()).filter(Boolean).slice(0, max).map(s => s.slice(0, 400));

/** Lay the answer over the functions that were asked about. Anything else is dropped and reported. */
export function assembleDesign(out, targets, notes) {
  const byId = new Map(targets.map(t => [t.module.id, t]));
  const modules = [];
  for (const m of out.modules) {
    const target = byId.get(m.id.trim());
    if (!target) { notes.push(`Dropped written detail for "${m.id}" (no such module).`); continue; }
    if (modules.some(x => x.id === target.module.id)) continue;
    const methods = [];
    for (const f of m.functions) {
      const known = target.functions.find(x => x.endpoint.id === f.endpoint.trim());
      if (!known || methods.some(x => x.endpoint === known.endpoint.id)) { if (!known) notes.push(`Dropped written detail for "${f.endpoint}" in ${target.module.name} (not one of its functions).`); continue; }
      methods.push({
        name: known.method.name, endpoint: known.endpoint.id,
        preconditions: clip(f.preconditions), steps: clip(f.steps, 12), postconditions: clip(f.postconditions), errors: [], edgeCases: clip(f.edgeCases),
        concurrency: f.concurrency.slice(0, 600), transaction: f.transaction.slice(0, 600), rollback: f.rollback.slice(0, 600)
      });
    }
    if (!methods.length && !m.rules.length) continue;
    modules.push({
      id: target.module.id, name: target.module.name, layer: "service", component: target.module.component, source: "recommended",
      responsibility: m.responsibility.slice(0, 800), rules: clip(m.rules),
      patterns: m.patterns.filter(p => p.name).slice(0, 4).map(p => ({ name: p.name.slice(0, 120), why: p.why.slice(0, 400) })), methods
    });
  }
  return modules;
}

/** Ask the model about these modules. `ask` is `chatJson` with the model, signal and accounting already set. */
export async function writeDesign(ask, bp, targets, notes) {
  const out = await ask({ user: P.designPrompt(P.quoted("context", describe(bp, targets))), schema: P.DesignSchema });
  return assembleDesign(out, targets, notes);
}

/** What was written before stays, except where there is something new for the same function. */
export function mergeOps(bp, modules) {
  const before = new Map((bp.modules || []).map(m => [m.id, m]));
  return modules.map(m => {
    const old = before.get(m.id);
    if (!old) return { op: "add", collection: "modules", value: m };
    const fresh = new Set(m.methods.map(x => x.endpoint));
    const { id, ...changes } = { ...m, dependsOn: old.dependsOn, collections: old.collections, methods: [...(old.methods || []).filter(x => !fresh.has(x.endpoint)), ...m.methods] };
    return { op: "update", collection: "modules", id, changes };
  });
}

/**
 * Module text records the design it was written from. Whoever proposes a patch
 * does not know those fingerprints, so they are filled in from the result.
 */
export function withBasis(bp, ops, { source } = {}) {
  const touched = ops.filter(o => o.collection === "modules" && o.op !== "remove").map(o => o.id || o.value?.id);
  if (!touched.length) return ops;
  const basis = new Map(stampModules(applyPatch(bp, ops), touched).modules.map(m => [m.id, m.basis]));
  return ops.map(o => {
    if (o.collection !== "modules" || o.op === "remove") return o;
    const extra = { basis: basis.get(o.id || o.value?.id), ...(source ? { source } : {}) };
    return o.op === "add" ? { ...o, value: { ...o.value, ...extra } } : { ...o, changes: { ...o.changes, ...extra } };
  });
}
