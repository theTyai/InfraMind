import { useMemo, useRef, useState } from "react";
import { CheckCircle2, FileUp, XCircle } from "lucide-react";
import { checkImplementation, readVerification } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "./CodeContext";
import { Standing, stateInfo } from "./Standing";
import { Ref } from "../Ref";
import { Block } from "../design/parts";
import { Button, CodeBlock } from "../../components/ui";
import { FileLink } from "../documents/InCode";
import { useToast } from "../../context/AppContext";
import { cx, dateTime, plural } from "../../lib/format";

const STATES = ["generated", "built", "tested", "failing", "config", "decision", "edited", "behind"];

/** What is known about the code: checks that only read it, and one recorded run that really built and tested it. */
export function ChecksView() {
  const { blueprint: bp, graph, mode } = useWorkspace();
  const { files, impl, run, ownRun, standing, canEdit, why, saveRun, dropRun } = useCode();
  const toast = useToast();
  const checks = useMemo(() => checkImplementation(bp, files), [bp, files]);
  const good = checks.filter(c => c.ok).length;
  const pick = useRef(null);
  const [busy, setBusy] = useState(false);
  // Every file is generated at first, so that word only stands for files of which no more is known.
  const count = s => files.filter(f => (s !== "generated" && f.state === s) || standing.get(f.path).state === s || standing.get(f.path).flags.includes(s)).length;
  const load = async e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const record = readVerification(await file.text());
      await saveRun(record);
      const same = files.filter(f => record.files[f.path] === f.hash).length;
      toast(same ? "success" : "warning", "Run loaded", same ? `It describes ${same} of the ${files.length} files as they are here.` : "None of its files are the same as the ones here, so it proves nothing about them.");
    } catch (err) {
      toast("error", "Could not read that file", err instanceof SyntaxError ? "Choose .systemwright/verification.json from your project folder." : err.message);
    } finally {
      setBusy(false);
    }
  };
  const results = r => run.tests.filter(t => t.result === r).length;
  return (
    <article className="doc-page">
      <header className="doc-head">
        <div className="grow">
          <h2>Checks</h2>
          <p>Reading the code can show that everything fits together. Only running it can show that it works, so the two are kept apart.</p>
        </div>
      </header>
      <ul className="state-row">
        {STATES.filter(count).map(s => (
          <li key={s}>
            <b>{count(s)}</b>
            <Standing of={s} />
            <p>{stateInfo(s).about}</p>
          </li>
        ))}
      </ul>
      <Block title="By reading the code" aside={<span className={cx("run-sum", good < checks.length && "bad")}>{good === checks.length ? "Everything fits together" : `${plural(checks.length - good, "check")} found something`}</span>}>
        <ul className="runs-list check-list">
          {checks.map(c => (
            <li key={c.id}>
              {c.ok ? <CheckCircle2 className="sev-ok" aria-label="Fine" /> : <XCircle className="sev-error" aria-label="Problem" />}
              <strong>{c.title}</strong>
              <span className="grow" />
              <span className="muted">{c.total} checked</span>
              {c.problems.length > 0 && (
                <ul>
                  {c.problems.slice(0, 12).map((p, i) => (
                    <li key={i}>
                      {p.file ? <FileLink path={p.file} /> : graph.index.has(p.ref) && <Ref id={p.ref} />} {p.text}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Block>
      <Block
        title="By running it"
        aside={
          mode === "project" && (
            <span className="row">
              {ownRun && (
                <Button size="sm" variant="ghost" onClick={() => dropRun().catch(e => toast("error", "Could not remove it", e.message))} disabled={!canEdit}>
                  Forget this run
                </Button>
              )}
              <Button size="sm" icon={<FileUp />} loading={busy} disabled={!canEdit} title={why || undefined} onClick={() => pick.current.click()}>
                Load a run
              </Button>
              <input ref={pick} type="file" accept=".json,application/json" hidden onChange={load} />
            </span>
          )
        }
      >
        {run ? (
          <>
            <p>
              {ownRun ? "Your run" : "Systemwright generated exactly this code, built it and ran its tests"} on {dateTime(run.at)} with Node {run.node.replace(/^v/, "")}. {plural(results("passed"), "test")} passed
              {results("failed") > 0 && `, ${results("failed")} failed`}
              {results("todo") > 0 && `, and ${results("todo")} are still to write`}. It used made-up answers from outside services, so it says nothing about your own keys or your own server.
            </p>
            <ul className="runs-list">
              {run.steps.map(s => (
                <li key={s.name}>
                  {s.ok ? <CheckCircle2 className="sev-ok" aria-label="Passed" /> : <XCircle className="sev-error" aria-label="Failed" />}
                  <strong>{s.name}</strong>
                </li>
              ))}
            </ul>
            <details className="record">
              <summary>
                <strong>Every test</strong>
                <span className="muted">{run.tests.length}</span>
              </summary>
              <ul className="test-results">
                {run.tests.map((t, i) => {
                  const known = impl.tests.find(x => x.name === t.name);
                  return (
                    <li key={i} className={t.result}>
                      <span>{{ passed: "Passed", failed: "Failed", todo: "To write", skip: "Skipped" }[t.result]}</span>
                      {known ? (
                        <FileLink path={known.file} fn={t.name} kind="test">
                          {t.name}
                        </FileLink>
                      ) : (
                        t.name
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          </>
        ) : (
          <>
            <p>Nobody has run this code yet, so Systemwright does not claim that it works. Download the project, run these commands, and load the file it writes: .systemwright/verification.json.</p>
            <CodeBlock title="In the project folder" lang="sh" code={"npm install\nnpm run verify"} />
          </>
        )}
      </Block>
    </article>
  );
}
