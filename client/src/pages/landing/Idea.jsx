import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DEMOS } from "@systemwright/engine/demos";
import { Button } from "../../components/ui";
import { markWords, sketchSystem } from "../../lib/sketch";
import { useInView } from "../../lib/motion";
import { cx } from "../../lib/format";
import { Plan } from "./Plan";

const find = (slug) => DEMOS.find((d) => d.slug === slug).blueprint;
/** Sentences that already have a finished blueprint. */
const KNOWN = [
  { text: "Build a multi-vendor e-commerce platform.", short: "E-commerce platform", bp: find("commerceflow"), said: ["multi-vendor", "e-commerce"] },
  { text: "Build a course platform with video lessons, quizzes and certificates.", short: "Course platform", bp: find("learnsphere"), said: ["course", "video", "quizzes", "certificates"] },
  { text: "Build online booking for salons with deposits and reminders.", short: "Salon booking", bp: find("slotwise"), said: ["booking", "deposits", "reminders"] }
];
const ROWS = 7;
const columnsOf = (bp) => [
  { title: "Requirements", all: bp.requirements, name: (r) => r.title },
  { title: "Parts", all: bp.components, name: (c) => c.name },
  { title: "Collections", all: bp.collections, name: (c) => c.name, mono: true },
  { title: "API requests", all: bp.endpoints, name: (e) => `${e.method} ${e.path.replace("/api", "")}`, mono: true },
  { title: "Workflows", all: bp.workflows, name: (w) => w.name }
];

/** A sentence that turns into a design while you read it. */
export function Idea() {
  const nav = useNavigate();
  const [text, setText] = useState(KNOWN[0].text);
  const [ref, seen] = useInView({ threshold: 0.25, once: true });
  const known = KNOWN.find((k) => k.text === text.trim());
  const sketch = useMemo(() => (known ? null : sketchSystem(text)), [text, known]);
  const words = markWords(text, known ? known.said : sketch.said);
  const columns = known && columnsOf(known.bp);
  return (
    <section className="idea" id="how" ref={ref}>
      <div className="container">
        <h2>Say what you want to build</h2>
        <form className="idea-desk" onSubmit={(e) => { e.preventDefault(); nav(`/app/new?idea=${encodeURIComponent(text.trim())}`); }}>
          <div className="idea-examples" role="group" aria-label="Example sentences">
            {KNOWN.map((k) => <button type="button" key={k.short} className="chip-button" aria-pressed={k === known} onClick={() => setText(k.text)}>{k.short}</button>)}
          </div>
          <div className="idea-line">
          <div className="idea-paper">
            <p aria-hidden>{words.map((w, i) => (w.marked ? <mark key={i}>{w.text}</mark> : w.text))}{"\u200b"}</p>
            <textarea aria-label="Describe your app" value={text} onChange={(e) => setText(e.target.value.slice(0, 240))} rows={1} spellCheck={false} />
          </div>
            <Button type="submit" variant="primary" size="lg" disabled={!text.trim()}>Design this</Button>
          </div>
        </form>

        {columns ? (
          <div className={cx("idea-result", seen && "seen")} key={known.short}>
            <Fan count={columns.length} />
            <ol className="idea-columns">
              {columns.map((c, i) => (
                <li key={c.title} style={{ "--c": i }}>
                  <h3>{c.title} <span>{c.all.length}</span></h3>
                  <ul className={c.mono ? "mono" : undefined}>
                    {c.all.slice(0, ROWS).map((x, j) => <li key={x.id} style={{ "--r": j }} title={c.name(x)}>{c.name(x)}</li>)}
                    {c.all.length > ROWS && <li className="more" style={{ "--r": ROWS }}>and {c.all.length - ROWS} more</li>}
                  </ul>
                </li>
              ))}
            </ol>
            <div className="idea-plan"><Plan bp={known.bp} arriving={seen} /></div>
            <p className="idea-note">This is the finished {known.bp.project.name} blueprint, shortened. You can open all of it below.</p>
          </div>
        ) : (
          <div className="idea-result seen">
            <div className="idea-plan wide" key={sketch.components.map((c) => c.id).join()}><Plan bp={sketch} arriving /></div>
            <p className="idea-note">A first guess from the words you used. The full design, with data, API, flows and checks, is written when you press Design this.</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** Lines from the sentence to each column. */
function Fan({ count }) {
  return (
    <svg className="idea-fan" viewBox="0 0 1000 90" preserveAspectRatio="none" aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        const x = (1000 / count) * i + 8;
        return <path key={i} d={`M8 0C8 60 ${x} 20 ${x} 90`} vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
  );
}
