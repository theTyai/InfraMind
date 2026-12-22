import { useMemo, useState } from "react";
import { hangingPath, journeyPath, layoutDrawing, routePath, LINE_STYLE } from "../lib/drawing";
import { useInView, useReducedMotion } from "../lib/motion";
import { cx } from "../lib/format";
import { Cable } from "./flow/Cable";
import { Module } from "./flow/PartArt";
import { Packet, Traffic } from "./flow/Packet";
import { m, SPRING } from "./Motion";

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

const SMALL = { nodeW: 98, nodeH: 47, rankGap: 40, nodeGap: 17 };

/**
 * The system as modules joined by patch cables. It can stand still, carry quiet
 * traffic, play a journey step by step, or show how far a change spreads. Parts
 * listed in `removed` are taken off the bench, and their cables hang loose.
 * `shown` puts only the first few parts on the bench.
 */
export function SystemDrawing({ bp, mode = "LR", marked, affected, removed, onPick, plot, thumbnail, traffic, journey, shown = Infinity }) {
  const d = useMemo(() => layoutDrawing(bp, mode, thumbnail ? SMALL : undefined), [bp, mode, thumbnail]);
  const mark = useMemo(() => new Set(marked || []), [marked]);
  const hit = useMemo(() => new Set(affected || []), [affected]);
  const gone = useMemo(() => new Set(removed || []), [removed]);
  const depth = useMemo(() => spread(bp, mark, hit), [bp, mark, hit]);
  const reduced = useReducedMotion();
  const [ref, inView] = useInView({ threshold: 0.05 });
  const [over, setOver] = useState(false);
  const moving = inView && !reduced && (thumbnail ? over : traffic);
  const focus = mark.size > 0;
  const step = journey?.steps[journey.player.index];
  const pad = thumbnail ? 8 : 16;
  const changeKey = [...mark].join();
  const here = new Set(bp.components.slice(0, shown).map(c => c.id));
  const scale = d.nodeW / 168;
  return (
    <svg
      ref={ref}
      className={cx("drawing", plot && "plot", thumbnail && "small")}
      viewBox={`${-pad} ${-pad} ${d.width + pad * 2 + (mode === "clustered" ? 44 : 0)} ${d.height + pad * 2 + (gone.size ? 44 : 4)}`}
      style={thumbnail ? undefined : { "--natural": `${Math.round(d.width + pad * 2)}px` }}
      role={onPick ? "group" : "img"}
      aria-label={`System map of ${bp.project.name}`}
      onMouseEnter={thumbnail ? () => setOver(true) : undefined}
      onMouseLeave={thumbnail ? () => setOver(false) : undefined}
    >
      {bp.connections.map((c, i) => {
        const pts = d.edges[c.id];
        if (!pts) return null;
        const inReach = id => mark.has(id) || hit.has(id);
        const loose = gone.has(c.from) || gone.has(c.to);
        const spreads = focus && !loose && inReach(c.from) && inReach(c.to);
        const line = routePath(pts, mode);
        if (loose) return gone.has(c.from) && gone.has(c.to) ? null : <LooseCable key={c.id} c={c} line={line} points={pts} mode={mode} keepsEnd={gone.has(c.from)} />;
        return (
          <Cable key={c.id} d={line} points={pts} kind={c.kind} index={i} thin={thumbnail} state={cx(focus && (spreads ? "hit" : "off"), !(here.has(c.from) && here.has(c.to)) && "waiting")}>
            {spreads && !reduced && inView && <Traffic key={changeKey} d={routePath([...pts].reverse(), mode)} points={pts} order={i} tone="var(--amber)" />}
            {moving && !focus && <Traffic d={line} points={pts} order={i} />}
          </Cable>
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
                gone.has(c.id) && "gone",
                !here.has(c.id) && "waiting",
                far && "far",
                (visiting || moving) && "busy",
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
              <title>{c.name}</title>
              <g transform={thumbnail ? `scale(${scale})` : undefined}>
                <Module kind={c.kind} name={c.name} tech={c.technology || c.kind} small={thumbnail} />
              </g>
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

/** A cable whose module was removed. It drops and swings from the end that still holds. */
function LooseCable({ c, line, points, mode, keepsEnd }) {
  const hang = useMemo(() => hangingPath(points, mode, keepsEnd), [points, mode, keepsEnd]);
  const held = keepsEnd ? points[points.length - 1] : points[0];
  return (
    <g className="cable loose" style={{ "--cable": `var(${(LINE_STYLE[c.kind] || LINE_STYLE.http).color})` }}>
      <m.path className="cable-shade" initial={{ d: line }} animate={{ d: hang }} transition={SPRING.loose} />
      <m.path className="cable-core" initial={{ d: line }} animate={{ d: hang }} transition={SPRING.loose} />
      <circle className="plug-ring" cx={held.x} cy={held.y} r="6.5" />
    </g>
  );
}

/** The surface modules stand on, with an optional strip of facts along the bottom edge. */
export function Bench({ children, facts, className }) {
  return (
    <figure className={cx("bench", className)}>
      <div className="bench-top">{children}</div>
      {facts && (
        <dl className="bench-facts">
          {facts.map(([k, v]) => (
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
