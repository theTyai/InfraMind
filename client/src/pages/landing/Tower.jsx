import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { TechIcon } from "../../components/diagram/TechIcon";
import { useInView, useMedia, useReducedMotion } from "../../lib/motion";
import { cx } from "../../lib/format";
import { frame, PART, project, spot, tower } from "./geometry";

const GAP = 330;
/** Camera stops. `open` is how many sheets hang under the system. */
const STOPS = [
  { id: "system", label: "System", turn: 0, tilt: 90, open: 0, text: "Seven parts and what passes between them." },
  { id: "modules", label: "Modules", turn: 17, tilt: 47, open: 1, text: "Each part opens into the modules that do its work." },
  { id: "code", label: "Code", turn: 17, tilt: 41, open: 2, text: "Each module has a file, and the file knows where it came from." }
];
/** The way one booking takes: line, and whether it is walked backwards. */
const TRIP = [["CON-1"], ["CON-2"], ["CON-2", true], ["CON-3"], ["CON-5"], ["CON-5", true], ["CON-4"], ["CON-4", true], ["CON-6"], ["CON-3", true], ["CON-1", true]];
const LEG = 0.62;
const STORY = { build: 2.4, trip: TRIP.length * LEG, rest: 1.2, look: 3.4 };

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a, b, t) => a + (b - a) * t;

/**
 * The opening drawing. It puts a booking app together, sends one booking through
 * it, and then lifts the sheets apart to show the modules and the code below.
 * After that it rests. Everyone can turn it, pick a part or move between sheets.
 */
