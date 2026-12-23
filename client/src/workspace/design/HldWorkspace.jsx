import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { PROVENANCE, buildHld, hldMarkdown, systemView, toMermaidER, toMermaidView } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Links, Source } from "./parts";
import { usePaper } from "../documents/paper";
import { InCode, useImplementation } from "../documents/InCode";
import { DiagramFrame } from "../../components/diagram/DiagramFrame";
import { SystemDiagram } from "../../components/diagram/SystemDiagram";
import { EntityDiagram } from "../../components/diagram/EntityDiagram";
import { TechIcon } from "../../components/diagram/TechIcon";
import { useReducedMotion } from "../../lib/motion";
import { cx, plural } from "../../lib/format";

const sourcesIn = section =>
  section.blocks.flatMap(b => (b.type === "statements" ? b.items.map(i => i.source) : b.type === "table" ? b.rows.map(r => r.source) : b.type === "records" ? b.items.flatMap(i => i.parts.flatMap(p => p.items.map(x => x.source))) : []));

const Only = createContext(null);

/** Which section is being read: the last one whose heading has passed the top quarter of the page. */
function useReading(root, ids) {
  const [at, setAt] = useState(ids[0]);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const line = el.getBoundingClientRect().top + el.clientHeight * 0.25;
      let now = ids[0];
      for (const id of ids) if ((el.querySelector(`#hld-${id}`)?.getBoundingClientRect().top ?? Infinity) <= line) now = id;
      if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) now = ids[ids.length - 1];
      setAt(now);
    };
    const onScroll = () => (frame ||= requestAnimationFrame(look));
    el.addEventListener("scroll", onScroll, { passive: true });
    look();
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [root, ids]);
  return at;
}

