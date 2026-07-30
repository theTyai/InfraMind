import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, FileCode2, FileJson, FileText, XCircle } from "lucide-react";
import { compile, blueprintStats, blastRadius, toMermaidTopology, toMongooseModel, toOpenApi, toScaffold } from "@inframind/engine";
import { DEMOS } from "@inframind/engine/demos";
import { Sheet, SystemDrawing } from "../components/Sheet";
import { CodeBlock } from "../components/ui";
import { FlowChart } from "../components/flow/FlowChart";
import { IsoScene } from "../components/flow/IsoScene";
import { JourneyBar } from "../components/flow/JourneyBar";
import { PartPicture } from "../components/flow/PartArt";
import { useFlowRun } from "../components/flow/useFlowRun";
import { useInView, usePlayer, useReducedMotion } from "../lib/motion";
import { cx, plainMessage, plural } from "../lib/format";

const shop = DEMOS.find(d => d.slug === "commerceflow").blueprint;
const booking = DEMOS.find(d => d.slug === "slotwise").blueprint;

export default function Landing() {
  return (
    <main className="landing">
      <Hero />
      <HowItWorks />
      <WhatBreaks />
      <Flows />
      <Examples />
      <Closing />
    </main>
  );
}

// ── Hero: one purchase travelling through the shop ──────────────────────────

/** Where each part of the shop stands. Parts the story does not visit are left out. */
const TOWN = {
  "CMP-web": [0, 2],
  "CMP-gw": [1, 2],
  "CMP-auth": [1, 1],
  "CMP-orders": [2, 2],
  "CMP-db": [2, 3],
  "CMP-pay": [3, 2],
  "CMP-stripe": [3, 1],
  "CMP-queue": [2, 1],
  "CMP-worker": [2, 0],
  "CMP-shippo": [3, 0]
};
const there = id => [{ id }];
const andBack = id => [{ id }, { id, back: true }];
const PURCHASE = [
  [there("CON-1"), "cart", "A shopper presses Buy. The storefront sends the cart."],
  [andBack("CON-3"), "session", "The gateway checks who is asking."],
  [there("CON-5"), "cart", "Order Service takes the cart."],
  [there("CON-14"), "order", "It saves the order in MongoDB."],
  [there("CON-7"), "payment", "Payment Service is asked to take the money."],
  [andBack("CON-8"), "card", "Stripe charges the card."],
  [there("CON-10"), "package", "The paid order joins the job queue."],
  [there("CON-11"), "package", "A worker picks it up."],
  [there("CON-12"), "shipping label", "Shippo prints the label. The mug is on its way."]
].map(([path, about, text]) => {
  const { from, to } = shop.connections.find(c => c.id === path[0].id);
  return { path, about, text, from, to };
});

function Hero() {
  const [ref, inView] = useInView();
  const [built, setBuilt] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setBuilt(true), 1500);
    return () => clearTimeout(t);
  }, []);
  const player = usePlayer(PURCHASE.length, { auto: true, loop: true, active: inView && built });
  return (
    <section className="hero" id="product" ref={ref}>
      <div className="hero-inner">
        <div className="hero-copy">
          <h1>From Ideas to Engineering Blueprints.</h1>
          <p>Describe an app in plain words. InfraMind draws every part, shows how data moves between them, and checks that it all fits before you write code.</p>
          <div className="row wrap">
            <Link to="/signup" className="btn btn-lg btn-pencil">
              Start Designing
            </Link>
            <Link to="/demo/commerceflow" className="btn btn-lg btn-on-sheet">
              Explore Live Demo
            </Link>
          </div>
        </div>
        <div className="hero-scene">
          <IsoScene bp={shop} plan={TOWN} steps={PURCHASE} player={player} />
        </div>
      </div>
      <JourneyBar player={player} steps={PURCHASE} className="hero-bar">
        <Link to="/demo/commerceflow/architecture/topology" className="hero-link">
          See the full map
        </Link>
      </JourneyBar>
    </section>
  );
}

// ── How it works: four stages that play in order ────────────────────────────
const STAGES = [
  ["Describe it", "Write what you are building and who uses it. A paragraph is enough."],
  ["Watch it get drawn", "Parts, data, API and flows appear on one sheet, already connected."],
  ["Fix what the checks find", "Fixed rules look for missing links and unprotected endpoints. No AI is involved, so the answer is the same every time."],
  ["Build from it", "Download the API spec, database models and a starter project."]
];
const STAGE_TIME = 6500;

