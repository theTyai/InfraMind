import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FlaskConical, FunctionSquare, Spline } from "lucide-react";
import { KIND_LABEL, traceOf } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { ITEM_LABEL } from "../Ref";
import { PAGES } from "../pages";
import { useCode } from "./CodeContext";
import { FileIcon } from "./FileIcon";
import { Standing, factsOf } from "./Standing";
import { EmptyState, MethodBadge, SearchInput } from "../../components/ui";
import { fuzzyScore } from "../../lib/fuzzy";
import { cx, plural } from "../../lib/format";

const SETS = ["endpoints", "requirements", "workflows", "collections", "components", "modules", "decisions"];
const nameOf = x => (x.path && x.method ? x.path : x.name || x.title);

/** Where each design document opens for one item. */
export const documentPlace = (doc, id, text) =>
  ({
    hld: ["hld", { Requirements: "requirements", Components: "components", Communication: "communication", Data: "data", Decisions: "decisions" }[text]],
    lld: ["lld", "modules", id.startsWith("MOD-") ? { at: id } : {}],
    api: ["architecture", "api", { at: id }],
    data: ["architecture", "database", { at: id }],
    sequence: ["lld", "sequences", { at: id }],
    workflows: ["architecture", "workflows", { at: id }],
    classes: ["lld", "classes"],
    testing: ["tests"]
  })[doc];
const DOC_PAGE = { hld: "hld", lld: "modules", api: "api", data: "database", sequence: "sequences", workflows: "workflows", classes: "classes", testing: "tests" };
/** The document that describes what a kind of file does. */
const DOC_OF = { model: "data", repository: "data", seed: "data", route: "api", validator: "api", controller: "api", api: "api", page: "api", service: "lld", policy: "lld", integration: "sequence", job: "sequence", workflow: "workflows" };
const MOST = 14;

/** One item of the design, followed through its documents, files and functions to the tests that check it. */
export function TraceView() {
  const { blueprint: bp, modules, at, go, graph } = useWorkspace();
  const { impl } = useCode();
  const [q, setQ] = useState("");
  const sets = useMemo(() => SETS.map(key => [key, key === "modules" ? modules : bp[key]]).filter(([, list]) => list.length), [bp, modules]);
  const all = useMemo(() => new Set(sets.flatMap(([, list]) => list.map(x => x.id))), [sets]);
  const id = all.has(at) ? at : (bp.endpoints.find(e => e.method === "POST") || bp.endpoints[0] || bp.collections[0] || bp.components[0])?.id;
  if (!id) return <EmptyState icon={<Spline />} title="Nothing to follow yet" body="Add an endpoint or a requirement to the blueprint, and you can follow it from here to the test that checks it." />;
  const node = graph.index.get(id);
  return (
    <div className="trace-view">
      <aside className="trace-pick" aria-label="Items of the design">
        <SearchInput placeholder="Find an item" value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ("")} aria-label="Find an item" />
        <div className="trace-sets">
          {sets.map(([key, list]) => {
            const shown = list.filter(x => !q.trim() || fuzzyScore(q, `${nameOf(x)} ${x.method || ""} ${x.id}`) > 0);
            const here = list.some(x => x.id === id);
            return (
              shown.length > 0 && (
                <details key={key} open={Boolean(q.trim()) || here}>
                  <summary>
                    {ITEM_LABEL[key].many} <span className="count">{shown.length}</span>
                  </summary>
                  {shown.map(x => (
                    <button key={x.id} className="code-row" aria-current={x.id === id} title={x.summary || x.description || x.id} onClick={() => go("code", "trace", { at: x.id })}>
                      {x.method && <MethodBadge method={x.method} />}
                      <span className={cx("truncate", (x.method || key === "modules" || key === "collections") && "mono")}>{nameOf(x)}</span>
                    </button>
                  ))}
                </details>
              )
            );
          })}
        </div>
      </aside>
      <Chain key={id} id={id} node={node} bp={bp} impl={impl} />
    </div>
  );
}

