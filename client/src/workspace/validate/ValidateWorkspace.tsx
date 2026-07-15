import { useMemo, useState } from "react";
import { ShieldCheck, Play, XCircle, AlertTriangle, Info, CheckCircle2, CircleDashed, Wrench, Check, X, ListChecks, Bug } from "lucide-react";
import { analyzeImpact, type Finding, type ImpactAnalysis } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { VerificationBadge, CompilerBadge } from "../../components/common";
import { Badge, Button, CodeBlock, Dialog, EmptyState, HealthRing, IdChip, Segmented, Tabs } from "../../components/ui";
import { Projects } from "../../lib/api";
import { useToast } from "../../context/AppContext";
import { cx, timeAgo } from "../../lib/format";

export default function ValidateWorkspace() {
  const w = useWorkspace();
  const { report } = w;
  const toast = useToast();
  const [suite, setSuite] = useState<string | null>(null);
  const [tab, setTab] = useState<"findings" | "rules">("findings");
  const [sev, setSev] = useState<"all" | "error" | "warning" | "info">("all");
  const [ranAt, setRanAt] = useState<Date>(() => new Date());
  const [running, setRunning] = useState(false);
  const [repair, setRepair] = useState<Finding | null>(null);

  const run = async () => {
    setRunning(true);
    try {
      if (w.mode === "project" && w.projectId && w.viewingVersion == null) {
        const r = await Projects.compile(w.projectId);
        const same = r.report.health === report.health && r.report.counts.errors === report.counts.errors;
        toast(same ? "success" : "info", `Compiler ${r.report.compilerVersion} on v${r.version}`, same ? `Server and browser agree: ${r.report.counts.passed}/${r.report.counts.evaluated} rules passed.` : "The server result differs from the browser. Reloading.");
        if (!same) await w.onReload();
      } else {
        toast("success", "Compiler run", `${report.counts.passed}/${report.counts.evaluated} rules passed · health ${report.health}%`);
      }
      setRanAt(new Date());
    } catch (e: any) { toast("error", "Compiler run failed", e.message); }
    finally { setRunning(false); }
  };

  const findings = report.findings.filter(f => (!suite || f.suite === suite) && (sev === "all" || f.severity === sev));
  const rules = report.rules.filter(r => !suite || r.suite === suite);
  const statusText = report.status === "verified" ? "All evaluated rules pass." : report.status === "failed" ? "The blueprint has errors that must be fixed." : report.status === "warnings" ? "No errors, but there are warnings to review." : "Nothing could be evaluated.";

  return (
    <div className="ws-page">
      <div className="ws-page-head">
        <div className="row" style={{ gap: 16, alignItems: "center" }}>
          <HealthRing value={report.health} status={report.status} size={64} />
          <div>
            <h2 className="row">Validate <CompilerBadge summary={{ status: report.status, health: report.health, errors: report.counts.errors, warnings: report.counts.warnings }} /></h2>
            <p>{statusText} {report.counts.passed} of {report.counts.evaluated} evaluated rules passed{report.counts.rules > report.counts.evaluated ? `, ${report.counts.rules - report.counts.evaluated} not evaluated` : ""}. Last run {timeAgo(ranAt)}.</p>
          </div>
        </div>
        <Button variant="primary" icon={<Play />} loading={running} onClick={run}>Run compiler</Button>
      </div>

      <div className="suite-grid">
        {report.suites.map(s => (
          <button key={s.id} className={cx("card suite-card", suite === s.id && "active")} onClick={() => setSuite(x => (x === s.id ? null : s.id))} aria-pressed={suite === s.id}>
            <div className="row-between"><strong>{s.name}</strong><VerificationBadge v={s.verification} /></div>
            <span className="faint" style={{ fontSize: 12 }}>{s.description}</span>
            <div className="nums"><span>{s.checks} checks</span><span style={{ color: "var(--success)" }}>{s.passed} passed</span>{s.failed > 0 && <span style={{ color: "var(--error)" }}>{s.failed} failed</span>}{s.warnings > 0 && <span style={{ color: "var(--warning)" }}>{s.warnings} warn</span>}{s.notEvaluated > 0 && <span>{s.notEvaluated} n/e</span>}</div>
          </button>
        ))}
      </div>

      <div className="card">
        <div className="card-header">
          <Tabs value={tab} onChange={setTab} tabs={[{ id: "findings", label: "Findings", icon: <Bug />, count: findings.length }, { id: "rules", label: "Rules", icon: <ListChecks />, count: rules.length }]} />
          <div className="row">
            {suite && <Button size="sm" variant="ghost" icon={<X />} onClick={() => setSuite(null)}>{report.suites.find(s => s.id === suite)?.name}</Button>}
            {tab === "findings" && <Segmented label="Severity" value={sev} onChange={setSev} options={[{ id: "all", label: "All" }, { id: "error", label: "Errors" }, { id: "warning", label: "Warnings" }, { id: "info", label: "Info" }]} />}
          </div>
        </div>
        {tab === "findings" && (findings.length === 0
          ? <EmptyState icon={<ShieldCheck />} title="No findings" body={report.findings.length ? "Nothing matches the current filter." : "Every evaluated rule passed."} />
          : findings.map(f => (
            <div key={f.id} className={`finding-card sev-${f.severity}`}>
              <div className="fc-head">
                {f.severity === "error" ? <XCircle className="sev-error" /> : f.severity === "warning" ? <AlertTriangle className="sev-warning" /> : <Info className="sev-info" />}
                <strong className="grow">{f.title}</strong>
                <span className="mono faint" style={{ fontSize: 11 }}>{f.ruleId}</span>
              </div>
              <div style={{ fontSize: 13 }}>{f.message}</div>
              {f.suggestion && <div className="faint" style={{ fontSize: 12 }}>Suggestion: {f.suggestion}</div>}
              <div className="row">
                {f.artifactId && <IdChip id={f.artifactId} onClick={() => w.select(f.artifactId!, { navigate: true })} />}
                {f.artifactId && <span className="faint truncate" style={{ fontSize: 12 }}>{w.graph.index.get(f.artifactId)?.name}</span>}
                {f.repair && <Button size="sm" icon={<Wrench />} onClick={() => setRepair(f)} style={{ marginLeft: "auto" }}>Preview repair</Button>}
              </div>
            </div>
          )))}
        {tab === "rules" && (
          <div>
            {rules.map(r => (
              <div key={r.id} className="rule-row">
                {r.status === "pass" ? <CheckCircle2 color="var(--success)" /> : r.status === "fail" ? <XCircle color="var(--error)" /> : r.status === "warn" ? <AlertTriangle color="var(--warning)" /> : <CircleDashed color="var(--text-3)" />}
                <span className="mono faint">{r.id}</span>
                <span>{r.title}{r.error && <span className="faint"> · {r.error}</span>}</span>
                <span className="row" style={{ gap: 6 }}>{r.findingCount > 0 && <span className="faint mono" style={{ fontSize: 11 }}>{r.findingCount}</span>}<Badge tone={r.status === "pass" ? "success" : r.status === "fail" ? "error" : r.status === "warn" ? "warning" : undefined}>{r.status === "not_evaluated" ? "not evaluated" : r.status}</Badge></span>
              </div>
            ))}
          </div>
        )}
      </div>
      {repair && <RepairDialog finding={repair} onClose={() => setRepair(null)} />}
    </div>
  );
}

