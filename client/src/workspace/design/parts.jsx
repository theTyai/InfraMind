import { useState } from "react";
import { CircleDashed, FileCheck2, Lightbulb, Sigma, Sparkles } from "lucide-react";
import { PROVENANCE, stampModules } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Projects } from "../../lib/api";
import { useAuth, useToast } from "../../context/AppContext";
import { cx } from "../../lib/format";

const ICON = { specified: FileCheck2, inferred: Sigma, recommended: Lightbulb, undefined: CircleDashed };

/** Where a statement comes from. Written in the blueprint, worked out from it, only a suggestion, or missing. */
export function Source({ of = "undefined", why, short }) {
  const { label, about } = PROVENANCE[of] || PROVENANCE.undefined;
  const Icon = ICON[of] || CircleDashed;
  return (
    <span className={cx("source", of)} title={why ? `${about} ${why}` : about}>
      <Icon aria-hidden />
      <span className={short ? "sr-only" : undefined}>{label}</span>
    </span>
  );
}

/** Statements, each with its origin and the items it talks about. `hide` leaves out links to where the reader already is. */
export function Says({ items, hide = [], ordered, empty }) {
  if (!items?.length) return empty ? <p className="muted">{empty}</p> : null;
  const List = ordered ? "ol" : "ul";
  return (
    <List className={cx("says", ordered && "ordered")}>
      {items.map((s, i) => {
        const refs = [...new Set(s.refs || [])].filter(id => !hide.includes(id));
        return (
          <li key={i} className={s.source}>
            {ordered && <b className="says-n">{i + 1}</b>}
            <p>
              {s.text}
              {s.outdated && <span className="says-old">Older than the design it describes</span>}
            </p>
            <Source of={s.source} why={s.why} />
            {refs.length > 0 && <Links ids={refs} />}
          </li>
        );
      })}
    </List>
  );
}

/** Links to blueprint items. More than a few are folded away. */
export function Links({ ids, most = 4, navigate }) {
  const [all, setAll] = useState(false);
  if (!ids.length) return null;
  const shown = all || ids.length <= most + 1 ? ids : ids.slice(0, most);
  return (
    <div className="links">
      {shown.map(id => (
        <Ref key={id} id={id} navigate={navigate} />
      ))}
      {shown.length < ids.length && (
        <button className="link-btn" onClick={() => setAll(true)}>
          {ids.length - shown.length} more
        </button>
      )}
    </div>
  );
}

export function Block({ title, count, aside, children, id }) {
  return (
    <section className="doc-block" id={id}>
      <h3>
        {title}
        {count !== undefined && <span className="count">{count}</span>}
        {aside && <span className="grow" />}
        {aside}
      </h3>
      {children}
    </section>
  );
}

/** Opens another page about the same thing, for example a request's sequence diagram. */
export function Jump({ icon: Icon, children, to }) {
  const { go } = useWorkspace();
  return (
    <button className="jump" onClick={() => go(...to)}>
      <Icon aria-hidden />
      {children}
    </button>
  );
}

/** The AI writes about services, where the rules live. The other layers follow from the contracts and the data. */
export const hasRules = m => m.layer === "service" && m.methods.some(x => x.endpoint);

/** Things that change the written detail. The AI only proposes; a person decides on the change page. */
export function useDetail() {
  const w = useWorkspace();
  const { ai } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const canWrite = w.mode === "project" && w.viewingVersion == null;
  const why = w.mode === "demo" ? "Copy this example to your projects to have the AI write detail for it." : !canWrite ? "Go to the current version to change it." : !ai.configured ? "This server has no AI key yet." : null;
  const write = async ids => {
    setBusy("write");
    try {
      const r = await Projects.proposeDesign(w.projectId, ids);
      toast("success", "The AI wrote a proposal", "Nothing is saved until you accept it.");
      w.go("impact", undefined, { at: r.change.id });
    } catch (e) {
      toast("error", "Could not write the detail", e.message);
    } finally {
      setBusy(null);
    }
  };
  /** Says that written text still fits the design as it is now, and saves that as a version. */
  const review = async module => {
    setBusy("review");
    try {
      const { basis } = stampModules(w.blueprint, [module.id]).modules.find(m => m.id === module.id);
      const { change } = await Projects.proposeOps(w.projectId, "manual", `Reviewed ${module.name}`, [{ op: "update", collection: "modules", id: module.id, changes: { basis } }]);
      const { revision } = await Projects.accept(w.projectId, change.id);
      toast("success", `Marked as up to date in version ${revision.version}`);
      await w.onReload();
    } catch (e) {
      toast("error", "Could not save the review", e.message);
    } finally {
      setBusy(null);
    }
  };
  return { canWrite, canAsk: canWrite && ai.configured, why, write, review, busy };
}
export const AiIcon = Sparkles;
