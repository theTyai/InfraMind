/**
 * Dependency graph engine.
 *
 * Turns a blueprint into a typed, directed graph over *all* artifacts, not just
 * components. An edge `A -> B` always means "A depends on B": if B changes, A
 * may have to change too. Impact analysis walks these edges in reverse.
 */
import { ARTIFACT_COLLECTIONS } from "./schema.js";

/** Edge kinds. `weak` edges are traceability links rather than runtime dependencies. */
export const EDGE_KINDS = {
  calls: { label: "calls", weak: false },
  hosted_in: { label: "stored in", weak: false },
  served_by: { label: "served by", weak: false },
  uses_data: { label: "reads/writes", weak: false },
  references: { label: "references", weak: false },
  uses_endpoint: { label: "invokes", weak: false },
  part_of: { label: "part of", weak: false },
  handles: { label: "handles", weak: false },
  uses_module: { label: "uses", weak: false },
  performed_by: { label: "performed by", weak: true },
  implements: { label: "implements", weak: true },
  covers: { label: "verifies", weak: true }
};

/** Map every artifact ID to `{ id, type, collection, name, artifact }`. */
export function indexArtifacts(bp) {
  const index = new Map();
  const duplicates = [];
  for (const { key, singular } of ARTIFACT_COLLECTIONS) {
    for (const artifact of bp[key] || []) {
      if (!artifact?.id) continue;
      if (index.has(artifact.id)) duplicates.push(artifact.id);
      index.set(artifact.id, {
        id: artifact.id,
        collection: key,
        type: singular.toLowerCase(),
        name: artifactName(artifact),
        artifact
      });
    }
  }
  return { index, duplicates };
}

export function artifactName(a) {
  if (!a) return "";
  if (a.method && a.path) return `${a.method} ${a.path}`;
  return a.name || a.title || a.label || a.text || a.id;
}

/** Build the dependency graph. Edges to unknown IDs are kept and flagged `dangling`. */
export function buildGraph(bp) {
  const { index, duplicates } = indexArtifacts(bp);
  const edges = [];
  const add = (from, to, kind, meta = {}) => {
    if (!from || !to || from === to) return;
    edges.push({
      id: `${kind}:${from}->${to}${meta.suffix ? `:${meta.suffix}` : ""}`,
      from, to, kind,
      weak: EDGE_KINDS[kind].weak,
      dangling: !index.has(from) || !index.has(to),
      sourceRef: meta.sourceRef || null
    });
  };

  for (const c of bp.connections || []) add(c.from, c.to, "calls", { sourceRef: c.id, suffix: c.id });
  for (const comp of bp.components || []) for (const r of comp.requirements || []) add(comp.id, r, "implements");
  for (const col of bp.collections || []) {
    if (col.component) add(col.id, col.component, "hosted_in");
    for (const f of col.fields || []) if (f.ref) add(col.id, f.ref, "references", { suffix: f.name });
  }
  for (const ep of bp.endpoints || []) {
    if (ep.component) add(ep.id, ep.component, "served_by");
    for (const col of ep.collections || []) add(ep.id, col, "uses_data");
    for (const r of ep.requirements || []) add(ep.id, r, "implements");
  }
  for (const wf of bp.workflows || []) {
    if (wf.actor) add(wf.id, wf.actor, "performed_by");
    for (const r of wf.requirements || []) add(wf.id, r, "implements");
    const seen = new Set();
    for (const t of wf.transitions || []) {
      if (t.endpoint && !seen.has(t.endpoint)) { seen.add(t.endpoint); add(wf.id, t.endpoint, "uses_endpoint"); }
    }
  }
  for (const mod of bp.modules || []) {
    if (mod.component) add(mod.id, mod.component, "part_of");
    for (const col of mod.collections || []) add(mod.id, col, "uses_data");
    for (const other of mod.dependsOn || []) add(mod.id, other, "uses_module");
    for (const m of mod.methods || []) if (m.endpoint) add(mod.id, m.endpoint, "handles");
  }
  for (const t of bp.tests || []) for (const target of t.covers || []) add(t.id, target, "covers");

  // De-duplicate identical edges (e.g. two fields referencing the same collection).
  const unique = new Map();
  for (const e of edges) {
    const key = `${e.kind}:${e.from}->${e.to}`;
    if (!unique.has(key) || e.kind === "calls") unique.set(e.kind === "calls" ? e.id : key, e);
  }
  const finalEdges = [...unique.values()];

  const outgoing = new Map();
  const incoming = new Map();
  for (const id of index.keys()) { outgoing.set(id, []); incoming.set(id, []); }
  for (const e of finalEdges) {
    if (e.dangling) continue;
    outgoing.get(e.from).push(e);
    incoming.get(e.to).push(e);
  }
  return { index, duplicates, edges: finalEdges, outgoing, incoming };
}

