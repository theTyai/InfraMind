import { useMemo } from "react";
import { CircleHelp, FlaskConical } from "lucide-react";
import { KIND_LABEL, traceOf } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "../code/CodeContext";
import { FileIcon } from "../code/FileIcon";
import { cx, plural } from "../../lib/format";

/** The code written from the blueprint on screen, before any changes of your own. */
export const useImplementation = () => useCode().impl;

const short = path => path.split("/").slice(-2).join("/");

/** Opens one generated file, at one of its functions if one is named. */
export function FileLink({ path, fn, line, kind, children, title }) {
  const { go } = useWorkspace();
  return (
    <button className="file-link" title={title || path} onClick={() => go("code", "files", { at: path, fn: fn || (line ? String(line) : undefined) })}>
      <FileIcon kind={kind} />
      <span className="mono truncate">{children || (fn ? `${fn}()` : short(path))}</span>
    </button>
  );
}

/**
 * Follows an item of the blueprint into the code: the files and functions that
 * do its work, the tests that check them and what a developer still has to decide.
 */
export function InCode({ id, title = "In the code", most = 8, bare }) {
  const { blueprint: bp } = useWorkspace();
  const impl = useImplementation();
  const t = useMemo(() => traceOf(bp, impl, id), [bp, impl, id]);
  // The files that do its work come first. Shared plumbing is only counted.
  const own = t.files.filter(f => f.functions.length);
  const files = own.length ? own : t.files;
  const rest = t.files.length - Math.min(files.length, most);
  const { go } = useWorkspace();
  return (
    <section className={cx("in-code", bare && "bare")} aria-label={title}>
      {!bare && (
        <h3>
          {title} <span className="count">{plural(t.files.length, "file")}</span>
          <span className="grow" />
          <button className="link-btn" onClick={() => go("code", "trace", { at: id })}>
            Follow it through
          </button>
        </h3>
      )}
      {files.length ? (
        <ul>
          {files.slice(0, most).map(f => (
            <li key={f.path}>
              <span className="in-code-kind">{KIND_LABEL[f.kind] || KIND_LABEL.other}</span>
              <FileLink path={f.path} kind={f.kind} />
              <span className="in-code-fns">
                {f.functions.slice(0, 3).map(fn => (
                  <button key={fn.name} className="fn-link" onClick={() => go("code", "files", { at: f.path, fn: fn.name })}>
                    {fn.name}()
                  </button>
                ))}
                {f.functions.length > 3 && <span className="muted">and {f.functions.length - 3} more</span>}
              </span>
            </li>
          ))}
          {rest > 0 && <li className="muted in-code-rest">{plural(rest, "more file")} mention it.</li>}
        </ul>
      ) : (
        <p className="muted">No generated file comes from this.</p>
      )}
      <TestsOf tests={t.tests} />
      {t.decisions.length > 0 && <Decisions list={t.decisions} />}
    </section>
  );
}

export function TestsOf({ tests }) {
  const { go } = useWorkspace();
  const written = tests.filter(t => !t.planned), planned = tests.filter(t => t.planned);
  if (!tests.length) return <p className="in-code-note">No test touches it.</p>;
  return (
    <details className="in-code-more">
      <summary>
        <FlaskConical aria-hidden />
        {[written.length && plural(written.length, "test"), planned.length && `${planned.length} still to write`].filter(Boolean).join(", ")}
      </summary>
      <ul>
        {tests.map(t => (
          <li key={`${t.file}-${t.name}`} className={cx(t.planned && "planned")}>
            <button onClick={() => go("code", "files", { at: t.file, fn: t.name })}>{t.name}</button>
            {t.planned && <span className="says-old">To write</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Decisions({ list }) {
  const { go } = useWorkspace();
  return (
    <details className="in-code-more decide">
      <summary>
        <CircleHelp aria-hidden />
        {plural(list.length, "decision")} for you
      </summary>
      <ul>
        {list.map(d => (
          <li key={d.id}>
            <button onClick={() => go("code", "files", { at: d.file, fn: d.fn })}>{d.title}</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
