import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, GitCompare, Package, Play, XCircle } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { SystemDrawing } from "../../components/Bench";
import { Count } from "../../components/Count";
import { Reveal } from "../../components/Motion";
import { Badge, Button, Dial, Tabs } from "../../components/ui";
import { Projects } from "../../lib/api";
import { cx, healthReading, plural, timeAgo } from "../../lib/format";
import { nextSteps } from "./nextSteps";
import { DesignDocuments } from "./DesignDocuments";
import { usePaper } from "../documents/paper";

/** The compiler's rule groups in a word or two. */
const SUITE = { graph: "Connections", trace: "Requirements", api: "API", data: "Data", flow: "Flows", sec: "Security", design: "Design documents" };
const PRIORITY = { must: "Must have", should: "Should have", could: "Nice to have" };
const STEP_ICON = { flow: Play, change: GitCompare, files: Package };

export default function OverviewWorkspace() {
  const { blueprint: bp, stats, report, go, select } = useWorkspace();
  const p = bp.project;
  const steps = useMemo(() => nextSteps(bp, report), [bp, report]);
  usePaper([{ name: "blueprint.json", label: "Whole blueprint (JSON)", text: () => JSON.stringify(bp, null, 2) }], [bp]);
  const sizes = [
    ["part", stats.components, "architecture", "topology"],
    ["collection", stats.collections, "architecture", "database"],
    ["API request", stats.endpoints, "architecture", "api"],
    ["flow", bp.workflows.length, "architecture", "workflows"]
  ];
  return (
    <div className="ov">
      <section className="ov-top">
        <div className="ov-board bench-surface">
          <p className="ov-summary">{p.summary}</p>
          <div className="ov-drawing">
            <SystemDrawing bp={bp} mode="LR" plot traffic onPick={id => select(id, { focus: false })} />
          </div>
          <div className="ov-sizes">
            {sizes.map(([word, n, ws, sub]) => (
              <button key={word} onClick={() => go(ws, sub)}>
                <Count value={n} /> {plural(n, word).replace(/^\d+ /, "")}
              </button>
            ))}
          </div>
        </div>
        <Health report={report} onOpen={() => go("validate")} />
      </section>

      <DesignDocuments />

      <section className="ov-next" aria-label="What to do next">
        <h2>Do next</h2>
        <ol className="in-turn">
          {steps.map(s => {
            const Icon = s.tone === "error" ? XCircle : s.tone ? AlertTriangle : STEP_ICON[s.id];
            return (
              <li key={s.id}>
                <button className={s.tone} onClick={() => (s.select ? select(s.select) : go(...s.go))}>
                  <Icon aria-hidden />
                  <strong>{s.title}</strong>
                  <span>{s.body}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="ov-lower">
        <Lists />
        <aside className="ov-side">
          <Recent />
          <About />
        </aside>
      </div>

      {bp.roadmap.length > 0 && (
        <Reveal as="section" className="ov-road">
          <h2>The way there</h2>
          <ol>
            {bp.roadmap.map((m, i) => (
              <li key={m.id} style={{ "--i": i }}>
                <h3>{m.name}</h3>
                <ul>
                  {m.goals.map((g, n) => (
                    <li key={n}>{g}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </Reveal>
      )}
    </div>
  );
}

/** The dial, the verdict, and one lamp for each group of checks. */
function Health({ report, onOpen }) {
  const { errors, warnings, passed, evaluated } = report.counts;
  return (
    <div className="ov-health">
      <Dial value={healthReading(report.counts)} width="100%" />
      <h2>{errors ? `${plural(errors, "problem")} to fix` : warnings ? "Sound, with a few loose ends" : "Everything holds together"}</h2>
      <p>
        {passed} of {evaluated} checks pass{warnings > 0 && `, ${warnings} to review`}.
      </p>
      <ul>
        {report.suites.map((s, i) => (
          <li key={s.id} style={{ "--i": i }}>
            <i className={cx("lamp", s.failed ? "bad" : s.warnings ? "warn" : "ok")} aria-hidden />
            {SUITE[s.id] || s.name}
            <span>
              {s.passed}/{s.checks - s.notEvaluated}
            </span>
          </li>
        ))}
      </ul>
      <Button onClick={onOpen}>See the checks</Button>
    </div>
  );
}

function Lists() {
  const { blueprint: bp, select } = useWorkspace();
  const [section, setSection] = useState("requirements");
  const met = useMemo(() => {
    const m = new Map();
    for (const a of [...bp.components, ...bp.endpoints, ...bp.workflows]) for (const r of a.requirements) m.set(r, (m.get(r) || 0) + 1);
    return m;
  }, [bp]);
  const tested = useMemo(() => new Set(bp.tests.flatMap(t => t.covers)), [bp]);
  const metCount = bp.requirements.filter(r => met.get(r.id)).length;
  const tabs = [
    { id: "requirements", label: "Requirements", count: bp.requirements.length },
    { id: "decisions", label: "Decisions", count: bp.decisions.length },
    { id: "risks", label: "Risks", count: bp.risks.length + bp.assumptions.length },
    { id: "people", label: "People", count: bp.actors.length },
    { id: "tests", label: "Tests", count: bp.tests.length }
  ].filter(t => t.count > 0);
  return (
    <section className="ov-lists" aria-label="What is in the blueprint">
      <Tabs value={section} onChange={setSection} tabs={tabs} />
      <div key={section} className="arrive">
        {section === "requirements" && (
          <>
            <div className="ov-cover">
              <p>
                <b>{metCount}</b> of {plural(bp.requirements.length, "requirement")} have something in the design that meets them.
              </p>
              <span aria-hidden>
                {bp.requirements.map(r => (
                  <i key={r.id} className={cx(met.get(r.id) && "met", tested.has(r.id) && "tested")} />
                ))}
              </span>
            </div>
            <ul className="rows">
              {bp.requirements.map(r => (
                <li key={r.id}>
                  <button className="row-btn" onClick={() => select(r.id)}>
                    <span className="grow">
                      <strong>{r.title}</strong>
                      <span className="muted">{r.description}</span>
                    </span>
                    <span className="row-side">
                      <Badge tone={r.priority === "must" ? "accent" : undefined}>{PRIORITY[r.priority] || r.priority}</Badge>
                      <span className={met.get(r.id) ? "muted" : "sev-warning"}>
                        {met.get(r.id) ? `Met by ${plural(met.get(r.id), "item")}${tested.has(r.id) ? ", tested" : ""}` : "Not covered yet"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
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
                    <span>{d.decision}</span>
                    {d.alternatives.length > 0 && <span className="muted">Instead of {d.alternatives.join(", ")}</span>}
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
                <strong>Assumed</strong>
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
      </div>
    </section>
  );
}

/** The last few saved versions. */
function Recent() {
  const { mode, projectId, headVersion, viewVersion, viewingVersion, go } = useWorkspace();
  const [revs, setRevs] = useState(null);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    Projects.revisions(projectId)
      .then(r => live && setRevs(r.revisions))
      .catch(() => live && setRevs([]));
    return () => {
      live = false;
    };
  }, [projectId, headVersion]);
  return (
    <section className="ov-recent">
      <h2>Recent changes</h2>
      {mode === "demo" ? (
        <p className="muted">This example has one version. In your own project every saved change shows up here.</p>
      ) : !revs ? (
        <p className="muted">Loading…</p>
      ) : !revs.length ? (
        <p className="muted">The versions could not be loaded.</p>
      ) : (
        <>
          <ol className="wire">
            {revs.slice(0, 4).map(r => (
              <li key={r.id} className={cx((viewingVersion ?? headVersion) === r.version && "now")}>
                <button onClick={() => viewVersion(r.version === headVersion ? null : r.version)}>
                  <strong>{r.summary || `Version ${r.version}`}</strong>
                  <span className="muted">
                    Version {r.version}, {timeAgo(r.createdAt)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <button className="link-btn" onClick={() => go("build", "versions")}>
            See all versions
          </button>
        </>
      )}
    </section>
  );
}

function About() {
  const p = useWorkspace().blueprint.project;
  const stack = Object.entries(p.stack);
  const facts = [
    ["The problem", p.problem],
    ["What it offers", p.valueProposition],
    ["Expected load", p.scale]
  ].filter(([, v]) => v);
  return (
    <>
      {facts.map(([k, v]) => (
        <section key={k}>
          <h2>{k}</h2>
          <p>{v}</p>
        </section>
      ))}
      {(stack.length > 0 || p.integrations.length > 0) && (
        <section>
          <h2>Built with</h2>
          <dl className="stack-list">
            {stack.map(([k, v]) => (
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
        </section>
      )}
    </>
  );
}