function Chain({ id, node, bp, impl }) {
  const { go, select } = useWorkspace();
  const { standing, byPath } = useCode();
  const t = useMemo(() => traceOf(bp, impl, id), [bp, impl, id]);
  const { columns, edges, left } = useMemo(() => {
    const docs = t.documents.map(d => ({ key: `d:${d.doc}:${d.text}`, ...d }));
    const own = t.files.filter(f => f.functions.length);
    const files = (own.length ? own : t.files).slice(0, MOST);
    const fns = files.flatMap(f => f.functions.map(fn => ({ key: `x:${f.path}:${fn.name}`, file: f, fn }))).slice(0, MOST + 6);
    const tests = t.tests.slice(0, MOST);
    const lines = [];
    for (const d of docs) lines.push(["e", d.key]);
    for (const f of files) {
      const doc = docs.find(d => d.doc === DOC_OF[f.kind]) || docs.at(-1);
      lines.push([doc?.key || "e", `f:${f.path}`]);
    }
    for (const x of fns) lines.push([`f:${x.file.path}`, x.key]);
    for (const s of tests) {
      const hit = fns.filter(x => x.fn.endpoint && s.covers.includes(x.fn.endpoint) && ["service", "controller", "workflow"].includes(x.file.kind));
      const from = hit.filter(x => x.file.kind === "service");
      const ends = (from.length ? from : hit).map(x => x.key);
      if (ends.length) ends.forEach(k => lines.push([k, `t:${s.file}:${s.name}`]));
      else files.filter(f => s.files.includes(f.path) && f.kind !== "platform").slice(0, 2).forEach(f => lines.push([fns.find(x => x.file === f)?.key || `f:${f.path}`, `t:${s.file}:${s.name}`]));
    }
    return { columns: { docs, files, fns, tests }, edges: lines, left: { files: t.files.length - files.length, tests: t.tests.length - tests.length } };
  }, [t]);

  // The way a pointed-at box is connected, in both directions.
  const [over, setOver] = useState(null);
  const lit = useMemo(() => {
    if (!over) return null;
    const out = new Set([over]);
    const walk = (from, a, b) => edges.forEach(e => e[a] === from && !out.has(e[b]) && (out.add(e[b]), walk(e[b], a, b)));
    walk(over, 0, 1);
    walk(over, 1, 0);
    return out;
  }, [over, edges]);

  const box = useRef(null);
  const [paths, setPaths] = useState({ w: 0, h: 0, list: [] });
  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const o = el.getBoundingClientRect();
    const place = new Map([...el.querySelectorAll("[data-key]")].map(n => [n.dataset.key, n.getBoundingClientRect()]));
    setPaths({
      w: el.scrollWidth,
      h: el.scrollHeight,
      list: edges
        .filter(([a, b]) => place.has(a) && place.has(b))
        .map(([a, b]) => {
          const p = place.get(a), r = place.get(b);
          const x1 = p.right - o.left + el.scrollLeft, y1 = p.top + p.height / 2 - o.top + el.scrollTop, x2 = r.left - o.left + el.scrollLeft, y2 = r.top + r.height / 2 - o.top + el.scrollTop;
          const bend = Math.max(14, (x2 - x1) / 2);
          return { a, b, d: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` };
        })
    });
  }, [edges]);
  useLayoutEffect(() => {
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [measure]);

  const point = key => ({ "data-key": key, className: cx("tb", lit && (lit.has(key) ? "lit" : "dim")), onMouseEnter: () => setOver(key), onMouseLeave: () => setOver(null), onFocus: () => setOver(key), onBlur: () => setOver(null) });
  const a = node.artifact;
  return (
    <section className="trace-stage" aria-label="From the design to its tests">
      <header>
        <h2 className={cx(a.method && "mono")}>
          {a.method && <MethodBadge method={a.method} />} {nameOf(a) || node.name}
        </h2>
        <p>{a.summary || a.description || a.decision || a.responsibility}</p>
        <p className="trace-sum">
          {plural(t.documents.length, "document")}, {plural(t.files.length, "file")}, {plural(columns.fns.length, "function")} and {plural(t.tests.filter(x => !x.planned).length, "test")}
          {t.tests.some(x => x.planned) && `, with ${t.tests.filter(x => x.planned).length} still to write`}.
        </p>
      </header>
      <div className="trace-columns" ref={box} style={{ "--n": 5 }}>
        <svg className="trace-lines" width={paths.w} height={paths.h} aria-hidden>
          {paths.list.map(p => (
            <path key={`${p.a}>${p.b}`} d={p.d} className={cx(lit && (lit.has(p.a) && lit.has(p.b) ? "lit" : "dim"))} />
          ))}
        </svg>
        <Column title="Design">
          <button {...point("e")} onClick={() => select(id)}>
            <span>{ITEM_LABEL[node.collection].one}</span>
            <strong className={a.method ? "mono" : undefined}>{nameOf(a) || node.name}</strong>
          </button>
        </Column>
        <Column title="Documents">
          {columns.docs.map(d => {
            const Icon = PAGES[DOC_PAGE[d.doc]].icon;
            return (
              <button key={d.key} {...point(d.key)} onClick={() => go(...documentPlace(d.doc, id, d.text))}>
                <Icon aria-hidden />
                <strong>{d.text}</strong>
              </button>
            );
          })}
        </Column>
        <Column title="Files" more={left.files}>
          {columns.files.map(f => (
            <button key={f.path} {...point(`f:${f.path}`)} title={`${f.path}. ${f.about}`} onClick={() => go("code", "files", { at: f.path })}>
              <FileIcon kind={f.kind} />
              <span>{KIND_LABEL[f.kind]}</span>
              <strong className="mono">{f.path.split("/").pop()}</strong>
              {byPath.has(f.path) && factsOf(byPath.get(f.path), standing).filter(x => x !== "generated").slice(0, 1).map(x => <Standing key={x} of={x} mark />)}
            </button>
          ))}
        </Column>
        <Column title="Functions">
          {columns.fns.map(x => (
            <button key={x.key} {...point(x.key)} title={`${x.fn.name} in ${x.file.path}`} onClick={() => go("code", "files", { at: x.file.path, fn: x.fn.name })}>
              <FunctionSquare aria-hidden />
              <strong className="mono">{x.fn.name}</strong>
            </button>
          ))}
        </Column>
        <Column title="Tests" more={left.tests}>
          {columns.tests.map(s => (
            <button key={`${s.file}:${s.name}`} {...point(`t:${s.file}:${s.name}`)} title={`${s.name}, in ${s.file}`} onClick={() => go("code", "files", { at: s.file, fn: s.name })}>
              <FlaskConical aria-hidden />
              <strong>{s.name}</strong>
              {s.planned && <span className="says-old">To write</span>}
            </button>
          ))}
          {!columns.tests.length && <p className="muted">No test checks this yet.</p>}
        </Column>
      </div>
      {t.decisions.length > 0 && (
        <div className="trace-open">
          <h3>For you to decide here</h3>
          <ul>
            {t.decisions.map(d => (
              <li key={d.id}>
                <button className="link-btn" onClick={() => go("code", "files", { at: d.file, fn: d.fn })}>
                  {d.title}
                </button>
                <p>{d.text}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const Column = ({ title, more, children }) => (
  <div className="trace-col">
    <h3>{title}</h3>
    {children}
    {more > 0 && <p className="muted">{plural(more, "more")}</p>}
  </div>
);
