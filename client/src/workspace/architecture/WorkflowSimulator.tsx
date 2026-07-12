import { memo, useEffect, useMemo, useState } from "react";
import { ReactFlow, Background, BackgroundVariant, Controls, Handle, Position, MarkerType, type Node, type Edge, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Workflow as WorkflowIcon, RotateCcw, Play, CheckCircle2, XCircle, AlertTriangle, Undo2 } from "lucide-react";
import { createSimulation, availableEvents, dispatch, runScenario, analyzeWorkflow, transitionKey, toMermaidState, type Workflow, type Simulation } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Badge, Button, CodeBlock, EmptyState, IdChip } from "../../components/ui";
import { layoutStates } from "../../lib/layout";
import { cx } from "../../lib/format";
import { useTheme } from "../../context/AppContext";

type StateData = { name: string; cls: string };
const StateNode = memo(function StateNode({ data }: NodeProps<Node<StateData>>) {
  return <div className={cx("state-node", data.cls)}><Handle type="target" position={Position.Left} />{data.name}<Handle type="source" position={Position.Right} /></div>;
});
const nodeTypes = { state: StateNode };

export default function WorkflowSimulator() {
  const { blueprint: bp, selection, select } = useWorkspace();
  const selected = bp.workflows.find(w => w.id === selection);
  const [wfId, setWfId] = useState(selected?.id || bp.workflows[0]?.id);
  useEffect(() => { if (selected) setWfId(selected.id); }, [selected]);
  const wf = bp.workflows.find(w => w.id === wfId) || bp.workflows[0];
  if (!wf) return <EmptyState icon={<WorkflowIcon />} title="No workflows" body="This blueprint has no state machines to simulate." />;
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="ws-subnav" style={{ height: 40 }}>
        <div className="row">
          <select className="select" style={{ height: 28, width: "auto" }} value={wf.id} onChange={e => { setWfId(e.target.value); select(e.target.value, { navigate: false, focus: false }); }} aria-label="Workflow">
            {bp.workflows.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <IdChip id={wf.id} />
          <span className="faint" style={{ fontSize: 12 }}>{wf.states.length} states · {wf.transitions.length} transitions</span>
        </div>
      </div>
      <Simulator key={wf.id} wf={wf} />
    </div>
  );
}

