import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowRightLeft, Braces, Play, Spline, Square, X } from "lucide-react";
import { endpointTrace, flowSequence, playOrder, requestSequence, toMermaidSequence, traceOf } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Block, Jump, Links, Source } from "./parts";
import { Errors } from "./ModulePage";
import { Button, EmptyState, IconButton, MethodBadge } from "../../components/ui";
import { DiagramFrame } from "../../components/diagram/DiagramFrame";
import { SequenceDiagram } from "../../components/diagram/SequenceDiagram";
import { LayerIcon } from "../../components/diagram/LayerIcon";
import { JourneyBar } from "../../components/flow/JourneyBar";
import { usePlayer } from "../../lib/motion";
import { usePaper } from "../documents/paper";
import { FileLink, InCode, TestsOf } from "../documents/InCode";
import { useCode } from "../code/CodeContext";

/** Who calls whom, for one request or one whole flow. Every way it can fail can be played too. */
export function SequencesPage() {
  const { blueprint: bp, modules, at, go, select, selection, graph } = useWorkspace();
  const ep = bp.endpoints.find(e => e.id === at) || (!bp.workflows.some(f => f.id === at) && bp.endpoints.find(e => e.id === selection)) || null;
  const flow = !ep && (bp.workflows.find(f => f.id === at) || bp.workflows[0]);
  const subject = ep || flow || bp.endpoints[0];
  const sequence = useMemo(() => subject && (subject === flow ? flowSequence(bp, flow) : requestSequence(bp, subject, modules)), [bp, modules, subject, flow]);
  const [failures, setFailures] = useState(true);
  const [exit, setExit] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => setMessage(null), [subject]);
  usePaper(subject && [{ name: `${subject.id.toLowerCase()}.sequence.mmd`, label: "Diagram (Mermaid)", text: () => toMermaidSequence(sequence) }, { name: `${subject.id.toLowerCase()}.sequence.json`, label: "Steps (JSON)", text: () => JSON.stringify(sequence, null, 2) }], [sequence]);
  const steps = useMemo(() => {
    if (!sequence) return [];
    const name = id => sequence.participants.find(p => p.id === id)?.name;
    return playOrder(sequence, exit)
      .filter(i => i.kind !== "note")
      .map(i => ({ item: i, text: i.from === i.to ? `${name(i.from)}: ${i.text}` : `${name(i.from)} ${i.reply ? "answers" : i.async ? "tells" : "asks"} ${name(i.to)}: ${i.text}` }));
  }, [sequence, exit]);
  const player = usePlayer(steps.length, { auto: true, active: playing });
  if (!subject) return <EmptyState icon={<ArrowRightLeft />} title="No requests yet" body="Sequence diagrams are drawn from the API and the workflows. Add an endpoint and it appears here." />;
  const shown = message || (playing ? steps[player.index]?.item : null);
  const exits = sequence.items.map((x, i) => ({ ...x, i })).filter(x => x.kind === "exit");
  const start = next => {
    setExit(next);
    setPlaying(true);
    player.restart();
  };
  return (
    <article className="doc-page wide">
      <header className="doc-head">
        <div className="grow">
          <h2>{sequence.title}</h2>
          <p>
            {sequence.kind === "request" ? (
              <>
                <MethodBadge method={subject.method} /> <code>{subject.path}</code>
              </>
            ) : (
              sequence.subject
            )}
          </p>
        </div>
        <select className="select" value={subject.id} onChange={e => go("lld", "sequences", { at: e.target.value })} aria-label="Request or workflow">
          <optgroup label="Workflows">
            {bp.workflows.map(f => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Requests">
            {bp.endpoints.map(e => (
              <option key={e.id} value={e.id}>
                {e.method} {e.path}
              </option>
            ))}
          </optgroup>
        </select>
      </header>
      <div className="outcomes" role="group" aria-label="What to play">
        <button aria-pressed={playing && exit === null} onClick={() => start(null)}>
          <Play aria-hidden />
          When it works
        </button>
        {exits.map(x => (
          <button key={x.i} className="bad" aria-pressed={playing && exit === x.i} onClick={() => (setFailures(true), start(x.i))} title={x.declared === false ? "The API contract does not list this answer yet" : undefined}>
            {x.status && <code>{x.status}</code>}
            <span className="truncate">{x.text.replace(/\.$/, "")}</span>
          </button>
        ))}
        {playing && (
          <Button size="sm" variant="ghost" icon={<Square />} onClick={() => (setPlaying(false), setExit(null))}>
            Stop
          </Button>
        )}
      </div>
      <DiagramFrame
        title={`${sequence.participants.length} taking part`}
        name={`${bp.project.name} ${sequence.kind === "request" ? `${subject.method} ${subject.path}` : sequence.title}`}
        source={toMermaidSequence(sequence)}
        height={760}
        tools={
          exits.length > 0 && (
            <label className="checkbox">
              <input type="checkbox" checked={failures} onChange={e => (setFailures(e.target.checked), !e.target.checked && exit !== null && (setPlaying(false), setExit(null)))} />
              Show what can go wrong
            </label>
          )
        }
        footer={
          <>
            {playing && <JourneyBar player={player} steps={steps} />}
            {shown ? <MessageDetail item={shown} sequence={sequence} ep={ep} onClose={playing && !message ? null : () => setMessage(null)} /> : <p className="seq-hint">Click a line to see the function behind it.</p>}
          </>
        }
      >
        <SequenceDiagram
          sequence={sequence}
          exits={failures}
          exit={exit}
          play={playing ? { index: player.index, run: player.run, frozen: player.frozen, onArrive: player.arrive } : null}
          onPick={id => (graph.index.get(id)?.collection === "modules" ? go("lld", "modules", { at: id }) : select(id))}
          picked={selection}
          onMessage={m => setMessage(x => (x === m ? null : m))}
          message={shown}
        />
      </DiagramFrame>
      {sequence.kind === "request" ? <Implementation ep={subject} /> : <FlowRequests flow={flow} />}
    </article>
  );
}

function FlowRequests({ flow }) {
  const { blueprint: bp } = useWorkspace();
  const ids = [...new Set(flow.transitions.map(t => t.endpoint).filter(id => bp.endpoints.some(e => e.id === id)))];
  return (
    <Block title="Requests in this flow" count={ids.length}>
      {ids.length ? <Links ids={ids} most={12} /> : <p className="muted">No request is linked to a step of this flow yet.</p>}
      <InCode id={flow.id} />
      <div className="jumps">
        <Jump icon={ArrowRight} to={["lld", "states", { at: flow.id }]}>
          State diagram
        </Jump>
        <Jump icon={Play} to={["architecture", "workflows", { at: flow.id }]}>
          Step through it
        </Jump>
      </div>
    </Block>
  );
}

/** What stands behind one line of the diagram: the request, the module and the function in the code. */
function MessageDetail({ item, sequence, ep, onClose }) {
  const { blueprint: bp, modules, go } = useWorkspace();
  const { files } = useCode();
  const who = id => sequence.participants.find(p => p.id === id);
  const from = who(item.from), to = who(item.to);
  const request = ep || bp.endpoints.find(e => item.refs.includes(e.id));
  // An answer comes from the function that was called, so the sender is the one to look at.
  const side = item.reply ? from : to;
  const mod = modules.find(m => m.id === side?.ref) || (item.reply ? null : modules.find(m => m.id === from?.ref));
  const called = /^(\w+)\(/.exec(item.text)?.[1];
  const method = mod && (mod.methods.find(x => x.name === called) || (request && mod.methods.find(x => x.endpoint === request.id)));
  const file = mod && files.find(f => (f.module === mod.id || f.path === mod.file) && (!method || f.functions.some(x => x.name === method.name)));
  return (
    <div className="message-detail" aria-live="polite">
      <div className="message-words">
        <strong>{item.text}</strong>
        <p>
          {from?.name} {item.reply ? "answers" : item.from === item.to ? "does this itself" : item.async ? "tells, and carries on without waiting," : "asks"} {item.from !== item.to && to?.name}
          {item.why ? `. ${item.why}` : "."}
        </p>
        <Source of={item.source} why={item.why} />
      </div>
      <dl>
        {request && (
          <div>
            <dt>Request</dt>
            <dd>
              <Ref id={request.id} />
            </dd>
          </div>
        )}
        {mod && (
          <div>
            <dt>Module</dt>
            <dd>
              <button className="file-link" onClick={() => go("lld", "modules", { at: mod.id })}>
                <LayerIcon layer={mod.layer} />
                <span className="mono">{mod.name}</span>
              </button>
            </dd>
          </div>
        )}
        <div>
          <dt>Function</dt>
          <dd>{file ? <FileLink path={file.path} fn={method?.name} kind={file.kind} /> : method ? <code>{method.name}()</code> : <span className="muted">{mod ? "The whole file" : "Outside this code"}</span>}</dd>
        </div>
      </dl>
      {onClose && (
        <IconButton size="sm" label="Close" onClick={onClose}>
          <X />
        </IconButton>
      )}
    </div>
  );
}

const VERB = { read: "reads", insert: "adds to", update: "updates", delete: "deletes from" };

/** The same request as a list of files: where a developer finds each step in the code. */
export function Implementation({ ep }) {
  const { blueprint: bp, modules, go, graph } = useWorkspace();
  const t = useMemo(() => endpointTrace(bp, ep, modules), [bp, ep, modules]);
  const { impl } = useCode();
  const code = useMemo(() => traceOf(bp, impl, ep.id), [bp, impl, ep.id]);
  // Where the function of a module for this request was written.
  const written = (kinds, name) => {
    const file = code.files.find(f => kinds.includes(f.kind) && f.functions.some(x => !name || x.name === name));
    return file && { path: file.path, kind: file.kind, fn: name || file.functions[0]?.name };
  };
  const found = (layer, stop) => {
    const at = written(layer === "client" ? ["api"] : [layer], stop.method);
    return at && <FileLink path={at.path} fn={at.fn} kind={at.kind}>{at.path}</FileLink>;
  };
  const row = (key, layer, stop, extra) =>
    stop && (
      <li key={key}>
        <LayerIcon layer={layer} size={16} />
        <div>
          <button className="trace-name" onClick={() => go("lld", "modules", { at: stop.module })}>
            {stop.name}
            {stop.method && <b>.{stop.method}()</b>}
          </button>
          {found(layer, stop) || <code>{stop.file}</code>}
          {extra && <p>{extra}</p>}
        </div>
        <Source of={stop.source} />
      </li>
    );
  return (
    <div className="trace-grid">
      <Block
        title="Where each step lives in the code"
        aside={
          <button className="jump" onClick={() => go("code", "trace", { at: ep.id })}>
            <Spline aria-hidden />
            Follow it to its tests
          </button>
        }
      >
        <ol className="trace">
          {row("client", "client", t.client)}
          {t.route && (
            <li>
              <Braces width={16} height={16} aria-hidden />
              <div>
                <strong>
                  {ep.method} {ep.path}
                </strong>
                {written(["route"]) ? <FileLink path={written(["route"]).path} fn={written(["route"]).fn} kind="route">{written(["route"]).path}</FileLink> : <code>{t.route.file}</code>}
                {t.middleware.length > 0 && (
                  <p>
                    First runs <code>{t.middleware.join(", ")}</code>
                  </p>
                )}
              </div>
              <Source of="inferred" />
            </li>
          )}
          {row("controller", "controller", t.controller, t.validation.length > 0 && `Checks ${t.validation.join(", ")}`)}
          {row("service", "service", t.service)}
          {t.data.map((o, i) => {
            const repo = modules.find(m => m.id === o.repository);
            return (
              repo &&
              row(
                `d${i}`,
                "repository",
                { module: repo.id, name: repo.name, method: o.method, file: repo.file, source: repo.source },
                <>
                  Then {VERB[o.op]} <Ref id={o.collection} />
                </>
              )
            );
          })}
          {t.outside.map((o, i) => (
            <li key={`o${i}`}>
              <LayerIcon layer="integration" size={16} />
              <div>
                <strong>
                  {o.async ? "Hands on to" : "Calls"} {o.name}
                </strong>
                {o.label && <p>{o.label}</p>}
              </div>
              <Source of="inferred" why={o.why} />
            </li>
          ))}
        </ol>
      </Block>
      <div>
        <Block title="Answers">
          {t.success && (
            <ul className="errors">
              <li>
                <code className="status ok">{t.success.status}</code>
                <span>{t.success.description}</span>
                <Source of="specified" />
              </li>
            </ul>
          )}
          {t.failures.length > 0 ? <Errors errors={t.failures} /> : <p className="muted">The contract lists no failures.</p>}
        </Block>
        <Block title="Part of">
          <Links ids={[...t.workflows, ...ep.requirements].filter(id => graph.index.has(id))} most={8} />
          {!t.workflows.length && !ep.requirements.length && <p className="muted">Not linked to a workflow or requirement.</p>}
        </Block>
        <Block title="Tests that cover it">
          <TestsOf tests={code.tests} />
        </Block>
      </div>
    </div>
  );
}