function HowItWorks() {
  const reduced = useReducedMotion();
  const [ref, inView] = useInView({ threshold: 0.4 });
  const [stage, setStage] = useState(0);
  const [auto, setAuto] = useState(true);
  const playing = auto && inView && !reduced;
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setStage(s => (s + 1) % STAGES.length), STAGE_TIME);
    return () => clearTimeout(t);
  }, [playing, stage]);
  const View = [Describe, Draw, Check, Build][stage];
  return (
    <section className="container section" id="how" ref={ref}>
      <h2>From a paragraph to a project</h2>
      <div className="how">
        <ol className="how-steps">
          {STAGES.map(([title, body], i) => (
            <li key={title} className={cx(i === stage && "now")}>
              <button
                aria-expanded={i === stage}
                aria-controls="how-stage"
                onClick={() => {
                  setStage(i);
                  setAuto(false);
                }}
              >
                <h3>{title}</h3>
              </button>
              <div className="how-body">
                <p>{body}</p>
              </div>
              <span className="how-time" aria-hidden>
                {i === stage && playing && <i key={stage} style={{ animationDuration: `${STAGE_TIME}ms` }} />}
              </span>
            </li>
          ))}
        </ol>
        <div className="how-stage" id="how-stage" key={stage}>
          <View />
        </div>
      </div>
    </section>
  );
}

