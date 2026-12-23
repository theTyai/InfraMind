import { useEffect, useId, useMemo, useRef } from "react";
import { playOrder } from "@systemwright/engine";
import { Packet } from "../flow/Packet";
import { TechIcon } from "./TechIcon";
import { toneOf } from "./SystemDiagram";
import { useReducedMotion } from "../../lib/motion";
import { cx } from "../../lib/format";

const HEAD = 62, STEP = 38, CHAR = 6.35, NOTE = 34;
const clip = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

const headWidth = p => Math.max(96, clip(p.name, 19).length * 7 + 38);

/** Places every line, with a dashed frame around each way out. */
function layoutSequence(seq, exits) {
  const col = new Map(seq.participants.map((p, i) => [p.id, i]));
  const n = seq.participants.length;
  const gap = Array.from({ length: Math.max(0, n - 1) }, (_, i) => Math.max(112, (headWidth(seq.participants[i]) + headWidth(seq.participants[i + 1])) / 2 + 14));
  const all = seq.items.flatMap(i => (i.kind === "exit" ? i.items : [i]));
  // A label needs its line to be long enough, so the space between two lanes follows the words between them.
  for (const m of all) {
    if (m.kind !== "message") continue;
    const a = Math.min(col.get(m.from), col.get(m.to)), b = Math.max(col.get(m.from), col.get(m.to));
    const need = Math.min(46, m.text.length) * CHAR + 26;
    if (a === b) {
      if (a < gap.length) gap[a] = Math.max(gap[a], Math.min(210, need * 0.8 + 30));
    } else {
      const has = gap.slice(a, b).reduce((x, y) => x + y, 0);
      if (has < need) for (let i = a; i < b; i++) gap[i] += (need - has) / (b - a);
    }
  }
  const x = [84];
  for (const g of gap) x.push(x[x.length - 1] + g);
  let y = HEAD + 30;
  const rows = [], frames = [];
  const put = (item, top, exit) => {
    rows.push({ item, y, exit });
    y += item.kind === "note" ? NOTE : item.from === item.to ? STEP + 10 : STEP;
  };
  seq.items.forEach((item, i) => {
    if (item.kind !== "exit") return put(item);
    if (!exits) return;
    const inside = item.items.flatMap(m => (m.kind === "note" ? [col.get(m.over)] : [col.get(m.from), col.get(m.to)]));
    const top = y - 18;
    y += 24;
    item.items.forEach(m => put(m, 0, i));
    frames.push({ item, index: i, y: top, h: y - top - 12, a: Math.min(...inside), b: Math.max(...inside) });
    y += 14;
  });
  const last = x[x.length - 1];
  return { x, rows, frames, col, width: last + 104, height: y + 16 };
}

/**
 * Who calls whom, from top to bottom. `play` is { index, run, frozen, onArrive } while the
 * sequence is being played, and `exit` is the way out that is being played, if any.
 * `onMessage` makes the lines something to choose, and `message` is the chosen one.
 */
