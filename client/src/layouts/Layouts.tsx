import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, FolderKanban, LayoutTemplate, Activity, BookOpen, LifeBuoy, Settings, Sun, Moon, PanelLeftClose, PanelLeftOpen, Search, Plus, LogOut, Github, Menu } from "lucide-react";
import { Logo } from "../components/common";
import { Button, Dropdown, IconButton, Spinner } from "../components/ui";
import { useAuth, useTheme } from "../context/AppContext";
import { useCommandPalette } from "../components/CommandPalette";
import { cx } from "../lib/format";

// ── Public ──────────────────────────────────────────────────────────────────
export function PublicLayout() {
  const [scrolled, setScrolled] = useState(false);
  const { user } = useAuth();
  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", h, { passive: true });
    return () => window.removeEventListener("scroll", h);
  }, []);
  return (
    <div className="public">
      <header className={cx("public-nav", scrolled && "scrolled")}>
        <Logo />
        <nav aria-label="Primary">
          <a href="/#product">Product</a>
          <a href="/#features">Features</a>
          <a href="/#how">How it works</a>
          <Link to="/docs">Documentation</Link>
        </nav>
        <div className="right">
          {user ? <Link to="/app" className="btn btn-primary">Open workspace</Link> : <>
            <Link to="/signin" className="btn btn-ghost">Sign in</Link>
            <Link to="/signup" className="btn btn-primary">Get started</Link>
          </>}
        </div>
      </header>
      <Outlet />
      <Footer />
    </div>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-grid">
        <div className="stack" style={{ gap: 10 }}>
          <Logo />
          <p className="muted" style={{ maxWidth: 320 }}>The AI proposes, the compiler verifies, the human approves.</p>
        </div>
        <div><h4>Product</h4><a href="/#features">Features</a><a href="/#demos">Live demos</a><Link to="/signup">Get started</Link></div>
        <div><h4>Resources</h4><Link to="/docs">Documentation</Link><a href="https://github.com" target="_blank" rel="noreferrer">GitHub</a><Link to="/docs#contact">Contact</Link></div>
        <div><h4>Legal</h4><Link to="/docs#privacy">Privacy</Link><Link to="/docs#terms">Terms</Link></div>
      </div>
      <div className="container faint" style={{ marginTop: 32, fontSize: 12 }}>© {new Date().getFullYear()} InfraMind</div>
    </footer>
  );
}

// ── Auth (split screen) ─────────────────────────────────────────────────────
export function AuthLayout({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (!loading && user && !loc.pathname.startsWith("/reset-password")) return <Navigate to="/app" replace />;
  return (
    <div className="auth">
      <aside className="auth-brand">
        <Logo />
        <div>
          <h2>Design systems you can defend in review.</h2>
          <p>InfraMind turns requirements into a typed blueprint, then a deterministic compiler checks every reference, route, workflow and security rule before you build.</p>
          <div className="auth-illustration" aria-hidden>
            <MiniCompiler />
          </div>
        </div>
        <div className="faint" style={{ fontSize: 12 }}>Sessions use HttpOnly cookies. Your blueprints are private to your account.</div>
      </aside>
      <main className="auth-form-wrap">{children}</main>
    </div>
  );
}

function MiniCompiler() {
  const rows: [string, string, string][] = [
    ["Graph Integrity", "5/5", "success"], ["Traceability", "3/4", "warning"], ["API Collisions", "5/5", "success"],
    ["Data Reference Integrity", "5/5", "success"], ["Workflow Guard Paths", "7/7", "success"], ["Security & Reliability", "6/7", "warning"]
  ];
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row-between"><span className="section-title">Compiler · CommerceFlow v4</span><span className="badge badge-warning">94%</span></div>
      {rows.map(([n, s, t]) => (
        <div key={n} className="row-between" style={{ fontSize: 12, padding: "6px 8px", background: "var(--surface)", borderRadius: 6 }}>
          <span className="row" style={{ gap: 8 }}><span style={{ width: 6, height: 6, borderRadius: 6, background: `var(--${t})` }} />{n}</span>
          <span className="mono faint">{s}</span>
        </div>
      ))}
    </div>
  );
}

