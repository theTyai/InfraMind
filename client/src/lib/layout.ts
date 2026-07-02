import dagre from "@dagrejs/dagre";
import type { Blueprint, ComponentKind } from "@inframind/engine";

export type LayoutMode = "LR" | "TB" | "clustered";
export const NODE_W = 220;
export const NODE_H = 78;

/** Tier ordering used by the clustered layout (columns, left to right). */
const TIER: Record<ComponentKind, number> = {
  frontend: 0, loadbalancer: 1, gateway: 1, auth: 2, backend: 2, worker: 3, queue: 3,
  database: 4, cache: 4, storage: 4, external: 5
};
export const TIER_LABELS = ["Clients", "Edge", "Services", "Async", "Data", "External"];

export function layoutTopology(bp: Blueprint, mode: LayoutMode): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  const comps = bp.components || [];
  if (mode === "clustered") {
    const cols = new Map<number, string[]>();
    for (const c of comps) {
      const t = TIER[c.kind] ?? 2;
      cols.set(t, [...(cols.get(t) || []), c.id]);
    }
    const tiers = [...cols.keys()].sort((a, b) => a - b);
    tiers.forEach((t, col) => {
      const ids = cols.get(t)!;
      const total = ids.length * (NODE_H + 28);
      ids.forEach((id, row) => { out[id] = { x: col * (NODE_W + 90), y: row * (NODE_H + 28) - total / 2 }; });
    });
    return out;
  }
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: mode, nodesep: mode === "LR" ? 28 : 40, ranksep: mode === "LR" ? 80 : 70, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const c of comps) g.setNode(c.id, { width: NODE_W, height: NODE_H });
  const ids = new Set(comps.map(c => c.id));
  for (const e of bp.connections || []) if (ids.has(e.from) && ids.has(e.to) && e.from !== e.to) g.setEdge(e.from, e.to);
  dagre.layout(g);
  for (const c of comps) {
    const n = g.node(c.id);
    if (n) out[c.id] = { x: n.x - NODE_W / 2, y: n.y - NODE_H / 2 };
  }
  return out;
}

export const ENTITY_W = 250;
/** Layout for the ER diagram: dagre over collection references. */
export function layoutCollections(bp: Blueprint): Record<string, { x: number; y: number; h: number }> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 30, ranksep: 90, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  const heights: Record<string, number> = {};
  for (const c of bp.collections || []) {
    const h = 40 + Math.min(c.fields.length, 14) * 24 + (c.fields.length > 14 ? 22 : 0);
    heights[c.id] = h;
    g.setNode(c.id, { width: ENTITY_W, height: h });
  }
  for (const c of bp.collections || []) for (const f of c.fields) if (f.ref && heights[f.ref] && f.ref !== c.id) g.setEdge(f.ref, c.id);
  dagre.layout(g);
  const out: Record<string, { x: number; y: number; h: number }> = {};
  for (const c of bp.collections || []) {
    const n = g.node(c.id);
    if (n) out[c.id] = { x: n.x - ENTITY_W / 2, y: n.y - heights[c.id] / 2, h: heights[c.id] };
  }
  return out;
}

/** Layout for state machines. */
export function layoutStates(states: { id: string }[], transitions: { from: string; to: string }[]) {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: "LR", nodesep: 40, ranksep: 90, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const s of states) g.setNode(s.id, { width: 150, height: 44 });
  const ids = new Set(states.map(s => s.id));
  transitions.forEach((t, i) => { if (ids.has(t.from) && ids.has(t.to) && t.from !== t.to) g.setEdge(t.from, t.to, {}, String(i)); });
  dagre.layout(g);
  const out: Record<string, { x: number; y: number }> = {};
  for (const s of states) { const n = g.node(s.id); if (n) out[s.id] = { x: n.x - 75, y: n.y - 22 }; }
  return out;
}
