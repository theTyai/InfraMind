import { useEffect, useMemo, useState } from "react";
import { Workflow as WorkflowIcon, RotateCcw, Play, CheckCircle2, XCircle, AlertTriangle, Undo2 } from "lucide-react";
import { availableEvents, runScenario, analyzeWorkflow, transitionKey, toMermaidState } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Button, EmptyState, IconButton } from "../../components/ui";
import { FlowChart, humanise } from "../../components/flow/FlowChart";
import { RequestJourney } from "../../components/flow/RequestJourney";
import { mainRun, useFlowRun } from "../../components/flow/useFlowRun";
import { cx } from "../../lib/format";
import { useReducedMotion } from "../../lib/motion";
import { usePaper } from "../documents/paper";
import { InCode } from "../documents/InCode";
import { Implementer } from "./Implementer";

export default function WorkflowSimulator() {
  const { blueprint: bp, selection, select } = useWorkspace();
  const selected = bp.workflows.find(w => w.id === selection);
  const [wfId, setWfId] = useState(selected?.id || bp.workflows[0]?.id);
  useEffect(() => {
    if (selected) setWfId(selected.id);
  }, [selected]);
  const wf = bp.workflows.find(w => w.id === wfId) || bp.workflows[0];
  if (!wf) return <EmptyState icon={<WorkflowIcon />} title="No flows yet" body="This blueprint does not describe any step-by-step process." />;
  const choose = id => {
    setWfId(id);
    select(id, { focus: false, quiet: true });
  };
  return (
    <div className="flows-page">
      <header className="flows-head">
        {bp.workflows.length > 1 ? (
          <select className="select title-select" value={wf.id} onChange={e => choose(e.target.value)} aria-label="Workflow">
            {bp.workflows.map(w => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        ) : (
          <h2>{wf.name}</h2>
        )}
        <p>{wf.description}</p>
      </header>
      <Simulator key={wf.id} wf={wf} />
    </div>
  );
}

function Simulator({ wf }) {
  const { blueprint: bp, select } = useWorkspace();
  const [results, setResults] = useState(null);
  const run = useFlowRun(wf);
  const { sim, move } = run;
  usePaper(
    [
      { name: `${wf.id.toLowerCase()}.workflow.json`, label: "Definition (JSON)", text: () => JSON.stringify(wf, null, 2) },
      { name: `${wf.id.toLowerCase()}.mmd`, label: "Diagram (Mermaid)", text: () => toMermaidState(wf) }
    ],
    [wf]
  );
  const analysis = useMemo(() => analyzeWorkflow(wf), [wf]);
  const best = useMemo(() => mainRun(wf), [wf]);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (best && !reduced) run.play(best);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- plays once by itself when a flow is opened
  const lastStep = sim.history[sim.history.length - 1];
  const events = availableEvents(wf, sim.current);
  const nameOf = id => wf.states.find(s => s.id === id)?.name || id;
  const runAll = () => setResults(wf.scenarios.map(s => runScenario(wf, s)));
  const now = wf.states.find(s => s.id === sim.current);
  const ended = events.length === 0;
  const runs = wf.scenarios.length ? wf.scenarios : best ? [best] : [];

  // The request behind the move being made, or behind the last one.
  const latest = move ? wf.transitions[move.index] : lastStep;
  const behind = latest?.endpoint ? bp.endpoints.find(e => e.id === latest.endpoint) : null;

  return (
    <>
      <section className="runs" aria-label="Runs to watch">
        {runs.map((s, i) => {
          const r = results?.[i];
          return (
            <button key={s.name} className="run" aria-pressed={run.script?.name === s.name} onClick={() => run.play(s)} title={s.events.map(humanise).join(", ")}>
              {r ? r.passed ? <CheckCircle2 className="sev-ok" aria-label="Passed" /> : <XCircle className="sev-error" aria-label="Failed" /> : <Play aria-hidden />}
              <span>
                <strong>{s.name}</strong>
                {r && !r.passed ? (
                  <span className="sev-error">
                    Ended at {nameOf(r.finalState)}. {r.rejected[0]?.note}
                  </span>
                ) : (
                  <span>{s.expect ? `Should end at ${nameOf(s.expect)}` : `${s.events.length} steps`}</span>
                )}
              </span>
            </button>
          );
        })}
        {wf.scenarios.length > 1 && (
          <Button variant="ghost" onClick={runAll}>
            Test them all
          </Button>
        )}
      </section>

      <section className="flow-stage">
        <div className="flow-area bench-surface">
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
        <div className={cx("dock", now?.failure ? "failed" : now?.terminal && "finished")}>
          <div className="dock-now">
            <h2 key={sim.current} aria-live="polite">
              {nameOf(sim.current)}
            </h2>
            <p>
              {lastStep?.rejected
                ? lastStep.note
                : move
                  ? `${humanise(wf.transitions[move.index].event)}…`
                  : !ended
                    ? "Choose what happens next, here or on the chart."
                    : sim.status === "running"
                      ? "Nothing leads on from here, so this flow is stuck."
                      : now?.failure
                        ? "The flow ends here, and it went wrong."
                        : "The flow is finished."}
            </p>
          </div>
          <div className="dock-next">
            {events.map((t, i) => (
              <button key={`${transitionKey(t)}-${i}`} className="btn" onClick={() => run.choose(t)} disabled={Boolean(move)} title={t.guard ? `Only if ${t.guard}` : undefined}>
                {humanise(t.event)}
                {events.some((o, n) => n !== i && o.event === t.event) && <span className="muted">to {nameOf(t.to)}</span>}
              </button>
            ))}
          </div>
          <ol className="dock-track" aria-label="So far">
            {sim.history.map(h => {
              const s = wf.states.find(x => x.id === h.state);
              return (
                <li key={h.step} className={cx(h.rejected ? "bad" : s?.failure ? "bad" : s?.terminal && "ok")} title={h.event ? humanise(h.event) : undefined}>
                  <i aria-hidden />
                  {nameOf(h.state)}
                </li>
              );
            })}
          </ol>
          <div className="dock-tools">
            {best && (
              <Button variant="primary" icon={<Play />} onClick={() => run.play(run.script || best)} disabled={run.playing}>
                {run.playing ? "Playing" : "Watch it run"}
              </Button>
            )}
            <IconButton label="Step back" onClick={run.undo} disabled={!run.canUndo}>
              <Undo2 />
            </IconButton>
            <IconButton label="Start over" onClick={run.reset} disabled={!run.canUndo && !move}>
              <RotateCcw />
            </IconButton>
          </div>
        </div>
      </section>

      <div className="flow-notes">
        <section>
          <h3>{latest?.event ? `Behind “${humanise(latest.event)}”` : "Behind each step"}</h3>
          <p className="muted">
            {latest?.action && `${latest.action}. `}
            {behind ? "This request makes it happen." : latest?.event ? "No API request is linked to this step." : "Take a step to see the request that makes it happen."}
          </p>
          {latest?.guard && (
            <p className="flow-if">
              Only if <b>{latest.guard}</b>.
            </p>
          )}
          {behind && <Implementer ep={behind} />}
          {behind && <RequestJourney key={`${behind.id}-${run.script ? "script" : "hand"}`} bp={bp} ep={behind} onPick={id => select(id, { focus: false })} />}
        </section>
        <section>
          <h3>Is this flow sound?</h3>
          <ul className="sound">
            <Sound ok={!analysis.unreachable.length} yes="Every step can be reached" no={`Never reached: ${analysis.unreachable.map(nameOf).join(", ")}`} />
            <Sound ok={!analysis.deadEnds.length} yes="It never gets stuck" no={`Stuck at: ${analysis.deadEnds.map(nameOf).join(", ")}`} />
            <Sound ok={analysis.terminalReachable} yes="It can finish" no="It can never finish" />
            <Sound ok={analysis.hasFailurePath} warn yes="It handles things going wrong" no="It does not say what happens when something fails" />
            <Sound
              ok={!analysis.nondeterministic.length}
              warn
              yes="The next step is always clear"
              no={`Unclear next step at: ${analysis.nondeterministic.map(n => nameOf(n.from)).join(", ")}`}
            />
          </ul>
        </section>
        <section>
          <h3>When it does not go as planned</h3>
          <OtherWays wf={wf} nameOf={nameOf} />
        </section>
        <InCode id={wf.id} />
      </div>
    </>
  );
}

/** The steps that have a condition, happen by themselves, go back to try again or end badly. */
function OtherWays({ wf, nameOf }) {
  const failure = new Set(wf.states.filter(s => s.failure).map(s => s.id));
  // A step goes back when the state it leads to can lead to where it came from.
  const reach = (from, seen = new Set()) => {
    for (const t of wf.transitions) if (t.from === from && !seen.has(t.to)) (seen.add(t.to), reach(t.to, seen));
    return seen;
  };
  const kinds = wf.transitions
    .map(t => ({
      t,
      kind: failure.has(t.to) ? "Fails" : t.from === t.to || reach(t.to).has(t.from) ? "Tries again" : /timeout|expire|timer/i.test(t.event) ? "By itself" : t.guard ? "On a condition" : null
    }))
    .filter(x => x.kind);
  if (!kinds.length) return <p className="muted">Every step simply follows the one before.</p>;
  return (
    <ul className="other-ways">
      {kinds.map(({ t, kind }, i) => (
        <li key={i} className={kind === "Fails" ? "bad" : undefined}>
          <span>{kind}</span>
          <p>
            <b>{humanise(t.event)}</b> leads from {nameOf(t.from)} to {nameOf(t.to)}
            {t.guard && `, only if ${t.guard}`}. {t.action && `${t.action}.`}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Sound({ ok, yes, no, warn }) {
  const Icon = ok ? CheckCircle2 : warn ? AlertTriangle : XCircle;
  return (
    <li>
      <Icon className={ok ? "sev-ok" : warn ? "sev-warning" : "sev-error"} aria-hidden />
      {ok ? yes : no}
    </li>
  );
}
