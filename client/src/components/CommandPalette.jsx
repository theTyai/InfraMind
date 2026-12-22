import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  Search,
  LayoutDashboard,
  FolderKanban,
  Plus,
  Sun,
  Moon,
  FileText,
  LayoutTemplate,
  Activity,
  Settings,
  Folder,
  CornerDownLeft
} from "lucide-react";
import { fuzzyFilter } from "../lib/fuzzy";
import { useAuth, useTheme } from "../context/AppContext";
import { Projects } from "../lib/api";
import { cx } from "../lib/format";
import { Over } from "./Motion";

const PaletteCtx = createContext(null);
export const useCommandPalette = () => useContext(PaletteCtx);

/** Register contextual commands while a component is mounted. */
export function useCommands(key, cmds) {
  const { register } = useCommandPalette();
  useEffect(() => register(key, cmds), [key, cmds, register]);
}

export function CommandPaletteProvider({ children }) {
  const [isOpen, setOpen] = useState(false);
  const [sets, setSets] = useState({});
  const register = useCallback((key, cmds) => {
    setSets(s => ({ ...s, [key]: cmds }));
    return () =>
      setSets(s => {
        const n = { ...s };
        delete n[key];
        return n;
      });
  }, []);
  useEffect(() => {
    const h = e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(o => !o);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  const value = useMemo(() => ({ open: () => setOpen(true), register }), [register]);
  return (
    <PaletteCtx.Provider value={value}>
      {children}
      {createPortal(
        <Over open={isOpen} onClose={() => setOpen(false)} place="palette-place">
          <Palette contextual={Object.values(sets).flat()} onClose={() => setOpen(false)} />
        </Over>,
        document.body
      )}
    </PaletteCtx.Provider>
  );
}

function Palette({ contextual, onClose }) {
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const [projects, setProjects] = useState([]);
  const nav = useNavigate();
  const { user } = useAuth();
  const { theme, toggle } = useTheme();
  const list = useRef(null);

  useEffect(() => {
    if (!user) return;
    Projects.list({ limit: 30 })
      .then(r => setProjects(r.projects))
      .catch(() => {});
  }, [user]);

  const global = useMemo(() => {
    const go = to => () => nav(to);
    const base = [
      {
        id: "theme",
        title: `Switch to ${theme === "dark" ? "light" : "dark"} theme`,
        group: "Preferences",
        icon: theme === "dark" ? <Sun /> : <Moon />,
        keywords: "theme dark light mode",
        run: toggle
      },
      { id: "docs", title: "Open documentation", group: "Navigation", icon: <FileText />, run: go("/docs") }
    ];
    if (!user) return [...base, { id: "signin", title: "Sign in", group: "Navigation", icon: <LayoutDashboard />, run: go("/signin") }];
    return [
      {
        id: "new",
        title: "Create blueprint",
        group: "Actions",
        icon: <Plus />,
        keywords: "new project",
        shortcut: "N",
        run: go("/app/new")
      },
      { id: "dash", title: "Go to dashboard", group: "Navigation", icon: <LayoutDashboard />, run: go("/app") },
      { id: "projects", title: "Open projects", group: "Navigation", icon: <FolderKanban />, run: go("/app/projects") },
      { id: "templates", title: "Browse templates", group: "Navigation", icon: <LayoutTemplate />, run: go("/app/templates") },
      { id: "activity", title: "Recent activity", group: "Navigation", icon: <Activity />, run: go("/app/activity") },
      { id: "settings", title: "Settings", group: "Navigation", icon: <Settings />, run: go("/app/settings") },
      ...projects.map(p => ({
        id: `p:${p.id}`,
        title: p.name,
        group: "Projects",
        icon: <Folder />,
        hint: p.headVersion ? `v${p.headVersion}` : "draft",
        keywords: `open project ${p.description}`,
        run: go(`/app/p/${p.id}`)
      })),
      ...base
    ];
  }, [user, projects, theme, toggle, nav]);

  const all = useMemo(() => [...contextual, ...global], [contextual, global]);
  const results = useMemo(() => fuzzyFilter(all, q, c => `${c.title} ${c.group} ${c.keywords || ""} ${c.hint || ""}`, 60), [all, q]);
  useEffect(() => setIndex(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const run = c => {
    onClose();
    setTimeout(c.run, 0);
  };
  const onKey = e => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex(i => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex(i => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && results[index]) {
      e.preventDefault();
      run(results[index]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  let lastGroup = "";
  return (
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input">
          <Search />
          <input
            autoFocus
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder="Search pages, items and projects…"
            aria-label="Search commands"
            aria-controls="palette-list"
            aria-activedescendant={results[index] ? `cmd-${index}` : undefined}
            role="combobox"
            aria-expanded="true"
          />
          <span className="kbd">Esc</span>
        </div>
        <div className="palette-list" id="palette-list" ref={list} role="listbox">
          {results.length === 0 && <div className="palette-empty">No matches for “{q}”.</div>}
          {results.map((c, i) => {
            const header = c.group !== lastGroup ? (lastGroup = c.group) : null;
            return (
              <div key={c.id}>
                {header && <div className="palette-group">{header}</div>}
                <div
                  id={`cmd-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === index}
                  className={cx("palette-item", i === index && "active")}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(c)}
                >
                  <span className="pi-icon">{c.icon}</span>
                  <span className="grow truncate">{c.title}</span>
                  {c.hint && <span className="pi-hint">{c.hint}</span>}
                  {c.shortcut && <span className="kbd">{c.shortcut}</span>}
                  {i === index && <CornerDownLeft className="pi-enter" />}
                </div>
              </div>
            );
          })}
        </div>
        <div className="palette-foot">
          <span>
            <span className="kbd">↑</span>
            <span className="kbd">↓</span> navigate
          </span>
          <span>
            <span className="kbd">↵</span> run
          </span>
          <span>
            <span className="kbd">Ctrl</span>
            <span className="kbd">K</span> toggle
          </span>
        </div>
      </div>
  );
}
