import { useEffect, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  House,
  FolderKanban,
  LayoutTemplate,
  Activity,
  BookOpen,
  LifeBuoy,
  Settings,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Plus,
  LogOut,
  Menu
} from "lucide-react";
import { Logo, MotionButton } from "../components/common";
import { Button, Dropdown, IconButton, Spinner } from "../components/ui";
import { useAuth, useTheme } from "../context/AppContext";
import { useCommandPalette } from "../components/CommandPalette";
import { cx } from "../lib/format";
import { SystemDrawing } from "../components/Bench";
import { Mark, Marks } from "../components/Motion";
import { DEMOS } from "@systemwright/engine/demos";

const DEMO = DEMOS[1].blueprint;

// ── Public ──────────────────────────────────────────────────────────────────
export function PublicLayout() {
  const [scrolled, setScrolled] = useState(false);
  const { user } = useAuth();
  const { theme, toggle } = useTheme();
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
          <a href="/#how">How it works</a>
          <a href="/#change">What it does</a>
          <a href="/#demos">Examples</a>
          <Link to="/docs">Documentation</Link>
        </nav>
        <div className="right">
          <MotionButton />
          <IconButton className="hide-sm" label={theme === "dark" ? "Light theme" : "Dark theme"} onClick={toggle}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </IconButton>
          {user ? (
            <Link to="/app" className="btn btn-primary">
              Open my projects
            </Link>
          ) : (
            <>
              <Link to="/signin" className="btn btn-ghost">
                Sign in
              </Link>
              <Link to="/signup" className="btn btn-primary">
                Start designing
              </Link>
            </>
          )}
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
        <p className="footer-line">
          The AI suggests.
          <br />
          The checks verify.
          <br />
          You decide.
        </p>
        <nav aria-label="Product">
          <h3>Product</h3>
          <a href="/#how">How it works</a>
          <a href="/#demos">Examples</a>
          <Link to="/signup">Start designing</Link>
        </nav>
        <nav aria-label="Help">
          <h3>Help</h3>
          <Link to="/docs">Documentation</Link>
          <Link to="/docs#contact">Contact</Link>
          <a href="https://github.com" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
        <nav aria-label="Legal">
          <h3>Legal</h3>
          <Link to="/docs#privacy">Privacy</Link>
          <Link to="/docs#terms">Terms</Link>
        </nav>
      </div>
      <div className="footer-name" aria-hidden>
        <svg viewBox="0 0 1200 176" preserveAspectRatio="xMidYMax meet">
          <path className="footer-wire" pathLength="1" d="M-20 40C180 210 330 -40 560 84S960 210 1220 30" />
          <text x="600" y="172" textAnchor="middle" textLength="1160" lengthAdjust="spacingAndGlyphs">
            Systemwright
          </text>
        </svg>
      </div>
      <div className="container footer-end">© {new Date().getFullYear()} Systemwright</div>
    </footer>
  );
}

// ── Auth (split screen) ─────────────────────────────────────────────────────
export function AuthLayout({ children }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (!loading && user && !loc.pathname.startsWith("/reset-password")) return <Navigate to="/app" replace />;
  return (
    <div className="auth">
      <aside className="auth-brand bench-surface">
        <Logo />
        <SystemDrawing bp={DEMO} mode="LR" plot traffic />
        <div>
          <h2 className="display">See how it fits before you build it.</h2>
          <p>Describe an app and get its parts, data, API and flows, already connected and checked for mistakes.</p>
        </div>
      </aside>
      <main className="auth-form-wrap">{children}</main>
    </div>
  );
}

// ── Authenticated app ───────────────────────────────────────────────────────
export function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading)
    return (
      <div className="center-page">
        <Spinner />
      </div>
    );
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
  useEffect(() => {
    localStorage.setItem("im-sidebar", collapsed ? "collapsed" : "open");
  }, [collapsed]);
  useEffect(() => setMobileOpen(false), [loc.pathname]);
  useEffect(() => {
    const h = e => {
      const t = e.target;
      if (
        e.key.toLowerCase() === "n" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !/input|textarea|select/i.test(t.tagName) &&
        !t.isContentEditable
      )
        nav("/app/new");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [nav]);
  const initials = (user?.displayName || user?.email || "?")
    .split(/[\s@.]/)
    .filter(Boolean)
    .slice(0, 2)
    .map(s => s[0]?.toUpperCase())
    .join("");
  const item = (to, icon, label, end = false) => (
    <NavLink to={to} end={end} className={({ isActive }) => cx("nav-item", isActive && "active")} title={collapsed ? label : undefined}>
      {({ isActive }) => (
        <>
          {isActive && <Mark className="rail-mark" />}
          {icon}
          <span>{label}</span>
        </>
      )}
    </NavLink>
  );
  return (
    <div className={cx("app", collapsed && "collapsed", mobileOpen && "mobile-open")}>
      {mobileOpen && <button className="nav-shade" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}
      <Marks>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-top">
          <Logo to="/app" compact={collapsed} />
          {!collapsed && (
            <IconButton label="Collapse sidebar" size="sm" onClick={() => setCollapsed(true)}>
              <PanelLeftClose />
            </IconButton>
          )}
        </div>
        {collapsed && (
          <div className="sidebar-section">
            <IconButton label="Expand sidebar" onClick={() => setCollapsed(false)}>
              <PanelLeftOpen />
            </IconButton>
          </div>
        )}
        <div className="sidebar-section">
          {item("/app", <House />, "Home", true)}
          {item("/app/projects", <FolderKanban />, "Projects")}
          {item("/app/templates", <LayoutTemplate />, "Templates")}
          {item("/app/activity", <Activity />, "Activity")}
        </div>
        <div className="sidebar-section">
          {item("/docs", <BookOpen />, "Documentation")}
          {item("/docs#support", <LifeBuoy />, "Help")}
        </div>
        <div className="sidebar-bottom">
          {item("/app/settings", <Settings />, "Settings")}
          <button
            className="nav-item"
            onClick={toggle}
            title={collapsed ? "Toggle theme" : undefined}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
            <span>{theme === "dark" ? "Light theme" : "Dark theme"}</span>
          </button>
          <Dropdown
            items={[
              { heading: user?.email || "" },
              { label: "Settings", icon: <Settings />, onSelect: () => nav("/app/settings") },
              { separator: true },
              {
                label: "Sign out",
                icon: <LogOut />,
                danger: true,
                onSelect: async () => {
                  await signout();
                  nav("/");
                }
              }
            ]}
            trigger={p => (
              <button className="user-row" {...p} aria-label="Account menu">
                <span className="avatar">{initials}</span>
                <span className="user-meta">
                  <div className="n truncate">{user?.displayName}</div>
                  <div className="e truncate">{user?.email}</div>
                </span>
              </button>
            )}
          />
        </div>
      </aside>
      </Marks>
      <div className="main">
        <header className="topbar">
          <div className="row">
            <span className="mobile-only">
              <IconButton label="Open menu" onClick={() => setMobileOpen(o => !o)}>
                <Menu />
              </IconButton>
            </span>
            <button className="search-trigger" onClick={palette.open} aria-label="Search (Ctrl+K)">
              <Search />
              <span>Search projects and pages</span>
              <span className="kbd">Ctrl K</span>
            </button>
          </div>
          <div className="row">
            <Button variant="primary" icon={<Plus />} onClick={() => nav("/app/new")}>
              New blueprint
            </Button>
          </div>
        </header>
        <main className="content" id="main">
          <div key={loc.pathname} className="arrive">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
