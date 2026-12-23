import { plainMessage, plural } from "../../lib/format";

/** The most useful things to do next, worked out from the checks and from what is missing. */
export function nextSteps(bp, report) {
  const steps = [];
  const uncovered = bp.requirements.filter(r => ![...bp.components, ...bp.endpoints, ...bp.workflows].some(a => a.requirements.includes(r.id)));
  const order = { error: 0, warning: 1 };
  const found = report.findings.filter(f => f.severity in order).sort((a, b) => order[a.severity] - order[b.severity]);
  for (const f of found.slice(0, 2))
    steps.push({ id: f.id, tone: f.severity, title: plainMessage(f.message), body: f.suggestion || "See which part it is about.", go: ["validate"] });
  if (found.length > 2) steps.push({ id: "rest", tone: "warning", title: `Go through ${plural(found.length - 2, "more finding")}`, body: "Each one says what to do about it.", go: ["validate"] });
  if (uncovered.length)
    steps.push({ id: "uncovered", tone: "warning", title: `Cover ${plural(uncovered.length, "requirement")}`, body: `Nothing in the design meets “${uncovered[0].title}” yet.`, select: uncovered[0].id });
  if (bp.workflows.length)
    steps.push({ id: "flow", title: `Watch “${bp.workflows[0].name}” run`, body: "Follow it to the end, then make it fail.", go: ["architecture", "workflows"] });
  steps.push({ id: "change", title: "Try a change", body: "See what it affects before you make it.", go: ["impact"] });
  steps.push({ id: "files", title: "Read the code", body: "Written from this blueprint, with the tests that check it.", go: ["code", "files"] });
  return steps.slice(0, 4);
}
