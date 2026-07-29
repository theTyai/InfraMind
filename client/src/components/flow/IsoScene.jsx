import { useMemo } from "react";
import { cx } from "../../lib/format";
import { iso, PartArt } from "./PartArt";
import { Packet } from "./Packet";

const PITCH = 156;
const SIZE = 1.32;
const EDGE = 27 * SIZE; // half a slab

const round = v => Math.round(v * 10) / 10;

/** A road between two slabs, following the grid: along x first, then y. */
function road(a, b) {
  const start = [a[0] * PITCH, a[1] * PITCH],
    end = [b[0] * PITCH, b[1] * PITCH];
  const points = a[0] === b[0] || a[1] === b[1] ? [start, end] : [start, [end[0], start[1]], end];
  const trim = (from, to) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return [from[0] + ((to[0] - from[0]) / len) * EDGE, from[1] + ((to[1] - from[1]) / len) * EDGE];
  };
  const first = trim(points[0], points[1]);
  const last = trim(points[points.length - 1], points[points.length - 2]);
  points[0] = first;
  points[points.length - 1] = last;
  return points.map(p => iso(p[0], p[1]).map(round));
}
const toPath = pts => pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");

/** A blueprint as a small isometric town. `plan` gives each part a place on the grid. */
export function IsoScene({ bp, plan, steps, player }) {
  const parts = useMemo(
    () =>
      bp.components
        .filter(c => plan[c.id])
        .map(c => ({ ...c, at: plan[c.id] }))
        .sort((a, b) => a.at[0] + a.at[1] - b.at[0] - b.at[1]),
    [bp, plan]
  );
  const roads = useMemo(() => new Map(bp.connections.filter(c => plan[c.from] && plan[c.to]).map(c => [c.id, road(plan[c.from], plan[c.to])])), [bp, plan]);
  const shown = useMemo(() => [...new Set(steps.flatMap(s => s.path.map(p => p.id)))], [steps]);
  const box = useMemo(() => {
    const xs = [],
      ys = [];
    for (const p of parts) {
      const [x, y] = iso(p.at[0] * PITCH, p.at[1] * PITCH);
      xs.push(x);
      ys.push(y);
    }
    const left = Math.min(...xs) - 84,
      top = Math.min(...ys) - 96;
    return [left, top, Math.max(...xs) + 84 - left, Math.max(...ys) + 84 - top].map(Math.round);
  }, [parts]);
  const step = steps[player.index];
  const travelled = new Set(steps.slice(0, player.index).flatMap(s => s.path.map(p => p.id)));
  const d = step.path.map(leg => toPath(leg.back ? [...roads.get(leg.id)].reverse() : roads.get(leg.id))).join(" ");
  return (
    <svg className="iso-scene" viewBox={box.join(" ")} role="img" aria-label={`Illustration of ${bp.project.name}: ${parts.map(p => p.name).join(", ")}`}>
      {shown.map((id, i) => (
        <g key={id} className={cx("iso-road", travelled.has(id) && "travelled")} style={{ "--i": i }}>
          <path className="road-bed" d={toPath(roads.get(id))} />
          <path className="road-line" d={toPath(roads.get(id))} />
        </g>
      ))}
      {parts.map((p, i) => {
        const [x, y] = iso(p.at[0] * PITCH, p.at[1] * PITCH);
        const busy = step.from === p.id || step.to === p.id;
        return (
          <g key={p.id} transform={`translate(${round(x)} ${round(y)})`}>
            <g className={cx("iso-part", busy && "busy")} style={{ "--i": i }}>
              <g className="iso-lift">
                <g transform={`scale(${SIZE})`}>
                  <PartArt kind={p.kind} />
                </g>
              </g>
            </g>
          </g>
        );
      })}
      {parts.map((p, i) => {
        const [x, y] = iso(p.at[0] * PITCH, p.at[1] * PITCH);
        const w = p.name.length * 7.9 + 20;
        return (
          <g key={p.id} transform={`translate(${round(x)} ${round(y + 57)})`}>
            <g className={cx("iso-name", (step.from === p.id || step.to === p.id) && "busy")} style={{ "--i": i }}>
              <rect x={-w / 2} y={-13} width={w} height={26} rx={4} />
              <text textAnchor="middle" y={5}>
                {p.name}
              </text>
            </g>
          </g>
        );
      })}
      <Packet key={player.run} d={d} about={step.about} frozen={player.frozen} reduced={player.reduced} onArrive={player.arrive} scale={1.25} />
    </svg>
  );
}
