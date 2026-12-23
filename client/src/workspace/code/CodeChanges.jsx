import { useMemo, useState } from "react";
import { ChevronRight, FlaskConical } from "lucide-react";
import { KIND_LABEL } from "@systemwright/engine";
import { FileIcon } from "./FileIcon";
import { DiffText } from "./YourVersion";
import { cx, plural } from "../../lib/format";

const WORD = { added: "New", changed: "Changed", removed: "Gone" };
const ORDER = ["model", "repository", "service", "policy", "controller", "route", "validator", "workflow", "integration", "job", "middleware", "api", "page", "ui", "test", "seed", "config", "platform", "tool", "doc"];

/**
 * The files, functions and tests that differ between two versions of the code.
 * `edited` says of each file a developer has changed how it is kept. Those are never written over.
 */
export function CodeChanges({ diff, before, after, edited }) {
  const [open, setOpen] = useState(null);
  const [docs, setDocs] = useState(false);
  const sorted = useMemo(() => [...diff.files].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.path.localeCompare(b.path)), [diff]);
  const code = sorted.filter(f => f.kind !== "doc"), written = sorted.filter(f => f.kind === "doc");
  const text = (impl, path) => impl.files.find(f => f.path === path)?.content || "";
  const list = files => (
    <ul className="changed-files">
      {files.map(f => {
        const isOpen = open === f.path;
        return (
          <li key={f.path} className={cx(f.change, isOpen && "open")}>
            <button aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : f.path)}>
              <ChevronRight className={cx("chev", isOpen && "open")} aria-hidden />
              <FileIcon kind={f.kind} />
              <span className="mono truncate">{f.path}</span>
              <span className="muted hide-md">{KIND_LABEL[f.kind]}</span>
              {edited?.has(f.path) && <span className="says-old">{edited.get(f.path)}</span>}
              <span className="change-word">{WORD[f.change]}</span>
            </button>
            {f.change === "changed" && f.functions.length > 0 && f.kind !== "test" && <p className="changed-fns">{f.functions.map(x => `${x}()`).join(", ")}</p>}
            {isOpen && <DiffText before={text(before, f.path)} after={text(after, f.path)} />}
          </li>
        );
      })}
    </ul>
  );
  if (!sorted.length) return <p className="muted">The code stays exactly the same.</p>;
  return (
    <div className="code-changes">
      <section>
        <h3>
          Files <span className="count">{code.length}</span>
        </h3>
        {code.length ? list(code) : <p className="muted">Only the documents change.</p>}
      </section>
      {written.length > 0 && (
        <section>
          <button className="link-btn" aria-expanded={docs} onClick={() => setDocs(d => !d)}>
            {docs ? "Hide" : "Show"} {plural(written.length, "document")} that change with it
          </button>
          {docs && list(written)}
        </section>
      )}
      <TestChanges tests={diff.tests} />
      {diff.decisions.added.length > 0 && (
        <section>
          <h3>New for you to decide</h3>
          <ul className="adapted">
            {diff.decisions.added.map(d => (
              <li key={d.id}>
                <strong>{d.title}</strong>
                <p>{d.text}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TestChanges({ tests }) {
  const groups = [
    ["New tests", tests.added],
    ["Tests to run again", tests.again],
    ["Tests that go away", tests.removed]
  ].filter(([, list]) => list.length);
  if (!groups.length) return null;
  return (
    <section>
      <h3>
        Tests <span className="count">{groups.reduce((n, [, l]) => n + l.length, 0)}</span>
      </h3>
      <div className="changed-tests">
        {groups.map(([title, list]) => (
          <details key={title} open={list.length < 7}>
            <summary>
              {title} <span className="count">{list.length}</span>
            </summary>
            <ul>
              {list.map(t => (
                <li key={`${t.file}${t.name}`}>
                  <FlaskConical aria-hidden />
                  {t.name}
                  {t.planned && <span className="says-old">To write</span>}
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  );
}