/** The high-level design as one document. Everything in it is read from the blueprint, nothing is typed in by hand. */
export default function HldWorkspace() {
  const { blueprint: bp, modules, sub, go, mode, viewingVersion, headVersion, report } = useWorkspace();
  const impl = useImplementation();
  const sections = useMemo(() => buildHld(bp, modules), [bp, modules]);
  const ids = useMemo(() => sections.map(s => s.id), [sections]);
  const root = useRef(null);
  const reading = useReading(root, ids);
  const reduced = useReducedMotion();
  const [only, setOnly] = useState(null);
  const counts = useMemo(() => {
    const m = {};
    for (const s of sections.flatMap(sourcesIn)) m[s] = (m[s] || 0) + 1;
    return m;
  }, [sections]);
  usePaper(
    [{ name: "docs/hld.md", label: "High-level design (Markdown)", text: () => hldMarkdown(bp, modules) }, ...impl.files.filter(f => f.path.startsWith("docs/decisions/")).map(f => ({ name: f.path, keep: true, label: `Decision record ${f.path.match(/\d+/)?.[0] || ""}`, text: () => f.content }))],
    [bp, modules, impl]
  );
  // The address names a section. The first one is the top of the page.
  const first = useRef(true);
  useEffect(() => {
    if (first.current && (!sub || sub === ids[0])) {
      first.current = false;
      return;
    }
    root.current?.querySelector(`#hld-${sub || ids[0]}`)?.scrollIntoView?.({ behavior: first.current || reduced ? "auto" : "smooth", block: "start" });
    first.current = false;
  }, [sub, ids, reduced]);
  const open = id => {
    if (id === (sub || ids[0])) root.current?.querySelector(`#hld-${id}`)?.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth", block: "start" });
    else go("hld", id);
  };
  const version = mode === "demo" ? "Example" : `Version ${viewingVersion ?? headVersion}`;
  return (
    <div className="reader" ref={root}>
      <nav className="reader-contents" aria-label="Contents">
        <h2>Contents</h2>
        <ol>
          {sections.map(s => (
            <li key={s.id}>
              <button aria-current={reading === s.id ? "location" : undefined} onClick={() => open(s.id)}>
                <span>{s.number}</span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>
        <select className="select" value={reading} onChange={e => open(e.target.value)} aria-label="Section">
          {sections.map(s => (
            <option key={s.id} value={s.id}>
              {s.number}. {s.title}
            </option>
          ))}
        </select>
      </nav>
      <Only.Provider value={only && counts[only] ? only : null}>
        <article className={cx("reader-page", only && "filtered")}>
          <header className="reader-cover">
            <p className="reader-kind">High-level design</p>
            <h2>{bp.project.name}</h2>
            <dl>
              <div>
                <dt>Describes</dt>
                <dd>{version}</dd>
              </div>
              <div>
                <dt>Checks</dt>
                <dd>
                  {report.counts.errors ? plural(report.counts.errors, "problem") : `${report.counts.passed} of ${report.counts.evaluated} pass`}
                </dd>
              </div>
              <div className="reader-origins">
                <dt>Where the text comes from</dt>
                <dd role="group" aria-label="Show by origin">
                  {Object.entries(PROVENANCE)
                    .filter(([k]) => counts[k])
                    .map(([k, p]) => (
                      <button key={k} aria-pressed={only === k} title={`${p.about} Click to see only these.`} onClick={() => setOnly(only === k ? null : k)}>
                        <Source of={k} />
                        <b>{counts[k]}</b>
                      </button>
                    ))}
                </dd>
              </div>
            </dl>
          </header>
          {sections.map(s => (
            <Section key={s.id} section={s} only={only} />
          ))}
        </article>
      </Only.Provider>
    </div>
  );
}

function Section({ section: s, only }) {
  if (only && !sourcesIn(s).includes(only)) return null;
  return (
    <section className="reader-section" id={`hld-${s.id}`} aria-labelledby={`hld-${s.id}-title`}>
      <h3 id={`hld-${s.id}-title`}>
        <span>{s.number}</span>
        {s.title}
      </h3>
      <p className="reader-about">{s.about}</p>
      {s.blocks.map((b, n) => (
        <HldBlock key={n} block={b} />
      ))}
    </section>
  );
}

/** Statements as running text. Only what is not simply written in the blueprint says where it comes from. */
function Prose({ items, hide = [] }) {
  if (items.length === 1) return <Sentence s={items[0]} hide={hide} as="p" />;
  return (
    <ul className="prose-list">
      {items.map((s, i) => (
        <Sentence key={i} s={s} hide={hide} as="li" />
      ))}
    </ul>
  );
}
function Sentence({ s, hide, as: Tag }) {
  const refs = [...new Set(s.refs || [])].filter(id => !hide.includes(id));
  return (
    <Tag className={cx("sentence", s.source)}>
      {s.text} {s.source !== "specified" && <Source of={s.source} why={s.why} />}
      {refs.length > 0 && <Links ids={refs} most={3} />}
    </Tag>
  );
}

function HldBlock({ block: b }) {
  const only = useContext(Only);
  const keep = list => (only ? list.filter(x => x.source === only) : list);
  if (b.type === "diagram") return only ? null : <HldDiagram block={b} />;
  if (b.type === "statements") {
    const items = keep(b.items);
    if (!items.length) return null;
    return (
      <div className="reader-block">
        <h4>{b.title}</h4>
        <Prose items={items} />
      </div>
    );
  }
  if (b.type === "table") {
    const rows = keep(b.rows);
    if (!rows.length && (only || !b.empty)) return null;
    const mixed = rows.some(r => r.source !== "specified");
    return (
      <div className="reader-block">
        <h4>{b.title}</h4>
        {b.note && <p className="muted">{b.note}</p>}
        {rows.length ? (
          <div className="reader-table">
            <table>
              <thead>
                <tr>
                  {b.columns.map(c => (
                    <th key={c}>{c}</th>
                  ))}
                  {mixed && <th>Origin</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {r.cells.map((c, j) => (
                      <td key={j}>{c?.ref ? <Ref id={c.ref} /> : (c?.text ?? c)}</td>
                    ))}
                    {mixed && (
                      <td>
                        <Source of={r.source} why={r.why} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">{b.empty}</p>
        )}
      </div>
    );
  }
  const records = b.items.map(r => ({ ...r, parts: r.parts.map(p => ({ ...p, items: keep(p.items) })).filter(p => p.items.length) })).filter(r => r.parts.length);
  if (!records.length) return only ? null : <p className="muted">{b.empty}</p>;
  return (
    <div className="records">
      {records.map((r, i) => (
        <Record key={r.ref || i} record={r} first={i === 0} />
      ))}
    </div>
  );
}

function Record({ record: r, first }) {
  const { select } = useWorkspace();
  const [open, setOpen] = useState(first);
  return (
    <details className="record" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>
        {r.kind && <TechIcon technology={r.tech} kind={r.kind} size={18} />}
        <strong>{r.title}</strong>
        {r.tag && <span className="muted">{r.tag}</span>}
        {r.tech && <code className="hide-sm">{r.tech}</code>}
        {r.ref && (
          <button
            className="link-btn"
            onClick={e => {
              e.preventDefault();
              select(r.ref);
            }}
          >
            Details
          </button>
        )}
      </summary>
      {open && (
        <div className="record-body">
          {r.parts.map(p => (
            <div key={p.label} className="record-part">
              <h5>{p.label}</h5>
              <Prose items={p.items} hide={[r.ref]} />
            </div>
          ))}
          {r.kind && r.kind !== "external" && (
            <div className="record-part">
              <h5>In the code</h5>
              <InCode id={r.ref} bare most={5} />
            </div>
          )}
        </div>
      )}
    </details>
  );
}

const LEVEL_OF = { context: "context", container: "container", deployment: "deployment", dataflow: "dataflow" };
/** Drawings are heavy, so each one waits until it is nearly in view, or until the page is printed. */
function HldDiagram({ block }) {
  const { blueprint: bp, modules, select, selection, go } = useWorkspace();
  const place = useRef(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  const show = useCallback(() => setNear(true), []);
  useEffect(() => {
    if (near) return;
    const watch = new IntersectionObserver(es => es.some(e => e.isIntersecting) && show(), { rootMargin: "600px" });
    watch.observe(place.current);
    window.addEventListener("im-print", show);
    return () => {
      watch.disconnect();
      window.removeEventListener("im-print", show);
    };
  }, [near, show]);
  const er = block.view === "er";
  const view = useMemo(() => (er || !near ? null : systemView(bp, block.view, { modules })), [bp, modules, block.view, er, near]);
  if (!near) return <div ref={place} className="reader-wait" />;
  return (
    <DiagramFrame
      title={block.title}
      name={`${bp.project.name} ${block.view}`}
      source={er ? toMermaidER(bp) : toMermaidView(view)}
      tools={
        <button className="link-btn" onClick={() => (er ? go("architecture", "database") : go("architecture", "topology", { level: LEVEL_OF[block.view] }))}>
          {er ? "Open in Data" : "Open on the system map"}
        </button>
      }
      className={cx(er && "tall")}
    >
      {er ? <EntityDiagram bp={bp} onPick={select} picked={selection} /> : <SystemDiagram view={view} onPick={select} picked={selection} />}
    </DiagramFrame>
  );
}
