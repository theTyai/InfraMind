import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronRight, GitCompare, Package, Play, XCircle } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { SystemDrawing } from "../../components/Sheet";
import { Badge, Tabs } from "../../components/ui";
import { plural } from "../../lib/format";

export default function OverviewWorkspace() {
  const { blueprint: bp, stats, report, go, select } = useWorkspace();
  const p = bp.project;
  const [section, setSection] = useState("requirements");
  const { errors, warnings, passed, evaluated } = report.counts;
  const covered = useMemo(() => {
    const m = new Map();
    for (const a of [...bp.components, ...bp.endpoints, ...bp.workflows]) for (const r of a.requirements) m.set(r, (m.get(r) || 0) + 1);
    return m;
  }, [bp]);
  const tabs = [
    { id: "requirements", label: "Requirements", count: bp.requirements.length },
    { id: "people", label: "People and roles", count: bp.actors.length },
    { id: "decisions", label: "Decisions", count: bp.decisions.length },
    { id: "risks", label: "Risks", count: bp.risks.length + bp.assumptions.length },
    { id: "tests", label: "Tests", count: bp.tests.length },
    { id: "roadmap", label: "Roadmap", count: bp.roadmap.length }
  ].filter(t => t.count > 0);

  return (
    <div className="ov">
      <section className="ov-board sheet-surface">
        <div className="ov-top">
          <p className="ov-summary">{p.summary}</p>
          <div className="ov-counts">
            {[
              ["Parts", stats.components, "architecture", "topology"],
              ["Collections", stats.collections, "architecture", "database"],
              ["Endpoints", stats.endpoints, "architecture", "api"],
              ["Flows", bp.workflows.length, "architecture", "workflows"]
            ].map(([label, n, ws, sub]) => (
              <button key={label} onClick={() => go(ws, sub)}>
                <b>{n}</b>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="ov-drawing sheet">
          <SystemDrawing bp={bp} mode="LR" plot traffic onPick={id => select(id, { focus: false })} />
        </div>
      </section>
      <div className="ov-next" aria-label="What to do next">
        <button onClick={() => go("validate")}>
          {errors ? <XCircle className="sev-error" /> : warnings ? <AlertTriangle className="sev-warning" /> : <CheckCircle2 className="sev-ok" />}
          <span>
            <strong>{errors ? `Fix ${plural(errors, "problem")}` : warnings ? `Review ${plural(warnings, "warning")}` : "No problems found"}</strong>
            {passed} of {evaluated} automatic checks pass
          </span>
          <ChevronRight aria-hidden />
        </button>
        <button onClick={() => go("architecture", "workflows")}>
          <Play />
          <span>
            <strong>Watch a flow run</strong>Follow it from start to finish
          </span>
          <ChevronRight aria-hidden />
        </button>
        <button onClick={() => go("impact")}>
          <GitCompare />
          <span>
            <strong>Try a change</strong>See what it affects first
          </span>
          <ChevronRight aria-hidden />
        </button>
        <button onClick={() => go("build", "files")}>
          <Package />
          <span>
            <strong>Start building</strong>Get the code and API spec
          </span>
          <ChevronRight aria-hidden />
        </button>
      </div>
      <div className="ws-page">
      <div className="ov-sections">
        <Tabs value={section} onChange={setSection} tabs={tabs} />
        {section === "requirements" && (
          <ul className="rows">
            {bp.requirements.map(r => (
              <li key={r.id}>
                <button className="row-btn" onClick={() => select(r.id)}>
                  <span className="grow">
                    <strong>{r.title}</strong>
                    <span className="muted">{r.description}</span>
                  </span>
                  <span className="row-side">
                    <Badge tone={r.priority === "must" ? "accent" : undefined}>
                      {r.priority === "must" ? "Must have" : r.priority === "should" ? "Should have" : "Nice to have"}
                    </Badge>
                    <span className={covered.get(r.id) ? "muted" : "sev-warning"}>
                      {covered.get(r.id) ? `Met by ${plural(covered.get(r.id), "item")}` : "Not covered yet"}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {section === "people" && (
          <ul className="rows">
            {bp.actors.map(a => (
              <li key={a.id}>
                <button className="row-btn" onClick={() => select(a.id)}>
                  <span className="grow">
                    <strong>{a.name}</strong>
                    <span className="muted">{a.description}</span>
                  </span>
                  {a.permissions.length > 0 && <span className="muted row-side">{plural(a.permissions.length, "permission")}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {section === "decisions" && (
          <ul className="rows">
            {bp.decisions.map(d => (
              <li key={d.id}>
                <button className="row-btn" onClick={() => select(d.id)}>
                  <span className="grow">
                    <strong>{d.title}</strong>
                    <span className="muted">{d.decision}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {section === "risks" && (
          <ul className="rows">
            {bp.risks.map(r => (
              <li key={r.id} className="row-plain">
                <strong>{r.title}</strong>
                {r.impact && <span className="muted">{r.impact}</span>}
                {r.mitigation && (
                  <span>
                    <b>Plan:</b> {r.mitigation}
                  </span>
                )}
              </li>
            ))}
            {bp.assumptions.map(a => (
              <li key={a.id} className="row-plain">
                <strong>Assumption</strong>
                <span className="muted">{a.text}</span>
              </li>
            ))}
          </ul>
        )}
        {section === "tests" && (
          <ul className="rows">
            {bp.tests.map(t => (
              <li key={t.id} className="row-plain">
                <strong>{t.name}</strong>
                <div className="refs inline">
                  {t.covers.map(id => (
                    <Ref key={id} id={id} />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        {section === "roadmap" && (
          <ol className="roadmap">
            {bp.roadmap.map(m => (
              <li key={m.id}>
                <strong>{m.name}</strong>
                <ul>
                  {m.goals.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </div>

      {(p.problem || Object.keys(p.stack).length > 0) && (
        <div className="ov-brief">
          {p.problem && (
            <div>
              <h2>The problem</h2>
              <p>{p.problem}</p>
            </div>
          )}
          {p.valueProposition && (
            <div>
              <h2>What it offers</h2>
              <p>{p.valueProposition}</p>
            </div>
          )}
          {p.scale && (
            <div>
              <h2>Expected load</h2>
              <p>{p.scale}</p>
            </div>
          )}
          {Object.keys(p.stack).length > 0 && (
            <div>
              <h2>Built with</h2>
              <dl className="stack-list">
                {Object.entries(p.stack).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k.charAt(0).toUpperCase() + k.slice(1)}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
                {p.integrations.length > 0 && (
                  <div>
                    <dt>Connects to</dt>
                    <dd>{p.integrations.join(", ")}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
