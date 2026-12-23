import dagre from "@dagrejs/dagre";

/** Geometry shared by the interactive map, the still drawings and the image export. */
export const NODE_W = 180;
export const NODE_H = 62;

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
  const { nodeW = NODE_W, nodeH = NODE_H, rankGap = mode === "TB" ? 62 : 58, nodeGap = 28 } = opts;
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
    const step = nodeH + 36;
    [...cols.keys()]
      .sort((a, b) => a - b)
      .forEach((t, col) => {
        const list = cols.get(t);
        const x = col * (nodeW + 96);
        columns.push({ label: TIER_LABELS[t], x });
        list.forEach((id, row) => {
          nodes[id] = { x, y: 36 + ((tallest - list.length) * step) / 2 + row * step };
        });
      });
    for (const c of links) {
      const a = nodes[c.from],
        b = nodes[c.to];
      const middle = n => ({ x: n.x + nodeW / 2, y: n.y + nodeH / 2 });
      // Two parts in one column are joined by a loop out of their right sides.
      edges[c.id] =
        a.x === b.x
          ? [
              { x: a.x + nodeW, y: a.y + nodeH / 2 },
              { x: a.x + nodeW + 40, y: (a.y + b.y + nodeH) / 2 },
              { x: b.x + nodeW, y: b.y + nodeH / 2 }
            ]
          : [middle(a), middle(b)];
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
  plugIn(links, nodes, edges, mode, nodeW, nodeH);
  const xs = Object.values(nodes).map(p => p.x),
    ys = Object.values(nodes).map(p => p.y);
  return { mode, nodeW, nodeH, nodes, edges, columns, width: Math.max(0, ...xs) + nodeW, height: Math.max(0, ...ys) + nodeH };
}

/** Gives every cable its own socket, so cables that share a side of a module do not pile up. */
function plugIn(links, nodes, edges, mode, w, h) {
  const across = mode !== "TB";
  const sides = new Map();
  for (const c of links) {
    const pts = edges[c.id];
    if (!pts) continue;
    const put = (id, end, next) => {
      const n = nodes[id];
      const far = across ? next.x > n.x + w / 2 : next.y > n.y + h / 2;
      const key = `${id}|${far}`;
      sides.set(key, [...(sides.get(key) || []), { n, far, pts, end, order: across ? next.y : next.x }]);
    };
    put(c.from, 0, pts[1]);
    put(c.to, pts.length - 1, pts[pts.length - 2]);
  }
  for (const plugs of sides.values()) {
    plugs.sort((a, b) => a.order - b.order);
    const room = across ? h - 44 : w - 48;
    const gap = Math.min(20, room / Math.max(1, plugs.length - 1));
    plugs.forEach((p, i) => {
      const shift = (i - (plugs.length - 1) / 2) * gap;
      p.pts[p.end] = across
        ? { x: p.n.x + (p.far ? w : 0), y: p.n.y + h / 2 + shift }
        : { x: p.n.x + w / 2 + shift, y: p.n.y + (p.far ? h : 0) };
    });
  }
}

/** A cable through the route points. It leaves and enters modules straight, and hangs a little in between. */
export function routePath(points, mode) {
  if (points.length < 2) return "";
  const across = mode !== "TB";
  const last = points.length - 1;
  const reach = Math.hypot(points[last].x - points[0].x, points[last].y - points[0].y);
  const slack = Math.min(6, reach * 0.02);
  const pts = points.map((p, i) => (across && i > 0 && i < last ? { x: p.x, y: p.y + slack } : p));
  const pull = (a, b) => Math.min(90, Math.max(26, (across ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y)) * 0.55));
  const lean = pts.map((p, i) => {
    if (i > 0 && i < last) return { x: (pts[i + 1].x - pts[i - 1].x) / 6, y: (pts[i + 1].y - pts[i - 1].y) / 6 };
    const [a, b] = i ? [pts[last - 1], p] : [p, pts[1]];
    const sign = Math.sign(across ? b.x - a.x : b.y - a.y) || 1;
    const amount = pull(a, b) * sign * (last === 1 ? 1 : 0.7);
    return across ? { x: amount, y: 0 } : { x: 0, y: amount };
  });
  let d = `M${r(pts[0].x)},${r(pts[0].y)}`;
  for (let i = 1; i <= last; i++) {
    const a = pts[i - 1],
      b = pts[i];
    d += ` C${r(a.x + lean[i - 1].x)},${r(a.y + lean[i - 1].y)} ${r(b.x - lean[i].x)},${r(b.y - lean[i].y)} ${r(b.x)},${r(b.y)}`;
  }
  return d;
}

/** The same cable after one end was pulled out: it hangs from the end that is still plugged in. */
export function hangingPath(points, mode, keepsEnd) {
  const held = keepsEnd ? points[points.length - 1] : points[0];
  const other = keepsEnd ? points[points.length - 2] : points[1];
  const side = Math.sign(other.x - held.x) || 1;
  const drop = points.map((_, i) => {
    const t = i / (points.length - 1);
    return { x: held.x + side * (18 + 16 * t) * Math.min(1, t * 3), y: held.y + 74 * t * t + 8 * t };
  });
  return routePath(keepsEnd ? drop.reverse() : drop, mode);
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

/** What each kind of connection looks like. `stripe` lists the gaps cut out of the line: gap, dash, gap, dash. */
export const LINE_STYLE = {
  http: { color: "--line", label: "Request" },
  database: { color: "--line", label: "Reads or writes data", stripe: "4 14" },
  event: { color: "--line", label: "Background event", stripe: "5 6" },
  auth: { color: "--line-quiet", label: "Sign-in check", stripe: "4 2.5" },
  dataflow: { color: "--line-quiet", label: "Data transfer", stripe: "4 14 4 3" }
};