export function Tower() {
  const narrow = useMedia("(max-width: 720px)");
  const reduced = useReducedMotion();
  const [ref, inView] = useInView({ threshold: 0.2 });
  const data = useMemo(() => tower(narrow), [narrow]);
  const [stop, setStop] = useState(reduced ? 2 : 0);
  const [picked, setPicked] = useState(null);
  const [over, setOver] = useState(null);
  const [auto, setAuto] = useState(!reduced);
  const [playing, setPlaying] = useState(!reduced);
  const [run, setRun] = useState(0);
  const [busy, setBusy] = useState(null);

  const svg = useRef(null), sheets = useRef([]), threads = useRef({}), token = useRef(null), lineRefs = useRef({}), chips = useRef([]);
  const cam = useRef({ ...STOPS[reduced ? 2 : 0], one: reduced ? 1 : 0, two: reduced ? 1 : 0 });
  const moving = useRef(0);

  /** Puts everything where the camera sees it. This runs per frame, so it writes to the drawing directly. */
  const paint = useCallback(() => {
    if (!svg.current) return;
    const c = cam.current, m = project(c), depth = GAP * (c.one + c.two);
    const box = frame(m, data.size, depth);
    const pad = 16;
    svg.current.setAttribute("viewBox", `${box.x - pad} ${box.y - pad} ${box.w + pad * 2} ${box.h + pad * 2}`);
    [0, c.one, c.one + c.two].forEach((level, i) => {
      const g = sheets.current[i];
      if (!g) return;
      const at = spot(m, 0, 0, GAP * level);
      g.setAttribute("transform", `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${at.x} ${at.y})`);
      const shown = i === 0 ? 1 : i === 1 ? c.one : c.two;
      g.style.opacity = Math.max(0, Math.min(1, shown * 1.4 - 0.3));
      g.style.visibility = shown < 0.05 ? "hidden" : "visible";
    });
    for (const p of data.parts) {
      const x = p.at[0] + PART.w / 2, y = p.at[1] + PART.h / 2;
      const [a, b] = [spot(m, x, y, 0), spot(m, x, y, depth)];
      const l = threads.current[p.id];
      l?.setAttribute("d", `M${a.x} ${a.y}L${b.x} ${b.y}`);
    }
    // Parts get a little thickness when they are seen from the side.
    const det = m.a * m.d - m.b * m.c, drop = 9 * m.z;
    const sx = (-m.c * drop) / det, sy = (m.a * drop) / det;
    chips.current.forEach((r) => r?.setAttribute("transform", `translate(${sx} ${sy})`));
  }, [data]);

  const fly = useCallback((to, seconds = 1.5) => {
    cancelAnimationFrame(moving.current);
    const from = { ...cam.current }, goal = { ...to, one: to.open > 0 ? 1 : 0, two: to.open > 1 ? 1 : 0 };
    if (!seconds) { cam.current = goal; paint(); return; }
    let start;
    moving.current = requestAnimationFrame(function tick(now) {
      start ??= now;
      const t = Math.min(1, (now - start) / 1000 / seconds), e = ease(t);
      for (const k of ["turn", "tilt", "one", "two"]) cam.current[k] = mix(from[k], goal[k], e);
      paint();
      if (t < 1) moving.current = requestAnimationFrame(tick);
    });
  }, [paint]);

  useEffect(paint, [paint]);
  useEffect(() => () => cancelAnimationFrame(moving.current), []);
  useEffect(() => { fly(STOPS[stop], reduced ? 0 : 1.6); }, [stop, reduced, fly]);

  // The story: build, one booking, modules, code. Then it rests.
  const clock = useRef(0);
  const active = playing && auto && inView && !reduced;
  useEffect(() => {
    if (!active) return;
    let last, id = requestAnimationFrame(function tick(now) {
      clock.current += Math.min(0.06, (now - (last ?? now)) / 1000);
      last = now;
      const t = clock.current - STORY.build;
      const leg = Math.floor(t / LEG);
      if (t >= 0 && leg < TRIP.length) {
        const [line, back] = TRIP[leg], path = lineRefs.current[line];
        if (path?.getTotalLength && token.current) {
          const e = ease((t / LEG) % 1), at = path.getPointAtLength(path.getTotalLength() * (back ? 1 - e : e));
          token.current.setAttribute("transform", `translate(${at.x} ${at.y})`);
          token.current.style.opacity = 1;
        }
        const c = data.lines.find((l) => l.id === line);
        setBusy((b) => (b?.line === line && b.back === Boolean(back) ? b : { line, back: Boolean(back), part: back ? c.from : c.to }));
      } else if (t >= 0) {
        if (token.current) token.current.style.opacity = 0;
        setBusy((b) => (b ? null : b));
        const after = t - STORY.trip - STORY.rest;
        if (after > 0) setStop((s) => (s === 0 ? 1 : s));
        if (after > STORY.look) { setStop(2); setAuto(false); setPlaying(false); return; }
      }
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [active, data]);

  const takeOver = () => { setAuto(false); setPlaying(false); setBusy(null); if (token.current) token.current.style.opacity = 0; };
  const go = (i) => { takeOver(); setStop(i); };
  const replay = () => { clock.current = 0; setPicked(null); setStop(0); setRun((r) => r + 1); setAuto(true); setPlaying(true); };

  // Turning it by hand.
  const drag = useRef(null);
  const down = (e) => { if (e.pointerType !== "touch") drag.current = { x: e.clientX, y: e.clientY, turn: cam.current.turn, tilt: cam.current.tilt, moved: false }; };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) { d.moved = true; takeOver(); cancelAnimationFrame(moving.current); e.currentTarget.setPointerCapture?.(e.pointerId); }
    cam.current.turn = Math.max(-58, Math.min(58, d.turn - dx * 0.16));
    cam.current.tilt = Math.max(24, Math.min(90, d.tilt + dy * 0.16));
    paint();
  };
  const up = () => { const d = drag.current; drag.current = null; if (d?.moved) setTimeout(() => (skip.current = false)); skip.current = Boolean(d?.moved); };
  const skip = useRef(false);

  const focus = over || picked;
  const part = data.parts.find((p) => p.id === focus);
  const near = part && new Set([part.id, ...part.needs, ...part.usedBy]);
  const pick = (id) => { if (skip.current) return; takeOver(); setPicked((p) => (p === id ? null : id)); };
  const name = (id) => data.parts.find((p) => p.id === id).name;

  return (
    <figure className="tower" ref={ref}>
      <svg ref={svg} className={cx("tower-drawing", part && "focused", active && "playing")} role="group" aria-label="A booking app as a system, as modules and as code" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} key={`${narrow}${run}`}>
        <Sheet at={2} sheets={sheets} size={data.size} label="Code">
          {data.parts.map((p) => (
            <g key={p.id} className={cx("sheet-file", part && (part.id === p.id ? "on" : "off"))} transform={`translate(${p.at[0] + 6} ${p.at[1] - 16})`}>
              <rect className="chip-under" width="164" height="94" rx="4" ref={(r) => (chips.current[20 + data.parts.indexOf(p)] = r)} />
              <rect className="chip-top" width="164" height="94" rx="4" />
              <text x="11" y="19">{p.file.name}</text>
              {p.file.bars.map((b, i) => <rect key={i} className={cx("bar", b.comment && "comment")} x={12 + b.x} y={29 + i * 8.6} width={b.w} height="3.4" rx="1.7" />)}
            </g>
          ))}
        </Sheet>
        {data.parts.map((p) => <path key={p.id} ref={(l) => (threads.current[p.id] = l)} className={cx("thread", part && (part.id === p.id ? "on" : "off"))} />)}
        <Sheet at={1} sheets={sheets} size={data.size} label="Modules">
          {data.parts.map((p) => (
            <g key={p.id} className={cx("sheet-modules", part && (part.id === p.id ? "on" : "off"))} transform={`translate(${p.at[0] + 4} ${p.at[1] + PART.h / 2 - p.modules.length * 17})`}>
              {p.modules.map((m, i) => (
                <g key={m.id} transform={`translate(0 ${i * 34})`}>
                  <rect className="chip-top" width="168" height="29" rx="3" />
                  <text x="11" y="19.5">{m.name}</text>
                </g>
              ))}
            </g>
          ))}
        </Sheet>
        <Sheet at={0} sheets={sheets} size={data.size} label="System">
          {data.lines.map((l, i) => {
            const on = part && (l.from === part.id || l.to === part.id);
            return (
              <g key={l.id} className={cx("wire", l.kind, part && (on ? (l.from === part.id ? "out" : "in") : "off"), busy?.line === l.id && "busy")} style={{ "--i": i }}>
                <path d={l.d} className="wire-line" ref={(r) => (lineRefs.current[l.id] = r)} />
                <path d={l.d} className="wire-draw" pathLength="1" />
              </g>
            );
          })}
          <g ref={token} className="tower-token" style={{ opacity: 0 }} aria-hidden><circle r="15" /><circle r="6" /></g>
          {data.parts.map((p, i) => (
            <g key={p.id} transform={`translate(${p.at[0]} ${p.at[1]})`}>
              <g
                className={cx("chip", p.kind, near && (part.id === p.id ? "on" : near.has(p.id) ? "near" : "off"), busy?.part === p.id && "busy")} style={{ "--i": i }}
                role="button" tabIndex={0} aria-pressed={picked === p.id} aria-label={`${p.name}: ${p.description}`}
                onPointerEnter={(e) => e.pointerType === "mouse" && setOver(p.id)} onPointerLeave={() => setOver(null)} onClick={() => pick(p.id)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick(p.id))}
              >
                <rect className="chip-under" width={PART.w} height={PART.h} rx="5" ref={(r) => (chips.current[i] = r)} />
                <rect className="chip-top" width={PART.w} height={PART.h} rx="5" />
                <g className="chip-icon" transform="translate(13 20)"><TechIcon technology={p.technology} kind={p.kind} size={22} /></g>
                <text x="44" y="38">{p.name}</text>
              </g>
            </g>
          ))}
        </Sheet>
      </svg>
      <figcaption>
        <p className="tower-says" aria-live="polite">
          {part ? (
            <>
              <strong>{part.name}</strong> {part.description} {part.needs.length > 0 && `It needs ${list(part.needs.map(name))}. `}
              {part.own.length > 0 && `${count(part.own.length, "module")}, ${count(part.files, "file")}.`}
            </>
          ) : STOPS[stop].text}
        </p>
        <div className="tower-controls">
          <div role="group" aria-label="Sheets">
            {STOPS.map((s, i) => <button key={s.id} aria-pressed={stop === i} onClick={() => go(i)}>{s.label}</button>)}
          </div>
          {!reduced && (
            <button className="tower-play" onClick={auto ? () => setPlaying((p) => !p) : replay} aria-label={auto ? (playing ? "Pause" : "Play") : "Play again"} title={auto ? (playing ? "Pause" : "Play") : "Play again"}>
              {auto ? playing ? <Pause aria-hidden /> : <Play aria-hidden /> : <RotateCcw aria-hidden />}
            </button>
          )}
        </div>
      </figcaption>
    </figure>
  );
}

function Sheet({ at, sheets, size: [w, h], label, children }) {
  return (
    <g ref={(g) => (sheets.current[at] = g)} className={cx("sheet", `sheet-${at}`)}>
      <rect className="sheet-paper" x="-24" y="-24" width={w + 48} height={h + 48} rx="6" />
      {at > 0 && <text className="sheet-name" x="-12" y={h + 12}>{label}</text>}
      {children}
    </g>
  );
}
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
