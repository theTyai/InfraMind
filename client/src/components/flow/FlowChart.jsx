import { useMemo } from "react";
import { layoutFlow, STATE_H, STATE_W } from "../../lib/layout";
import { routePath } from "../../lib/drawing";
import { stateIcon } from "../../lib/pictograms";
import { useReducedMotion } from "../../lib/motion";
import { cx } from "../../lib/format";
import { Packet } from "./Packet";

/** "PAYMENT_FAILED" and "paymentFailed" both read as "Payment failed". */
export function humanise(event) {
  const words = event.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_.-]+/g, " ").toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
/** Where a flow starts and ends has round sides. */
const radius = (s, wf) => (s.id === wf.initial || s.terminal || s.failure ? STATE_H / 2 : 8);
const labelOf = t => humanise(t.event);

/** Splits a step's name over at most two centred lines. */
function twoLines(name) {
  if (name.length <= 18) return [name];
  const words = name.split(" ");
  let first = words.shift();
  while (words.length && `${first} ${words[0]}`.length <= 18) first += ` ${words.shift()}`;
  const rest = words.join(" ");
  return rest ? [first, rest.length > 19 ? `${rest.slice(0, 18).trimEnd()}…` : rest] : [first.slice(0, 19)];
}

/**
 * One flow as an animated flowchart. `travel` is the transition being taken:
 * { index, run }. The token rests on `current` when nothing is moving.
 */
export function FlowChart({ wf, current, visited, taken, travel, frozen, onArrive, onChoose, unreachable = [] }) {
  const d = useMemo(() => layoutFlow(wf.states, wf.transitions, labelOf), [wf]);
  const reduced = useReducedMotion();
  const moving = travel ? wf.transitions[travel.index] : null;
  const pad = 10;
  return (
    <svg
      className="flowchart"
      viewBox={`${-pad} ${-pad} ${d.width + pad * 2} ${d.height + pad * 2}`}
      width={Math.round((d.width + pad * 2) * 1.1)}
      height={Math.round((d.height + pad * 2) * 1.1)}
      style={{ "--natural": `${Math.round((d.width + pad * 2) * 1.1)}px` }}
      role="group"
      aria-label={`Flowchart of ${wf.name}`}
    >
      <defs>
        {["idle", "live", "taken"].map(k => (
          <marker key={k} id={`${wf.id}-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10Z" className={`arrow ${k}`} />
          </marker>
        ))}
      </defs>
      {wf.transitions.map((t, i) => {
        const e = d.edges[i];
        if (!e) return null;
        const live = !moving && t.from === current;
        const state = taken?.has(i) ? "taken" : live ? "live" : "idle";
        return <path key={i} d={routePath(e.points, "LR")} className={cx("f-line", state)} markerEnd={`url(#${wf.id}-${state})`} />;
      })}
      {wf.transitions.map((t, i) => {
        const e = d.edges[i];
        if (!e) return null;
        const live = !moving && t.from === current;
        const choose = live && onChoose;
        return (
          <g
            key={i}
            className={cx("f-label", taken?.has(i) && "taken", live && "live", choose && "choice", travel?.index === i && "riding")}
            transform={`translate(${e.x} ${e.y})`}
            onClick={choose ? () => onChoose(t) : undefined}
          >
            {t.guard && <title>{`Only if ${t.guard}`}</title>}
            <rect x={-e.w / 2} y={-15} width={e.w} height={30} rx={15} />
            <text textAnchor="middle" y={5}>
              {labelOf(t)}
            </text>
          </g>
        );
      })}
      {wf.states.map(s => {
        const p = d.nodes[s.id];
        const Icon = stateIcon(s);
        const lines = twoLines(s.name);
        const here = s.id === current && !moving;
        return (
          <g key={s.id} transform={`translate(${p.x} ${p.y})`}>
            <g
              className={cx(
                "f-step",
                s.failure ? "failure" : s.terminal && "terminal",
                here && "here",
                !here && visited?.has(s.id) && "visited",
                unreachable.includes(s.id) && "dim"
              )}
            >
              <title>{`${s.name}${here ? " (you are here)" : ""}`}</title>
              {here && !frozen && <rect className="f-ring" width={STATE_W} height={STATE_H} rx={radius(s, wf)} />}
              <rect className="f-body" width={STATE_W} height={STATE_H} rx={radius(s, wf)} />
              <rect className="f-edge" width={STATE_W} height={STATE_H} rx={radius(s, wf)} />
              <Icon x={STATE_W / 2 - 12} y={lines.length > 1 ? 11 : 16} width={24} height={24} strokeWidth={2} aria-hidden />
              {lines.map((line, i) => (
                <text key={line} x={STATE_W / 2} y={(lines.length > 1 ? 53 : 61) + i * 17} textAnchor="middle">
                  {line}
                </text>
              ))}
            </g>
          </g>
        );
      })}
      {moving && d.edges[travel.index] && (
        <Packet
          key={travel.run}
          d={routePath(d.edges[travel.index].points, "LR")}
          about={wf.states.find(s => s.id === wf.initial)?.name}
          frozen={frozen}
          reduced={reduced}
          onArrive={onArrive}
        />
      )}
    </svg>
  );
}
