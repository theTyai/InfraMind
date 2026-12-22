/**
 * How much of a blueprint the fixed rules can vouch for.
 *
 * A clean report only means something if there was enough to check, so this
 * counts what is backed by a link, a contract or a scenario, and separates
 * items the rules check from advice nobody but a person can judge.
 */
import { buildGraph } from "./graph.js";
import { ARTIFACT_COLLECTIONS } from "./schema.js";
import { parseBody } from "./contracts.js";

/** Written advice: no rule can prove or disprove it. */
export const ADVICE_COLLECTIONS = ["decisions", "assumptions", "risks", "roadmap"];

const WRITES = ["POST", "PUT", "PATCH"];

export function coverage(bp) {
  const graph = buildGraph(bp);
  const implementers = (id) => (graph.incoming.get(id) || []).filter(e => e.kind === "implements").map(e => e.from);
  const tested = new Set((bp.tests || []).flatMap(t => t.covers || []));
  const usedData = new Set([
    ...(bp.endpoints || []).flatMap(e => e.collections || []),
    ...(bp.collections || []).flatMap(c => (c.fields || []).map(f => f.ref).filter(Boolean))
  ]);
  const linked = new Set((bp.connections || []).flatMap(c => [c.from, c.to]));
  const steps = (bp.workflows || []).flatMap(w => w.transitions || []);
  const area = (id, label, items, ok) => ({ id, label, covered: items.filter(ok).length, total: items.length });

  const areas = [
    area("built", "Requirements something delivers", bp.requirements || [], r => implementers(r.id).length > 0),
    area("tested", "Requirements a test covers", bp.requirements || [], r => tested.has(r.id) || implementers(r.id).some(x => tested.has(x))),
    area("contracts", "API requests with a full contract", bp.endpoints || [], e =>
      (e.responses || []).some(r => r.status >= 200 && r.status < 300) && (!WRITES.includes(e.method) || (parseBody(e.requestBody) ?? "") !== "")),
    area("data", "Collections the API uses", bp.collections || [], c => usedData.has(c.id)),
    area("parts", "Parts connected to the system", bp.components || [], c => linked.has(c.id)),
    area("scenarios", "Flows with a test run", bp.workflows || [], w => (w.scenarios || []).length > 0),
    area("steps", "Flow steps tied to an API request", steps, t => Boolean(t.endpoint))
  ].filter(a => a.total > 0);

  const total = areas.reduce((n, a) => n + a.total, 0);
  const percent = total ? Math.round((areas.reduce((n, a) => n + a.covered, 0) / total) * 100) : 0;
  return { percent, areas };
}

/**
 * Where one item stands: "checked" (rules looked and found nothing), "review"
 * (a rule has something to say) or "advice" (no rule can check it).
 */
export function itemStanding(report, id, collection) {
  if (ADVICE_COLLECTIONS.includes(collection)) return "advice";
  return report.findings.some(f => f.artifactId === id && f.severity !== "info") ? "review" : "checked";
}

export function standings(bp, report) {
  const flagged = new Set(report.findings.filter(f => f.severity !== "info").map(f => f.artifactId));
  const out = { checked: 0, review: 0, advice: 0 };
  for (const { key } of ARTIFACT_COLLECTIONS) for (const a of bp[key] || []) {
    if (ADVICE_COLLECTIONS.includes(key)) out.advice += 1;
    else if (flagged.has(a.id)) out.review += 1;
    else out.checked += 1;
  }
  return out;
}
