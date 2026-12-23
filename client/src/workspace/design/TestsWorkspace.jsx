import { useMemo, useState } from "react";
import { CheckCircle2, CircleDashed, FlaskConical, PencilLine, XCircle } from "lucide-react";
import { implementationCoverage, runScenario } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Block, Links } from "./parts";
import { usePaper } from "../documents/paper";
import { useCode } from "../code/CodeContext";
import { Meter, Segmented } from "../../components/ui";
import { cx, plural } from "../../lib/format";

const KIND = { integration: "Whole request", contract: "Contract", concurrency: "At the same time", failure: "When it fails", workflow: "Flow", security: "Security", unit: "One function", e2e: "End to end", load: "Load" };
const RESULT = { passed: "Passed", failed: "Failed", todo: "To write", skip: "Skipped", again: "Run it again" };

/** Which tests exist, which are only asked for, and what a real run said. The three are never mixed. */
export default function TestsWorkspace() {
  const { blueprint: bp, go } = useWorkspace();
  const { impl, run, byPath } = useCode();
  const [kind, setKind] = useState("all");
  const [show, setShow] = useState("written");
  const cover = useMemo(() => implementationCoverage(bp, impl).filter(r => ["requirements", "endpoints", "workflows", "modules"].includes(r.key) && r.total), [bp, impl]);
  const results = useMemo(() => new Map((run?.tests || []).map(t => [t.name, t.result])), [run]);
  const written = impl.tests.filter(t => !t.planned), planned = impl.tests.filter(t => t.planned);
  const list = show === "written" ? written : planned;
  const kinds = [...new Set(list.map(t => t.kind))];
  const shown = list.filter(t => kind === "all" || !kinds.includes(kind) || t.kind === kind);
  const files = [...new Set(shown.map(t => t.file))];
  // A result only counts while the test and the code it reaches are still what was run.
  const same = path => run.files[path] === byPath.get(path)?.hash;
  const resultOf = t => {
    const result = run && same(t.file) ? results.get(t.name) : null;
    return result && !t.files.every(same) ? "again" : result;
  };
  const passed = written.filter(t => resultOf(t) === "passed").length, failed = written.filter(t => resultOf(t) === "failed").length, again = written.filter(t => resultOf(t) === "again").length;
  const runs = useMemo(() => bp.workflows.flatMap(wf => wf.scenarios.map(s => ({ wf, s, ...runScenario(wf, s) }))), [bp]);
  const good = runs.filter(r => r.passed).length;
  usePaper(
    impl.files.filter(f => f.kind === "test" && impl.tests.some(t => t.file === f.path)).map(f => ({ name: f.path, keep: true, label: f.path.split("/").pop(), text: () => f.content })),
    [impl]
  );
  const pick = id => {
    setShow(id);
    setKind("all");
  };
  return (
    <article className="doc-page">
      <header className="doc-head">
        <div className="grow">
          <h2>Testing</h2>
          <p>
            {plural(written.length, "test")} in the code{passed + failed > 0 ? `. In the last recorded run ${passed} passed${failed ? ` and ${failed} failed` : " and none failed"}` : again ? "" : ", and none has a recorded run yet"}.{" "}
            {again > 0 && `The code behind ${again} has changed since they ran, so run them again.`} {planned.length > 0 && `The blueprint asks for ${planned.length} more that need your rules or your services.`}
          </p>
        </div>
      </header>
      <div className="cover">
        {cover.map(c => (
          <button key={c.key} onClick={() => go("code", "coverage")}>
            <h3>{c.label}</h3>
            <p>
              <b>
                {c.tested} of {c.total}
              </b>{" "}
              reached by a test
            </p>
            <Meter value={(c.tested / c.total) * 100} label={`${c.label} with a test`} />
          </button>
        ))}
      </div>
      <Block
        title="Tests"
        aside={
          <Segmented
            label="Tests to show"
            value={show}
            onChange={pick}
            options={[
              { id: "written", label: `In the code (${written.length})` },
              { id: "planned", label: `Still to write (${planned.length})` }
            ]}
          />
        }
      >
        {kinds.length > 1 && (
          <div className="kind-filter" role="group" aria-label="Kind of test">
            <button aria-pressed={kind === "all"} onClick={() => setKind("all")}>
              All <span className="count">{list.length}</span>
            </button>
            {kinds.map(k => (
              <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
                {KIND[k] || k} <span className="count">{list.filter(t => t.kind === k).length}</span>
              </button>
            ))}
          </div>
        )}
        {show === "written" ? (
          <div className="records">
            {files.map((path, i) => {
              const own = shown.filter(t => t.file === path);
              const bad = own.filter(t => resultOf(t) === "failed").length, old = own.filter(t => resultOf(t) === "again").length;
              return (
                <details key={path} className="record" open={i === 0 || kind !== "all"}>
                  <summary>
                    <FlaskConical width={14} height={14} aria-hidden />
                    <strong className="mono">{path.split("/").pop()}</strong>
                    <span className="muted">{plural(own.length, "test")}</span>
                    {own.some(resultOf) && <span className={cx("run-sum", (bad || old) && "bad")}>{bad ? `${bad} failed` : old ? `${old} to run again` : "All passed"}</span>}
                  </summary>
                  <ul className="test-list">
                    {own.map(t => (
                      <TestRow key={t.id} t={t} result={resultOf(t)} />
                    ))}
                  </ul>
                </details>
              );
            })}
          </div>
        ) : planned.length ? (
          <ul className="planned-list">
            {shown.map(t => {
              const asked = bp.tests.find(x => x.id === t.id);
              return (
                <li key={t.id}>
                  <h4>
                    <PencilLine aria-hidden />
                    {t.name}
                  </h4>
                  {asked?.steps.length > 0 && (
                    <ol>
                      {asked.steps.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  )}
                  {t.near?.length > 0 && <p className="muted">{plural(t.near.length, "test")} in the code {t.near.length === 1 ? "touches" : "touch"} the same requests, but not exactly this.</p>}
                  <Links ids={t.covers} most={6} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted">Every test the blueprint asks for is in the code.</p>
        )}
      </Block>
      <Block title="Flows, tried just now" count={runs.length} aside={<span className={cx("run-sum", good < runs.length && "bad")}>{good === runs.length ? "All end where they should" : `${runs.length - good} do not end where they should`}</span>}>
        {runs.length ? (
          <ul className="runs-list">
            {runs.map(({ wf, s, passed: ok }) => (
              <li key={`${wf.id}-${s.id || s.name}`}>
                {ok ? <CheckCircle2 className="sev-ok" aria-label="Passed" /> : <XCircle className="sev-error" aria-label="Failed" />}
                <strong>{s.name}</strong>
                <span className="muted">{plural(s.events.length, "step")}</span>
                <span className="muted">ends at {wf.states.find(x => x.id === s.expect)?.name || s.expect}</span>
                <span className="grow" />
                <Ref id={wf.id} navigate />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No workflow has a written run yet.</p>
        )}
      </Block>
      {cover.some(c => c.tested < c.total) && (
        <Block title="No test reaches these" count={cover.reduce((n, c) => n + c.total - c.tested, 0)}>
          {cover
            .filter(c => c.tested < c.total)
            .map(c => (
              <div key={c.key} className="untested">
                <h4>
                  <CircleDashed aria-hidden />
                  {c.label}
                </h4>
                <Links ids={c.items.filter(x => !x.tests).map(x => x.id)} most={8} />
              </div>
            ))}
        </Block>
      )}
    </article>
  );
}

function TestRow({ t, result }) {
  const { go, graph } = useWorkspace();
  const ep = t.covers.find(id => graph.index.get(id)?.collection === "endpoints");
  // The name starts with the ID of the request. The reader gets its address instead.
  const name = ep && t.name.startsWith(`${ep} `) ? t.name.slice(ep.length + 1) : t.name;
  return (
    <li>
      <button onClick={() => go("code", "files", { at: t.file, fn: t.name })}>{name[0].toUpperCase() + name.slice(1)}</button>
      <span className="test-kind">{KIND[t.kind] || t.kind}</span>
      {ep && <Ref id={ep} />}
      <span className={cx("test-result", result)}>{result ? RESULT[result] : "Not run"}</span>
    </li>
  );
}
