import { useMemo } from "react";
import { layoutDrawing, routePath } from "../../lib/drawing";
import { TechIcon } from "../../components/diagram/TechIcon";
import { cx } from "../../lib/format";

const W = 186, H = 60;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * One system, flat. `focus` marks a part: what it needs runs away from it in
 * blue, what needs it runs towards it in teal, and the rest steps back.
 */
export function Plan({ bp, focus, onPick, onOver, mode = "LR", label, arriving }) {
  const d = useMemo(() => layoutDrawing(bp, mode, { nodeW: W, nodeH: H, rankGap: 74, nodeGap: 26 }), [bp, mode]);
  const near = useMemo(() => new Set(bp.connections.filter((c) => c.from === focus || c.to === focus).flatMap((c) => [c.from, c.to])), [bp, focus]);
  const pad = 14;
  return (
    <svg className={cx("plan", focus && "focused", arriving && "playing")} viewBox={`${-pad} ${-pad} ${d.width + pad * 2} ${d.height + pad * 2}`} style={{ "--natural": `${d.width + pad * 2}px` }} role={onPick ? "group" : "img"} aria-label={label || `The parts of ${bp.project.name}`}>
      {bp.connections.map((c, i) => d.edges[c.id] && (
        <g key={c.id} className={cx("wire", c.kind, focus && (c.from === focus ? "out" : c.to === focus ? "in" : "off"))} style={{ "--i": i * 0.3 }}>
          <path className="wire-line" d={routePath(d.edges[c.id], mode)} />
        </g>
      ))}
      {bp.components.map((c, i) => {
        const p = d.nodes[c.id];
        return (
          <g key={c.id} transform={`translate(${p.x} ${p.y})`}>
            <g
              className={cx("chip", c.kind, !onPick && "still", focus && (c.id === focus ? "on" : near.has(c.id) ? "near" : "off"))} style={{ "--i": i * 0.4 }}
              {...(onPick && {
                role: "button", tabIndex: 0, "aria-label": c.name, "aria-pressed": c.id === focus, onClick: () => onPick(c.id),
                onPointerEnter: (e) => e.pointerType === "mouse" && onOver?.(c.id), onPointerLeave: () => onOver?.(null),
                onKeyDown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick(c.id))
              })}
            >
              <title>{c.name}</title>
              <rect className="chip-top" width={W} height={H} rx="5" />
              <g className="chip-icon" transform={`translate(14 ${H / 2 - 11})`}><TechIcon technology={c.technology} kind={c.kind} size={22} /></g>
              <text x="46" y={H / 2 + 6}>{clip(c.name, 16)}</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