// ── Authenticated app ───────────────────────────────────────────────────────
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div style={{ height: "100%", display: "grid", placeItems: "center" }}><Spinner /></div>;
  if (!user) return <Navigate to={`/signin?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("im-sidebar") === "collapsed");
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, signout } = useAuth();
  const { theme, toggle } = useTheme();
  const palette = useCommandPalette();
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => { localStorage.setItem("im-sidebar", collapsed ? "collapsed" : "open"); }, [collapsed]);
  useEffect(() => setMobileOpen(false), [loc.pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && !/input|textarea|select/i.test(t.tagName) && !t.isContentEditable) nav("/app/new");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [nav]);
  const initials = (user?.displayName || user?.email || "?").split(/[\s@.]/).filter(Boolean).slice(0, 2).map(s => s[0]?.toUpperCase()).join("");
  const item = (to: string, icon: ReactNode, label: string, end = false) => (
    <NavLink to={to} end={end} className={({ isActive }) => cx("nav-item", isActive && "active")} title={collapsed ? label : undefined}>{icon}<span>{label}</span></NavLink>
  );
  return (
    <div className={cx("app", collapsed && "collapsed", mobileOpen && "mobile-open")}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-top">
          <Logo to="/app" compact={collapsed} />
          {!collapsed && <IconButton label="Collapse sidebar" size="sm" onClick={() => setCollapsed(true)}><PanelLeftClose /></IconButton>}
        </div>
        {collapsed && <div className="sidebar-section"><IconButton label="Expand sidebar" onClick={() => setCollapsed(false)}><PanelLeftOpen /></IconButton></div>}
        <div className="sidebar-section">
          <div className="sidebar-label">Workspace</div>
          {item("/app", <LayoutDashboard />, "Overview", true)}
          {item("/app/projects", <FolderKanban />, "My Projects")}
          {item("/app/templates", <LayoutTemplate />, "Templates")}
          {item("/app/activity", <Activity />, "Recent Activity")}
        </div>
        <div className="sidebar-section">
          <div className="sidebar-label">Resources</div>
          {item("/docs", <BookOpen />, "Documentation")}
          {item("/docs#support", <LifeBuoy />, "Help & Support")}
        </div>
        <div className="sidebar-bottom">
          {item("/app/settings", <Settings />, "Settings")}
          <button className="nav-item" onClick={toggle} style={{ border: 0, background: "none" }} title={collapsed ? "Toggle theme" : undefined}>{theme === "dark" ? <Sun /> : <Moon />}<span>{theme === "dark" ? "Light theme" : "Dark theme"}</span></button>
          <Dropdown items={[
            { heading: user?.email || "" },
            { label: "Settings", icon: <Settings />, onSelect: () => nav("/app/settings") },
            { separator: true },
            { label: "Sign out", icon: <LogOut />, danger: true, onSelect: async () => { await signout(); nav("/"); } }
          ]} trigger={p => (
            <button className="user-row" {...p} aria-label="Account menu">
              <span className="avatar">{initials}</span>
              <span className="user-meta"><div className="n truncate">{user?.displayName}</div><div className="e truncate">{user?.email}</div></span>
            </button>
          )} />
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="row">
            <span className="mobile-only"><IconButton label="Open menu" onClick={() => setMobileOpen(o => !o)}><Menu /></IconButton></span>
            <button className="search-trigger" onClick={palette.open} aria-label="Search (Ctrl+K)"><Search /><span>Search or run a command…</span><span className="kbd">Ctrl K</span></button>
          </div>
          <div className="row">
            <a className="icon-btn" href="https://github.com" target="_blank" rel="noreferrer" aria-label="GitHub"><Github /></a>
            <Button variant="primary" size="sm" icon={<Plus />} onClick={() => nav("/app/new")}>New Blueprint</Button>
          </div>
        </header>
        <main className="content" id="main"><Outlet /></main>
      </div>
    </div>
  );
}