function Describe() {
  const reduced = useReducedMotion();
  const text = booking.project.summary;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (reduced || n >= text.length) return;
    const t = setTimeout(() => setN(v => v + 2), 34);
    return () => clearTimeout(t);
  }, [n, reduced, text]);
  const shown = reduced ? text : text.slice(0, n);
  const kinds = ["frontend", "backend", "auth", "database", "worker"];
  const placed = Math.floor((shown.length / text.length) * kinds.length);
  return (
    <div className="idea">
      <span className="sr-only">{text}</span>
      <p aria-hidden>
        {shown}
        <i className="caret" />
      </p>
      <div className="idea-parts" aria-hidden>
        {kinds.slice(0, placed).map(k => (
          <PartPicture key={k} kind={k} size={120} />
        ))}
      </div>
    </div>
  );
}
function Draw() {
  const stats = blueprintStats(booking);
  return (
    <Sheet
      title={[
        ["Project", booking.project.name],
        ["Parts", stats.components],
        ["Collections", stats.collections],
        ["Endpoints", stats.endpoints]
      ]}
    >
      <SystemDrawing bp={booking} mode="LR" plot traffic />
    </Sheet>
  );
}
const SUITE_WORDS = {
  graph: "Every part is connected",
  trace: "Every requirement is covered",
  api: "No two endpoints clash",
  data: "Every data link leads somewhere",
  flow: "Every flow can finish",
  sec: "Private things are protected"
};
function Check() {
  const report = useMemo(() => compile(booking), []);
  return (
    <ul className="check-list">
      {report.suites.map((s, i) => {
        const found = report.findings.filter(f => f.suite === s.id && f.severity !== "info");
        const Icon = s.failed ? XCircle : found.length ? AlertTriangle : CheckCircle2;
        return (
          <li key={s.id} style={{ "--i": i }} className={cx(found.length > 0 && "found")}>
            <Icon aria-hidden />
            <div>
              <strong>{SUITE_WORDS[s.id] || s.name}</strong>
              <span>{found.length ? plainMessage(found[0].message) : `${plural(s.passed, "check")} passed`}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
function Build() {
  const files = useMemo(() => {
    const model = booking.collections.find(c => /booking/i.test(c.name)) || booking.collections[0];
    const route = toScaffold(booking).find(f => /routes\//.test(f.path));
    return [
      [FileJson, "openapi.json", "Your API, ready for Postman", "json", JSON.stringify(toOpenApi(booking), null, 2)],
      [FileCode2, `models/${model.name}.js`, "A Mongoose model for each collection", "js", toMongooseModel(model, booking)],
      ...(route ? [[FileCode2, route.path.replace(/^.*?routes\//, "routes/"), "Express routes with sign-in in place", "js", route.content]] : []),
      [FileText, "system-map.mmd", "Diagrams for your README", "mermaid", toMermaidTopology(booking)]
    ];
  }, []);
  const [open, setOpen] = useState(1);
  const [, name, , lang, code] = files[open];
  return (
    <div className="handover">
      <div className="handover-files" role="group" aria-label="Files">
        {files.map(([Icon, file, what], i) => (
          <button key={file} aria-pressed={i === open} style={{ "--i": i }} onClick={() => setOpen(i)}>
            <Icon aria-hidden />
            <span>
              <strong>{file}</strong>
              {what}
            </span>
          </button>
        ))}
      </div>
      <CodeBlock key={name} title={name} lang={lang} code={code.split("\n").slice(0, 60).join("\n")} maxHeight={250} />
    </div>
  );
}

// ── What breaks ─────────────────────────────────────────────────────────────
function WhatBreaks() {
  const [picked, setPicked] = useState("CMP-orders");
  const radius = useMemo(() => blastRadius(shop, [picked]), [picked]);
  const reached = [...radius.direct, ...radius.transitive];
  const count = key => reached.filter(x => x.collection === key).length;
  const part = shop.components.find(c => c.id === picked);
  const parts = reached.filter(x => x.collection === "components");
  const lines = [
    [count("components"), "other part"],
    [count("endpoints"), "API endpoint"],
    [count("collections"), "data collection"],
    [count("workflows"), "flow"]
  ].filter(([n]) => n > 0);
  return (
    <section className="container section" id="features">
      <div className="section-head">
        <h2>Know what breaks before you change it</h2>
        <p>Click any part of this online shop and watch the effect spread to everything that relies on it.</p>
      </div>
      <div className="breaks">
        <Sheet>
          <SystemDrawing bp={shop} mode="LR" marked={[picked]} affected={parts.map(p => p.id)} onPick={setPicked} />
        </Sheet>
        <div className="breaks-result" aria-live="polite">
          <h3>If you change {part.name}</h3>
          {lines.length ? (
            <>
              <p>you need to look again at:</p>
              <ul key={picked}>
                {lines.map(([n, word], i) => (
                  <li key={word} style={{ "--i": i }}>
                    {plural(n, word)}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>nothing else is affected. It is safe to change on its own.</p>
          )}
          <Link to="/demo/commerceflow/impact">Try a change in the demo</Link>
        </div>
      </div>
    </section>
  );
}

// ── Flows ───────────────────────────────────────────────────────────────────
const checkout = shop.workflows[0];
const ENDINGS = [
  { name: "The card works", events: ["checkout", "payment_succeeded", "enqueue_fulfilment"] },
  { name: "The card is declined", events: ["checkout", "payment_failed", "give_up"] },
  { name: "Something is out of stock", events: ["checkout", "edit_cart"], guards: { "cart|checkout|pending": false } }
];

function Flows() {
  const [ref, inView] = useInView({ threshold: 0.45 });
  const run = useFlowRun(checkout, { active: inView });
  const started = useRef(false);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (inView && !started.current && !reduced) {
      started.current = true;
      run.play(ENDINGS[0]);
    }
  }, [inView, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="flows" id="flows" ref={ref}>
      <div className="container">
        <div className="section-head">
          <h2>Follow every flow to its end</h2>
          <p>The happy ending is easy. Press the others to see where the same checkout goes when something goes wrong.</p>
        </div>
        <div className="endings" role="group" aria-label="Choose what happens">
          {ENDINGS.map(e => (
            <button key={e.name} aria-pressed={run.script?.name === e.name} onClick={() => run.play(e)}>
              {e.name}
            </button>
          ))}
        </div>
        <div className="flows-chart">
          <FlowChart
            wf={checkout}
            current={run.sim.current}
            visited={run.visited}
            taken={run.taken}
            travel={run.move}
            frozen={!inView}
            onArrive={run.arrive}
            onChoose={run.choose}
          />
        </div>
      </div>
    </section>
  );
}

// ── Examples ────────────────────────────────────────────────────────────────
function Examples() {
  return (
    <section className="container section" id="demos">
      <div className="section-head">
        <h2>Open a finished one</h2>
        <p>Four complete blueprints. No account needed.</p>
      </div>
      <div className="examples-grid">
        {DEMOS.map(d => {
          const s = blueprintStats(d.blueprint);
          return (
            <Link key={d.slug} to={`/demo/${d.slug}`} className="example">
              <Sheet>
                <SystemDrawing bp={d.blueprint} thumbnail traffic />
              </Sheet>
              <strong>{d.blueprint.project.name}</strong>
              <span>
                {d.tagline}, with {s.components} parts and {s.endpoints} endpoints
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function Closing() {
  const nav = useNavigate();
  const [idea, setIdea] = useState("");
  const start = e => {
    e.preventDefault();
    nav(idea.trim() ? `/app/new?idea=${encodeURIComponent(idea.trim())}` : "/app/new");
  };
  return (
    <section className="closing">
      <form className="container" onSubmit={start}>
        <h2>
          <label htmlFor="closing-idea">What are you building?</label>
        </h2>
        <div className="closing-box">
          <input id="closing-idea" value={idea} onChange={e => setIdea(e.target.value)} placeholder="A booking app for dog groomers" autoComplete="off" />
          <button className="btn btn-lg btn-pencil">Draw it</button>
        </div>
        <p>You will be asked to sign in first. Your idea comes with you.</p>
      </form>
    </section>
  );
}
