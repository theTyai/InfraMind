import dagre from "@dagrejs/dagre";

export const ENTITY_W = 250;
/** Layout for the ER diagram: dagre over collection references. */
export function layoutCollections(bp) {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 30, ranksep: 90, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  const heights = {};
  for (const c of bp.collections || []) {
    const h = 40 + Math.min(c.fields.length, 14) * 24 + (c.fields.length > 14 ? 22 : 0);
    heights[c.id] = h;
    g.setNode(c.id, { width: ENTITY_W, height: h });
  }
  for (const c of bp.collections || []) for (const f of c.fields) if (f.ref && heights[f.ref] && f.ref !== c.id) g.setEdge(f.ref, c.id);
  dagre.layout(g);
  const out = {};
  for (const c of bp.collections || []) {
    const n = g.node(c.id);
    if (n) out[c.id] = { x: n.x - ENTITY_W / 2, y: n.y - heights[c.id] / 2, h: heights[c.id] };
  }
  return out;
}

export const STATE_W = 148;
export const STATE_H = 92;
const LABEL_CHAR = 6.7;

/** Layout for a flowchart of steps. Labels get their own space so they never sit on a step. */
export function layoutFlow(states, transitions, labelOf = t => t.event) {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: "LR", nodesep: 46, edgesep: 26, ranksep: 34, marginx: 4, marginy: 4 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const s of states) g.setNode(s.id, { width: STATE_W, height: STATE_H });
  const ids = new Set(states.map(s => s.id));
  transitions.forEach((t, i) => {
    if (ids.has(t.from) && ids.has(t.to)) g.setEdge(t.from, t.to, { width: labelOf(t).length * LABEL_CHAR + 20, height: 26, labelpos: "c" }, String(i));
  });
  dagre.layout(g);
  const nodes = {};
  for (const s of states) {
    const n = g.node(s.id);
    nodes[s.id] = { x: n.x - STATE_W / 2, y: n.y - STATE_H / 2 };
  }
  const edges = {};
  transitions.forEach((t, i) => {
    const e = ids.has(t.from) && ids.has(t.to) && g.edge({ v: t.from, w: t.to, name: String(i) });
    if (e) edges[i] = { points: e.points, x: e.x, y: e.y, w: e.width };
  });
  const { width, height } = g.graph();
  return { nodes, edges, width, height };
}
