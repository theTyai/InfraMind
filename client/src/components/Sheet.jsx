import { useMemo } from "react";
import { journeyPath, layoutDrawing, routePath, LINE_STYLE } from "../lib/drawing";
import { useInView, useReducedMotion } from "../lib/motion";
import { cx } from "../lib/format";
import { PartArt } from "./flow/PartArt";
import { Packet, Traffic } from "./flow/Packet";

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** How many connections away from the changed parts each affected part is, so the effect can spread outward. */
function spread(bp, from, reached) {
  const depth = new Map([...from].map(id => [id, 0]));
  const queue = [...from];
  while (queue.length) {
    const at = queue.shift();
    for (const c of bp.connections) {
      const next = c.to === at ? c.from : c.from === at ? c.to : null;
      if (next && reached.has(next) && !depth.has(next)) {
        depth.set(next, depth.get(at) + 1);
        queue.push(next);
      }
    }
  }
  return depth;
}

/**
 * The system map as an SVG in the cyanotype style. It can stand still, carry
 * quiet traffic, play a journey step by step, or show how far a change spreads.
 */
export function SystemDrawing({ bp, mode = "LR", marked, affected, onPick, plot, thumbnail, traffic, journey }) {
  const d = useMemo(() => layoutDrawing(bp, mode, thumbnail ? { nodeW: 96, nodeH: 84, rankGap: 34, nodeGap: 18 } : { rankGap: 52, nodeGap: 20 }), [bp, mode, thumbnail]);
  const mark = useMemo(() => new Set(marked || []), [marked]);
  const hit = useMemo(() => new Set(affected || []), [affected]);
  const depth = useMemo(() => spread(bp, mark, hit), [bp, mark, hit]);
  const reduced = useReducedMotion();
  const [ref, inView] = useInView({ threshold: 0.05 });
  const moving = traffic && inView && !reduced;
  const focus = mark.size > 0;
  const step = journey?.steps[journey.player.index];
  const pad = 14;
  const changeKey = [...mark].join();
  return (
    <svg
      ref={ref}
      className={cx("drawing", plot && "plot", focus && "focused")}
      viewBox={`${-pad} ${-pad} ${d.width + pad * 2} ${d.height + pad * 2}`}
      style={thumbnail ? undefined : { "--natural": `${Math.round((d.width + pad * 2) * 1.05)}px` }}
      preserveAspectRatio="xMidYMid meet"
      role={onPick ? "group" : "img"}
      aria-label={`System map of ${bp.project.name}`}
    >
      {bp.connections.map((c, i) => {
        const pts = d.edges[c.id];
        if (!pts) return null;
        const st = LINE_STYLE[c.kind] || LINE_STYLE.http;
        const inReach = id => mark.has(id) || hit.has(id);
        const spreads = focus && inReach(c.from) && inReach(c.to);
        const end = pts[pts.length - 1];
        const line = routePath(pts, mode);
        return (
          <g key={c.id} className={cx("d-line", focus && (spreads ? "hit" : "off"))} style={{ "--i": i }}>
            <path
              d={line}
              pathLength={plot && !st.dash ? 1 : undefined}
              fill="none"
              stroke={`var(${st.color})`}
              strokeWidth={st.width}
              strokeDasharray={plot && !st.dash ? undefined : st.dash}
              className={st.dash ? "dashed" : "solid"}
            />
            <circle className="d-end" cx={end.x} cy={end.y} r={3.4} fill={`var(${st.color})`} />
            {spreads && !reduced && inView && (
              <Traffic key={changeKey} d={routePath([...pts].reverse(), mode)} points={pts} order={i} tone="var(--redline)" />
            )}
            {moving && !focus && <Traffic d={line} points={pts} order={i} tone={`var(${st.color})`} />}
          </g>
        );
      })}
      {bp.components.map((c, i) => {
        const p = d.nodes[c.id];
        if (!p) return null;
        const far = focus && !mark.has(c.id) && !hit.has(c.id);
        const visiting = step && (step.from === c.id || step.to === c.id);
        return (
          <g key={c.id} transform={`translate(${p.x},${p.y})`}>
            <g
              className={cx(
                "d-part",
                mark.has(c.id) && "marked",
                hit.has(c.id) && "affected",
                far && "far",
                visiting && "visiting",
                onPick && "pickable"
              )}
              style={{ "--i": i, "--depth": depth.get(c.id) || 0 }}
              {...(onPick
                ? {
                    role: "button",
                    tabIndex: 0,
                    "aria-label": c.name,
                    "aria-pressed": mark.has(c.id),
                    onClick: () => onPick(c.id),
                    onKeyDown: e => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onPick(c.id);
                      }
                    }
                  }
                : {})}
            >
              <rect key={hit.has(c.id) ? changeKey : "still"} width={d.nodeW} height={d.nodeH} rx={6} />
              <g transform={`translate(${d.nodeW / 2} ${thumbnail ? 52 : 50}) scale(${thumbnail ? 0.8 : 0.78})`}>
                <PartArt kind={c.kind} />
              </g>
              {!thumbnail && (
                <text x={d.nodeW / 2} y={93} textAnchor="middle" className="d-name">
                  {clip(c.name, 19)}
                </text>
              )}
              {!thumbnail && (
                <text x={d.nodeW / 2} y={109} textAnchor="middle" className="d-tech">
                  {clip(c.technology || c.kind, 23)}
                </text>
              )}
            </g>
          </g>
        );
      })}
      {step && (
        <Packet
          key={journey.player.run}
          d={journeyPath(step.path, d.edges, mode)}
          about={step.about}
          frozen={journey.player.frozen}
          reduced={journey.player.reduced}
          onArrive={journey.player.arrive}
        />
      )}
    </svg>
  );
}

/** A drawing sheet: ruled blue surface, with an optional title block along the bottom edge. */
export function Sheet({ children, title, className, note }) {
  return (
    <figure className={cx("sheet", className)}>
      <div className="sheet-area">{children}</div>
      {note && <figcaption className="sheet-note">{note}</figcaption>}
      {title && (
        <dl className="title-block">
          {title.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </figure>
  );
}
