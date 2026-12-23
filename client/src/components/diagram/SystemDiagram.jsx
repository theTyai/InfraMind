import { useId, useMemo } from "react";
import { CARD_W, LINE, layoutView, linePath, shortLabel } from "../../lib/viewLayout";
import { TechIcon } from "./TechIcon";
import { cx } from "../../lib/format";

/** Which colour a box gets. Colour says what a thing is, so there are only four. */
export const toneOf = kind =>
  ["frontend", "backend", "auth", "gateway", "loadbalancer", "worker", "system", "controller", "service", "job", "middleware", "client"].includes(kind)
    ? "service"
    : ["database", "cache", "storage", "collection", "repository", "model", "queue"].includes(kind)
      ? "data"
      : kind === "actor"
        ? "person"
        : "outside";

const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);
const WORD = { system: "system", actor: "person", external: "outside", collection: "collection", loadbalancer: "balancer" };

/** One box of a system view: what it is, its name and what it is built with. */
export function SystemCard({ node, w = CARD_W, h = 66, lamp }) {
  const tone = toneOf(node.kind);
  return (
    <g className={cx("card-node", tone)}>
      <title>{`${node.name}${node.about ? `. ${node.about}` : ""}`}</title>
      <rect className="card-body" width={w} height={h} rx={tone === "person" ? h / 2 : 5} />
      {tone !== "person" && <path className="card-edge" d={`M1.5 6V${h - 6}`} />}
      <g transform={`translate(${tone === "person" ? 22 : 14} ${h / 2 - 9})`} className="card-icon">
        <TechIcon technology={node.tech} kind={node.kind} size={18} />
      </g>
      <text className="card-name" x={tone === "person" ? 50 : 44} y={h / 2 - 3}>
        {clip(node.name, tone === "person" ? 17 : 19)}
      </text>
      <text className="card-tech" x={tone === "person" ? 50 : 44} y={h / 2 + 14}>
        {clip(node.tech || WORD[node.kind] || node.kind, tone === "person" ? 18 : 23)}
      </text>
      {lamp && <circle className={cx("card-lamp", lamp)} cx={w - 13} cy={13} r="3.5" />}
    </g>
  );
}

const PAGE_W = 1250;

/** A still drawing of a system view, for documents. The canvas draws the same boxes with movement. */
export function SystemDiagram({ view, mode: asked, onPick, picked, label }) {
  // Reads left to right unless that would run off the side of the page.
  const [mode, d] = useMemo(() => {
    const lay = way => [way, layoutView(view, way, { labels: view.edges.length < 24 })];
    const first = lay(asked || "LR");
    if (asked || first[1].width < PAGE_W) return first;
    const down = lay("TB");
    return down[1].width < first[1].width ? down : first;
  }, [view, asked]);
  const arrow = useId();
  return (
    <svg className="system-diagram" viewBox={`${d.x - 14} ${d.y - 14} ${d.width + 28} ${d.height + 28}`} width={d.width + 28} height={d.height + 28} role="group" aria-label={label || view.title}>
      <defs>
        <marker id={arrow} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1.5 9 5 1 8.5" className="line-arrow" />
        </marker>
      </defs>
      {d.frames.map(f => (
        <g key={f.id} className="frame">
          <rect x={f.x} y={f.y} width={f.w} height={f.h} rx="7" />
          <text x={f.x + 14} y={f.y + 20}>
            {f.label}
          </text>
        </g>
      ))}
      {view.edges.map(e => {
        const route = d.edges[e.id];
        if (!route) return null;
        return (
          <g key={e.id} className={cx("line", `k-${e.kind}`)}>
            <path d={linePath(route.points, mode)} strokeDasharray={LINE[e.kind]?.dash || undefined} markerEnd={`url(#${arrow})`} />
            {route.label && e.label && (
              <g transform={`translate(${route.label.x} ${route.label.y})`}>
                <rect className="line-back" x={-route.label.w / 2} y="-9" width={route.label.w} height="18" rx="3" />
                <text className="line-label" textAnchor="middle" y="4">
                  {shortLabel(e.label)}
                </text>
              </g>
            )}
          </g>
        );
      })}
      {view.nodes.map(n => {
        const p = d.nodes[n.id];
        const pick = onPick && n.ref;
        return (
          <g
            key={n.id}
            transform={`translate(${p.x} ${p.y})`}
            className={cx(pick && "pickable", picked === n.id && "picked")}
            {...(pick && { role: "button", tabIndex: 0, "aria-label": n.name, onClick: () => onPick(n.ref), onKeyDown: ev => (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), onPick(n.ref)) })}
          >
            <SystemCard node={n} w={p.w} h={p.h} />
          </g>
        );
      })}
    </svg>
  );
}
