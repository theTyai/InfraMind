import { useState } from "react";
import { Link } from "react-router-dom";
import { DEMOS } from "@systemwright/engine/demos";
import { MethodBadge } from "../../components/ui";
import { FlowChart } from "../../components/flow/FlowChart";
import { cx } from "../../lib/format";
import { Plan } from "./Plan";

const VIEWS = [["system", "System"], ["data", "Data"], ["api", "API"], ["flow", "Workflow"]];

/** Four finished blueprints. The preview is the real thing, only smaller. */
export function Demos() {
  const [slug, setSlug] = useState(DEMOS[0].slug);
  const [view, setView] = useState("system");
  const [focus, setFocus] = useState(null);
  const demo = DEMOS.find((d) => d.slug === slug), bp = demo.blueprint;
  return (
    <section className="demos" id="demos">
      <div className="container">
        <h2>Open one that is already finished</h2>
        <div className="demos-grid">
          <ul className="demos-names">
            {DEMOS.map((d) => (
              <li key={d.slug} className={cx(d.slug === slug && "now")}>
                <button aria-pressed={d.slug === slug} onClick={() => { setSlug(d.slug); setFocus(null); }}>
                  <strong>{d.blueprint.project.name}</strong>
                  <span>{d.tagline}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="demos-stage">
            <div className="demos-bar">
              <div role="group" aria-label="What to show">
                {VIEWS.map(([id, label]) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
              </div>
              <Link className="btn btn-primary" to={`/demo/${slug}`}>Open {bp.project.name}</Link>
            </div>
            <div className={cx("demos-view", view)} key={`${slug}-${view}`} tabIndex={view === "system" ? undefined : 0}>
              {view === "system" && <Plan bp={bp} focus={focus} onPick={(id) => setFocus((f) => (f === id ? null : id))} arriving />}
              {view === "data" && bp.collections.map((c, i) => (
                <div key={c.id} className="demos-table" style={{ "--i": i }}>
                  <h3>{c.name}</h3>
                  <ul>{c.fields.filter((f) => f.name !== "_id").slice(0, 6).map((f) => <li key={f.name}><code>{f.name}</code><span>{f.ref ? `in ${bp.collections.find((x) => x.id === f.ref)?.name}` : f.type.length > 14 ? "one of a list" : f.type}</span></li>)}</ul>
                </div>
              ))}
              {view === "api" && <ul className="demos-api">{bp.endpoints.map((e, i) => <li key={e.id} style={{ "--i": i }}><MethodBadge method={e.method} /><code>{e.path}</code><span>{e.summary}</span></li>)}</ul>}
              {view === "flow" && <FlowChart wf={bp.workflows[0]} />}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
