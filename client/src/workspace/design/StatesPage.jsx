import { useMemo } from "react";
import { AlertTriangle, ArrowRightLeft, CheckCircle2, CircleDot, Flag, Play, XCircle } from "lucide-react";
import { analyzeWorkflow, statefulRecords, toMermaidState } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Block, Jump, Source } from "./parts";
import { EmptyState } from "../../components/ui";
import { DiagramFrame } from "../../components/diagram/DiagramFrame";
import { FlowChart, humanise } from "../../components/flow/FlowChart";
import { plural } from "../../lib/format";
import { usePaper } from "../documents/paper";
import { InCode, useImplementation } from "../documents/InCode";

/** The states of one flow, what moves it on, and the records that carry the state. */
export function StatesPage() {
  const { blueprint: bp, at, go } = useWorkspace();
  const flow = bp.workflows.find(f => f.id === at) || bp.workflows[0];
  const records = useMemo(() => statefulRecords(bp), [bp]);
  const impl = useImplementation();
  usePaper(
    flow && [
      ...impl.files.filter(f => f.kind === "workflow" && f.refs.includes(flow.id)).map(f => ({ name: f.path, keep: true, label: `Code: ${f.path.split("/").pop()}`, text: () => f.content })),
      { name: `${flow.id.toLowerCase()}.states.mmd`, label: "Diagram (Mermaid)", text: () => toMermaidState(flow) }
    ],
    [flow, impl]
  );
  const a = useMemo(() => flow && analyzeWorkflow(flow), [flow]);
  if (!flow) return <EmptyState icon={<CircleDot />} title="No workflows yet" body="State diagrams are drawn from the workflows. Describe one and it appears here." />;
  const nameOf = id => flow.states.find(s => s.id === id)?.name || id;
  const mine = records.filter(r => r.flow === flow.id), loose = records.filter(r => !r.flow);
  return (
    <article className="doc-page wide">
      <header className="doc-head">
        <div className="grow">
          <h2>{flow.name}</h2>
          <p>{flow.description}</p>
        </div>
        <select className="select" value={flow.id} onChange={e => go("lld", "states", { at: e.target.value })} aria-label="Workflow">
          {bp.workflows.map(f => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </header>
      <DiagramFrame title={`${plural(flow.states.length, "state")}, ${plural(flow.transitions.length, "step")}`} name={`${bp.project.name} ${flow.name} states`} source={toMermaidState(flow)} height={620}>
        <FlowChart wf={flow} unreachable={a.unreachable} />
      </DiagramFrame>
      <Block title="What moves it on" count={flow.transitions.length}>
        <div className="doc-table">
          <table>
            <thead>
              <tr>
                <th>From</th>
                <th>What happens</th>
                <th>To</th>
                <th>Only if</th>
                <th>The system then</th>
                <th>Request</th>
              </tr>
            </thead>
            <tbody>
              {flow.transitions.map((t, i) => (
                <tr key={i}>
                  <td>
                    <State state={flow.states.find(s => s.id === t.from)} start={t.from === flow.initial} />
                  </td>
                  <td>{humanise(t.event)}</td>
                  <td>
                    <State state={flow.states.find(s => s.id === t.to)} />
                  </td>
                  <td>{t.guard || <span className="muted">Always</span>}</td>
                  <td>{t.action || <Source of="undefined" />}</td>
                  <td>{t.endpoint && bp.endpoints.some(e => e.id === t.endpoint) ? <Ref id={t.endpoint} /> : <span className="muted">None linked</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">Any other step is not allowed. The service has to refuse it.</p>
      </Block>
      <InCode id={flow.id} />
      <div className="trace-grid">
        <Block title="Is it complete?">
          <ul className="sound">
            <Sound ok={!a.unreachable.length} yes="Every state can be reached" no={`Never reached: ${a.unreachable.map(nameOf).join(", ")}`} />
            <Sound ok={!a.deadEnds.length} yes="It never gets stuck" no={`Stuck at: ${a.deadEnds.map(nameOf).join(", ")}`} />
            <Sound ok={a.terminalReachable} yes="It can finish" no="It can never finish" />
            <Sound ok={a.hasFailurePath} warn yes="It says what happens when something fails" no="It does not say what happens when something fails" />
          </ul>
        </Block>
        <Block title="Where the state is stored">
          {mine.length ? (
            <ul className="says">
              {mine.map(r => (
                <li key={r.collection}>
                  <p>
                    <Ref id={r.collection} /> in the field <code>{r.field}</code>. {r.missing.length > 0 ? `It also allows ${r.missing.join(", ")}, which this workflow never reaches.` : "Every value of it is a state of this workflow."}
                  </p>
                  <Source of="inferred" why="Its values and the states of this workflow have the same names." />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No collection has a status field whose values match these states.</p>
          )}
        </Block>
      </div>
      {loose.length > 0 && (
        <Block title="Status fields without a workflow" count={loose.length}>
          <ul className="says">
            {loose.map(r => (
              <li key={r.collection}>
                <p>
                  <Ref id={r.collection} /> can be {r.values.join(", ")}, but nothing says what moves it from one to the next.
                </p>
                <Source of="undefined" />
              </li>
            ))}
          </ul>
        </Block>
      )}
      <div className="jumps">
        <Jump icon={ArrowRightLeft} to={["lld", "sequences", { at: flow.id }]}>
          Sequence diagram
        </Jump>
        <Jump icon={Play} to={["architecture", "workflows"]}>
          Step through it
        </Jump>
      </div>
    </article>
  );
}

function State({ state: s, start }) {
  if (!s) return null;
  const I = s.failure ? XCircle : s.terminal ? Flag : start ? Play : null;
  return (
    <span className="state-name">
      {I && <I aria-hidden className={s.failure ? "sev-error" : s.terminal ? "sev-ok" : "sev-info"} />}
      {s.name}
    </span>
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
