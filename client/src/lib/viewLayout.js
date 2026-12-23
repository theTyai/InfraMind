import dagre from "@dagrejs/dagre";

export const CARD_W = 204;
export const CARD_H = 66;
const HEAD = 34;
const TIER = { actor: 0, frontend: 1, gateway: 2, loadbalancer: 2, auth: 3, backend: 3, queue: 4, cache: 4, database: 4, storage: 4, worker: 5, external: 5 };
const LABEL_CHAR = 6.1;
const MAX_LABEL = 26;

export const shortLabel = text => (text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1).trimEnd()}…` : text);

/**
 * Places the boxes of a system view. Groups become frames around their boxes.
 * `sizeOf` gives a box its size, `mode` is the reading direction: LR or TB.
 */
export function layoutView(view, mode = "LR", { sizeOf = () => ({ w: CARD_W, h: CARD_H }), labels = false } = {}) {
  const g = new dagre.graphlib.Graph({ multigraph: true, compound: true });
  g.setGraph({ rankdir: mode, nodesep: mode === "LR" ? 26 : 34, edgesep: 14, ranksep: labels ? 34 : mode === "LR" ? 74 : 60, marginx: 8, marginy: 8 });
  g.setDefaultEdgeLabel(() => ({}));
  const size = new Map(view.nodes.map(n => [n.id, sizeOf(n)]));
  const groups = view.groups.filter(x => view.nodes.some(n => n.group === x.id));
  for (const x of groups) g.setNode(x.id, {});
  for (const n of view.nodes) {
    g.setNode(n.id, { width: size.get(n.id).w, height: size.get(n.id).h });
    if (groups.some(x => x.id === n.group)) g.setParent(n.id, n.group);
  }
  // Running parts stand in the order a request meets them. Without that, services that call each other would make one long, thin row.
  const tiers = ["container", "deployment"].includes(view.level);
  const kind = new Map(view.nodes.map(n => [n.id, n.kind]));
  const steps = e => (tiers ? (TIER[kind.get(e.to)] ?? 3) - (TIER[kind.get(e.from)] ?? 3) : 1);
  for (const e of view.edges) {
    const n = steps(e);
    if (e.from === e.to || n === 0) continue;
    const label = labels && e.label ? { width: shortLabel(e.label).length * LABEL_CHAR + 16, height: 20, labelpos: "c" } : {};
    g.setEdge(n > 0 ? e.from : e.to, n > 0 ? e.to : e.from, { ...label, minlen: Math.abs(n) }, e.id);
  }
  dagre.layout(g);
  tighten(g, mode, labels);

  const nodes = {};
  for (const n of view.nodes) {
    const p = g.node(n.id), s = size.get(n.id);
    nodes[n.id] = { x: p.x - s.w / 2, y: p.y - s.h / 2, ...s };
  }
  const frames = groups.map(x => {
    const own = view.nodes.filter(n => n.group === x.id).map(n => nodes[n.id]);
    const left = Math.min(...own.map(p => p.x)) - 18, top = Math.min(...own.map(p => p.y)) - HEAD;
    return { ...x, x: left, y: top, w: Math.max(...own.map(p => p.x + p.w)) + 18 - left, h: Math.max(...own.map(p => p.y + p.h)) + 18 - top };
  });
  const edges = {};
  for (const e of view.edges) {
    if (e.from === e.to) continue;
    const back = steps(e) < 0;
    const r = steps(e) === 0 ? null : g.edge(back ? { v: e.to, w: e.from, name: e.id } : { v: e.from, w: e.to, name: e.id });
    if (!r) edges[e.id] = { points: sideRoute(nodes[e.from], nodes[e.to], mode), label: null };
    else edges[e.id] = { points: back ? [...r.points].reverse() : r.points, label: r.x == null ? null : { x: r.x, y: r.y, w: r.width } };
  }
  const boxes = [...Object.values(nodes), ...frames];
  const minX = Math.min(0, ...boxes.map(b => b.x)), minY = Math.min(0, ...boxes.map(b => b.y));
  return { nodes, frames, edges, x: minX, y: minY, width: Math.max(0, ...boxes.map(b => b.x + b.w)) - minX + 8, height: Math.max(0, ...boxes.map(b => b.y + b.h)) - minY + 8 };
}

/** Frames make dagre double the space between rows. This closes it again and moves the lines along, so boxes stay large on screen. */
function tighten(g, mode, labels) {
  const [at, size] = mode === "LR" ? ["x", "width"] : ["y", "height"];
  const spans = g
    .nodes()
    .filter(id => !g.children(id)?.length && g.node(id)[size])
    .map(id => [g.node(id)[at] - g.node(id)[size] / 2, g.node(id)[at] + g.node(id)[size] / 2])
    .sort((a, b) => a[0] - b[0]);
  if (!spans.length) return;
  const rows = [[...spans[0]]];
  for (const [from, to] of spans.slice(1)) {
    const last = rows[rows.length - 1];
    if (from < last[1] + 8) last[1] = Math.max(last[1], to);
    else rows.push([from, to]);
  }
  const lines = g.edges().map(e => g.edge(e));
  const starts = [rows[0][0]];
  for (let i = 1; i < rows.length; i++) {
    const [from, to] = [rows[i - 1][1], rows[i][0]];
    const texts = labels ? lines.filter(l => l.width && l[at] > from && l[at] < to).map(l => l[size]) : [];
    const gap = Math.min(to - from, Math.max(mode === "LR" ? 76 : 64, texts.length ? Math.max(...texts) + 40 : 0));
    starts.push(starts[i - 1] + rows[i - 1][1] - rows[i - 1][0] + gap);
  }
  const move = v => {
    const i = rows.findLastIndex(row => v >= row[0]);
    if (i < 0) return v;
    const [from, to] = rows[i];
    if (v <= to || i === rows.length - 1) return starts[i] + v - from;
    const end = starts[i] + to - from;
    return end + ((v - to) / (rows[i + 1][0] - to)) * (starts[i + 1] - end);
  };
  for (const id of g.nodes()) if (!g.children(id)?.length) g.node(id)[at] = move(g.node(id)[at]);
  for (const l of lines) {
    for (const p of l.points) p[at] = move(p[at]);
    if (l[at] != null) l[at] = move(l[at]);
  }
}

/** From one box to another in the same row or column, bending around whatever stands between them. */
function sideRoute(a, b, mode) {
  const far = mode === "LR" ? Math.abs(a.x - b.x) < a.w : Math.abs(a.y - b.y) < a.h;
  if (!far) return movedRoute(a, b);
  if (mode === "LR") {
    const x = Math.max(a.x + a.w, b.x + b.w), bend = 26 + Math.abs(a.y - b.y) * 0.1;
    const from = a.y + a.h * (a.y < b.y ? 0.7 : 0.3), to = b.y + b.h * (a.y < b.y ? 0.3 : 0.7);
    return [{ x: a.x + a.w, y: from }, { x: x + bend, y: from }, { x: x + bend, y: to }, { x: b.x + b.w, y: to }];
  }
  const y = Math.max(a.y + a.h, b.y + b.h), bend = 24 + Math.abs(a.x - b.x) * 0.08;
  const from = a.x + a.w * (a.x < b.x ? 0.7 : 0.3), to = b.x + b.w * (a.x < b.x ? 0.3 : 0.7);
  return [{ x: from, y: a.y + a.h }, { x: from, y: y + bend }, { x: to, y: y + bend }, { x: to, y: b.y + b.h }];
}

const r = n => Math.round(n * 10) / 10;

/** A smooth line through the points that leaves and arrives straight. */
export function linePath(points, mode = "LR") {
  if (points.length < 2) return "";
  if (points.length === 2) {
    const [a, b] = points;
    const pull = Math.max(24, (mode === "LR" ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y)) * 0.5);
    return mode === "LR"
      ? `M${r(a.x)},${r(a.y)} C${r(a.x + pull)},${r(a.y)} ${r(b.x - pull)},${r(b.y)} ${r(b.x)},${r(b.y)}`
      : `M${r(a.x)},${r(a.y)} C${r(a.x)},${r(a.y + pull)} ${r(b.x)},${r(b.y - pull)} ${r(b.x)},${r(b.y)}`;
  }
  let d = `M${r(points[0].x)},${r(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], next = points[i + 1];
    const end = i === points.length - 2 ? next : { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 };
    d += ` Q${r(p.x)},${r(p.y)} ${r(end.x)},${r(end.y)}`;
  }
  return d;
}