export function SequenceDiagram({ sequence, exits = true, play, exit = null, onPick, picked, onMessage, message }) {
  const d = useMemo(() => layoutSequence(sequence, exits), [sequence, exits]);
  const order = useMemo(() => playOrder(sequence, exit).filter(i => i.kind !== "note"), [sequence, exit]);
  const reduced = useReducedMotion();
  const arrow = useId();
  const now = play ? order[play.index] : null;
  const done = play ? new Set(order.slice(0, play.index)) : null;
  const root = useRef(null);
  const nowRow = now && d.rows.find(r => r.item === now);
  useEffect(() => {
    // Keep the message being played in sight while the page scrolls under it.
    if (nowRow) root.current?.querySelector(".seq-row.now")?.scrollIntoView?.({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [nowRow, reduced]);

  const lane = p => d.x[d.col.get(p)];
  const name = p => sequence.participants.find(x => x.id === p)?.name;
  return (
    <svg ref={root} className={cx("sequence", play && "playing")} viewBox={`0 0 ${d.width} ${d.height}`} width={d.width} height={d.height} role="group" aria-label={`Sequence diagram of ${sequence.title}`}>
      <defs>
        {["plain", "now", "bad"].map(k => (
          <marker key={k} id={`${arrow}-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M1 1 9 5 1 9Z" className={`seq-arrow ${k}`} />
          </marker>
        ))}
      </defs>
      {sequence.participants.map((p, i) => {
        const pick = onPick && p.ref;
        const name = clip(p.name, 19);
        const w = headWidth(p);
        const active = now && (now.from === p.id || now.to === p.id);
        return (
          <g key={p.id}>
            <line className={cx("seq-lane", active && "now")} x1={d.x[i]} x2={d.x[i]} y1={HEAD - 8} y2={d.height - 8} />
            <g
              className={cx("seq-head", toneOf(p.kind), pick && "pickable", (picked === p.ref && p.ref) && "picked", active && "now", p.undefined && "guess")}
              transform={`translate(${d.x[i] - w / 2} 12)`}
              {...(pick && { role: "button", tabIndex: 0, "aria-label": p.name, onClick: () => onPick(p.ref), onKeyDown: e => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick(p.ref)) })}
            >
              <title>{p.name}</title>
              <rect width={w} height="36" rx={p.kind === "actor" ? 18 : 4} />
              <g className="card-icon" transform="translate(10 10)">
                <TechIcon kind={p.kind} technology={p.name} size={16} />
              </g>
              <text x="32" y="23">
                {name}
              </text>
            </g>
          </g>
        );
      })}
      {d.frames.map(f => (
        <g key={f.index} className={cx("seq-exit", !f.item.declared && f.item.declared !== undefined && "missing", exit === f.index && "now", play && exit !== f.index && "off")}>
          <rect x={d.x[f.a] - 46} y={f.y} width={d.x[f.b] - d.x[f.a] + (f.a === f.b ? 230 : 92)} height={f.h} rx="5" />
          <text x={d.x[f.a] - 34} y={f.y + 17}>
            <tspan className="seq-code">{f.item.status || "Otherwise"}</tspan>
            <tspan dx="7">{clip(f.item.text, Math.max(24, Math.floor((d.x[f.b] - d.x[f.a] + 20) / 6)))}</tspan>
            <title>{`${f.item.text}${f.item.declared === false ? " The API contract does not mention this answer yet." : ""}`}</title>
          </text>
        </g>
      ))}
      {d.rows.map(({ item, y, exit: inExit }, i) => {
        const state = cx(item === now && "now", done?.has(item) && "done", inExit !== undefined && "exit", play && inExit !== undefined && inExit !== exit && "off");
        if (item.kind === "note") {
          const text = clip(item.text, 44), w = text.length * 6.2 + 20;
          return (
            <g key={i} className={cx("seq-note", item.state && "state", state)} transform={`translate(${Math.max(4, lane(item.over) - w / 2)} ${y - 15})`}>
              <title>{item.about || item.text}</title>
              <rect width={w} height="24" rx={item.state ? 12 : 3} />
              <text x={w / 2} y="16" textAnchor="middle">
                {text}
              </text>
            </g>
          );
        }
        const a = lane(item.from), b = lane(item.to);
        const self = a === b;
        const line = self ? `M${a} ${y}h34v18h-30` : `M${a} ${y}H${b + (b > a ? -3 : 3)}`;
        const room = self ? 30 : Math.floor((Math.abs(b - a) - 16) / CHAR);
        const kind = item === now ? "now" : inExit !== undefined ? "bad" : "plain";
        return (
          <g
            key={i}
            className={cx("seq-row", item.reply && "reply", item.async && "async", item.source, state, onMessage && "pickable", message === item && "picked")}
            {...(onMessage && {
              role: "button",
              tabIndex: 0,
              "aria-pressed": message === item,
              "aria-label": `${name(item.from)} to ${name(item.to)}: ${item.text}`,
              onClick: () => onMessage(item),
              onKeyDown: e => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onMessage(item))
            })}
          >
            <title>{`${item.text}${item.why ? `. ${item.why}` : ""}`}</title>
            <path className="seq-grip" d={line} />
            <path className="seq-line" d={line} markerEnd={`url(#${arrow}-${kind})`} />
            <text x={self ? a + 42 : (a + b) / 2} y={self ? y + 13 : y - 7} textAnchor={self ? "start" : "middle"}>
              {clip(item.text, Math.max(8, room))}
            </text>
          </g>
        );
      })}
      {nowRow && (
        <Packet
          key={play.run}
          d={lane(now.from) === lane(now.to) ? `M${lane(now.from)} ${nowRow.y}h34v18h-30` : `M${lane(now.from)} ${nowRow.y}H${lane(now.to)}`}
          about={now.reply ? "reply" : now.text}
          frozen={play.frozen}
          reduced={reduced}
          onArrive={play.onArrive}
          scale={0.8}
        />
      )}
    </svg>
  );
}
