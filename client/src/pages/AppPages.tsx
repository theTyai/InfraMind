import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FolderKanban, ShieldCheck, Boxes, GitCommitHorizontal, Plus, LayoutGrid, List, MoreHorizontal, Copy, Trash2, Archive, ArchiveRestore,
  ExternalLink, Clock, Layers, Upload, Sparkles, CheckCircle2, AlertTriangle, GitBranch, FilePlus2, Wrench, XCircle, Play, Activity as ActivityIcon,
  ShoppingCart, CalendarClock, GraduationCap, Server
} from "lucide-react";
import { compile, blueprintStats } from "@inframind/engine";
import { DEMOS } from "@inframind/engine/demos";
import { Projects, Workspace, ApiError, type ProjectSummary, type ActivityItem, type DashboardStats } from "../lib/api";
import { Button, Dropdown, EmptyState, IconButton, Segmented, SearchInput, Skeleton, ConfirmDialog, Field, Input, PasswordInput, Badge, HealthRing } from "../components/ui";
import { CompilerBadge, PageHeader, ProjectStatusBadge, Stat } from "../components/common";
import { useAuth, useTheme, useToast } from "../context/AppContext";
import { greeting, timeAgo, plural } from "../lib/format";
import { Auth } from "../lib/api";

const DEMO_ICONS: Record<string, typeof ShoppingCart> = { commerceflow: ShoppingCart, slotwise: CalendarClock, learnsphere: GraduationCap, pulseboard: ActivityIcon };

// ── Dashboard ───────────────────────────────────────────────────────────────
export function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);
  useEffect(() => {
    Workspace.dashboard().then(r => setStats(r.stats)).catch(() => setStats({ totalProjects: 0, validatedBlueprints: 0, blueprintsWithWarnings: 0, totalComponents: 0, totalEndpoints: 0, recentRevisions: 0 }));
    Workspace.activity(8).then(r => setActivity(r.activity)).catch(() => setActivity([]));
  }, []);
  const name = user?.displayName?.split(" ")[0];
  return (
    <div className="page">
      <PageHeader title={`${greeting()}${name ? `, ${name}` : ""}`} subtitle="Your engineering workspace." actions={<Button variant="primary" icon={<Plus />} onClick={() => nav("/app/new")}>New Blueprint</Button>} />
      <div className="stats">
        <Stat icon={<FolderKanban />} label="Total Projects" value={stats ? stats.totalProjects : <Skeleton h={28} w={40} />} />
        <Stat icon={<ShieldCheck />} label="Validated Blueprints" value={stats ? stats.validatedBlueprints : <Skeleton h={28} w={40} />} hint={stats ? `${stats.blueprintsWithWarnings} with warnings` : undefined} />
        <Stat icon={<Boxes />} label="Total Components" value={stats ? stats.totalComponents : <Skeleton h={28} w={40} />} hint={stats ? `${stats.totalEndpoints} endpoints` : undefined} />
        <Stat icon={<GitCommitHorizontal />} label="Recent Revisions" value={stats ? stats.recentRevisions : <Skeleton h={28} w={40} />} hint="last 7 days" />
      </div>
      <div className="dash-grid">
        <div className="stack" style={{ gap: 16 }}>
          <ProjectList limit={8} title="Recent Projects" />
          <QuickStart />
        </div>
        <div className="card">
          <div className="card-header"><div className="card-title"><ActivityIcon />Recent Activity</div><Link to="/app/activity" style={{ fontSize: 12 }}>View all</Link></div>
          <ActivityList items={activity} />
        </div>
      </div>
    </div>
  );
}

