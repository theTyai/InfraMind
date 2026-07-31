import { useEffect, useMemo, useState } from "react";
import { Workflow as WorkflowIcon, RotateCcw, Play, CheckCircle2, XCircle, AlertTriangle, Undo2 } from "lucide-react";
import { availableEvents, runScenario, analyzeWorkflow, transitionKey, toMermaidState } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Button, CodeBlock, EmptyState } from "../../components/ui";
import { FlowChart, humanise } from "../../components/flow/FlowChart";
import { RequestJourney } from "../../components/flow/RequestJourney";
import { mainRun, useFlowRun } from "../../components/flow/useFlowRun";
import { cx } from "../../lib/format";

export default function WorkflowSimulator() {
  const { blueprint: bp, selection, select } = useWorkspace();
  const selected = bp.workflows.find(w => w.id === selection);
  const [wfId, setWfId] = useState(selected?.id || bp.workflows[0]?.id);
  useEffect(() => {
    if (selected) setWfId(selected.id);
  }, [selected]);
  const wf = bp.workflows.find(w => w.id === wfId) || bp.workflows[0];
  if (!wf) return <EmptyState icon={<WorkflowIcon />} title="No flows yet" body="This blueprint does not describe any step-by-step process." />;
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="ws-subnav">
        <div className="row">
          <select
            className="select"
            style={{ width: "auto" }}
            value={wf.id}
            onChange={e => {
              setWfId(e.target.value);
              select(e.target.value, { focus: false, quiet: true });
            }}
            aria-label="Workflow"
          >
            {bp.workflows.map(w => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <span className="muted hide-sm">
            {wf.states.length} steps, {wf.transitions.length} ways to move between them
          </span>
        </div>
      </div>
      <Simulator key={wf.id} wf={wf} />
    </div>
  );
}

function Simulator({ wf }) {
  const { blueprint: bp, select } = useWorkspace();
  const [results, setResults] = useState(null);
  const [showCode, setShowCode] = useState(false);
  const run = useFlowRun(wf);
  const { sim, move } = run;
  const analysis = useMemo(() => analyzeWorkflow(wf), [wf]);
  const best = useMemo(() => mainRun(wf), [wf]);
  const lastStep = sim.history[sim.history.length - 1];
  const events = availableEvents(wf, sim.current);
  const nameOf = id => wf.states.find(s => s.id === id)?.name || id;
  const runAll = () => setResults(wf.scenarios.map(s => runScenario(wf, s)));

  // The request behind the move being made, or behind the last one.
  const latest = move ? wf.transitions[move.index] : lastStep;
  const behind = latest?.endpoint ? bp.endpoints.find(e => e.id === latest.endpoint) : null;

  return (
    <div className="sim-layout">
      <div className="sim-main">
        <div className="sheet-surface flow-area">
          <FlowChart
            wf={wf}
            current={sim.current}
            visited={run.visited}
            taken={run.taken}
            travel={move}
            onArrive={run.arrive}
            onChoose={run.choose}
            unreachable={analysis.unreachable}
          />
        </div>
        <div className="sheet-surface legend">
          <span>
            <i className="key-now" />
            You are here
          </span>
          <span>
            <i className="key-done" />
            Finished
          </span>
          <span>
            <i className="key-failed" />
            Went wrong
          </span>
          <span>Click a bright label to take that step.</span>
        </div>
        {latest?.event && (
          <section className="behind">
            <h3>Behind “{humanise(latest.event)}”</h3>
            <p className="muted">
              {latest.action && `${latest.action}. `}
              {behind ? "This is the request that makes it happen:" : "No API request is linked to this step."}
            </p>
            {behind && <RequestJourney key={`${behind.id}-${run.script ? "script" : "hand"}`} bp={bp} ep={behind} onPick={id => select(id, { focus: false })} />}
          </section>
        )}
      </div>
      <aside className="sim-side">
        <div className="sim-now">
          <span className="muted">Now at</span>
          <h2 key={sim.current} className="pop">{nameOf(sim.current)}</h2>
          <div className="row wrap">
            {best && (
              <Button size="sm" variant="primary" icon={<Play />} onClick={() => run.play(best)} disabled={run.playing}>
                {run.playing ? "Playing" : "Watch it run"}
              </Button>
            )}
            <Button size="sm" icon={<Undo2 />} onClick={run.undo} disabled={!run.canUndo}>
              Step back
            </Button>
            <Button size="sm" icon={<RotateCcw />} onClick={run.reset} disabled={!run.canUndo && !move}>
              Start over
            </Button>
          </div>
          {lastStep?.rejected && (
            <div className="alert alert-warning">
              <AlertTriangle />
              {lastStep.note}
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <h3>What happens next?</h3>
          {events.length === 0 && (
            <p className="muted">
              {sim.status === "running" ? "Nothing leads on from here, so this flow is stuck." : "This is the end of the flow."}
            </p>
          )}
          {events.map((t, i) => {
            return (
              <div key={`${transitionKey(t)}-${i}`} className="event">
                <button className="event-btn" onClick={() => run.choose(t)} disabled={Boolean(move)}>
                  <strong>{humanise(t.event)}</strong>
                  <span className="muted">
                    Moves to {nameOf(t.to)}
                    {t.guard && `, if ${t.guard}`}
                  </span>
                </button>
                {t.endpoint && <Ref id={t.endpoint} navigate />}
              </div>
            );
          })}
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <h3>So far</h3>
          <div className="timeline">
            {sim.history.map(h => (
              <div key={h.step} className="tl-item">
                <span className={cx("tl-dot", h.rejected ? "bad" : h.step === 0 ? "vio" : "acc")} />
                <div>
                  <strong>{nameOf(h.state)}</strong>
                  {h.event && <div className="muted">{h.rejected ? h.note : humanise(h.event)}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <div className="row-between">
            <h3>Test runs</h3>
            {wf.scenarios.length > 0 && (
              <Button size="sm" icon={<Play />} onClick={runAll}>
                Run all
              </Button>
            )}
          </div>
          {wf.scenarios.length === 0 && (
            <p className="faint" style={{ fontSize: 12 }}>
              No test runs are written for this flow.
            </p>
          )}
          {wf.scenarios.map((s, i) => {
            const r = results?.[i];
            return (
              <div key={s.name} className="impact-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
                <div className="row">
                  {r ? (
                    r.passed ? (
                      <CheckCircle2 width={14} color="var(--success)" />
                    ) : (
                      <XCircle width={14} color="var(--error)" />
                    )
                  ) : (
                    <span className="status-dot" />
                  )}
                  <strong className="grow">{s.name}</strong>
                  <button className="link-btn" onClick={() => run.play(s)} aria-label={`Watch ${s.name}`}>
                    Watch
                  </button>
                </div>
                <div className="muted">
                  {s.events.map(humanise).join(", ")}{s.expect ? `. Should end at ${nameOf(s.expect)}.` : "."}
                </div>
                {r && !r.passed && (
                  <div className="sev-error">
                    Ended at {nameOf(r.finalState)}. {r.rejected[0]?.note}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <h3>Checks on this flow</h3>
          <AnalysisRow
            ok={analysis.unreachable.length === 0}
            text={analysis.unreachable.length ? `Never reached: ${analysis.unreachable.map(nameOf).join(", ")}` : "Every step can be reached"}
          />
          <AnalysisRow
            ok={analysis.deadEnds.length === 0}
            text={analysis.deadEnds.length ? `Stuck at: ${analysis.deadEnds.map(nameOf).join(", ")}` : "It never gets stuck"}
          />
          <AnalysisRow
            ok={analysis.terminalReachable}
            text={analysis.terminalReachable ? "It can finish" : "It can never finish"}
          />
          <AnalysisRow
            ok={analysis.hasFailurePath}
            warn
            text={analysis.hasFailurePath ? "It handles things going wrong" : "It does not say what happens when something fails"}
          />
          <AnalysisRow
            ok={analysis.nondeterministic.length === 0}
            warn
            text={
              analysis.nondeterministic.length
                ? `Unclear next step at: ${analysis.nondeterministic.map(n => nameOf(n.from)).join(", ")}`
                : "The next step is always clear"
            }
          />
        </div>

        <div>
          <button className="link-btn" onClick={() => setShowCode(s => !s)}>
            {showCode ? "Hide" : "Show"} Mermaid state diagram
          </button>
          {showCode && (
            <div style={{ marginTop: 8 }}>
              <CodeBlock title={`${wf.id}.mmd`} lang="mermaid" code={toMermaidState(wf)} maxHeight={260} />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function AnalysisRow({ ok, text, warn }) {
  return (
    <div className="row" style={{ fontSize: 12, alignItems: "flex-start" }}>
      {ok ? (
        <CheckCircle2 width={14} color="var(--success)" style={{ flex: "none", marginTop: 2 }} />
      ) : warn ? (
        <AlertTriangle width={14} color="var(--warning)" style={{ flex: "none", marginTop: 2 }} />
      ) : (
        <XCircle width={14} color="var(--error)" style={{ flex: "none", marginTop: 2 }} />
      )}
      <span>{text}</span>
    </div>
  );
}
