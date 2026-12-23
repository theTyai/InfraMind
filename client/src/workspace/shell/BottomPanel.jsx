import { useMemo } from "react";
import { AlertTriangle, Info, X, XCircle } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { IconButton, Tabs } from "../../components/ui";
import { cx, plainMessage } from "../../lib/format";

const ICON = { error: XCircle, warning: AlertTriangle, info: Info };

/** Problems and compiler output, under the document like in an editor. */
export function BottomPanel() {
  const { panels, setPanels, report } = useWorkspace();
  const { counts } = report;
  return (
    <section className="bottom-panel" aria-label="Problems and output">
      <header>
        <Tabs
          label="Panel"
          value={panels.bottom}
          onChange={bottom => setPanels({ bottom })}
          tabs={[
            { id: "problems", label: "Problems", count: report.findings.length },
            { id: "output", label: "Compiler output" }
          ]}
        />
        <span className="muted hide-sm">
          {counts.errors} errors, {counts.warnings} warnings, {counts.infos} notes
        </span>
        <IconButton label="Close panel" shortcut="Ctrl J" size="sm" onClick={() => setPanels({ bottom: null })}>
          <X />
        </IconButton>
      </header>
      {panels.bottom === "output" ? <Output /> : <Problems />}
    </section>
  );
}

function Problems() {
  const { report, go, select } = useWorkspace();
  const rank = { error: 0, warning: 1, info: 2 };
  const list = useMemo(() => [...report.findings].sort((a, b) => rank[a.severity] - rank[b.severity]), [report]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length) return <p className="panel-empty">No problems. Every rule that had something to check passed.</p>;
  return (
    <ul className="problems">
      {list.map(f => {
        const I = ICON[f.severity];
        return (
          <li key={f.id}>
            <I className={`sev-${f.severity}`} aria-label={f.severity} />
            <button onClick={() => (f.artifactId ? select(f.artifactId, { navigate: true }) : go("validate"))}>{plainMessage(f.message)}</button>
            {f.artifactId && <Ref id={f.artifactId} />}
            <code>{f.ruleId}</code>
            {f.repair && (
              <button className="link-btn" onClick={() => go("validate")}>
                Fix ready
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What the compiler did, rule by rule. The same input always prints the same lines. */
function Output() {
  const { report, blueprint, viewingVersion, headVersion } = useWorkspace();
  const word = { pass: "pass", fail: "FAIL", warn: "warn", not_evaluated: "skip" };
  return (
    <pre className="output" tabIndex={0} aria-label="Compiler output">
      <span className="dim">
        $ systemwright compile {blueprint.project.name.toLowerCase().replace(/\W+/g, "-")}
        {headVersion ? ` --version ${viewingVersion ?? headVersion}` : ""}
      </span>
      {report.suites.map(s => (
        <span key={s.id}>
          <b>{s.name}</b>
          {report.rules
            .filter(r => r.suite === s.id)
            .map(r => (
              <span key={r.id} className={cx("line", r.status)}>
                {"  "}
                <i>{word[r.status]}</i> {r.id.padEnd(10)} {r.title}
                {r.findingCount ? `  (${r.findingCount})` : ""}
              </span>
            ))}
        </span>
      ))}
      <span className={cx("line", report.counts.errors ? "fail" : report.counts.warnings ? "warn" : "pass")}>
        {report.counts.passed} of {report.counts.evaluated} rules passed. {report.counts.errors} errors, {report.counts.warnings} warnings. Compiler {report.compilerVersion}.
      </span>
    </pre>
  );
}