// ── Project list (dashboard + projects page) ────────────────────────────────
export function ProjectList({ limit = 50, title = "Projects", showArchivedToggle }: { limit?: number; title?: string; showArchivedToggle?: boolean }) {
  const nav = useNavigate();
  const toast = useToast();
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string>();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("updated");
  const [view, setView] = useState<"list" | "grid">(() => (localStorage.getItem("im-projects-view") as "list" | "grid") || "list");
  const [archived, setArchived] = useState(false);
  const [confirm, setConfirm] = useState<ProjectSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    try {
      const r = await Projects.list({ q, status, sort, limit, archived: archived ? "true" : "false" });
      if (id === reqId.current) { setItems(r.projects); setError(undefined); }
    } catch (e) { if (id === reqId.current) setError(e instanceof ApiError ? e.message : "Could not load projects."); }
  }, [q, status, sort, limit, archived]);
  useEffect(() => { const t = setTimeout(load, q ? 200 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => { localStorage.setItem("im-projects-view", view); }, [view]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast("success", ok); load(); } catch (e) { toast("error", "Action failed", e instanceof ApiError ? e.message : undefined); }
  };
  const menu = (p: ProjectSummary) => [
    { label: "Open", icon: <ExternalLink />, onSelect: () => nav(`/app/p/${p.id}`) },
    { label: "Duplicate", icon: <Copy />, onSelect: () => act(() => Projects.duplicate(p.id), "Project duplicated") },
    p.archivedAt ? { label: "Unarchive", icon: <ArchiveRestore />, onSelect: () => act(() => Projects.update(p.id, { archived: false }), "Project restored") }
      : { label: "Archive", icon: <Archive />, onSelect: () => act(() => Projects.update(p.id, { archived: true }), "Project archived") },
    { separator: true },
    { label: "Delete", icon: <Trash2 />, danger: true, onSelect: () => setConfirm(p) }
  ];

  return (
    <div className="card">
      <div className="card-header"><div className="card-title"><FolderKanban />{title}</div>{items && <span className="faint" style={{ fontSize: 12 }}>{plural(items.length, "project")}</span>}</div>
      <div className="toolbar">
        <div style={{ width: 240 }}><SearchInput placeholder="Search projects" value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ("")} aria-label="Search projects" /></div>
        <select className="select" style={{ width: 150 }} value={status} onChange={e => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option><option value="verified">Verified</option><option value="warnings">With warnings</option><option value="compiler_failed">Compiler errors</option><option value="draft">Draft</option><option value="generating">Generating</option><option value="failed">Generation failed</option>
        </select>
        <select className="select" style={{ width: 150 }} value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort by">
          <option value="updated">Last modified</option><option value="created">Newest</option><option value="name">Name</option><option value="health">Health</option>
        </select>
        {showArchivedToggle && <label className="checkbox"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />Archived</label>}
        <span className="grow" />
        <Segmented label="View" value={view} onChange={setView} options={[{ id: "list", label: "", icon: <List />, title: "List view" }, { id: "grid", label: "", icon: <LayoutGrid />, title: "Grid view" }]} />
      </div>
      {error ? <EmptyState icon={<XCircle />} title="Couldn't load projects" body={error} action={<Button onClick={load}>Retry</Button>} />
        : !items ? <div className="stack" style={{ padding: 14 }}>{[0, 1, 2].map(i => <Skeleton key={i} h={34} />)}</div>
        : items.length === 0 ? (q || status || archived
          ? <EmptyState icon={<FolderKanban />} title="No matching projects" body="Try a different search or filter." />
          : <EmptyState icon={<FilePlus2 />} title="No blueprints yet" body="Describe an application and let InfraMind generate a verified blueprint, or start from a template." action={<div className="row"><Button variant="primary" icon={<Plus />} onClick={() => nav("/app/new")}>New Blueprint</Button><Button onClick={() => nav("/app/templates")}>Browse templates</Button></div>} />)
        : view === "list" ? (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th>Project</th><th>Last modified</th><th>Version</th><th>Compiler</th><th style={{ textAlign: "right" }}>Components</th><th /></tr></thead>
              <tbody>
                {items.map(p => (
                  <tr key={p.id} className="clickable" onClick={() => nav(`/app/p/${p.id}`)}>
                    <td style={{ maxWidth: 360 }}>
                      <div className="row"><strong className="truncate">{p.name}</strong><ProjectStatusBadge status={p.status} /></div>
                      <div className="faint truncate" style={{ fontSize: 12 }}>{p.description || "No description"}</div>
                    </td>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{timeAgo(p.updatedAt)}</td>
                    <td>{p.headVersion ? <span className="id-chip">v{p.headVersion}</span> : <span className="faint">—</span>}</td>
                    <td>{p.headVersion ? <CompilerBadge summary={p.compiler} /> : <span className="faint">—</span>}</td>
                    <td className="mono" style={{ textAlign: "right" }}>{p.stats?.components ?? "—"}</td>
                    <td onClick={e => e.stopPropagation()} style={{ width: 40 }}>
                      <Dropdown align="end" items={menu(p)} trigger={pr => <IconButton label="Project actions" size="sm" {...pr}><MoreHorizontal /></IconButton>} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="project-grid">
            {items.map(p => (
              <div key={p.id} className="project-card card" role="link" tabIndex={0} onClick={() => nav(`/app/p/${p.id}`)} onKeyDown={e => e.key === "Enter" && nav(`/app/p/${p.id}`)}>
                <div className="row-between">
                  <h3 className="truncate">{p.name}</h3>
                  <span onClick={e => e.stopPropagation()}><Dropdown align="end" items={menu(p)} trigger={pr => <IconButton label="Project actions" size="sm" {...pr}><MoreHorizontal /></IconButton>} /></span>
                </div>
                <p>{p.description || "No description"}</p>
                <div className="row">{p.headVersion ? <CompilerBadge summary={p.compiler} /> : <ProjectStatusBadge status={p.status} />}</div>
                <div className="project-meta"><span className="row" style={{ gap: 4 }}><Clock />{timeAgo(p.updatedAt)}</span>{p.headVersion > 0 && <span className="row" style={{ gap: 4 }}><GitBranch />v{p.headVersion}</span>}{p.stats && <span className="row" style={{ gap: 4 }}><Layers />{p.stats.components} components</span>}</div>
              </div>
            ))}
          </div>
        )}
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} danger loading={busy} confirmLabel="Delete project" title={`Delete ${confirm?.name}?`}
        body={<>This permanently deletes the project, all {confirm?.headVersion || 0} revision(s), change requests and generation history. This cannot be undone.</>}
        onConfirm={async () => { if (!confirm) return; setBusy(true); await act(() => Projects.remove(confirm.id), "Project deleted"); setBusy(false); setConfirm(null); }} />
    </div>
  );
}

function QuickStart() {
  const nav = useNavigate();
  return (
    <div className="card">
      <div className="card-header"><div className="card-title"><Play />Quick Start</div><span className="faint" style={{ fontSize: 12 }}>Explore without AI calls</span></div>
      <div className="demo-grid" style={{ padding: 12 }}>
        {DEMOS.map(d => {
          const I = DEMO_ICONS[d.slug] || Server;
          const s = blueprintStats(d.blueprint);
          return (
            <button key={d.slug} className="demo-card card" style={{ padding: 14 }} onClick={() => nav(`/demo/${d.slug}`)}>
              <span className="demo-swatch" style={{ background: `color-mix(in srgb, ${d.accent} 15%, transparent)`, color: d.accent }}><I /></span>
              <div><strong>{d.blueprint.project.name}</strong><div className="faint" style={{ fontSize: 12 }}>{d.tagline}</div></div>
              <div className="demo-stats"><span>{s.components} cmp</span><span>{s.endpoints} api</span></div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const ACT_ICON: Record<string, typeof CheckCircle2> = {
  "blueprint.generated": Sparkles, "project.created": FilePlus2, "change.accepted": GitCommitHorizontal, "repair.applied": Wrench,
  "change.proposed": GitBranch, "change.rejected": XCircle, "revision.restored": ArchiveRestore, "blueprint.failed": AlertTriangle, "project.deleted": Trash2
};
export function ActivityList({ items }: { items: ActivityItem[] | null }) {
  if (!items) return <div className="stack" style={{ padding: 14 }}>{[0, 1, 2, 3].map(i => <Skeleton key={i} h={18} />)}</div>;
  if (!items.length) return <EmptyState icon={<ActivityIcon />} title="No activity yet" body="Blueprints you create, generate and change will show up here." />;
  return (
    <div>
      {items.map(a => {
        const I = ACT_ICON[a.type] || CheckCircle2;
        const tone = a.type.includes("failed") || a.type.includes("rejected") ? "var(--error)" : a.type.includes("generated") || a.type.includes("accepted") || a.type.includes("applied") ? "var(--success)" : "var(--text-3)";
        return (
          <div key={a.id} className="activity-item">
            <span className="activity-dot" style={{ color: tone }}><I /></span>
            <div className="grow">
              <div className="wrap-anywhere">{a.message}</div>
              <div className="faint" style={{ fontSize: 12 }}>{a.project ? <Link to={`/app/p/${a.project}`}>{a.projectName || "Project"}</Link> : a.projectName}{a.projectName ? " · " : ""}{timeAgo(a.createdAt)}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Projects page ───────────────────────────────────────────────────────────
export function ProjectsPage() {
  const nav = useNavigate();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const onImport = async (file?: File) => {
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const r = await Projects.import(json.blueprint || json);
      toast("success", "Blueprint imported", r.project.name);
      nav(`/app/p/${r.project.id}`);
    } catch (e) {
      toast("error", "Import failed", e instanceof ApiError ? `${e.message} ${Object.values(e.details || {}).flat().slice(0, 2).join(" ")}` : "The file is not valid JSON.");
    }
  };
  return (
    <div className="page">
      <PageHeader title="My Projects" subtitle="Every blueprint you own, with its current version and compiler status." actions={<>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => { onImport(e.target.files?.[0]); e.target.value = ""; }} />
        <Button icon={<Upload />} onClick={() => fileRef.current?.click()}>Import JSON</Button>
        <Button variant="primary" icon={<Plus />} onClick={() => nav("/app/new")}>New Blueprint</Button>
      </>} />
      <ProjectList showArchivedToggle />
    </div>
  );
}

// ── Templates ───────────────────────────────────────────────────────────────
export function TemplatesPage() {
  const nav = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState<string>();
  const use = async (slug: string) => {
    setBusy(slug);
    try { const r = await Projects.fromTemplate(slug); toast("success", "Project created", "The template is now v1 of your project."); nav(`/app/p/${r.project.id}`); }
    catch (e) { toast("error", "Could not create project", e instanceof ApiError ? e.message : undefined); }
    finally { setBusy(undefined); }
  };
  return (
    <div className="page">
      <PageHeader title="Templates" subtitle="Complete, compiler-checked blueprints. Preview them read-only, or copy one into a project you can change." />
      <div className="card">
        {DEMOS.map(d => {
          const r = compile(d.blueprint);
          const s = blueprintStats(d.blueprint);
          const I = DEMO_ICONS[d.slug] || Server;
          return (
            <div key={d.slug} className="template-row">
              <span className="demo-swatch" style={{ background: `color-mix(in srgb, ${d.accent} 15%, transparent)`, color: d.accent }}><I /></span>
              <div className="grow">
                <div className="row"><strong>{d.blueprint.project.name}</strong><span className="faint">· {d.tagline}</span></div>
                <div className="muted" style={{ fontSize: 12 }}>{d.blueprint.project.summary}</div>
                <div className="demo-stats" style={{ marginTop: 6 }}><span>{s.requirements} req</span><span>{s.components} cmp</span><span>{s.collections} col</span><span>{s.endpoints} api</span><span>{s.workflows} wf</span><span>{s.tests} tests</span></div>
              </div>
              <HealthRing value={r.health} status={r.status} size={40} />
              <Button onClick={() => nav(`/demo/${d.slug}`)}>Preview</Button>
              <Button variant="primary" loading={busy === d.slug} onClick={() => use(d.slug)}>Use template</Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Activity ────────────────────────────────────────────────────────────────
export function ActivityPage() {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  useEffect(() => { Workspace.activity(100).then(r => setItems(r.activity)).catch(() => setItems([])); }, []);
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <PageHeader title="Recent Activity" subtitle="What happened across your projects. Kept for 180 days." />
      <div className="card"><ActivityList items={items} /></div>
    </div>
  );
}

// ── Settings ────────────────────────────────────────────────────────────────
export function SettingsPage() {
  const { user, setUser, ai, signout } = useAuth();
  const { theme, setTheme } = useTheme();
  const toast = useToast();
  const nav = useNavigate();
  const [name, setName] = useState(user?.displayName || "");
  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwErr, setPwErr] = useState<string>();
  const [del, setDel] = useState({ open: false, password: "", error: "" });
  const [busy, setBusy] = useState<string>();
  const saveProfile = async () => {
    setBusy("profile");
    try { const r = await Auth.update({ displayName: name.trim() }); setUser(r.user); toast("success", "Profile saved"); }
    catch (e) { toast("error", "Could not save", e instanceof ApiError ? e.message : undefined); }
    finally { setBusy(undefined); }
  };
  const changePw = async () => {
    setBusy("pw"); setPwErr(undefined);
    try { await Auth.changePassword(pw.current, pw.next); setPw({ current: "", next: "" }); toast("success", "Password changed", "Other sessions were signed out."); }
    catch (e) { setPwErr(e instanceof ApiError ? Object.values(e.details || {}).flat()[0] || e.message : "Could not change password."); }
    finally { setBusy(undefined); }
  };
  const remove = async () => {
    setBusy("del");
    try { await Auth.deleteAccount(del.password); await signout(); nav("/"); }
    catch (e) { setDel(d => ({ ...d, error: e instanceof ApiError ? e.message : "Could not delete account." })); }
    finally { setBusy(undefined); }
  };
  const setThemePref = (t: "dark" | "light") => { setTheme(t); Auth.update({ preferences: { theme: t } }).catch(() => {}); };
  const sections = useMemo(() => ["Profile", "Appearance", "AI", "Security", "Danger zone"], []);
  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <PageHeader title="Settings" subtitle={sections.join(" · ")} />
      <div className="stack" style={{ gap: 16 }}>
        <div className="card card-pad stack">
          <div className="card-title">Profile</div>
          <Field label="Display name">{id => <Input id={id} value={name} onChange={e => setName(e.target.value)} maxLength={80} />}</Field>
          <Field label="Email" hint="Email changes are not supported yet.">{id => <Input id={id} value={user?.email || ""} disabled />}</Field>
          <div><Button variant="primary" onClick={saveProfile} loading={busy === "profile"} disabled={!name.trim() || name === user?.displayName}>Save profile</Button></div>
        </div>
        <div className="card card-pad stack">
          <div className="card-title">Appearance</div>
          <Segmented label="Theme" value={theme} onChange={setThemePref} options={[{ id: "dark", label: "Dark" }, { id: "light", label: "Light" }]} />
        </div>
        <div className="card card-pad stack">
          <div className="card-title">AI generation</div>
          {ai.configured
            ? <div className="row"><Badge tone="success">Configured</Badge><span className="muted">Model <span className="mono">{ai.model}</span> via OpenRouter.</span></div>
            : <div className="alert alert-warning"><AlertTriangle /><span>The server has no <span className="mono">OPENROUTER_API_KEY</span>, so generation and AI change requests are disabled. Templates, import, the compiler, impact analysis, mock APIs and exports all still work.</span></div>}
        </div>
        <div className="card card-pad stack">
          <div className="card-title">Change password</div>
          {pwErr && <div className="alert alert-error">{pwErr}</div>}
          <Field label="Current password">{id => <PasswordInput id={id} autoComplete="current-password" value={pw.current} onChange={e => setPw(p => ({ ...p, current: e.target.value }))} />}</Field>
          <Field label="New password" hint="At least 8 characters with letters and a number.">{id => <PasswordInput id={id} autoComplete="new-password" value={pw.next} onChange={e => setPw(p => ({ ...p, next: e.target.value }))} />}</Field>
          <div><Button onClick={changePw} loading={busy === "pw"} disabled={!pw.current || !pw.next}>Update password</Button></div>
        </div>
        <div className="card card-pad stack" style={{ borderColor: "color-mix(in srgb, var(--error) 35%, var(--border-subtle))" }}>
          <div className="card-title" style={{ color: "var(--error)" }}>Delete account</div>
          <p className="muted">Deletes your account and every project, revision and change request you own. This cannot be undone.</p>
          <div><Button variant="danger" icon={<Trash2 />} onClick={() => setDel({ open: true, password: "", error: "" })}>Delete account…</Button></div>
        </div>
      </div>
      <ConfirmDialog open={del.open} onClose={() => setDel(d => ({ ...d, open: false }))} title="Delete your account?" danger confirmLabel="Delete everything" loading={busy === "del"} onConfirm={remove}
        body={<div className="stack">{del.error && <div className="alert alert-error">{del.error}</div>}<span>Enter your password to confirm.</span><PasswordInput autoComplete="current-password" value={del.password} onChange={e => setDel(d => ({ ...d, password: e.target.value }))} /></div>} />
    </div>
  );
}
