import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, m, SPRING } from "../../components/Motion";
import { Module } from "../../components/flow/PartArt";
import { Packet } from "../../components/flow/Packet";
import { layoutDrawing, journeyPath, routePath, LINE_STYLE } from "../../lib/drawing";
import { markWords, sketchSystem } from "../../lib/sketch";
import { useInView, useMedia, usePlayer } from "../../lib/motion";
import { cx } from "../../lib/format";

const IDEAS = ["Build an online appointment booking platform.", "A shop where local makers sell pottery.", "A course app with videos and quizzes."];

export function Hero() {
  const [text, setText] = useState(IDEAS[0]);
  return (
    <section className="hero" id="product">
      <div className="container">
        <h1 className="display">Say what it does. See how it fits.</h1>
        <div className="hero-lead">
          <p>InfraMind turns a sentence into a software blueprint: every part, what it stores, how the parts talk, and whether it all holds together. Before you write any code.</p>
          <div className="row wrap">
            <Link to="/signup" className="btn btn-lg btn-primary">
              Start designing
            </Link>
            <Link to="/demo/commerceflow" className="btn btn-lg btn-ink">
              Explore live demo
            </Link>
          </div>
        </div>
        <Sketch text={text} onText={setText} />
      </div>
    </section>
  );
}

/** Type a sentence and the parts it calls for are plugged in. */
function Sketch({ text, onText }) {
  // Rebuilds shortly after the last key, not on every letter.
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setSettled(text), 380);
    return () => clearTimeout(t);
  }, [text]);
  const system = useMemo(() => sketchSystem(settled), [settled]);
  const marked = markWords(settled, system.said);
  return (
    <div className="hero-bench bench-surface">
      <div className="hero-ask">
        <label htmlFor="hero-idea">Try your own sentence</label>
        <input id="hero-idea" value={text} maxLength={110} onChange={e => onText(e.target.value)} autoComplete="off" />
        <div className="hero-ideas">
          {IDEAS.map(x => (
            <button key={x} className="chip" aria-pressed={x === text} onClick={() => onText(x)}>
              {x.replace(/^(Build an online |A )/, "").replace(/\.$/, "").replace(/^./, c => c.toUpperCase())}
            </button>
          ))}
        </div>
      </div>
      <Stage key={system.components.map(c => c.id).join()} system={system} />
      <p className="hero-note">
        <span className="hero-heard">
          {marked.map((w, i) => (w.marked ? <mark key={i}>{w.text}</mark> : <span key={i}>{w.text}</span>))}
        </span>
        <span>This quick sketch follows your words. The real blueprint is written by AI, then checked by 37 rules.</span>
      </p>
    </div>
  );
}

const WIDE = { mode: "LR", w: 1220, h: 470 };
const TALL = { mode: "TB", w: 600, h: 800 };

function Stage({ system }) {
  const frame = useMedia("(max-width: 820px)") ? TALL : WIDE;
  const { mode, w, h } = frame;
  const d = useMemo(() => layoutDrawing(system, mode), [system, mode]);
  const scale = Math.min(1.12, (w - 40) / d.width, (h - 40) / d.height);
  const [ref, inView] = useInView({ threshold: 0.3 });
  const count = system.components.length;
  // Once everything is plugged in, one request runs through it to show that it works.
  const legs = useMemo(() => {
    const ids = system.connections.map(c => c.id);
    const main = system.connections.find(c => c.from === "gateway" && c.to.startsWith("service"));
    const save = system.connections.find(c => c.from === main.to && c.to === "data");
    return [
      { path: [{ id: ids[0] }], from: "web", to: "gateway", about: "request" },
      { path: [{ id: "gateway>auth" }, { id: "gateway>auth", back: true }], from: "gateway", to: "auth", about: "session" },
      { path: [{ id: main.id }], from: "gateway", to: main.to, about: main.to },
      { path: [{ id: save.id }, { id: save.id, back: true }], from: main.to, to: "data", about: main.to },
      { path: [{ id: main.id, back: true }, { id: ids[0], back: true }], from: "gateway", to: "web", about: "reply" }
    ];
  }, [system]);
  const [built, setBuilt] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setBuilt(true), 900 + count * 150);
    return () => clearTimeout(t);
  }, [count]);
  const player = usePlayer(legs.length, { auto: true, active: inView && built });
  const leg = built && legs[player.index];
  return (
    <svg
      ref={ref}
      className="hero-stage"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`A system with ${system.components.map(c => c.name).join(", ")}`}
    >
      <g transform={`translate(${(w - d.width * scale) / 2} ${(h - d.height * scale) / 2}) scale(${scale})`}>
        <AnimatePresence>
          {system.connections.map((c, i) => {
            const pts = d.edges[c.id];
            const path = routePath(pts, mode);
            const end = pts[pts.length - 1];
            // The cable comes in with its free end hanging, then finds the socket.
            const from = routePath(pts.map((p, n) => (n ? { x: pts[0].x + 26 * n, y: pts[0].y + 60 * n } : p)), mode);
            const wait = 0.35 + i * 0.15;
            return (
              <g key={c.id} style={{ "--cable": `var(${LINE_STYLE[c.kind].color})` }} className="cable">
                {["shade", "core"].map(part => (
                  <m.path
                    key={part}
                    className={`cable-${part}`}
                    initial={{ d: from, opacity: 0 }}
                    animate={{ d: path, opacity: 1 }}
                    transition={{ d: { type: "spring", stiffness: 130, damping: 13, delay: wait }, opacity: { duration: 0.12, delay: wait - 0.1 } }}
                  />
                ))}
                <circle className="plug-ring" cx={pts[0].x} cy={pts[0].y} r="6.5" />
                <m.circle
                  className="plug-ring"
                  cx={end.x}
                  cy={end.y}
                  r="6.5"
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ ...SPRING.plug, delay: wait + 0.32 }}
                />
              </g>
            );
          })}
        </AnimatePresence>
        {system.components.map((c, i) => {
          const p = d.nodes[c.id];
          const busy = leg && player.playing && (leg.from === c.id || leg.to === c.id);
          return (
            <g key={c.id} transform={`translate(${p.x} ${p.y})`}>
              <m.g initial={{ opacity: 0, y: -46, rotate: i % 2 ? 4 : -4 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ ...SPRING.plug, stiffness: 260, delay: 0.1 + i * 0.13 }}>
                <g className={cx("d-part", busy && "busy visiting")}>
                  <Module kind={c.kind} name={c.name} tech={c.technology} />
                </g>
              </m.g>
            </g>
          );
        })}
        {leg && (player.playing || player.frozen) && (
          <Packet key={player.run} d={journeyPath(leg.path, d.edges, mode)} about={leg.about} frozen={player.frozen} reduced={player.reduced} onArrive={player.arrive} />
        )}
      </g>
    </svg>
  );
}
