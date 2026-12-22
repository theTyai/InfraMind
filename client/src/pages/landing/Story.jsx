import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Database, XCircle } from "lucide-react";
import { compile } from "@inframind/engine";
import { SystemDrawing } from "../../components/Bench";
import { MethodBadge } from "../../components/ui";
import { markWords } from "../../lib/sketch";
import { useScrollThrough } from "../../lib/motion";
import { cx, plainMessage, plural } from "../../lib/format";
import { booking } from "./examples";

const STEPS = [
  ["It reads your words", "Every need you mention is written down, so nothing you asked for gets lost on the way."],
  ["It picks the parts", "Screens, services, storage and outside companies go on the bench, joined the way requests really travel."],
  ["It fills in the detail", "Each part gets its data and its API. You can open any of them and read the exact fields."],
  ["It checks its own work", "Fixed rules look for missing links, open doors and dead ends. They are plain code, so the answer is the same every time."]
];
const WORDS = ["Online booking", "clients", "pick a service", "staff member", "time slot", "availability", "deposits", "reminders", "no-shows"];

/** Scrolling builds one blueprint, from a sentence to a checked design. */
export function Story() {
  const [ref, progress] = useScrollThrough();
  const at = Math.min(STEPS.length - 0.001, progress * STEPS.length);
  const step = Math.floor(at);
  // Each step finishes a little before the next one starts.
  const within = Math.min(1, (at - step) / 0.75);
  return (
    <section className="story" id="how" ref={ref}>
      <div className="story-stick">
        <div className="container story-grid">
          <div>
            <h2 className="display">From a paragraph to a plan</h2>
            <ol className="story-steps">
              {STEPS.map(([title, body], i) => (
                <li key={title} className={cx(i === step && "now", i < step && "done")}>
                  <h3>{title}</h3>
                  <div>
                    <p>{body}</p>
                  </div>
                  <i aria-hidden style={{ "--p": i < step ? 1 : i === step ? within : 0 }} />
                </li>
              ))}
            </ol>
          </div>
          <div className="story-stage bench-surface" key={step}>
            {step === 0 && <Words p={within} />}
            {step === 1 && <Parts p={within} />}
            {step === 2 && <Detail p={within} />}
            {step === 3 && <Verdicts p={within} />}
          </div>
        </div>
      </div>
    </section>
  );
}

function Words({ p }) {
  const parts = useMemo(() => markWords(booking.project.summary, WORDS), []);
  const total = parts.filter(x => x.marked).length;
  let n = 0;
  return (
    <p className="story-words">
      {parts.map((x, i) => {
        if (!x.marked) return <span key={i}>{x.text}</span>;
        n += 1;
        return (
          <mark key={i} className={cx(n <= Math.ceil(p * total) && "on")}>
            {x.text}
          </mark>
        );
      })}
    </p>
  );
}

const Parts = ({ p }) => <SystemDrawing bp={booking} mode="LR" shown={Math.ceil(p * booking.components.length)} />;

function Detail({ p }) {
  const col = booking.collections.find(c => /booking/i.test(c.name)) || booking.collections[0];
  const calls = booking.endpoints.filter(e => e.collections.includes(col.id)).slice(0, 5);
  const fields = col.fields.slice(0, 8);
  const lines = fields.length + calls.length;
  const upTo = Math.ceil(p * lines);
  return (
    <div className="story-detail">
      <div className="entity">
        <div className="entity-head">
          <Database aria-hidden />
          {col.name}
        </div>
        {fields.map((f, i) => (
          <div key={f.name} className={cx("entity-field", i < upTo && "on")}>
            <span className="truncate">{f.name}</span>
            <span className="t">{f.type}</span>
          </div>
        ))}
      </div>
      <ul>
        {calls.map((e, i) => (
          <li key={e.id} className={cx(fields.length + i < upTo && "on")}>
            <MethodBadge method={e.method} />
            <span>{e.summary}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const SUITE_WORDS = {
  graph: "Every part is connected",
  trace: "Every requirement is covered",
  api: "No two requests clash",
  data: "Every data link leads somewhere",
  flow: "Every flow can finish",
  sec: "Private things are protected"
};
function Verdicts({ p }) {
  const report = useMemo(() => compile(booking), []);
  const upTo = Math.ceil(p * report.suites.length);
  return (
    <ul className="story-verdicts">
      {report.suites.map((s, i) => {
        const found = report.findings.filter(f => f.suite === s.id && f.severity !== "info");
        const Icon = s.failed ? XCircle : found.length ? AlertTriangle : CheckCircle2;
        return (
          <li key={s.id} className={cx(i < upTo && "on", found.length > 0 && "found")}>
            <Icon aria-hidden />
            <div>
              <strong>{SUITE_WORDS[s.id] || s.name}</strong>
              <span>{found.length ? plainMessage(found[0].message) : `${plural(s.passed, "check")} passed`}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
