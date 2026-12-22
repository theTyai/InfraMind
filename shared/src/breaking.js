/**
 * What a change does to everyone who already relies on the blueprint.
 *
 * `breaking` means existing callers, saved records or running flows stop
 * working. `careful` means they keep working only if someone prepares first.
 */
import { buildGraph } from "./graph.js";
import { fieldChanges } from "./diff.js";
import { fieldJsonType, mentionsField, parseBody, reachableFrom, valueJsonType } from "./contracts.js";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const AUTH_RANK = { public: 0, user: 1, admin: 2, service: 2 };
const byId = (list) => new Map((list || []).map(x => [x.id, x]));

/** Field-level changes of one collection. */
export function collectionFieldChanges(before, after) {
  const a = new Map((before?.fields || []).map(f => [f.name, f]));
  const b = new Map((after?.fields || []).map(f => [f.name, f]));
  const out = [];
  for (const [name, f] of a) {
    const next = b.get(name);
    if (!next) { out.push({ field: name, kind: "removed", before: f }); continue; }
    if (fieldJsonType(f) !== fieldJsonType(next) || String(f.type).toLowerCase() !== String(next.type).toLowerCase()) out.push({ field: name, kind: "type", before: f, after: next });
    if (!f.required && next.required) out.push({ field: name, kind: "required", before: f, after: next });
    if (!f.unique && next.unique) out.push({ field: name, kind: "unique", before: f, after: next });
    if ((f.ref || null) !== (next.ref || null)) out.push({ field: name, kind: "ref", before: f, after: next });
  }
  for (const [name, f] of b) if (!a.has(name)) out.push({ field: name, kind: f.required ? "added_required" : "added", after: f });
  return out;
}

