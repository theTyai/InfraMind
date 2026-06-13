/** Derived numbers shown on dashboards, overview and project cards. */
import { buildGraph } from "./graph.js";

export function blueprintStats(bp) {
  const graph = buildGraph(bp);
  const reqs = bp.requirements || [];
  const traced = reqs.filter(r => (graph.incoming.get(r.id) || []).some(e => e.kind === "implements")).length;
  const testedTargets = new Set((bp.tests || []).flatMap(t => t.covers || []));
  const tested = reqs.filter(r => {
    if (testedTargets.has(r.id)) return true;
    return (graph.incoming.get(r.id) || []).some(e => e.kind === "implements" && testedTargets.has(e.from));
  }).length;
  return {
    requirements: reqs.length,
    functional: reqs.filter(r => r.kind === "functional").length,
    nonFunctional: reqs.filter(r => r.kind === "non_functional").length,
    actors: (bp.actors || []).length,
    components: (bp.components || []).length,
    connections: (bp.connections || []).length,
    collections: (bp.collections || []).length,
    fields: (bp.collections || []).reduce((n, c) => n + (c.fields || []).length, 0),
    endpoints: (bp.endpoints || []).length,
    workflows: (bp.workflows || []).length,
    tests: (bp.tests || []).length,
    decisions: (bp.decisions || []).length,
    integrations: (bp.components || []).filter(c => c.kind === "external").length,
    traceability: reqs.length ? Math.round((traced / reqs.length) * 100) : 0,
    testCoverage: reqs.length ? Math.round((tested / reqs.length) * 100) : 0
  };
}
