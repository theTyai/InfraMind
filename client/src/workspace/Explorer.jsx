import { useMemo, useState } from "react";
import { ChevronRight, Copy, Crosshair, Eye, GitCompare } from "lucide-react";
import { artifactName } from "@systemwright/engine";
import { useWorkspace } from "./WorkspaceContext";
import { ITEM_LABEL } from "./Ref";
import { TechIcon } from "../components/diagram/TechIcon";
import { LayerIcon } from "../components/diagram/LayerIcon";
import { MethodBadge, SearchInput, useContextMenu } from "../components/ui";
import { copyText } from "../lib/download";
import { fuzzyScore } from "../lib/fuzzy";
import { cx } from "../lib/format";
import { useToast } from "../context/AppContext";

const CATEGORIES = ["requirements", "actors", "components", "collections", "endpoints", "modules", "workflows", "decisions", "tests"].map(key => ({
  key,
  label: ITEM_LABEL[key].many,
  icon: ITEM_LABEL[key].icon
}));

export function Explorer() {
  const { blueprint, modules, report, selection, select, hover, setHover, graph, go } = useWorkspace();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("im-explorer-open") || "") || {};
    } catch {
      return { components: true, endpoints: true, collections: true };
    }
  });
  const toggle = k =>
    setOpen(o => {
      const n = { ...o, [k]: !(o[k] ?? false) };
      localStorage.setItem("im-explorer-open", JSON.stringify(n));
      return n;
    });
  const ctx = useContextMenu();

  const issues = useMemo(() => {
    const m = new Map();
    const rank = { error: 3, warning: 2, info: 1 };
    for (const f of report.findings)
      if (f.artifactId && (!m.get(f.artifactId) || rank[f.severity] > rank[m.get(f.artifactId)])) m.set(f.artifactId, f.severity);
    return m;
  }, [report]);

  const connected = useMemo(() => {
    const id = hover || selection;
    if (!id) return new Set();
    return new Set([...(graph.incoming.get(id) || []).map(e => e.from), ...(graph.outgoing.get(id) || []).map(e => e.to)]);
  }, [hover, selection, graph]);

  const groups = CATEGORIES.map(c => {
    let items = (c.key === "modules" ? modules : blueprint[c.key]).map(a => ({ id: a.id, name: artifactName(a), a }));
    if (q.trim())
      items = items
        .filter(i => fuzzyScore(q, `${i.id} ${i.name}`) > 0)
        .sort((x, y) => fuzzyScore(q, `${y.id} ${y.name}`) - fuzzyScore(q, `${x.id} ${x.name}`));
    if (filter === "issues") items = items.filter(i => issues.has(i.id));
    return { ...c, items };
  });

  const menuFor = id => [
    { label: "Show details", icon: <Eye />, onSelect: () => select(id, { navigate: false }) },
    { label: "Go to it", icon: <Crosshair />, onSelect: () => select(id, { navigate: true }) },
    {
      label: "See what changing this affects",
      icon: <GitCompare />,
      onSelect: () => {
        select(id, { navigate: false });
        go("impact");
      }
    },
    { separator: true },
    {
      label: "Copy ID",
      icon: <Copy />,
      onSelect: async () => {
        await copyText(id);
        toast("success", `Copied ${id}`);
      }
    }
  ];

  const onKey = e => {
    if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
    const nodes = [...e.currentTarget.querySelectorAll("[data-artifact]")];
    const i = nodes.indexOf(document.activeElement);
    const next = nodes[Math.max(0, Math.min(nodes.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  return (
    <div className="explorer">
      <div className="explorer-filter">
        <SearchInput
          placeholder="Filter by name"
          value={q}
          onChange={e => setQ(e.target.value)}
          onClear={() => setQ("")}
          aria-label="Filter items"
        />
        {issues.size > 0 && (
          <label className="checkbox">
            <input type="checkbox" checked={filter === "issues"} onChange={e => setFilter(e.target.checked ? "issues" : "all")} />
            Only items to review ({issues.size})
          </label>
        )}
      </div>
      <div className="explorer-tree" role="tree" aria-label="All items" onKeyDown={onKey}>
        {groups.map(g => {
          const isOpen = q.trim() || filter === "issues" ? true : (open[g.key] ?? false);
          return (
            <div key={g.key} role="group">
              <button className="tree-group" aria-expanded={!!isOpen} onClick={() => toggle(g.key)}>
                <ChevronRight className={cx("chev", isOpen && "open")} />
                <g.icon className="gi" />
                <span>{g.label}</span>
                <span className="count">{g.items.length}</span>
              </button>
              {isOpen &&
                g.items.map(it => {
                  const sev = issues.get(it.id);
                  return (
                    <button
                      key={it.id}
                      role="treeitem"
                      aria-selected={selection === it.id}
                      data-artifact={it.id}
                      className={cx("tree-item", selection === it.id && "selected", connected.has(it.id) && "linked")}
                      onClick={() => select(it.id, { navigate: true })}
                      onMouseEnter={() => setHover(it.id)}
                      onMouseLeave={() => setHover(null)}
                      onContextMenu={e => ctx.open(e, menuFor(it.id))}
                      title={`${it.name} (${it.id})`}
                    >
                      <span className="ti-icon">
                        {g.key === "components" ? <TechIcon technology={it.a.technology} kind={it.a.kind} size={15} /> : g.key === "modules" ? <LayerIcon layer={it.a.layer} /> : g.key === "endpoints" ? null : <g.icon />}
                      </span>
                      {g.key === "endpoints" && <MethodBadge method={it.a.method} />}
                      <span className={cx("truncate grow", ["endpoints", "modules"].includes(g.key) && "mono")}>
                        {g.key === "endpoints" ? it.a.path : it.name}
                      </span>
                      {sev && <span className={`sev-dot sev-${sev}`} aria-label={`${sev} finding`} />}
                    </button>
                  );
                })}
              {isOpen && g.items.length === 0 && <div className="tree-empty">{q || filter === "issues" ? "No matches" : "None"}</div>}
            </div>
          );
        })}
      </div>
      {ctx.node}
    </div>
  );
}
