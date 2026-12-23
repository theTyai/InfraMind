import { reachableFrom } from "@systemwright/engine";

export const MAP = { width: 150, height: 34, gap: 10, column: 186, top: 34, limit: 7 };

/**
 * The path a change takes, laid out in columns: what you change, the data, the
 * API requests, the flows and screens, and the tests. Lines follow real links
 * in the blueprint. Long columns are cut, with a count of what is left out.
 */
export function impactMap(bp, analysis) {
  const { affected } = analysis;
  // Only what was asked for. Edits that follow from it, such as dropped links, show up further along.
  const changed = [...new Set([...analysis.changed.removed, ...analysis.changed.modified, ...analysis.changed.added])];
  const seen = new Set(changed);
  const fresh = ids => ids.filter(id => !seen.has(id) && seen.add(id));
  const columns = [
    { id: "changed", label: "You change", ids: changed },
    { id: "data", label: "Data", ids: fresh(affected.collections) },
    { id: "api", label: "API requests", ids: fresh(affected.endpoints) },
    { id: "use", label: "Flows and screens", ids: fresh([...affected.workflows, ...affected.screens]) },
    { id: "tests", label: "Tests to run again", ids: fresh(affected.tests) }
  ].filter(c => c.ids.length);

  const nodes = new Map();
  let rows = 1;
  columns.forEach((c, x) => {
    c.x = x * MAP.column;
    c.shown = c.ids.slice(0, MAP.limit);
    c.more = c.ids.length - c.shown.length;
    rows = Math.max(rows, c.shown.length + (c.more ? 1 : 0));
    c.shown.forEach((id, y) => nodes.set(id, { id, column: x, x: c.x, y: MAP.top + y * (MAP.height + MAP.gap) }));
  });

  // Every real link that runs from an earlier column to a later one.
  const lines = new Map();
  const link = (a, b) => {
    const p = nodes.get(a), q = nodes.get(b);
    if (!p || !q || p.column === q.column) return;
    const [from, to] = p.column < q.column ? [p, q] : [q, p];
    lines.set(`${from.id}|${to.id}`, { id: `${from.id}|${to.id}`, from, to });
  };
  for (const c of bp.collections) link(c.component, c.id);
  for (const e of bp.endpoints) {
    link(e.component, e.id);
    for (const c of e.collections || []) link(c, e.id);
  }
  for (const w of bp.workflows) for (const t of w.transitions || []) if (t.endpoint) link(t.endpoint, w.id);
  for (const id of affected.screens) {
    if (!nodes.has(id)) continue;
    const reach = reachableFrom(bp, id);
    for (const e of bp.endpoints) if (nodes.has(e.id) && reach.has(e.component)) link(e.id, id);
    for (const c of changed) if (reach.has(c)) link(c, id);
  }
  // A test is tied to the last step that leads to it, so the drawing stays readable.
  for (const t of bp.tests) {
    const covered = (t.covers || []).filter(id => nodes.has(id)).sort((a, b) => nodes.get(b).column - nodes.get(a).column);
    if (covered[0]) link(covered[0], t.id);
  }
  return {
    columns,
    nodes: [...nodes.values()],
    lines: [...lines.values()],
    width: Math.max(0, (columns.length - 1) * MAP.column + MAP.width),
    height: MAP.top + rows * (MAP.height + MAP.gap)
  };
}
