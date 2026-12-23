import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Sparkles } from "lucide-react";
import { VIEW_LEVELS } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { GROUPS, LEVEL_ICON, PAGES } from "../pages";
import { LAYER_ONE, LayerIcon } from "../../components/diagram/LayerIcon";
import { TechIcon } from "../../components/diagram/TechIcon";
import { MethodBadge } from "../../components/ui";
import { cx } from "../../lib/format";

const STORE = "im-nav-open";

/** What opens underneath a page: its sections, its diagrams, or its modules by part. */
function childrenOf(page, w) {
  const { blueprint: bp, modules } = w;
  const open = (ws, sub, extra) => () => w.go(ws, sub, extra);
  if (page === "topology")
    return VIEW_LEVELS.map(l => {
      const I = LEVEL_ICON[l.id];
      return { id: `topology/${l.id}`, label: l.label, icon: <I />, current: w.page === "topology" && (w.level || "container") === l.id, open: open("architecture", "topology", { level: l.id }) };
    });
  const parts = bp.components.filter(c => modules.some(m => m.component === c.id));
  if (page === "modules")
    return parts.map(c => ({
      id: `modules/${c.id}`,
      label: c.name,
      icon: <TechIcon technology={c.technology} kind={c.kind} />,
      children: modules
        .filter(m => m.component === c.id)
        .map(m => ({
          id: `modules/${m.id}`,
          label: m.name,
          mono: true,
          title: `${m.name}, ${LAYER_ONE[m.layer]}, ${m.file}`,
          icon: <LayerIcon layer={m.layer} />,
          mark: m.outdated.length ? "old" : m.written && m.source === "recommended" ? "ai" : null,
          current: w.page === "modules" && w.at === m.id,
          open: open("lld", "modules", { at: m.id })
        }))
    }));
  if (page === "classes") return parts.map(c => ({ id: `classes/${c.id}`, label: c.name, icon: <TechIcon technology={c.technology} kind={c.kind} />, current: w.page === "classes" && w.at === c.id, open: open("lld", "classes", { at: c.id }) }));
  const flows = sub => bp.workflows.map(f => ({ id: `${sub}/${f.id}`, label: f.name, icon: null, current: w.page === sub && w.at === f.id, open: open("lld", sub, { at: f.id }) }));
  if (page === "states") return flows("states");
  if (page === "sequences")
    return [
      { id: "sequences/flows", label: "Workflows", children: flows("sequences") },
      {
        id: "sequences/requests",
        label: "Requests",
        children: bp.endpoints.map(e => ({ id: `sequences/${e.id}`, label: e.path, mono: true, title: e.summary, icon: <MethodBadge method={e.method} />, current: w.page === "sequences" && w.at === e.id, open: open("lld", "sequences", { at: e.id }) }))
      }
    ];
  return null;
}

/** The pages of a project as a tree. Every document is at most three clicks away. */
export function Navigator({ onOpened }) {
  const w = useWorkspace();
  const [open, setOpen] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(STORE) || "") || {};
    } catch {
      return { modules: true };
    }
  });
  useEffect(() => localStorage.setItem(STORE, JSON.stringify(open)), [open]);
  const { report } = w;
  const problems = report.counts.errors || report.counts.warnings;
  const old = useMemo(() => w.modules.filter(m => m.outdated.length).length, [w.modules]);

  const run = act => () => {
    act();
    onOpened?.();
  };
  const branch = (nodes, depth) =>
    nodes.map(n => {
      const isOpen = n.children && (open[n.id] ?? n.children.some(c => c.current));
      return (
        <li key={n.id} role="none">
          <button
            role="treeitem"
            aria-expanded={n.children ? Boolean(isOpen) : undefined}
            aria-current={n.current ? "page" : undefined}
            className={cx("nav-row", n.current && "current")}
            style={{ "--depth": depth }}
            title={n.title || n.label}
            onClick={n.children ? () => setOpen(o => ({ ...o, [n.id]: !isOpen })) : run(n.open)}
          >
            {n.children ? <ChevronRight className={cx("chev", isOpen && "open")} aria-hidden /> : <span className="chev" />}
            {n.icon}
            <span className={cx("truncate", n.mono && "mono")}>{n.label}</span>
            {n.mark === "ai" && <Sparkles className="nav-ai" aria-label="Detail written by the AI" />}
            {n.mark === "old" && <span className="sev-dot sev-warning" aria-label="Written detail is out of date" />}
          </button>
          {isOpen && <ul role="group">{branch(n.children, depth + 1)}</ul>}
        </li>
      );
    });

  const onKey = e => {
    if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(e.key)) return;
    const rows = [...e.currentTarget.querySelectorAll(".nav-row")];
    const row = e.target.closest(".nav-row");
    const i = rows.indexOf(row);
    e.preventDefault();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    else if (row) {
      const twist = row.matches("[aria-expanded]") ? row : row.parentElement.querySelector(".nav-twist");
      if (twist && (twist.getAttribute("aria-expanded") === "true") === (e.key === "ArrowLeft")) twist.click();
    }
  };

  return (
    <nav className="nav-tree" aria-label="Project pages" onKeyDown={onKey}>
      {GROUPS.map(g => (
        <section key={g.label} aria-label={g.label}>
          <h2>{g.label}</h2>
          <ul role="tree" aria-label={g.label}>
            {g.pages.map(id => {
              const P = PAGES[id];
              const kids = childrenOf(id, w);
              const isOpen = kids && open[id];
              const current = w.page === id;
              return (
                <li key={id} role="none">
                  <div className={cx("nav-page", current && "current")}>
                    {kids ? (
                      <button className="nav-twist" tabIndex={-1} aria-label={`${isOpen ? "Close" : "Open"} ${P.label}`} aria-expanded={Boolean(isOpen)} onClick={() => setOpen(o => ({ ...o, [id]: !isOpen }))}>
                        <ChevronRight className={cx("chev", isOpen && "open")} aria-hidden />
                      </button>
                    ) : (
                      <span className="nav-twist" />
                    )}
                    <button role="treeitem" className="nav-row" title={P.about} aria-current={current && !w.at ? "page" : undefined} onClick={run(() => w.go(P.ws, P.sub))}>
                      <P.icon aria-hidden />
                      <span className="truncate">{P.label}</span>
                      {id === "validate" && problems > 0 && (
                        <span className={cx("nav-count", report.counts.errors > 0 && "bad")} aria-label={`${problems} to review`}>
                          {problems}
                        </span>
                      )}
                      {id === "modules" && old > 0 && (
                        <span className="nav-count" aria-label={`${old} out of date`}>
                          {old}
                        </span>
                      )}
                    </button>
                  </div>
                  {isOpen && <ul role="group">{branch(kids, 1)}</ul>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );
}
