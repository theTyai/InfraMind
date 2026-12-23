import { useMemo, useState } from "react";
import { ArrowRightLeft, Check, ChevronRight, Copy, FileCode2, GitCompare, Shapes, Sparkles, TriangleAlert } from "lucide-react";
import { moduleDetail, requestLogic } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Block, Jump, Links, Says, Source, hasRules, useDetail } from "./parts";
import { Button, CodeBlock, MethodBadge } from "../../components/ui";
import { LayerIcon } from "../../components/diagram/LayerIcon";
import { AnimatePresence, m as motion, SPRING } from "../../components/Motion";
import { copyText } from "../../lib/download";
import { useToast } from "../../context/AppContext";
import { usePaper } from "../documents/paper";
import { InCode } from "../documents/InCode";
import { useCode } from "../code/CodeContext";
import { cx, plural } from "../../lib/format";

const OP = { read: "Reads", insert: "Adds to", update: "Updates", delete: "Deletes from" };

/** Everything to know about one module before changing it. */
export function ModulePage({ module: mod }) {
  const w = useWorkspace();
  const { blueprint: bp, modules, graph } = w;
  const toast = useToast();
  const detail = useDetail();
  const d = useMemo(() => moduleDetail(bp, mod, modules), [bp, mod, modules]);
  const [open, setOpen] = useState(() => (mod.methods.length ? mod.methods.find(x => x.written)?.name || mod.methods[0].name : null));
  // The source of this document is the file that implements it.
  const { files } = useCode();
  const own = useMemo(() => files.filter(f => f.module === mod.id || f.path === mod.file), [files, mod]);
  usePaper(
    own.map(f => ({ name: f.path, keep: true, label: `Code: ${f.path.split("/").pop()}`, text: () => f.content })),
    [own]
  );
  const oldNames = mod.outdated.map(id => graph.index.get(id)?.name || id);
  return (
    <article className="doc-page">
      <header className="doc-head module-head">
        <LayerIcon layer={mod.layer} size={22} />
        <div className="grow">
          <h2 className="mono">{mod.name}</h2>
          <p>
            <button
              className="file-path"
              title="Copy the path"
              onClick={async () => {
                await copyText(mod.file);
                toast("success", "Copied the path");
              }}
            >
              <FileCode2 aria-hidden />
              {mod.file}
              <Copy aria-hidden />
            </button>
          </p>
        </div>
        <Source of={mod.source} />
        {own.length > 0 && (
          <Button size="sm" icon={<FileCode2 />} onClick={() => w.go("code", "files", { at: own[0].path })}>
            Open its code
          </Button>
        )}
      </header>
      {mod.outdated.length > 0 && (
        <div className="alert alert-warning old-notice">
          <TriangleAlert />
          <div className="grow">
            <strong>The written detail is older than the design.</strong> {oldNames.slice(0, 3).join(", ")} {oldNames.length > 3 ? `and ${oldNames.length - 3} more ` : ""}changed after it was written. The parts read from the blueprint are current.
          </div>
          {detail.canWrite && (
            <Button size="sm" icon={<Check />} loading={detail.busy === "review"} onClick={() => detail.review(mod)}>
              It still fits
            </Button>
          )}
          {detail.canAsk && hasRules(mod) && (
            <Button size="sm" icon={<Sparkles />} loading={detail.busy === "write"} onClick={() => detail.write([mod.id])}>
              Write it again
            </Button>
          )}
        </div>
      )}
      <div className="module-grid">
        <div className="module-main">
          <Block title="What it is responsible for">
            <p className="lead">{mod.responsibility}</p>
          </Block>
          {mod.methods.length > 0 && (
            <Block
              title="Functions"
              count={mod.methods.length}
              aside={
                detail.canAsk &&
                hasRules(mod) &&
                !mod.outdated.length && (
                  <Button size="sm" icon={<Sparkles />} loading={detail.busy === "write"} onClick={() => detail.write([mod.id])}>
                    {mod.written ? "Write it again with AI" : "Write the detail with AI"}
                  </Button>
                )
              }
            >
              <div className="functions">
                {mod.methods.map(x => (
                  <FunctionRow key={x.name} fn={x} mod={mod} open={open === x.name} onToggle={() => setOpen(o => (o === x.name ? null : x.name))} />
                ))}
              </div>
            </Block>
          )}
          {mod.layer === "model" && d.collections.map(id => <ModelFields key={id} collection={graph.index.get(id)?.artifact} />)}
          {d.rules.length > 0 && (
            <Block title="Business rules">
              <Says items={d.rules} hide={[mod.id]} />
            </Block>
          )}
          {d.errors.length > 0 && (
            <Block title="What can go wrong">
              <Errors errors={d.errors} />
            </Block>
          )}
          <InCode id={mod.id} />
          {mod.patterns.length > 0 && (
            <Block title="Patterns it uses">
              <Says items={mod.patterns.map(p => ({ source: mod.source, text: `${p.name}. ${p.why}`, refs: [] }))} />
            </Block>
          )}
        </div>
        <aside className="module-side" aria-label="Connected to">
          <div>
            <h4>Part of</h4>
            <Links ids={[mod.component]} />
          </div>
          {[
            ["Used by", d.usedBy],
            ["Uses", d.dependsOn],
            ["Handles", d.endpoints.map(e => e.id)],
            ["Data under it", d.collections],
            ["Workflows", d.workflows],
            ["Requirements", d.requirements]
          ].map(([title, ids]) =>
            ids.length ? (
              <div key={title}>
                <h4>
                  {title} <span className="count">{ids.length}</span>
                </h4>
                <Links ids={ids} most={6} navigate={title === "Used by" || title === "Uses"} />
              </div>
            ) : null
          )}
          <div className="jumps">
            <Jump icon={Shapes} to={["lld", "classes", { at: mod.component }]}>
              See it in the diagram
            </Jump>
            <Jump icon={GitCompare} to={["impact"]}>
              Plan a change
            </Jump>
          </div>
        </aside>
      </div>
    </article>
  );
}

