import { useMemo, useState } from "react";
import { Boxes, Sparkles } from "lucide-react";
import { lldMarkdown, stackOf } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Button, EmptyState, SearchInput } from "../../components/ui";
import { LAYER_ONE, LayerIcon } from "../../components/diagram/LayerIcon";
import { TechIcon } from "../../components/diagram/TechIcon";
import { Source, hasRules, useDetail } from "./parts";
import { fuzzyScore } from "../../lib/fuzzy";
import { plural } from "../../lib/format";
import { usePaper } from "../documents/paper";

const MOST = 8; // modules in one question to the AI

/** Every module of every part, and how much of its inside has been written down. */
export function ModulesPage() {
  const { blueprint: bp, modules, go } = useWorkspace();
  const detail = useDetail();
  const [q, setQ] = useState("");
  usePaper([{ name: "docs/lld.md", label: "Low-level design (Markdown)", text: () => lldMarkdown(bp, modules) }], [bp, modules]);
  const [picked, setPicked] = useState(() => new Set());
  const parts = useMemo(
    () =>
      bp.components
        .map(c => ({
          c,
          stack: stackOf(bp, c),
          list: modules.filter(m => m.component === c.id && (!q.trim() || fuzzyScore(q, `${m.name} ${m.file} ${m.methods.map(x => x.name).join(" ")}`) > 0))
        }))
        .filter(p => p.list.length),
    [bp, modules, q]
  );
  const old = modules.filter(m => m.outdated.length && hasRules(m));
  const services = modules.filter(m => ["service", "job"].includes(m.layer));
  const written = services.filter(m => m.written).length;
  if (!modules.length) return <EmptyState icon={<Boxes />} title="No modules yet" body="Modules are worked out from the API and the data. Add an endpoint to a part and its modules appear here." />;
  const toggle = id =>
    setPicked(s => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.size < MOST && next.add(id);
      return next;
    });
  const suggest = () => setPicked(new Set([...old, ...services.filter(m => !m.written && hasRules(m))].slice(0, MOST).map(m => m.id)));
  return (
    <article className="doc-page">
      <header className="doc-head">
        <div className="grow">
          <h2>Modules</h2>
          <p>
            {plural(modules.length, "module")} with {plural(modules.reduce((n, m) => n + m.methods.length, 0), "function")}, worked out from the API contracts, the data and the connections. {written} of {services.length} services
            have their steps written down.
          </p>
        </div>
        <SearchInput placeholder="Find a module or function" value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ("")} aria-label="Find a module or function" />
      </header>
      <div className="ai-bar">
        <Sparkles aria-hidden />
        <p>
          {picked.size ? `${plural(picked.size, "module")} picked. ` : "Have the AI write the steps, edge cases and rollback of a service. "}
          {detail.why || "You see the proposal before anything is saved."}
        </p>
        {detail.canAsk && !picked.size && (
          <Button size="sm" onClick={suggest}>
            Pick {old.length ? "outdated and unwritten ones" : "unwritten ones"}
          </Button>
        )}
        {detail.canAsk && picked.size > 0 && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
              Clear
            </Button>
            <Button size="sm" variant="primary" loading={detail.busy === "write"} onClick={() => detail.write([...picked])}>
              Write implementation detail
            </Button>
          </>
        )}
      </div>
      {parts.map(({ c, stack, list }) => (
        <section key={c.id} className="module-part">
          <h3>
            <TechIcon technology={c.technology} kind={c.kind} size={17} />
            {c.name}
            <code>{c.technology || stack.label}</code>
            <span className="grow" />
            <button className="link-btn" onClick={() => go("lld", "classes", { at: c.id })}>
              Diagram
            </button>
            <button className="link-btn" onClick={() => go("architecture", "topology", { level: "component", at: c.id })}>
              On the map
            </button>
          </h3>
          <ul>
            {list.map(m => (
              <li key={m.id} className={m.outdated.length ? "old" : undefined}>
                {detail.canAsk && hasRules(m) && (
                  <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m.id)} disabled={!picked.has(m.id) && picked.size >= MOST} aria-label={`Pick ${m.name}`} />
                )}
                <button onClick={() => go("lld", "modules", { at: m.id })}>
                  <LayerIcon layer={m.layer} size={16} />
                  <strong>{m.name}</strong>
                  <span className="muted">{LAYER_ONE[m.layer]}</span>
                  <code className="hide-sm">{m.file}</code>
                  <span className="module-size">{m.methods.length ? plural(m.methods.length, "function") : "data shape"}</span>
                </button>
                {m.outdated.length ? <span className="says-old">Out of date</span> : <Source of={m.source} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!parts.length && <p className="muted">No module or function has that name.</p>}
    </article>
  );
}
