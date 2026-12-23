import { AlertTriangle, CheckCircle2, GitCommitHorizontal, Sparkles, XCircle } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { MotionButton } from "../../components/common";

/** One line of facts that stays true whatever document is open. */
export function StatusBar() {
  const w = useWorkspace();
  const { counts, coverage, compilerVersion } = w.report;
  const old = w.modules.filter(m => m.outdated.length).length;
  const byAi = w.modules.filter(m => m.written && m.source === "recommended").length;
  const picked = w.selection && w.graph.index.get(w.selection);
  return (
    <footer className="status-bar">
      <span title={w.mode === "demo" ? "Demo projects are read-only" : "The version you are looking at"}>
        <GitCommitHorizontal aria-hidden />
        {w.mode === "demo" ? "demo" : `v${w.viewingVersion ?? w.headVersion}`}
      </span>
      <button onClick={() => w.toggleBottom("problems")} title="Show problems" className={counts.errors ? "bad" : counts.warnings ? "warn" : "ok"}>
        {counts.errors ? <XCircle aria-hidden /> : counts.warnings ? <AlertTriangle aria-hidden /> : <CheckCircle2 aria-hidden />}
        {counts.errors || counts.warnings ? `${counts.errors} errors, ${counts.warnings} warnings` : "No problems"}
      </button>
      <button onClick={() => w.toggleBottom("output")} title="Show compiler output" className="hide-sm">
        compiler {compilerVersion}
      </button>
      <button onClick={() => w.go("validate")} className="hide-sm" title="How much of the blueprint the rules can vouch for">
        {coverage.percent}% covered
      </button>
      {old > 0 && (
        <button className="warn" onClick={() => w.go("lld", "modules")} title="Written detail that is older than the design it describes">
          {old} out of date
        </button>
      )}
      {byAi > 0 && (
        <button className="ai hide-sm" onClick={() => w.go("lld", "modules")} title="Modules with detail written by the AI. It is advice, not a fact.">
          <Sparkles aria-hidden />
          {byAi} written by AI
        </button>
      )}
      <span className="grow" />
      {picked && (
        <span className="hide-sm" title="Selected item">
          {picked.id}
        </span>
      )}
      <MotionButton />
    </footer>
  );
}