function RepairDialog({ finding, onClose }: { finding: Finding; onClose: () => void }) {
  const w = useWorkspace();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const ops = finding.repair!.ops;
  const analysis = useMemo<ImpactAnalysis | { error: string }>(() => { try { return analyzeImpact(w.blueprint, ops); } catch (e: any) { return { error: e.message }; } }, [w.blueprint, ops]);
  const canApply = w.mode === "project" && w.viewingVersion == null && !("error" in analysis);
  const apply = async () => {
    if (!w.projectId) return;
    setBusy(true);
    try {
      const p = await Projects.proposeOps(w.projectId, "repair", finding.repair!.title, ops);
      const r = await Projects.accept(w.projectId, p.change.id);
      toast("success", `Repair applied as v${r.revision.version}`, finding.repair!.title);
      onClose();
      await w.onReload();
    } catch (e: any) { toast("error", "Repair failed", e.message); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={<span className="row"><Wrench width={16} />Repair preview</span>} width={680}
      footer={<>
        <Button variant="ghost" icon={<X />} onClick={onClose}>{canApply ? "Reject" : "Close"}</Button>
        {canApply && <Button variant="primary" icon={<Check />} loading={busy} onClick={apply}>Apply as v{w.headVersion + 1}</Button>}
      </>}>
      <div className="stack">
        <div><strong>{finding.repair!.title}</strong><div className="faint" style={{ fontSize: 12 }}>Fixes {finding.ruleId}: {finding.message}</div></div>
        {"error" in analysis ? <div className="alert alert-error"><XCircle />This repair cannot be applied to the current blueprint: {analysis.error}</div> : <>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <CompilerBadge summary={analysis.compiler.before} /><span className="faint">→</span><CompilerBadge summary={analysis.compiler.after} />
            <span className="faint" style={{ fontSize: 12 }}>{analysis.description}</span>
          </div>
          {analysis.compiler.resolved.length > 0 && <div style={{ fontSize: 12, color: "var(--success)" }}>Resolves {analysis.compiler.resolved.length} finding(s).</div>}
          {analysis.compiler.introduced.length > 0 && <div style={{ fontSize: 12, color: "var(--error)" }}>Introduces {analysis.compiler.introduced.length} finding(s): {analysis.compiler.introduced.map(f => f.ruleId).join(", ")}</div>}
          <div style={{ fontSize: 12 }} className="muted">Impact: {analysis.impact.direct.length} direct, {analysis.impact.transitive.length} transitive, {analysis.impact.potential.length} potential.</div>
        </>}
        <CodeBlock title="Patch operations" lang="json" code={JSON.stringify(ops, null, 2)} maxHeight={260} />
        {w.mode === "demo" && <div className="alert alert-info"><Info />Demos are read-only, so repairs can be previewed but not applied.</div>}
        {w.mode === "project" && w.viewingVersion != null && <div className="alert alert-warning"><Info />Return to the head version to apply repairs.</div>}
      </div>
    </Dialog>
  );
}
