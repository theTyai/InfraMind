import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { designModules, requestLogic } from "@systemwright/engine";
import { TechIcon } from "../../components/diagram/TechIcon";
import { Button } from "../../components/ui";
import { useInView, useReducedMotion } from "../../lib/motion";
import { cx } from "../../lib/format";
import { BOOKING } from "./booking";
import { PART, tower } from "./geometry";

/**
 * One drawing with three depths. The modules are really drawn inside the
 * booking service, and the steps inside the module, so zooming is only a
 * camera moving closer.
 */
const HOME = { x: -40, y: -50, w: 948, h: 500 };
const S1 = 1 / 8;            // modules, inside the service
const MOD = { w: 250, h: 92 };
const OPEN = 164;             // the module that can be opened is taller
const S2 = 1 / 9;            // steps, inside the module
const SPOTS = {
  "MOD-booking-booking-controller": [60, 60], "MOD-booking-booking-service": [390, 150], "MOD-booking-booking-repository": [1050, 40],
  "MOD-booking-service-repository": [1050, 150], "MOD-booking-payments-integration": [1050, 260], "MOD-booking-notifications-integration": [1050, 370],
  "MOD-booking-service-controller": [60, 180], "MOD-booking-service-service": [720, 24]
};

const STEPS = [
  { id: "system", name: "The whole system", kind: "High-level design", text: "Which parts there are, what each one is for, and how they talk to each other." },
  { id: "service", name: "Booking service", kind: "High-level design, one part closer", text: "The modules inside one part. Each has one job, and arrows show which one calls which." },
  { id: "module", name: "confirmBooking", kind: "Low-level design", text: "What one function does, step by step: what it checks, reads, changes and answers." }
];

