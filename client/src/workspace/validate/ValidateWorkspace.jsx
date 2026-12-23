import { useMemo, useState } from "react";
import { Play, XCircle, AlertTriangle, Info, CheckCircle2, CircleDashed, Wrench, Check, X } from "lucide-react";
import { analyzeImpact, standings } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { CompilerBadge } from "../../components/common";
import { Button, CodeBlock, Dialog, EmptyState, Dial, Meter, Tabs } from "../../components/ui";
import { Projects } from "../../lib/api";
import { useToast } from "../../context/AppContext";
import { SystemDrawing } from "../../components/Bench";
import { cx, healthReading, plainMessage, plural } from "../../lib/format";

/** The compiler's rule groups, in everyday words. */
const GROUP_LABEL = {
  graph: "Everything is connected",
  trace: "Requirements are covered",
  api: "API routes make sense",
  data: "Data links are valid",
  flow: "Flows can finish",
  sec: "Security and reliability",
  design: "Design documents hold up"
};
const SEVERITY = {
  error: { icon: XCircle, label: "Must fix" },
  warning: { icon: AlertTriangle, label: "Review" },
  info: { icon: Info, label: "Good to know" }
};
const RULE_STATUS = {
  pass: { icon: CheckCircle2, label: "Passed", cls: "sev-ok" },
  fail: { icon: XCircle, label: "Failed", cls: "sev-error" },
  warn: { icon: AlertTriangle, label: "Review", cls: "sev-warning" },
  not_evaluated: { icon: CircleDashed, label: "Does not apply", cls: "" }
};