/** Where a straight line from the middle of a box leaves it. */
function border(box, to) {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const dx = to.x - cx, dy = to.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const k = Math.min(box.w / 2 / Math.abs(dx || 1e-6), box.h / 2 / Math.abs(dy || 1e-6));
  return { x: cx + dx * k, y: cy + dy * k };
}
/** The route of a line after someone moved one of its boxes. */
export function movedRoute(a, b) {
  const mid = x => ({ x: x.x + x.w / 2, y: x.y + x.h / 2 });
  return [border(a, mid(b)), border(b, mid(a))];
}

/** The same line, travelled in either direction, for a packet that follows a request. */
export const legsPath = (legs, routes, mode) =>
  legs
    .filter(leg => routes[leg.id])
    .map(leg => linePath(leg.back ? [...routes[leg.id]].reverse() : routes[leg.id], mode))
    .join(" ");

export const LINE = {
  http: { label: "Request", dash: null },
  auth: { label: "Session check", dash: "2 4" },
  database: { label: "Reads or writes data", dash: "7 4" },
  event: { label: "Message or event", dash: "1 5" },
  dataflow: { label: "Uses", dash: null }
};
export const middleOf = points => points[Math.floor(points.length / 2)] && (points.length % 2 ? points[(points.length - 1) / 2] : { x: (points[points.length / 2 - 1].x + points[points.length / 2].x) / 2, y: (points[points.length / 2 - 1].y + points[points.length / 2].y) / 2 });
