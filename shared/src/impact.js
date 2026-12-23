/**
 * Change Impact Engine.
 *
 * Given a base blueprint and a proposed patch, computes:
 *  - the semantic diff (added / modified / removed),
 *  - direct impact: artifacts that depend on a changed artifact in one hop,
 *  - transitive impact: reached through further runtime dependencies,
 *  - potentially affected: reached only through traceability links
 *    (requirements ↔ implementers, tests ↔ covered artifacts),
 *  - the compiler verdict before and after, and which findings the change
 *    introduces or resolves,
 *  - what breaks for existing callers, records and flows, field by field, and
 *    which collections, endpoints, workflows, screens and tests are involved,
 *  - which modules, diagrams and design sections change or need another look.
 * Nothing is persisted here; callers decide whether to accept.
 */
import { buildGraph, walk, artifactName } from "./graph.js";
import { applyPatch, touchedIds } from "./patch.js";
import { diffBlueprints, describeDiff } from "./diff.js";
import { compile, summarize } from "./compiler.js";
import { analyzeBreaking } from "./breaking.js";
import { analyzeDesignChange } from "./design/documents.js";

export function analyzeImpact(base, ops) {
  const proposed = applyPatch(base, ops);
  return analyzeBlueprintChange(base, proposed, ops);
}

/** Impact of going from `base` to `proposed` (patch optional, used for intent). */
export function analyzeBlueprintChange(base, proposed, ops = null) {
  const diff = diffBlueprints(base, proposed);
  const changed = ops ? touchedIds(ops) : {
    added: diff.added.map(d => d.id), modified: diff.modified.map(d => d.id), removed: diff.removed.map(d => d.id)
  };
  // Impact of removals/modifications is measured on the base graph (who depended on the old thing);
  // impact of additions is measured on the proposed graph (what the new thing plugs into).
  const baseGraph = buildGraph(base);
  const nextGraph = buildGraph(proposed);
  const seeds = [...changed.modified, ...changed.removed].filter(id => baseGraph.index.has(id));
  const reached = walk(baseGraph, seeds, { direction: "dependents", includeWeak: true });

  const changedSet = new Set([...changed.added, ...changed.modified, ...changed.removed]);
  const direct = [], transitive = [], potential = [];
  for (const [id, info] of reached) {
    if (changedSet.has(id)) continue;
    const node = baseGraph.index.get(id);
    const entry = {
      id, collection: node.collection, name: node.name,
      depth: info.depth, via: info.via ? { from: info.via.from, to: info.via.to, kind: info.via.kind } : null,
      removedInProposal: !nextGraph.index.has(id)
    };
    if (info.weak) potential.push(entry);
    else if (info.depth === 1) direct.push(entry);
    else transitive.push(entry);
  }
  // New artifacts touch whatever they depend on — surface those as direct.
  for (const id of changed.added) {
    for (const e of nextGraph.outgoing.get(id) || []) {
      if (changedSet.has(e.to) || reached.has(e.to) || direct.some(d => d.id === e.to)) continue;
      const node = nextGraph.index.get(e.to);
      if (!node) continue;
      (e.weak ? potential : direct).push({ id: e.to, collection: node.collection, name: node.name, depth: 1, via: { from: id, to: e.to, kind: e.kind }, removedInProposal: false });
    }
  }
  const sortByDepth = (a, b) => a.depth - b.depth || a.id.localeCompare(b.id);
  direct.sort(sortByDepth); transitive.sort(sortByDepth); potential.sort(sortByDepth);

  const before = compile(base);
  const after = compile(proposed);
  const beforeIds = new Set(before.findings.map(f => f.id));
  const afterIds = new Set(after.findings.map(f => f.id));
  const introduced = after.findings.filter(f => !beforeIds.has(f.id));
  const resolved = before.findings.filter(f => !afterIds.has(f.id));

  const consequences = analyzeBreaking(base, proposed, diff);
  const risk = after.counts.errors > before.counts.errors || consequences.breaking.some(b => b.level === "breaking") ? "high"
    : (transitive.length + direct.length) > 8 || changed.removed.length > 0 ? "medium" : "low";

  return {
    proposed,
    diff,
    description: describeDiff(diff),
    changed,
    impact: { direct, transitive, potential, total: direct.length + transitive.length + potential.length },
    compiler: { before: summarize(before), after: summarize(after), introduced, resolved, report: after },
    ...consequences,
    design: analyzeDesignChange(base, proposed, changedSet),
    risk
  };
}

/** Lightweight "what if I touch these artifacts" analysis, no patch needed. */
export function blastRadius(bp, ids) {
  const graph = buildGraph(bp);
  const reached = walk(graph, ids, { direction: "dependents", includeWeak: true });
  const out = { direct: [], transitive: [], potential: [] };
  for (const [id, info] of reached) {
    const node = graph.index.get(id);
    const entry = { id, collection: node.collection, name: artifactName(node.artifact), depth: info.depth, via: { from: info.via.from, to: info.via.to, kind: info.via.kind } };
    if (info.weak) out.potential.push(entry);
    else if (info.depth === 1) out.direct.push(entry);
    else out.transitive.push(entry);
  }
  return out;
}
