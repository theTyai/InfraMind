import { useEffect, useRef } from "react";
import { ChevronRight, Pin, X } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { PAGES, describeDoc } from "../pages";
import { PaperTools } from "../documents/paper";
import { useContextMenu } from "../../components/ui";
import { AnimatePresence, Mark, Marks, m, SPRING } from "../../components/Motion";
import { cx } from "../../lib/format";

/** The open documents. The one in italics is a preview and makes room for the next. */
export function TabStrip() {
  const { docs, openDoc, closeDoc, closeOthers, pinDoc, graph } = useWorkspace();
  const strip = useRef(null);
  const menu = useContextMenu();
  const current = docs.find(d => d.current)?.key;
  useEffect(() => {
    strip.current?.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [current]);
  return (
    <Marks>
      <div className="doc-tabs" role="tablist" aria-label="Open documents" ref={strip}>
        <AnimatePresence initial={false}>
          {docs.map(d => {
            const { title, icon: Icon, crumbs } = describeDoc(d, graph);
            return (
              <m.div
                key={d.key}
                layout="position"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={SPRING.mark}
                className={cx("doc-tab", d.current && "current", !d.pinned && "preview")}
                onAuxClick={e => e.button === 1 && closeDoc(d.key)}
                onContextMenu={e =>
                  menu.open(e, [
                    { label: d.pinned ? "Let it be replaced" : "Keep open", icon: <Pin />, onSelect: () => pinDoc(d.key) },
                    { label: "Close", icon: <X />, onSelect: () => closeDoc(d.key) },
                    { label: "Close the others", onSelect: () => closeOthers(d.key), disabled: docs.length < 2 }
                  ])
                }
              >
                <button role="tab" aria-selected={d.current} title={`${crumbs.join(" / ")}${d.pinned ? "" : ". Double-click to keep it open."}`} onClick={() => openDoc(d)} onDoubleClick={() => !d.pinned && pinDoc(d.key)}>
                  <Icon aria-hidden />
                  <span>{title}</span>
                </button>
                <button className="doc-close" aria-label={`Close ${title}`} onClick={() => closeDoc(d.key)} disabled={docs.length < 2}>
                  <X />
                </button>
                {d.current && <Mark className="doc-mark" />}
              </m.div>
            );
          })}
        </AnimatePresence>
        {menu.node}
      </div>
    </Marks>
  );
}

/** Where this document sits, with the tools that belong to the page on the right. */
export function Breadcrumbs() {
  const w = useWorkspace();
  const doc = { page: w.page, at: w.workspace === "lld" ? w.at : undefined };
  const { crumbs } = describeDoc(doc, w.graph);
  const P = PAGES[w.page];
  return (
    <div className="ws-crumbs">
      <ol aria-label="Where you are">
        {crumbs.map((c, i) => (
          <li key={i}>
            {i > 0 && <ChevronRight aria-hidden />}
            {i === 1 && crumbs.length > 2 ? (
              <button onClick={() => w.go(P.ws, P.sub)}>{c}</button>
            ) : (
              <span aria-current={i === crumbs.length - 1 ? "page" : undefined}>{c}</span>
            )}
          </li>
        ))}
      </ol>
      <PaperTools />
    </div>
  );
}