/** Key paths and types of a 2xx answer, e.g. "items[].price" -> "number". */
function shape(value, prefix = "", out = new Map(), depth = 0) {
  const v = parseBody(value);
  if (depth > 6) return out;
  if (Array.isArray(v)) { if (v.length) shape(v[0], `${prefix}[]`, out, depth + 1); return out; }
  if (!isObject(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    const key = prefix ? `${prefix}.${k}` : k;
    out.set(key, valueJsonType(x));
    shape(x, key, out, depth + 1);
  }
  return out;
}
const success = (ep) => (ep.responses || []).find(r => r.status >= 200 && r.status < 300);

function endpointBreaks(before, after) {
  const name = `${before.method} ${before.path}`;
  const out = [];
  const add = (level, message) => out.push({ level, message: `${name} ${message}` });
  // Renaming a parameter keeps the same address; callers never see its name.
  const address = (ep) => `${ep.method} ${ep.path.replace(/:[A-Za-z_]\w*|\{[^}]+\}/g, ":")}`;
  if (address(before) !== address(after)) add("breaking", `moves to ${after.method} ${after.path}. Callers of the old address get an error.`);
  if (AUTH_RANK[after.auth] > AUTH_RANK[before.auth]) add("breaking", `now needs ${after.auth === "user" ? "a signed-in user" : `${after.auth} access`}. Callers without it are refused.`);
  else if (after.auth !== before.auth) add("careful", `opens up from ${before.auth} to ${after.auth}. Check that nothing private is exposed.`);
  if (!before.idempotent && after.idempotent) add("breaking", "now needs an Idempotency-Key header.");

  const reqA = parseBody(before.requestBody), reqB = parseBody(after.requestBody);
  const keysA = isObject(reqA) ? Object.keys(reqA) : [], keysB = isObject(reqB) ? Object.keys(reqB) : [];
  const needed = keysB.filter(k => !keysA.includes(k));
  if (needed.length) add("breaking", `now expects ${needed.join(", ")} in the request.`);
  const retyped = keysB.filter(k => keysA.includes(k) && differ(valueJsonType(reqA[k]), valueJsonType(reqB[k])));
  if (retyped.length) add("breaking", `expects a different type for ${retyped.join(", ")}.`);
  const query = (after.query || []).filter(q => q.required && !(before.query || []).some(p => p.name === q.name && p.required));
  if (query.length) add("breaking", `now requires ${query.map(q => q.name).join(", ")} in the address.`);

  const a = success(before), b = success(after);
  if (a && b) {
    if (a.status !== b.status) add("careful", `answers with ${b.status} instead of ${a.status}.`);
    const sa = shape(a.body), sb = shape(b.body);
    const gone = [...sa.keys()].filter(k => !sb.has(k) && ![...sa.keys()].some(p => p !== k && !sb.has(p) && k.startsWith(`${p}.`)));
    if (gone.length) add("breaking", `no longer returns ${gone.join(", ")}.`);
    const changed = [...sa].filter(([k, t]) => sb.has(k) && differ(t, sb.get(k))).map(([k]) => k);
    if (changed.length) add("breaking", `returns a different type for ${changed.join(", ")}.`);
  }
  return out;
}
const differ = (a, b) => a !== "any" && b !== "any" && a !== b;

const FIELD_MESSAGE = {
  removed: (c, f) => ["breaking", `${c}.${f.field} is removed. Saved records keep the old value, but nothing reads or returns it any more.`],
  type: (c, f) => ["breaking", `${c}.${f.field} changes from ${f.before.type} to ${f.after.type}. Saved records need converting.`],
  required: (c, f) => ["careful", `${c}.${f.field} becomes required. Saved records without it need a value first.`],
  added_required: (c, f) => ["careful", `${c}.${f.field} is new and required. Saved records need a value first.`],
  unique: (c, f) => ["careful", `${c}.${f.field} becomes unique. Existing duplicates must be cleaned up first.`],
  ref: (c, f) => ["careful", `${c}.${f.field} points at a different collection. Check the saved links.`]
};

/**
 * @returns {{ breaking: Item[], fields: FieldImpact[], affected: { collections, endpoints, workflows, screens, tests } }}
 * Item: { id, level, artifactId, collection, message }
 */
export function analyzeBreaking(base, proposed, diff) {
  const items = [];
  const push = (artifactId, collection, level, message) => items.push({ id: `${artifactId}:${items.length}`, level, artifactId, collection, message });
  const graph = buildGraph(base);
  const next = { collections: byId(proposed.collections), endpoints: byId(proposed.endpoints) };
  const fields = [];
  const touched = { collections: new Set(), endpoints: new Set(), components: new Set(), workflows: new Set() };

  const usersOf = (colId) => (base.endpoints || []).filter(e => (e.collections || []).includes(colId));
  for (const entry of [...diff.modified, ...diff.removed]) {
    const gone = !entry.after;
    if (entry.collection === "collections") {
      touched.collections.add(entry.id);
      if (gone) {
        push(entry.id, "collections", "breaking", `The ${entry.name} collection is removed, together with everything saved in it.`);
        usersOf(entry.id).forEach(e => touched.endpoints.add(e.id));
        continue;
      }
      for (const change of collectionFieldChanges(entry.before, entry.after)) {
        const [level, message] = FIELD_MESSAGE[change.kind]?.(entry.name, change) || [];
        if (level) push(entry.id, "collections", level, message);
        const endpoints = usersOf(entry.id).filter(e => mentionsField(e, change.field)).map(e => e.id);
        endpoints.forEach(e => touched.endpoints.add(e));
        if (change.kind === "added_required") {
          usersOf(entry.id).filter(e => e.method === "POST").forEach(e => { touched.endpoints.add(e.id); if (!endpoints.includes(e.id)) endpoints.push(e.id); });
        }
        // The contract still promises a field that is no longer stored.
        if (change.kind === "removed" || change.kind === "type") for (const id of endpoints) {
          const ep = next.endpoints.get(id);
          if (ep && mentionsField(ep, change.field)) push(id, "endpoints", "breaking", `${ep.method} ${ep.path} still uses ${change.field}. Update its contract too.`);
        }
        fields.push({ collection: entry.id, name: entry.name, field: change.field, kind: change.kind, endpoints });
      }
    } else if (entry.collection === "endpoints") {
      touched.endpoints.add(entry.id);
      if (gone) push(entry.id, "endpoints", "breaking", `${entry.name} is removed. Anything that calls it stops working.`);
      else for (const b of endpointBreaks(entry.before, entry.after)) push(entry.id, "endpoints", b.level, b.message);
    } else if (entry.collection === "workflows") {
      touched.workflows.add(entry.id);
      if (gone) { push(entry.id, "workflows", "breaking", `The ${entry.name} flow is removed.`); continue; }
      const states = new Set(entry.after.states.map(s => s.id));
      const lost = entry.before.states.filter(s => !states.has(s.id));
      if (lost.length) push(entry.id, "workflows", "breaking", `${entry.name} loses the step ${lost.map(s => `“${s.name}”`).join(", ")}. Anything waiting there is stuck.`);
      const key = (t) => `${t.from}|${t.event}`;
      const moves = new Set((entry.after.transitions || []).map(key));
      const dropped = (entry.before.transitions || []).filter(t => states.has(t.from) && !moves.has(key(t)));
      if (dropped.length) push(entry.id, "workflows", "breaking", `${entry.name} no longer accepts ${[...new Set(dropped.map(t => `“${t.event}”`))].join(", ")}.`);
    } else if (entry.collection === "components") {
      touched.components.add(entry.id);
      const served = (base.endpoints || []).filter(e => e.component === entry.id);
      const kept = (base.collections || []).filter(c => c.component === entry.id);
      if (gone) {
        const users = (base.connections || []).filter(c => c.to === entry.id).length;
        if (served.length || kept.length || users) push(entry.id, "components", "breaking", `${entry.name} is removed. ${[
          served.length && `${served.length} API request${served.length > 1 ? "s" : ""} lose${served.length > 1 ? "" : "s"} the part that answers`,
          kept.length && `${kept.length} collection${kept.length > 1 ? "s have" : " has"} nowhere to live`,
          users && `${users} other part${users > 1 ? "s" : ""} connect${users > 1 ? "" : "s"} to it`
        ].filter(Boolean).join(", ")}.`);
        served.forEach(e => touched.endpoints.add(e.id));
        kept.forEach(c => touched.collections.add(c.id));
      } else if (fieldChanges(entry.before, entry.after).some(c => c.field === "technology") && kept.length) {
        push(entry.id, "components", "careful", `${entry.name} moves from ${entry.before.technology || "its current technology"} to ${entry.after.technology || "something else"}. Plan how the saved data moves with it.`);
        kept.forEach(c => touched.collections.add(c.id));
      }
    }
  }
  for (const id of touched.collections) if (!fields.some(f => f.collection === id)) usersOf(id).forEach(e => touched.endpoints.add(e.id));

  const eps = (base.endpoints || []).filter(e => touched.endpoints.has(e.id));
  const workflows = (base.workflows || []).filter(w => touched.workflows.has(w.id) || (w.transitions || []).some(t => touched.endpoints.has(t.endpoint)));
  const servers = new Set(eps.map(e => e.component).filter(Boolean));
  const screens = (base.components || []).filter(c => {
    if (c.kind !== "frontend") return false;
    if (touched.components.has(c.id)) return true;
    const reach = reachableFrom(base, c.id);
    return [...servers, ...touched.components].some(s => reach.has(s));
  });
  const all = new Set([...touched.collections, ...touched.endpoints, ...touched.components, ...workflows.map(w => w.id)]);
  // Tests that check a delivered requirement count too, but only through the changed item itself.
  const tests = (base.tests || []).filter(t => (t.covers || []).some(c => all.has(c)));
  const order = { breaking: 0, careful: 1 };
  return {
    breaking: items.sort((a, b) => order[a.level] - order[b.level]),
    fields,
    affected: {
      collections: [...touched.collections].filter(id => graph.index.has(id)),
      endpoints: eps.map(e => e.id),
      workflows: workflows.map(w => w.id),
      screens: screens.map(s => s.id),
      tests: tests.map(t => t.id)
    }
  };
}
