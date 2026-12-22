import { useMemo, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { compile } from "@inframind/engine";
import { Dial } from "../../components/ui";
import { cx, healthReading, plainMessage, plural } from "../../lib/format";
import { courses } from "./examples";

/** Real mistakes, made to a copy of a real blueprint. */
export const MISTAKES = [
  {
    id: "door",
    label: "Leave a door open",
    detail: "Anyone may change data without signing in",
    make: bp => {
      bp.endpoints.find(e => e.method !== "GET" && e.auth === "user").auth = "public";
    }
  },
  {
    id: "twin",
    label: "Give two requests the same address",
    detail: "The server could not tell them apart",
    make: bp => {
      const [a, b] = bp.endpoints.filter(e => e.method === "GET");
      b.path = a.path;
    }
  },
  {
    id: "link",
    label: "Point at data that does not exist",
    detail: "A field refers to a missing collection",
    make: bp => {
      bp.collections.flatMap(c => c.fields).find(f => f.ref).ref = "COL-missing";
    }
  },
  {
    id: "stuck",
    label: "Let a flow get stuck",
    detail: "A step with no way forward",
    make: bp => {
      const wf = bp.workflows[0];
      wf.transitions = wf.transitions.filter(t => t.from !== wf.transitions.find(x => x.from !== wf.initial).from);
    }
  }
];

export function Checks() {
  const [made, setMade] = useState(["door"]);
  const report = useMemo(() => {
    const bp = structuredClone(courses);
    for (const m of MISTAKES) if (made.includes(m.id)) m.make(bp);
    return compile(bp);
  }, [made]);
  const problems = report.findings.filter(f => f.severity === "error");
  const { passed, evaluated } = report.counts;
  return (
    <section className="compiler" id="checks">
      <div className="container compiler-grid">
        <div>
          <h2 className="display">Go on, break it</h2>
          <p className="compiler-lead">
            Make a mistake in this course platform. {report.counts.rules} rules run again in your browser every time you flip a switch, and no AI is
            involved.
          </p>
          <div className="mistakes">
            {MISTAKES.map(m => (
              <label key={m.id}>
                <input
                  type="checkbox"
                  role="switch"
                  checked={made.includes(m.id)}
                  onChange={() => setMade(s => (s.includes(m.id) ? s.filter(x => x !== m.id) : [...s, m.id]))}
                />
                <span>
                  <strong>{m.label}</strong>
                  {m.detail}
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="compiler-meter" aria-live="polite">
          <Dial value={healthReading(report.counts)} width="100%" label={`${passed} of ${evaluated} checks pass`} />
          <h3>{problems.length ? `${plural(problems.length, "problem")} to fix` : "No problems found"}</h3>
          <ul>
            {problems.length ? (
              problems.slice(0, 4).map(f => (
                <li key={f.id}>
                  <XCircle aria-hidden />
                  <span>
                    {plainMessage(f.message)}
                    {f.suggestion && <em>{f.suggestion}</em>}
                  </span>
                </li>
              ))
            ) : (
              <li className={cx("fine")}>
                <CheckCircle2 aria-hidden />
                <span>
                  {passed} of {evaluated} checks pass{passed < evaluated && ". The rest are only suggestions"}.
                </span>
              </li>
            )}
          </ul>
        </div>
      </div>
    </section>
  );
}
