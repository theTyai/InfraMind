import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight, Play, CheckCircle2, Sparkles, ShieldCheck, Workflow, Database, Braces, GitCompare, Code2, Network,
  Box, Server, ChevronRight, AlertTriangle, ShoppingCart, CalendarClock, GraduationCap, Activity
} from "lucide-react";
import { compile, blueprintStats, toMongooseModel, analyzeImpact, type Blueprint } from "@inframind/engine";
import { DEMOS } from "@inframind/engine/demos";
import { MiniTopology } from "../components/MiniTopology";
import { KindIcon, CompilerBadge } from "../components/common";
import { Badge, MethodBadge } from "../components/ui";
import { highlight } from "../lib/highlight";

const DEMO_ICONS: Record<string, typeof ShoppingCart> = { commerceflow: ShoppingCart, slotwise: CalendarClock, learnsphere: GraduationCap, pulseboard: Activity };

export default function Landing() {
  const demo = DEMOS[0].blueprint;
  return (
    <main>
      <Hero bp={demo} />
      <HowItWorks />
      <Features bp={demo} />
      <Demos />
      <div className="container">
        <div className="cta-band">
          <div>
            <h2>Start with a sentence. Leave with a verified blueprint.</h2>
            <p className="muted" style={{ marginTop: 8 }}>Free to try. Explore every demo without an account.</p>
          </div>
          <div className="row">
            <Link to="/signup" className="btn btn-primary btn-lg">Start Designing <ArrowRight /></Link>
            <Link to="/demo/commerceflow" className="btn btn-lg">Explore Live Demo</Link>
          </div>
        </div>
      </div>
    </main>
  );
}

