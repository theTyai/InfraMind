import { useMemo, useState } from "react";
import { implementationCoverage } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "./CodeContext";
import { cx, plural } from "../../lib/format";

const stateOf = x => (x.tests ? "tested" : x.files ? "built" : "none");
const WORD = { tested: "has code and a test", built: "has code, no test", none: "has no code" };

/** How much of the design has become code, and how much of that code has a test. One square is one item. */
export function CoverageView() {
  const { blueprint: bp, go } = useWorkspace();
  const { impl, run } = useCode();
  const rows = useMemo(() => implementationCoverage(bp, impl), [bp, impl]);
  const [only, setOnly] = useState(null);
  const passed = useMemo(() => new Set((run?.tests || []).filter(t => t.result === "passed").map(t => t.name)), [run]);
  const written = impl.tests.filter(t => !t.planned), planned = impl.tests.length - written.length;
  return (
    <article className="doc-page">
      <header className="doc-head">
        <div className="grow">
          <h2>What the code covers</h2>
          <p>
            {plural(written.length, "test")} written from the blueprint{planned > 0 && `, and ${planned} the blueprint asks for that only you can write`}. {passed.size > 0 ? `${passed.size} passed in the last recorded run.` : "None of them has a recorded run yet."}
          </p>
        </div>
      </header>
      <div className="cover-key" role="group" aria-label="Show">
        {["tested", "built", "none"].map(s => (
          <button key={s} aria-pressed={only === s} onClick={() => setOnly(only === s ? null : s)}>
            <i className={s} aria-hidden /> {{ tested: "Code and a test", built: "Code, no test", none: "No code" }[s]}
          </button>
        ))}
      </div>
      <div className="cover-rows">
        {rows
          .filter(r => r.total)
          .map(r => (
            <section key={r.key}>
              <h3>{r.label}</h3>
              <p>
                {r.built} of {r.total} in code, {r.tested} tested
              </p>
              <ul>
                {r.items.map(x => (
                  <li key={x.id}>
                    <button className={cx("cover-cell", stateOf(x), only && stateOf(x) !== only && "dim")} title={`${x.name}: ${plural(x.files, "file")}, ${plural(x.tests, "test")}${x.decisions ? `, ${plural(x.decisions, "decision")} for you` : ""}`} aria-label={`${x.name} ${WORD[stateOf(x)]}`} onClick={() => go("code", "trace", { at: x.id })}>
                      {x.name}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </article>
  );
}