export function Zoom() {
  const data = useMemo(() => {
    const t = tower(false), modules = designModules(BOOKING);
    const home = t.parts.find((p) => p.id === "CMP-booking").at;
    const inside = modules.filter((m) => SPOTS[m.id]).map((m) => ({ ...m, at: SPOTS[m.id] }));
    const at = (id) => inside.find((m) => m.id === id)?.at;
    const calls = inside.flatMap((m) => m.dependsOn.filter(at).map((to) => ({ id: `${m.id}>${to}`, from: m.id, to, a: m.at, b: at(to) })));
    const service = inside.find((m) => m.id === "MOD-booking-booking-service");
    const logic = requestLogic(BOOKING, BOOKING.endpoints.find((e) => e.id === "EP-5"), modules);
    return { ...t, home, inside, calls, service, logic };
  }, []);
  const views = useMemo(() => {
    const [hx, hy] = data.home, [sx, sy] = data.service.at;
    return [
      HOME,
      { x: hx - 4, y: hy - 13, w: PART.w + 8, h: PART.h + 34 },
      { x: hx + sx * S1 - 1, y: hy + sy * S1 - 1.8, w: MOD.w * S1 + 2, h: OPEN * S1 + 3.4 }
    ];
  }, [data]);
  const [depth, setDepth] = useState(0);
  const reduced = useReducedMotion();
  const [ref, inView] = useInView({ threshold: 0.5 });
  const svg = useRef(null), now = useRef(HOME), frame = useRef(0), started = useRef(false);

  const place = useCallback((v) => {
    now.current = v;
    svg.current?.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${v.h}`);
    const zoom = HOME.w / v.w;
    // Details fade in as they become large enough to read, and names fade out as they would fill the view.
    svg.current?.style.setProperty("--far", Math.max(0, Math.min(1, 1 - (zoom - 1.6) / 2)));
    svg.current?.style.setProperty("--middle", Math.max(0, Math.min(1, (zoom - 1.8) / 2.4)));
    svg.current?.style.setProperty("--close", Math.max(0, Math.min(1, (zoom - 9) / 14)));
  }, []);
  useEffect(() => place(HOME), [place]);
  useEffect(() => {
    cancelAnimationFrame(frame.current);
    const from = now.current, to = views[depth];
    if (from === to) return;
    if (reduced) return place(to);
    const seconds = Math.min(2.4, 0.7 + Math.abs(Math.log(from.w / to.w)) * 0.5);
    let start;
    frame.current = requestAnimationFrame(function tick(t) {
      start ??= t;
      const p = Math.min(1, (t - start) / 1000 / seconds), e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      // The width changes by the same factor every moment, and the middle follows it, so the target stays in view.
      const w = from.w * (to.w / from.w) ** e, share = Math.abs(to.w - from.w) < 1e-6 ? e : (w - from.w) / (to.w - from.w);
      const h = from.h + (to.h - from.h) * share;
      place(p === 1 ? to : { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, w, h });
      if (p < 1) frame.current = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame.current);
  }, [depth, views, reduced, place]);

  // Moves one step in the first time it is seen, to show that it can.
  useEffect(() => {
    if (!inView || started.current || reduced) return;
    const t = setTimeout(() => { started.current = true; setDepth((d) => d || 1); }, 1500);
    return () => clearTimeout(t);
  }, [inView, reduced]);
  const go = (d) => { started.current = true; setDepth(d); };
  const press = (fn) => ({ role: "button", tabIndex: 0, onClick: fn, onKeyDown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), fn()) });

  const { logic } = data;
  return (
    <section className="zoom" ref={ref}>
      <div className="container zoom-grid">
        <div className="zoom-words">
          <h2>Zoom from the system to a single function</h2>
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.id} className={cx(i === depth && "now")}>
                <button onClick={() => go(i)} aria-current={i === depth ? "step" : undefined}>
                  <span>{s.kind}</span>
                  <strong>{s.name}</strong>
                </button>
                <div className="zoom-more"><p>{s.text}</p></div>
              </li>
            ))}
          </ol>
        </div>
        <div className="zoom-stage">
          {depth > 0 && <Button size="sm" className="zoom-back" icon={<ArrowLeft />} onClick={() => go(depth - 1)}>Zoom out</Button>}
          <svg ref={svg} className={cx("zoom-drawing", `at-${depth}`)} role="group" aria-label={`${STEPS[depth].name}. ${STEPS[depth].text}`}>
            {data.lines.map((l) => <g key={l.id} className={cx("wire", l.kind)}><path className="wire-line" d={l.d} /></g>)}
            {data.parts.map((p) => {
              const here = p.id === "CMP-booking";
              return (
                <g key={p.id} transform={`translate(${p.at[0]} ${p.at[1]})`}>
                  <g className={cx("chip", p.kind, here ? "target" : "still")} {...(here && depth === 0 ? { ...press(() => go(1)), "aria-label": "Look inside the booking service" } : {})}>
                    <rect className="chip-top" width={PART.w} height={PART.h} rx="5" />
                    <g className={here ? "zoom-far" : undefined}>
                      <g className="chip-icon" transform="translate(13 20)"><TechIcon technology={p.technology} kind={p.kind} size={22} /></g>
                      <text x="44" y="38">{p.name}</text>
                    </g>
                  </g>
                  {here && (
                    <g className="zoom-middle" transform={`scale(${S1})`}>
                      {data.calls.map((c) => <path key={c.id} className={cx("zoom-call", c.from === data.service.id && "main")} d={call(c.a, c.b, c.from === data.service.id ? OPEN : MOD.h, c.to === data.service.id ? OPEN : MOD.h)} />)}
                      {data.inside.map((m) => {
                        const target = m.id === data.service.id;
                        return (
                          <g key={m.id} transform={`translate(${m.at[0]} ${m.at[1]})`}>
                            <g className={cx("zoom-module", target && "target")} {...(target && depth === 1 ? { ...press(() => go(2)), "aria-label": "Look inside BookingService" } : {})}>
                              <rect width={MOD.w} height={target ? OPEN : MOD.h} rx="6" />
                              <g className={target ? "zoom-not-close" : undefined}>
                                <text x="16" y="38">{m.name}</text>
                                <text className="soft" x="16" y="66">{m.methods.length ? `${m.methods.length} function${m.methods.length > 1 ? "s" : ""}` : m.layer}</text>
                              </g>
                            </g>
                            {target && <Function logic={logic} />}
                          </g>
                        );
                      })}
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </section>
  );
}

function call([ax, ay], [bx, by], ha, hb) {
  const x1 = ax + MOD.w, y1 = ay + ha / 2, x2 = bx, y2 = by + hb / 2, r = Math.max(30, (x2 - x1) / 2);
  return `M${x1} ${y1}C${x1 + r} ${y1} ${x2 - r} ${y2} ${x2} ${y2}`;
}

/** The steps of one function, drawn inside its module. */
function Function({ logic }) {
  return (
    <g className="zoom-close" transform={`scale(${S2})`}>
      <text className="zoom-signature" x="90" y="142">confirmBooking(user, id, {"{ paymentMethodId }"})</text>
      {logic.steps.map((s, i) => (
        <g key={i} transform={`translate(90 ${200 + i * 122})`}>
          {i > 0 && <path className="zoom-rail" d="M36 -50V0" />}
          <circle cx="36" cy="36" r="36" />
          <text className="zoom-number" x="36" y="51" textAnchor="middle">{i + 1}</text>
          <text x="112" y="57">{s.text}</text>
        </g>
      ))}
      <text className="soft" x="90" y="1392">It can also answer {logic.errors.map((e) => e.status).join(", ")}.</text>
    </g>
  );
}