/**
 * Breadth-first walk. `direction: "dependents"` follows incoming edges (who
 * depends on me), `"dependencies"` follows outgoing edges (what I depend on).
 * Returns Map<id, { depth, via, weak }> excluding the start nodes.
 */
export function walk(graph, startIds, { direction = "dependents", includeWeak = true, maxDepth = Infinity } = {}) {
  const starts = new Set(Array.isArray(startIds) ? startIds : [startIds]);
  const result = new Map();
  const queue = [...starts].map(id => ({ id, depth: 0, weak: false }));
  while (queue.length) {
    const { id, depth, weak } = queue.shift();
    if (depth >= maxDepth) continue;
    const edges = direction === "dependents" ? graph.incoming.get(id) : graph.outgoing.get(id);
    for (const e of edges || []) {
      if (e.weak && !includeWeak) continue;
      const next = direction === "dependents" ? e.from : e.to;
      if (starts.has(next)) continue;
      const nextWeak = weak || e.weak;
      const prev = result.get(next);
      // Prefer the shortest path; on ties prefer a strong path.
      if (prev && (prev.depth < depth + 1 || (prev.depth === depth + 1 && (!prev.weak || nextWeak)))) continue;
      result.set(next, { depth: depth + 1, via: e, weak: nextWeak });
      queue.push({ id: next, depth: depth + 1, weak: nextWeak });
    }
  }
  return result;
}

/** Direct/transitive dependents and dependencies of one artifact (inspector data). */
export function neighbourhood(graph, id) {
  const deps = walk(graph, id, { direction: "dependencies", includeWeak: true });
  const dependents = walk(graph, id, { direction: "dependents", includeWeak: true });
  const pick = (m, pred) => [...m.entries()].filter(([, v]) => pred(v)).map(([k]) => k);
  return {
    incoming: (graph.incoming.get(id) || []).map(e => ({ id: e.from, kind: e.kind })),
    outgoing: (graph.outgoing.get(id) || []).map(e => ({ id: e.to, kind: e.kind })),
    directDependents: pick(dependents, v => v.depth === 1),
    transitiveDependents: pick(dependents, v => v.depth > 1),
    directDependencies: pick(deps, v => v.depth === 1),
    transitiveDependencies: pick(deps, v => v.depth > 1)
  };
}

/** Component-only topology view: nodes + connection edges. */
export function topology(bp) {
  const ids = new Set((bp.components || []).map(c => c.id));
  return {
    nodes: bp.components || [],
    edges: (bp.connections || []).filter(c => ids.has(c.from) && ids.has(c.to))
  };
}

/** Detect cycles among strong component-to-component calls. Returns arrays of IDs. */
export function findCycles(bp) {
  const adj = new Map((bp.components || []).map(c => [c.id, []]));
  for (const c of bp.connections || []) if (adj.has(c.from) && adj.has(c.to) && c.kind !== "event") adj.get(c.from).push(c.to);
  const cycles = [];
  const color = new Map();
  const stack = [];
  const dfs = (u) => {
    color.set(u, 1); stack.push(u);
    for (const v of adj.get(u)) {
      if (color.get(v) === 1) {
        const cycle = stack.slice(stack.indexOf(v));
        const key = [...cycle].sort().join(",");
        if (!cycles.some(c => [...c].sort().join(",") === key)) cycles.push(cycle);
      } else if (!color.get(v)) dfs(v);
    }
    stack.pop(); color.set(u, 2);
  };
  for (const id of adj.keys()) if (!color.get(id)) dfs(id);
  return cycles;
}
