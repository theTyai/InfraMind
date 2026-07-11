import { ListChecks, Boxes, Database, Braces, Workflow, FlaskConical, Link2, Target, Network, ShieldCheck, Lightbulb, AlertOctagon, Flag, Users, Layers, ArrowRight } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { Stat, VerificationBadge } from "../../components/common";
import { Badge, HealthRing, Meter, IdChip } from "../../components/ui";
import { MiniTopology } from "../../components/MiniTopology";

export default function OverviewWorkspace() {
  const { blueprint: bp, stats, report, go, select } = useWorkspace();
  const p = bp.project;
  const open = (id: string) => select(id, { navigate: false });
  return (
    <div className="ws-page">
      <div className="ws-page-head">
        <div>
          <h2>{p.name}</h2>
          <p>{p.summary}</p>
        </div>
        <div className="row">
          <HealthRing value={report.health} status={report.status} size={52} />
        </div>
      </div>

      <div className="ov-stats">
        <Stat icon={<ListChecks width={14} />} label="Requirements" value={stats.requirements} hint={`${stats.functional} functional · ${stats.nonFunctional} NFR`} />
        <Stat icon={<Boxes width={14} />} label="Components" value={stats.components} hint={`${stats.connections} connections`} />
        <Stat icon={<Database width={14} />} label="Collections" value={stats.collections} hint={`${stats.fields} fields`} />
        <Stat icon={<Braces width={14} />} label="Endpoints" value={stats.endpoints} />
        <Stat icon={<Workflow width={14} />} label="Workflows" value={stats.workflows} />
        <Stat icon={<FlaskConical width={14} />} label="Tests" value={stats.tests} hint={`${stats.testCoverage}% endpoint coverage`} />
        <Stat icon={<Link2 width={14} />} label="Traceability" value={`${stats.traceability}%`} hint="requirements implemented" />
      </div>

      <div className="ov-grid">
        <div className="card">
          <div className="card-header"><div className="card-title"><Target />Problem & value</div></div>
          <div className="card-pad stack">
            {p.problem && <div><div className="section-title">Problem</div><p className="muted">{p.problem}</p></div>}
            {p.valueProposition && <div><div className="section-title">Value proposition</div><p className="muted">{p.valueProposition}</p></div>}
            {p.audience.length > 0 && <div><div className="section-title">Audience</div><div className="chips" style={{ marginTop: 4 }}>{p.audience.map(a => <Badge key={a}>{a}</Badge>)}</div></div>}
            {p.scale && <div><div className="section-title">Scale</div><p className="muted">{p.scale}</p></div>}
          </div>
        </div>

        <div className="card">
          <div className="card-header"><div className="card-title"><ShieldCheck />Compiler</div><button className="link-btn" onClick={() => go("validate")}>Open Validate →</button></div>
          <div className="suite-mini">
            {report.suites.map(s => (
              <div key={s.id} style={{ display: "contents" }}>
                <span>{s.name} <span className="faint" style={{ fontSize: 11 }}>{s.passed}/{s.evaluated} passed{s.warnings ? ` · ${s.warnings} warning${s.warnings === 1 ? "" : "s"}` : ""}</span></span>
                <VerificationBadge v={s.verification} />
              </div>
            ))}
          </div>
        </div>

        <div className="card" style={{ gridColumn: "1 / -1" }}>
          <div className="card-header"><div className="card-title"><Network />Topology</div><button className="link-btn" onClick={() => go("architecture", "topology")}>Open canvas →</button></div>
          <button onClick={() => go("architecture", "topology")} style={{ border: 0, background: "var(--bg-2)", width: "100%", padding: 12, display: "block", cursor: "pointer", maxHeight: 360, overflow: "hidden" }} aria-label="Open the topology canvas">
            <MiniTopology bp={bp} mode="clustered" />
          </button>
        </div>

        <div className="card">
          <div className="card-header"><div className="card-title"><ListChecks />Requirements</div><span className="faint">{bp.requirements.length}</span></div>
          <div className="ov-list" style={{ maxHeight: 340, overflow: "auto" }}>
            {bp.requirements.map(r => (
              <button key={r.id} className="ov-list-row" onClick={() => open(r.id)}>
                <IdChip id={r.id} /><span className="grow truncate">{r.title}</span>
                <Badge tone={r.priority === "must" ? "accent" : undefined}>{r.priority}</Badge>
                {r.kind === "non_functional" && <Badge tone="violet">NFR</Badge>}
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header"><div className="card-title"><Layers />Stack & integrations</div></div>
          <div className="stack-grid">
            {Object.entries(p.stack).map(([k, v]) => <div key={k}><div className="k">{k}</div><div>{v}</div></div>)}
          </div>
          {p.integrations.length > 0 && <div style={{ padding: "0 16px 16px" }} className="chips">{p.integrations.map(i => <Badge key={i} tone="info">{i}</Badge>)}</div>}
        </div>

        {bp.actors.length > 0 && (
          <div className="card">
            <div className="card-header"><div className="card-title"><Users />Actors</div></div>
            <div className="ov-list">{bp.actors.map(a => <button key={a.id} className="ov-list-row" onClick={() => open(a.id)}><IdChip id={a.id} /><span className="grow truncate">{a.name}</span><Badge>{a.kind}</Badge></button>)}</div>
          </div>
        )}

        {bp.decisions.length > 0 && (
          <div className="card">
            <div className="card-header"><div className="card-title"><Lightbulb />Architecture decisions</div></div>
            <div className="ov-list">{bp.decisions.map(d => <button key={d.id} className="ov-list-row" onClick={() => open(d.id)}><IdChip id={d.id} /><span className="grow truncate">{d.title}</span><ArrowRight width={13} className="faint" /></button>)}</div>
          </div>
        )}

        {bp.risks.length > 0 && (
          <div className="card">
            <div className="card-header"><div className="card-title"><AlertOctagon />Risks</div></div>
            <div className="card-pad stack">{bp.risks.map(r => (
              <div key={r.id}><div className="row"><IdChip id={r.id} /><strong style={{ fontSize: 13 }}>{r.title}</strong></div>
                {r.impact && <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>{r.impact}</p>}
                {r.mitigation && <p className="faint" style={{ fontSize: 12 }}>Mitigation: {r.mitigation}</p>}</div>
            ))}</div>
          </div>
        )}

        {bp.assumptions.length > 0 && (
          <div className="card">
            <div className="card-header"><div className="card-title"><Lightbulb />Assumptions</div></div>
            <ul className="insp-list" style={{ padding: "12px 16px 16px 32px" }}>{bp.assumptions.map(a => <li key={a.id}>{a.text}</li>)}</ul>
          </div>
        )}

        {bp.roadmap.length > 0 && (
          <div className="card" style={{ gridColumn: "1 / -1" }}>
            <div className="card-header"><div className="card-title"><Flag />Roadmap</div></div>
            <div className="ov-grid" style={{ padding: 16, gap: 12 }}>
              {bp.roadmap.map((m, i) => (
                <div key={m.id} className="card card-pad" style={{ background: "var(--bg-2)" }}>
                  <div className="row-between"><strong>{m.name}</strong><span className="faint mono" style={{ fontSize: 11 }}>M{i + 1}</span></div>
                  <ul className="insp-list" style={{ marginTop: 8 }}>{m.goals.map((g, j) => <li key={j}>{g}</li>)}</ul>
                  {m.deliverables.length > 0 && <div className="chips" style={{ marginTop: 8 }}>{m.deliverables.map(d => <Badge key={d}>{d}</Badge>)}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="card">
          <div className="card-header"><div className="card-title"><Link2 />Coverage</div></div>
          <div className="card-pad stack">
            <div><div className="row-between" style={{ fontSize: 12 }}><span>Requirement traceability</span><span className="mono">{stats.traceability}%</span></div><Meter value={stats.traceability} tone={stats.traceability >= 90 ? "success" : stats.traceability >= 60 ? "warning" : "error"} /></div>
            <div><div className="row-between" style={{ fontSize: 12 }}><span>Endpoint test coverage</span><span className="mono">{stats.testCoverage}%</span></div><Meter value={stats.testCoverage} tone={stats.testCoverage >= 80 ? "success" : stats.testCoverage >= 50 ? "warning" : "error"} /></div>
          </div>
        </div>
      </div>
    </div>
  );
}
