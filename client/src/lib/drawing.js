import dagre from "@dagrejs/dagre";

/** Geometry shared by the interactive map, the static sheets and the image export. */
export const NODE_W = 150;
export const NODE_H = 118;

const TIER = {
  frontend: 0,
  loadbalancer: 1,
  gateway: 1,
  auth: 2,
  backend: 2,
  worker: 3,
  queue: 3,
  database: 4,
  cache: 4,
  storage: 4,
  external: 5
};
const TIER_LABELS = ["What people use", "Entry point", "Services", "Background work", "Storage", "Outside services"];

export function layoutDrawing(bp, mode, opts = {}) {
  const { nodeW = NODE_W, nodeH = NODE_H, rankGap = mode === "TB" ? 58 : 66, nodeGap = 26 } = opts;
  const nodes = {};
  const edges = {};
  const columns = [];
  const ids = new Set(bp.components.map(c => c.id));
  const links = bp.connections.filter(c => ids.has(c.from) && ids.has(c.to) && c.from !== c.to);

  if (mode === "clustered") {
    const cols = new Map();
    for (const c of bp.components) {
      const t = TIER[c.kind] ?? 2;
      cols.set(t, [...(cols.get(t) || []), c.id]);
    }
    const tallest = Math.max(1, ...[...cols.values()].map(v => v.length));
    const step = nodeH + 30;
    [...cols.keys()]
      .sort((a, b) => a - b)
      .forEach((t, col) => {
        const list = cols.get(t);
        const x = col * (nodeW + 70);
        columns.push({ label: TIER_LABELS[t], x });
        list.forEach((id, row) => {
          nodes[id] = { x, y: 36 + ((tallest - list.length) * step) / 2 + row * step };
        });
      });
    for (const c of links) {
      const a = nodes[c.from],
        b = nodes[c.to];
      const ay = a.y + nodeH / 2,
        by = b.y + nodeH / 2;
      if (a.x === b.x) {
        const down = b.y > a.y;
        edges[c.id] = [
          { x: a.x + nodeW / 2, y: down ? a.y + nodeH : a.y },
          { x: b.x + nodeW / 2, y: down ? b.y : b.y + nodeH }
        ];
      } else {
        const right = b.x > a.x;
        edges[c.id] = [
          { x: right ? a.x + nodeW : a.x, y: ay },
          { x: right ? b.x : b.x + nodeW, y: by }
        ];
      }
    }
  } else {
    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setGraph({ rankdir: mode, nodesep: nodeGap, edgesep: 14, ranksep: rankGap });
    g.setDefaultEdgeLabel(() => ({}));
    for (const c of bp.components) g.setNode(c.id, { width: nodeW, height: nodeH });
    for (const c of links) g.setEdge(c.from, c.to, {}, c.id);
    dagre.layout(g);
    for (const c of bp.components) {
      const n = g.node(c.id);
      nodes[c.id] = { x: n.x - nodeW / 2, y: n.y - nodeH / 2 };
    }
    for (const c of links) {
      const e = g.edge({ v: c.from, w: c.to, name: c.id });
      if (e?.points) edges[c.id] = e.points;
    }
  }
  const xs = Object.values(nodes).map(p => p.x),
    ys = Object.values(nodes).map(p => p.y);
  return { mode, nodeW, nodeH, nodes, edges, columns, width: Math.max(0, ...xs) + nodeW, height: Math.max(0, ...ys) + nodeH };
}

/** Smooth path through the route points, leaving and entering parts straight on. */
export function routePath(points, mode) {
  if (!points.length) return "";
  let d = `M${r(points[0].x)},${r(points[0].y)}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (mode === "TB" || (mode === "clustered" && a.x === b.x)) {
      const m = (a.y + b.y) / 2;
      d += ` C${r(a.x)},${r(m)} ${r(b.x)},${r(m)} ${r(b.x)},${r(b.y)}`;
    } else {
      const m = (a.x + b.x) / 2;
      d += ` C${r(m)},${r(a.y)} ${r(m)},${r(b.y)} ${r(b.x)},${r(b.y)}`;
    }
  }
  return d;
}
const r = n => Math.round(n * 10) / 10;

/** One path over several connections, in travel order. Gaps are where it passes through a part. */
export const journeyPath = (legs, edges, mode) =>
  legs
    .filter(leg => edges[leg.id])
    .map(leg => routePath(leg.back ? [...edges[leg.id]].reverse() : edges[leg.id], mode))
    .join(" ");

export const routeMiddle = points => {
  if (points.length % 2) return points[(points.length - 1) / 2];
  const a = points[points.length / 2 - 1],
    b = points[points.length / 2];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};

/** Line conventions, as in the legend of an engineering drawing. */
export const LINE_STYLE = {
  http: { color: "--sheet-line", width: 1.6, label: "Request" },
  database: { color: "--sheet-data", width: 1.6, label: "Reads or writes data" },
  event: { color: "--sheet-line", dash: "7 5", width: 1.6, label: "Background event" },
  auth: { color: "--sheet-line", dash: "2 4", width: 1.8, label: "Sign-in check" },
  dataflow: { color: "--sheet-line", dash: "12 4 2 4", width: 1.4, label: "Data transfer" }
};