function Hero({ bp }: { bp: Blueprint }) {
  const report = useMemo(() => compile(bp), [bp]);
  const [hover, setHover] = useState<string | undefined>("CMP-orders");
  return (
    <section className="hero" id="product">
      <div className="container">
        <span className="hero-eyebrow">AI System Design IDE <Badge tone="accent">Compiler-verified</Badge></span>
        <h1><span className="grad">From Ideas to Engineering Blueprints.</span></h1>
        <p className="lead">Transform application requirements into validated architectures, database schemas, API contracts, and production-ready engineering scaffolds.</p>
        <div className="hero-ctas">
          <Link to="/signup" className="btn btn-primary btn-lg">Start Designing <ArrowRight /></Link>
          <Link to="/demo/commerceflow" className="btn btn-lg"><Play /> Explore Live Demo</Link>
        </div>
        <div className="hero-meta">
          <span><CheckCircle2 />33 deterministic rules</span><span><CheckCircle2 />Immutable revision history</span><span><CheckCircle2 />OpenAPI 3.1 + MERN export</span>
        </div>
        <div className="preview-frame" aria-label="Product preview">
          <div className="preview-chrome">
            <div className="dots"><i /><i /><i /></div>
            <span className="mono">inframind / CommerceFlow / Architecture</span>
            <span style={{ marginLeft: "auto" }}><CompilerBadge summary={{ status: report.status, health: report.health, warnings: report.counts.warnings, errors: report.counts.errors }} /></span>
          </div>
          <div className="preview-body">
            <div className="preview-explorer">
              <div className="pv-head">Components · {bp.components.length}</div>
              {bp.components.slice(0, 9).map(c => (
                <div key={c.id} className={`pv-row ${hover === c.id ? "active" : ""}`} onMouseEnter={() => setHover(c.id)}><KindIcon kind={c.kind} size={13} /><span className="truncate">{c.name}</span></div>
              ))}
              <div className="pv-head">Collections · {bp.collections.length}</div>
              {bp.collections.slice(0, 4).map(c => <div key={c.id} className="pv-row"><Database style={{ color: "var(--k-database)" }} />{c.name}</div>)}
            </div>
            <div className="preview-canvas"><MiniTopology bp={bp} mode="clustered" highlight={hover} /></div>
            <div className="preview-inspector">
              {(() => {
                const c = bp.components.find(x => x.id === hover) || bp.components[0];
                const eps = bp.endpoints.filter(e => e.component === c.id).slice(0, 5);
                return (
                  <div className="stack" style={{ gap: 10 }}>
                    <div className="row"><KindIcon kind={c.kind} size={16} /><strong>{c.name}</strong></div>
                    <span className="id-chip" style={{ alignSelf: "flex-start" }}>{c.id}</span>
                    <p className="muted" style={{ fontSize: 12 }}>{c.description}</p>
                    <div className="pv-head" style={{ margin: "6px 0 0" }}>Endpoints</div>
                    {eps.length ? eps.map(e => <div key={e.id} className="row" style={{ fontSize: 11.5 }}><MethodBadge method={e.method} /><span className="mono truncate">{e.path}</span></div>) : <span className="faint">None served directly</span>}
                    <div className="pv-head" style={{ margin: "6px 0 0" }}>Validation</div>
                    {report.suites.slice(0, 6).map(s => <div key={s.id} className="row-between" style={{ fontSize: 11.5 }}><span className="muted">{s.name}</span><span className="mono" style={{ color: s.verification === "verified" ? "var(--success)" : "var(--error)" }}>{s.passed}/{s.evaluated}</span></div>)}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { t: "Describe your application", d: "Plain English: users, features, scale, constraints. Templates help you start.", v: <>{"> "}A multi-vendor store with one cart,<br />{"  "}Stripe payouts and seller dashboards…</> },
    { t: "Generate architecture", d: "Eight streamed stages produce requirements, components, collections, APIs and workflows.", v: <>✓ Requirement Analysis<br />✓ Component Discovery<br />◌ API Contract Generation</> },
    { t: "Validate consistency", d: "A deterministic compiler checks 33 rules across six suites. No AI in the loop.", v: <><span style={{ color: "var(--success)" }}>PASS</span> GRAPH-002 references resolve<br /><span style={{ color: "var(--warning)" }}>WARN</span> DATA-003 index payouts.sellerId</> },
    { t: "Build your application", d: "Export OpenAPI 3.1, Mongoose models, Mermaid diagrams and a runnable MERN starter.", v: <>server/src/models/Orders.js<br />server/src/routes/orders.routes.js<br />openapi.json</> }
  ];
  return (
    <section className="section container" id="how">
      <div className="section-head">
        <span className="eyebrow">How it works</span>
        <h2>The AI proposes. The compiler verifies. You approve.</h2>
        <p>Every artifact has a stable ID, every change is a reviewable patch, and nothing reaches your blueprint without passing through the compiler and your approval.</p>
      </div>
      <div className="steps">
        {steps.map((s, i) => (
          <div className="step" key={s.t}>
            <div className="step-num">0{i + 1}</div>
            <h3>{s.t}</h3>
            <p>{s.d}</p>
            <div className="step-visual">{s.v}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Features({ bp }: { bp: Blueprint }) {
  const report = useMemo(() => compile(bp), [bp]);
  const impact = useMemo(() => analyzeImpact(bp, [{ op: "update", collection: "components", id: "CMP-db", changes: { technology: "PostgreSQL" } }]), [bp]);
  const model = useMemo(() => toMongooseModel(bp.collections.find(c => c.id === "COL-orders")!, bp).split("\n").slice(4, 15).join("\n"), [bp]);
  const wf = bp.workflows[0];
  const items = [
    { icon: Sparkles, t: "AI Architecture Generation", d: "Requirements, domains, components, data, contracts and workflows, generated in stages that build on each other — streamed live.", v: (
      <div className="stack" style={{ gap: 6 }}>{["Requirement Analysis", "Domain Identification", "Component Discovery", "Database Modeling"].map((s, i) => <div key={s} className="row-between"><span className="row" style={{ gap: 8 }}><CheckCircle2 width={13} style={{ color: "var(--success)" }} />{s}</span><span className="mono faint">{[4.1, 3.2, 6.8, 5.5][i]}s</span></div>)}</div>
    ) },
    { icon: ShieldCheck, t: "Deterministic Design Compiler", d: "Six rule suites. Every rule is verified, unverified or not evaluated — never a fabricated pass. Repairs are proposed, not silently applied.", v: (
      <div className="stack" style={{ gap: 6 }}>{report.findings.slice(0, 4).map(f => <div key={f.id} className="row" style={{ gap: 8 }}><AlertTriangle width={13} style={{ color: f.severity === "error" ? "var(--error)" : f.severity === "warning" ? "var(--warning)" : "var(--info)", flex: "none" }} /><span className="mono faint" style={{ flex: "none" }}>{f.ruleId}</span><span className="truncate">{f.message}</span></div>)}</div>
    ) },
    { icon: Network, t: "Interactive Architecture Canvas", d: "Custom nodes per component kind, typed connections, dependency highlighting, three layouts, minimap and export.", v: <div style={{ height: 150 }}><MiniTopology bp={bp} mode="LR" compact highlight="CMP-pay" /></div> },
    { icon: Database, t: "Database Schema Explorer", d: "Collections, field types, keys, indexes and references — with generated Mongoose models you can copy.", v: <pre className="mono" style={{ margin: 0, fontSize: 11, lineHeight: 1.55 }}>{highlight(model, "js")}</pre> },
    { icon: Braces, t: "REST API Designer", d: "A Postman-style explorer with request/response contracts, cURL, OpenAPI 3.1 export and a deterministic mock server.", v: (
      <div className="stack" style={{ gap: 6 }}>{bp.endpoints.slice(2, 8).map(e => <div key={e.id} className="row"><MethodBadge method={e.method} /><span className="mono truncate">{e.path}</span>{e.auth !== "public" && <Badge>{e.auth}</Badge>}</div>)}</div>
    ) },
    { icon: Workflow, t: "Workflow Simulation", d: "State machines with guards and actions. Dispatch events, run scenarios and watch transitions step by step.", v: (
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{wf.states.map((s, i) => <span key={s.id} className="row" style={{ gap: 6 }}><Badge tone={s.failure ? "error" : s.terminal ? "success" : i === 1 ? "accent" : undefined}>{s.name}</Badge>{i < wf.states.length - 1 && <ChevronRight width={12} className="faint" />}</span>)}</div>
    ) },
    { icon: GitCompare, t: "Change Impact Analysis", d: "Describe a change; see direct, transitive and potentially affected artifacts, a semantic diff and the compiler verdict before you accept.", v: (
      <div className="stack" style={{ gap: 6 }}>
        <div className="mono faint">“Replace MongoDB with PostgreSQL”</div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><Badge tone="error">{impact.impact.direct.length} direct</Badge><Badge tone="warning">{impact.impact.transitive.length} transitive</Badge><Badge tone="info">{impact.impact.potential.length} potential</Badge></div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{impact.impact.direct.slice(0, 5).map(x => <span key={x.id} className="id-chip">{x.id}</span>)}</div>
      </div>
    ) },
    { icon: Code2, t: "Code Generation", d: "A deterministic MERN starter: models, route stubs with auth, idempotency and rate-limit middleware, OpenAPI and diagrams.", v: (
      <div className="stack mono" style={{ gap: 3, fontSize: 11.5 }}>{["server/src/index.js", "server/src/models/Orders.js", "server/src/routes/checkout.routes.js", "server/src/middleware/idempotency.js", "openapi.json", "docs/architecture.mmd"].map(p => <div key={p} className="row" style={{ gap: 6 }}><Box width={12} className="faint" />{p}</div>)}</div>
    ) }
  ];
  return (
    <section className="section container" id="features">
      <div className="section-head">
        <span className="eyebrow">Features</span>
        <h2>An engineering environment, not a chatbot.</h2>
        <p>Five workspaces — Overview, Architecture, Change Impact, Validate, Build & History — built around one canonical model.</p>
      </div>
      <div className="features">
        {items.map(f => (
          <div className="feature card" key={f.t}>
            <div className="feature-icon"><f.icon /></div>
            <h3>{f.t}</h3>
            <p>{f.d}</p>
            <div className="feature-visual">{f.v}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Demos() {
  const nav = useNavigate();
  return (
    <section className="section container" id="demos">
      <div className="section-head">
        <span className="eyebrow">Live demos</span>
        <h2>Open a real blueprint. No account, no AI calls.</h2>
        <p>Each demo is a complete blueprint running through the same compiler, impact engine, mock server and exporters as your projects.</p>
      </div>
      <div className="demo-grid">
        {DEMOS.map(d => {
          const s = blueprintStats(d.blueprint);
          const r = compile(d.blueprint);
          const I = DEMO_ICONS[d.slug] || Server;
          return (
            <button key={d.slug} className="demo-card card" onClick={() => nav(`/demo/${d.slug}`)}>
              <div className="demo-top">
                <span className="demo-swatch" style={{ background: `color-mix(in srgb, ${d.accent} 15%, transparent)`, color: d.accent }}><I /></span>
                <CompilerBadge summary={{ status: r.status, health: r.health, warnings: r.counts.warnings, errors: r.counts.errors }} compact />
              </div>
              <div><strong>{d.blueprint.project.name}</strong><div className="muted" style={{ fontSize: 12 }}>{d.tagline}</div></div>
              <p className="muted" style={{ fontSize: 12 }}>{d.blueprint.project.summary.slice(0, 110)}…</p>
              <div className="demo-stats"><span>{s.components} cmp</span><span>{s.collections} col</span><span>{s.endpoints} api</span><span>{s.workflows} wf</span></div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