export default function ValidateWorkspace() {
  const w = useWorkspace();
  const { report } = w;
  const toast = useToast();
  const [suite, setSuite] = useState(null);
  const [tab, setTab] = useState("findings");
  const [running, setRunning] = useState(false);
  const [repair, setRepair] = useState(null);

  const run = async () => {
    setRunning(true);
    try {
      if (w.mode === "project" && w.projectId && w.viewingVersion == null) {
        const r = await Projects.compile(w.projectId);
        const same = r.report.health === report.health && r.report.counts.errors === report.counts.errors;
        toast(
          same ? "success" : "info",
          "Checks finished",
          same
            ? `${r.report.counts.passed} of ${r.report.counts.evaluated} checks pass.`
            : "Something changed since you opened this page. Loading the latest result."
        );
        if (!same) await w.onReload();
      } else {
        toast("success", "Checks finished", `${report.counts.passed} of ${report.counts.evaluated} checks pass.`);
      }
    } catch (e) {
      toast("error", "Could not run the checks", e.message);
    } finally {
      setRunning(false);
    }
  };

  const { errors, warnings, passed, evaluated } = report.counts;
  const order = ["error", "warning", "info"];
  const findings = report.findings
    .filter(f => !suite || f.suite === suite)
    .sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
  // The parts behind the findings that need attention.
  const where = useMemo(() => {
    const ids = report.findings
      .filter(f => f.artifactId && f.severity !== "info" && (!suite || f.suite === suite))
      .map(f => w.graph.index.get(f.artifactId))
      .map(n => (n?.collection === "components" ? n.id : n?.artifact.component))
      .filter(Boolean);
    return [...new Set(ids)];
  }, [report, suite, w.graph]);
  const rules = report.rules.filter(r => !suite || r.suite === suite);
  const counts = useMemo(() => standings(w.blueprint, report), [w.blueprint, report]);
  const verdict = errors
    ? `${plural(errors, "problem")} to fix before you build`
    : warnings
      ? `Nothing is broken. ${plural(warnings, "thing")} to review.`
      : "No problems found";

  return (
    <div className="ws-page">
      <section className="checks-head">
        <Dial value={healthReading(report.counts)} width={250} label={`${passed} of ${evaluated} checks pass`} />
        <div className="checks-verdict">
          <h2>{verdict}</h2>
          <p>
            {passed} of {evaluated} checks pass{passed < evaluated && !errors && !warnings ? ", and the rest are only suggestions" : ""}. They follow fixed rules, so the same blueprint always gets the same result.
          </p>
          <Button variant="primary" icon={<Play />} loading={running} onClick={run}>
            Run checks
          </Button>
        </div>
        <dl className="standings">
          <div>
            <dt>{counts.checked === 1 ? "item" : "items"} checked</dt>
            <dd>{counts.checked}</dd>
          </div>
          <div>
            <dt>to review</dt>
            <dd>{counts.review}</dd>
          </div>
          <div>
            <dt>advice only, which no rule can check</dt>
            <dd>{counts.advice}</dd>
          </div>
        </dl>
      </section>

      <div className="checks">
        <div className="suite-list" role="group" aria-label="Show checks about">
          <button className="suite-row" aria-pressed={!suite} onClick={() => setSuite(null)}>
            <strong>All checks</strong>
            <Lamps total={evaluated} passed={passed} failed={errors} />
            <span>
              {passed} of {evaluated} pass
            </span>
          </button>
          {report.suites.map(s => (
            <button key={s.id} className="suite-row" aria-pressed={suite === s.id} onClick={() => setSuite(s.id)}>
              <strong>{GROUP_LABEL[s.id] || s.name}</strong>
              <Lamps total={s.checks - s.notEvaluated} passed={s.passed} failed={s.failed} />
              <span>
                {s.passed} of {s.checks - s.notEvaluated} pass
              </span>
            </button>
          ))}
        </div>

        <div className="checks-body">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "findings", label: "Found", count: findings.length },
              { id: "rules", label: "Every check", count: rules.length },
              { id: "coverage", label: "Coverage" }
            ]}
          />
          {tab === "findings" &&
            (findings.length === 0 ? (
              <EmptyState icon={<CheckCircle2 />} title="Nothing to review here" body="Every check in this group passes." />
            ) : (
              <>
              {where.length > 0 && (
                <figure className="where bench-surface">
                  <SystemDrawing bp={w.blueprint} marked={where} onPick={id => w.select(id, { focus: false })} />
                  <figcaption>{where.length === 1 ? "This part is involved" : `These ${where.length} parts are involved`}</figcaption>
                </figure>
              )}
              <ul className="findings in-turn" key={suite}>
                {findings.map(f => {
                  const S = SEVERITY[f.severity];
                  return (
                    <li key={f.id} className={`finding sev-${f.severity}`}>
                      <S.icon aria-label={S.label} />
                      <div className="grow">
                        <strong>{plainMessage(f.message)}</strong>
                        {f.suggestion && <p>{f.suggestion}</p>}
                        <div className="row wrap">
                          {f.artifactId && w.graph.index.has(f.artifactId) && <Ref id={f.artifactId} />}
                          {f.repair && (
                            <Button size="sm" icon={<Wrench />} onClick={() => setRepair(f)}>
                              See the fix
                            </Button>
                          )}
                        </div>
                      </div>
                      <span className="muted" title={`Rule ${f.ruleId}`}>
                        {S.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
              </>
            ))}
          {tab === "coverage" && <Coverage coverage={report.coverage} />}
          {tab === "rules" && (
            <ul className="rule-list">
              {rules.map(r => {
                const S = RULE_STATUS[r.status];
                return (
                  <li key={r.id} title={r.id}>
                    <S.icon className={S.cls} aria-hidden />
                    <span className="grow">
                      {r.title}
                      {r.error && <span className="muted"> {r.error}</span>}
                    </span>
                    <span className="muted">{S.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      {repair && <RepairDialog finding={repair} onClose={() => setRepair(null)} />}
    </div>
  );
}

/** One lamp for each check: lit green when it passes, red when it fails, amber otherwise. */
function Lamps({ total, passed, failed }) {
  return (
    <span className="lamps" aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={cx("lamp", i < passed ? "ok" : i < passed + failed ? "bad" : "warn")} />
      ))}
    </span>
  );
}

/** How much of the blueprint has a link, a contract or a test behind it. */
function Coverage({ coverage }) {
  return (
    <div className="coverage">
      <p>
        <strong>{coverage.percent}%</strong> of the blueprint is backed by a link, a contract or a test. The checks can say more about
        those parts than about the rest.
      </p>
      <ul>
        {coverage.areas.map(a => (
          <li key={a.id}>
            <span>{a.label}</span>
            <Meter label={a.label} value={Math.round((a.covered / a.total) * 100)} />
            <span className="muted">
              {a.covered} of {a.total}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RepairDialog({ finding, onClose }) {
  const w = useWorkspace();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const ops = finding.repair.ops;
  const analysis = useMemo(() => {
    try {
      return analyzeImpact(w.blueprint, ops);
    } catch (e) {
      return { error: e.message };
    }
  }, [w.blueprint, ops]);
  const canApply = w.mode === "project" && w.viewingVersion == null && !("error" in analysis);
  const apply = async () => {
    if (!w.projectId) return;
    setBusy(true);
    try {
      const p = await Projects.proposeOps(w.projectId, "repair", finding.repair.title, ops);
      const r = await Projects.accept(w.projectId, p.change.id);
      toast("success", `Fixed, saved as version ${r.revision.version}`, finding.repair.title);
      onClose();
      await w.onReload();
    } catch (e) {
      toast("error", "Could not apply the fix", e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Suggested fix"
      width={680}
      footer={
        <>
          <Button variant="ghost" icon={<X />} onClick={onClose}>
            {canApply ? "Not now" : "Close"}
          </Button>
          {canApply && (
            <Button variant="primary" icon={<Check />} loading={busy} onClick={apply}>
              Apply and save version {w.headVersion + 1}
            </Button>
          )}
        </>
      }
    >
      <div className="stack">
        <div>
          <strong>{finding.repair.title}</strong>
          <div className="muted">{plainMessage(finding.message)}</div>
        </div>
        {"error" in analysis ? (
          <div className="alert alert-error">
            <XCircle />
            This fix no longer applies: {analysis.error}
          </div>
        ) : (
          <>
            <div className="row wrap">
              Checks now <CompilerBadge summary={analysis.compiler.before} /> and after <CompilerBadge summary={analysis.compiler.after} />
            </div>
            {analysis.compiler.introduced.length > 0 && (
              <div className="alert alert-warning">
                <AlertTriangle />
                This also causes {plural(analysis.compiler.introduced.length, "new problem")}.
              </div>
            )}
            <p>
              {analysis.impact.direct.length + analysis.impact.transitive.length
                ? `${plural(analysis.impact.direct.length + analysis.impact.transitive.length, "other item")} may need a second look.`
                : "Nothing else is affected."}
            </p>
          </>
        )}
        <CodeBlock title="Exact edit" lang="json" code={JSON.stringify(ops, null, 2)} maxHeight={260} />
        {w.mode === "demo" && (
          <div className="alert alert-info">
            <Info />
            You can look at fixes here, but examples can't be changed.
          </div>
        )}
        {w.mode === "project" && w.viewingVersion != null && (
          <div className="alert alert-warning">
            <Info />
            Go to the current version to apply fixes.
          </div>
        )}
      </div>
    </Dialog>
  );
}