function Simulator({ wf }: { wf: Workflow }) {
  const { select } = useWorkspace();
  const { theme } = useTheme();
  const [sim, setSim] = useState<Simulation>(() => createSimulation(wf));
  const [past, setPast] = useState<Simulation[]>([]);
  const [guards, setGuards] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<ReturnType<typeof runScenario>[] | null>(null);
  const [showCode, setShowCode] = useState(false);
  const analysis = useMemo(() => analyzeWorkflow(wf), [wf]);
  const pos = useMemo(() => layoutStates(wf.states, wf.transitions), [wf]);
  const visited = useMemo(() => new Set(sim.history.map(h => h.state)), [sim]);
  const lastStep = sim.history[sim.history.length - 1];
  const events = availableEvents(wf, sim.current);

  const nodes = useMemo<Node[]>(() => wf.states.filter(s => pos[s.id]).map(s => ({
    id: s.id, type: "state", position: pos[s.id], width: 150, height: 44,
    data: { name: s.name, cls: cx(s.id === wf.initial && "initial", s.terminal && "terminal", s.failure && "failure", s.id === sim.current ? "current" : visited.has(s.id) && "visited", analysis.unreachable.includes(s.id) && "dim") }
  })), [wf, pos, sim, visited, analysis]);
  const edges = useMemo<Edge[]>(() => wf.transitions.map((t, i) => {
    const taken = sim.history.some(h => h.from === t.from && h.state === t.to && h.event === t.event && !h.rejected);
    const live = t.from === sim.current;
    const color = taken ? "var(--accent)" : live ? "var(--violet)" : "var(--border-strong)";
    return {
      id: `${i}`, source: t.from, target: t.to, label: t.guard ? `${t.event} [${t.guard}]` : t.event, type: t.from === t.to ? "default" : "smoothstep",
      animated: live, style: { stroke: color, strokeWidth: taken || live ? 2 : 1.3 }, markerEnd: { type: MarkerType.ArrowClosed, color }
    };
  }), [wf, sim]);

  const fire = (event: string) => { setPast(p => [...p, sim]); setSim(dispatch(wf, sim, event, guards)); };
  const reset = () => { setSim(createSimulation(wf)); setPast([]); };
  const undo = () => { const prev = past[past.length - 1]; if (prev) { setSim(prev); setPast(p => p.slice(0, -1)); } };
  const runAll = () => setResults(wf.scenarios.map(s => runScenario(wf, s)));

  return (
    <div className="sim-layout">
      <div className="canvas-wrap">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.2} maxZoom={2} colorMode={theme}
          nodesConnectable={false} elementsSelectable={false} proOptions={{ hideAttribution: true }}>
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--grid-dot)" />
          <Controls position="bottom-right" showInteractive={false} />
        </ReactFlow>
        <div className="legend">
          <div className="legend-row"><span className="status-dot" style={{ background: "var(--accent)" }} />Current state</div>
          <div className="legend-row"><span className="status-dot ok" />Terminal (success)</div>
          <div className="legend-row"><span className="status-dot err" />Failure state</div>
          <div className="legend-row"><span className="legend-line dashed" style={{ borderColor: "var(--violet)" }} />Available transition</div>
        </div>
      </div>
      <aside className="sim-side">
        <div className="stack" style={{ gap: 8 }}>
          <div className="row-between">
            <div className="section-title">Simulation</div>
            <div className="row" style={{ gap: 4 }}>
              <Button size="sm" variant="ghost" icon={<Undo2 />} onClick={undo} disabled={!past.length}>Undo</Button>
              <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={reset}>Reset</Button>
            </div>
          </div>
          <div className="row"><span className="muted">State</span><strong>{wf.states.find(s => s.id === sim.current)?.name || sim.current}</strong>
            <Badge tone={sim.status === "completed" ? "success" : sim.status === "failed" ? "error" : sim.status === "invalid" ? "warning" : "accent"}>{sim.status}</Badge></div>
          {lastStep?.rejected && <div className="alert alert-warning"><AlertTriangle />{lastStep.note}</div>}
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <div className="section-title">Available events</div>
          {events.length === 0 && <p className="faint" style={{ fontSize: 12 }}>{sim.status === "running" ? "No transitions leave this state. It is a dead end." : "The workflow has finished."}</p>}
          <div className="event-btns">
            {events.map((t, i) => {
              const key = transitionKey(t);
              return (
                <div key={`${key}-${i}`} className="event-btn" style={{ cursor: "default" }}>
                  <div className="row-between" style={{ width: "100%" }}>
                    <span className="ev">{t.event}</span>
                    <Button size="sm" variant="primary" icon={<Play />} onClick={() => fire(t.event)}>Fire</Button>
                  </div>
                  <span className="guard">→ {wf.states.find(s => s.id === t.to)?.name || t.to}{t.action ? ` · ${t.action}` : ""}</span>
                  {t.endpoint && <button className="link-btn mono" style={{ fontSize: 11 }} onClick={() => select(t.endpoint!, { navigate: true })}>{t.endpoint}</button>}
                  {t.guard && (
                    <label className="check-row" style={{ fontSize: 11 }}>
                      <input type="checkbox" checked={guards[key] ?? true} onChange={e => setGuards(g => ({ ...g, [key]: e.target.checked }))} />
                      guard <span className="mono">[{t.guard}]</span> holds
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <div className="section-title">History</div>
          <div className="timeline">
            {sim.history.map(h => (
              <div key={h.step} className="tl-item">
                <span className={cx("tl-dot", h.rejected ? "bad" : h.step === 0 ? "vio" : "acc")} />
                <div><div>{h.event ? <><span className="mono">{h.event}</span> → </> : null}<strong>{wf.states.find(s => s.id === h.state)?.name || h.state}</strong></div>
                  <div className="faint" style={{ fontSize: 11 }}>{h.note}</div></div>
              </div>
            ))}
          </div>
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <div className="row-between"><div className="section-title">Scenarios · {wf.scenarios.length}</div>{wf.scenarios.length > 0 && <Button size="sm" icon={<Play />} onClick={runAll}>Run all</Button>}</div>
          {wf.scenarios.length === 0 && <p className="faint" style={{ fontSize: 12 }}>No scenarios defined.</p>}
          {wf.scenarios.map((s, i) => {
            const r = results?.[i];
            return (
              <div key={s.name} className="impact-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
                <div className="row">{r ? (r.passed ? <CheckCircle2 width={14} color="var(--success)" /> : <XCircle width={14} color="var(--error)" />) : <span className="status-dot" />}<strong className="grow">{s.name}</strong></div>
                <div className="mono faint" style={{ fontSize: 11 }}>{s.events.join(" → ")}{s.expect ? ` ⇒ ${s.expect}` : ""}</div>
                {r && !r.passed && <div style={{ fontSize: 11, color: "var(--error)" }}>Ended in {r.finalState}{r.rejected.length ? ` · ${r.rejected[0].note}` : ""}</div>}
              </div>
            );
          })}
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <div className="section-title">Static analysis</div>
          <AnalysisRow ok={analysis.unreachable.length === 0} text={analysis.unreachable.length ? `Unreachable: ${analysis.unreachable.join(", ")}` : "Every state is reachable"} />
          <AnalysisRow ok={analysis.deadEnds.length === 0} text={analysis.deadEnds.length ? `Dead ends: ${analysis.deadEnds.join(", ")}` : "No dead-end states"} />
          <AnalysisRow ok={analysis.terminalReachable} text={analysis.terminalReachable ? "A terminal state is reachable" : "No terminal state is reachable"} />
          <AnalysisRow ok={analysis.hasFailurePath} warn text={analysis.hasFailurePath ? "Has a failure path" : "No failure path modelled"} />
          <AnalysisRow ok={analysis.nondeterministic.length === 0} warn text={analysis.nondeterministic.length ? `Ambiguous: ${analysis.nondeterministic.map(n => `${n.from}·${n.event}`).join(", ")}` : "Deterministic transitions"} />
        </div>

        <div>
          <button className="link-btn" onClick={() => setShowCode(s => !s)}>{showCode ? "Hide" : "Show"} Mermaid state diagram</button>
          {showCode && <div style={{ marginTop: 8 }}><CodeBlock title={`${wf.id}.mmd`} lang="mermaid" code={toMermaidState(wf)} maxHeight={260} /></div>}
        </div>
      </aside>
    </div>
  );
}

function AnalysisRow({ ok, text, warn }: { ok: boolean; text: string; warn?: boolean }) {
  return <div className="row" style={{ fontSize: 12, alignItems: "flex-start" }}>{ok ? <CheckCircle2 width={14} color="var(--success)" style={{ flex: "none", marginTop: 2 }} /> : warn ? <AlertTriangle width={14} color="var(--warning)" style={{ flex: "none", marginTop: 2 }} /> : <XCircle width={14} color="var(--error)" style={{ flex: "none", marginTop: 2 }} />}<span>{text}</span></div>;
}