export function Errors({ errors }) {
  const seen = new Map();
  for (const e of errors) {
    const key = `${e.status} ${e.text}`;
    if (!seen.has(key)) seen.set(key, { ...e, count: 0 });
    seen.get(key).count++;
  }
  return (
    <ul className="errors">
      {[...seen.values()].map(e => (
        <li key={`${e.status}${e.text}`}>
          <code className={cx("status", e.status >= 500 ? "bad" : "warn")}>{e.status}</code>
          <span>
            {e.text}
            {e.count > 1 && <span className="muted"> For {plural(e.count, "function")}.</span>}
          </span>
          {e.declared === false && <span className="says-old" title="The API contract does not list this answer">Not in the contract</span>}
          <Source of={e.source} />
        </li>
      ))}
    </ul>
  );
}

function FunctionRow({ fn, mod, open, onToggle }) {
  const { blueprint: bp, modules, go } = useWorkspace();
  const ep = bp.endpoints.find(e => e.id === fn.endpoint);
  // Controllers and services answer one request, so everything the contract says about it applies here.
  const logic = useMemo(() => (open && ep && ["service", "controller"].includes(mod.layer) ? requestLogic(bp, ep, modules) : null), [open, bp, ep, modules, mod.layer]);
  return (
    <div className={cx("function", open && "open")}>
      <button className="function-head" aria-expanded={open} onClick={onToggle}>
        <ChevronRight className={cx("chev", open && "open")} aria-hidden />
        <code>
          {fn.internal && <i>private </i>}
          <b>{fn.name}</b>({fn.params.join(", ")}){fn.returns && <i> : {fn.returns}</i>}
        </code>
        {ep && <MethodBadge method={ep.method} />}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="function-body" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={SPRING.panel}>
            <p>
              {fn.summary}
              {ep && (
                <span className="row wrap jumps">
                  <Ref id={ep.id} />
                  <button className="jump" onClick={() => go("lld", "sequences", { at: ep.id })}>
                    <ArrowRightLeft aria-hidden />
                    Sequence diagram
                  </button>
                  <CodeJump mod={mod} name={fn.name} />
                </span>
              )}
            </p>
            {logic && mod.layer === "service" ? <Logic logic={logic} hide={[mod.id, ep.id]} /> : logic ? <ControllerLogic logic={logic} hide={[mod.id, ep.id]} /> : <PlainFunction fn={fn} mod={mod} />}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The same function in the generated file. */
function CodeJump({ mod, name }) {
  const { go } = useWorkspace();
  const { files } = useCode();
  const file = files.find(f => (f.module === mod.id || f.path === mod.file) && f.functions.some(x => x.name === name));
  if (!file) return null;
  return (
    <button className="jump" onClick={() => go("code", "files", { at: file.path, fn: name })}>
      <FileCode2 aria-hidden />
      Code
    </button>
  );
}

const Part = ({ title, items, hide, ordered }) =>
  items.length > 0 && (
    <div className="logic-part">
      <h4>{title}</h4>
      <Says items={items} hide={hide} ordered={ordered} />
    </div>
  );

/** The business logic of one function, from what starts it to how it is taken back. */
function Logic({ logic: l, hide }) {
  const { graph } = useWorkspace();
  const ops = [...l.reads, ...l.writes];
  return (
    <>
      <Part title="What starts it" items={l.trigger} hide={hide} />
      <Part title="Must be true before" items={l.preconditions} hide={hide} />
      <Part title="Checks on the input" items={l.validation} hide={hide} />
      <Part title="Steps" items={l.steps} hide={hide} ordered />
      {(ops.length > 0 || l.outside.length > 0) && (
        <div className="logic-part">
          <h4>Data and services it touches</h4>
          <ul className="says">
            {ops.map((o, i) => (
              <li key={i} title={o.why}>
                <p>
                  {OP[o.op]} <Ref id={o.collection} />
                </p>
                <Source of="inferred" why={o.why} />
              </li>
            ))}
            {l.outside.map((o, i) => (
              <li key={`o${i}`} title={o.why}>
                <p>
                  {o.async ? "Hands on to" : "Calls"} <Ref id={graph.index.has(o.component) ? o.component : o.connection} /> {o.label && <span className="muted">{o.label}</span>}
                </p>
                <Source of="inferred" why={o.why} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <Part title="True afterwards" items={l.postconditions} hide={hide} />
      {l.errors.length > 0 && (
        <div className="logic-part">
          <h4>Answers when it fails</h4>
          <Errors errors={l.errors} />
        </div>
      )}
      <Part title="Edge cases" items={l.edgeCases} hide={hide} />
      <Part title="Two at the same time" items={l.concurrency} hide={hide} />
      <Part title="Saved together" items={l.transaction} hide={hide} />
      <Part title="When a later step fails" items={l.rollback} hide={hide} />
      <CodeBlock title="Outline in code, worked out from the contract" lang="js" code={l.pseudocode} maxHeight={360} />
    </>
  );
}
function ControllerLogic({ logic: l, hide }) {
  return (
    <>
      <Part title="What starts it" items={l.trigger} hide={hide} />
      <Part title="Checks on the input" items={l.validation} hide={hide} />
      {l.errors.length > 0 && (
        <div className="logic-part">
          <h4>Answers when it fails</h4>
          <Errors errors={l.errors} />
        </div>
      )}
      {l.service && (
        <div className="logic-part">
          <h4>The rules live in</h4>
          <Links ids={[l.service.id]} navigate />
        </div>
      )}
    </>
  );
}
function PlainFunction({ fn, mod }) {
  const said = (text, extra) => ({ source: mod.source, text, refs: [], ...extra });
  const old = mod.outdated.length > 0;
  return (
    <>
      <Part title="Steps" items={(fn.steps || []).map(t => said(t, { outdated: old }))} ordered />
      {(fn.operations || []).length > 0 && (
        <div className="logic-part">
          <h4>What it does to the data</h4>
          <ul className="says">
            {fn.operations.map((o, i) => (
              <li key={i}>
                <p>
                  {OP[o.op]} <Ref id={o.collection} /> {o.endpoint && "for"} {o.endpoint && <Ref id={o.endpoint} />}
                </p>
                <Source of="inferred" why={o.why} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <Part title="Edge cases" items={(fn.edgeCases || []).map(t => said(t, { outdated: old }))} />
      <Part title="Two at the same time" items={fn.concurrency ? [said(fn.concurrency, { outdated: old })] : []} />
      <Part title="When a later step fails" items={fn.rollback ? [said(fn.rollback, { outdated: old })] : []} />
    </>
  );
}

function ModelFields({ collection: c }) {
  const { graph } = useWorkspace();
  if (!c) return null;
  return (
    <Block title={`Fields of ${c.name}`} count={c.fields.length}>
      <div className="doc-table">
        <table>
          <thead>
            <tr>
              <th>Field</th>
              <th>Type</th>
              <th>Rules</th>
              <th>Points at</th>
            </tr>
          </thead>
          <tbody>
            {c.fields.map(f => (
              <tr key={f.name}>
                <td>
                  <code>{f.name}</code>
                </td>
                <td>
                  <code className="type">{f.type}</code>
                </td>
                <td>{[f.primary && "key", f.required && "required", f.unique && "unique", f.index && !f.unique && "indexed"].filter(Boolean).join(", ")}</td>
                <td>{f.ref && graph.index.has(f.ref) && <Ref id={f.ref} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Block>
  );
}
