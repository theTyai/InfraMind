import { useMemo } from "react";
import { DOCUMENT_GROUPS, designDocuments } from "@systemwright/engine";
import { useWorkspace } from "./WorkspaceContext";
import { PAGES } from "./pages";

/** The address of a design document, as arguments for `go`. */
export function addressOf(doc) {
  const [kind, item] = [doc.id.slice(0, doc.id.indexOf("/")), doc.id.slice(doc.id.indexOf("/") + 1)];
  return {
    hld: ["hld", item],
    module: ["lld", "modules", { at: item }],
    class: ["lld", "classes", { at: item }],
    sequence: ["lld", "sequences", { at: item }],
    api: ["lld", "sequences", { at: item }],
    state: ["lld", "states", { at: item }],
    data: ["architecture", "database"]
  }[kind];
}
const GROUP_PAGE = { hld: "hld", module: "modules", class: "classes", sequence: "sequences", state: "states", api: "api", data: "database" };

/** Opens one design document. */
export function DocLink({ doc, note }) {
  const { go, select } = useWorkspace();
  const Icon = PAGES[GROUP_PAGE[doc.group]].icon;
  return (
    <button
      className="ref doc-link"
      onClick={() => {
        if (doc.group === "data") select(doc.id.slice(5), { quiet: true });
        go(...addressOf(doc));
      }}
    >
      <Icon className="ref-icon" aria-hidden />
      <span className="truncate">{doc.title}</span>
      {note}
    </button>
  );
}

const cache = new WeakMap();
const documentsOf = (bp, modules) => {
  if (!cache.has(bp)) cache.set(bp, designDocuments(bp, modules));
  return cache.get(bp);
};

/** Every design document that mentions an item, by kind. */
export function DocumentLinks({ id }) {
  const { blueprint, modules } = useWorkspace();
  const docs = useMemo(() => documentsOf(blueprint, modules).filter(d => d.refs.includes(id) && d.group !== "api"), [blueprint, modules, id]);
  if (!docs.length) return null;
  return (
    <section className="insp-section">
      <h4>Documents that mention it ({docs.length})</h4>
      {DOCUMENT_GROUPS.filter(g => docs.some(d => d.group === g.id)).map(g => {
        const own = docs.filter(d => d.group === g.id);
        return (
          <details key={g.id} className="insp-docs" open={docs.length < 9}>
            <summary>
              {g.label} <span className="count">{own.length}</span>
            </summary>
            {own.map(d => (
              <DocLink key={d.id} doc={d} note={d.outdated && <span className="says-old">Out of date</span>} />
            ))}
          </details>
        );
      })}
    </section>
  );
}
