import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FolderKanban,
  GitCommitHorizontal,
  Plus,
  LayoutGrid,
  List,
  MoreHorizontal,
  Copy,
  Trash2,
  Archive,
  ArchiveRestore,
  ExternalLink,
  Clock,
  Layers,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  GitBranch,
  FilePlus2,
  Wrench,
  XCircle,
  Activity as ActivityIcon
} from "lucide-react";
import { compile, blueprintStats } from "@inframind/engine";
import { DEMOS } from "@inframind/engine/demos";
import { Projects, Workspace, ApiError } from "../lib/api";
import {
  Button,
  Dropdown,
  EmptyState,
  IconButton,
  Segmented,
  SearchInput,
  Skeleton,
  ConfirmDialog,
  Field,
  Input,
  Textarea,
  PasswordInput,
  Badge,
} from "../components/ui";
import { Sheet, SystemDrawing } from "../components/Sheet";
import { CompilerBadge, PageHeader, ProjectStatusBadge } from "../components/common";
import { useAuth, useTheme, useToast } from "../context/AppContext";
import { greeting, timeAgo } from "../lib/format";
import { Auth } from "../lib/api";

// ── Dashboard ───────────────────────────────────────────────────────────────
const IDEAS = ["A booking app for a barber shop", "An online store with several sellers", "A course platform with quizzes"];

export function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [idea, setIdea] = useState("");
  const name = user?.displayName?.split(" ")[0];
  const start = e => {
    e.preventDefault();
    nav(idea.trim() ? `/app/new?idea=${encodeURIComponent(idea.trim())}` : "/app/new");
  };
  return (
    <div className="page home">
      <form className="composer" onSubmit={start}>
        <h1>
          <label htmlFor="idea">
            {greeting()}
            {name ? `, ${name}` : ""}. What are you building?
          </label>
        </h1>
        <div className="composer-box">
          <Textarea id="idea" rows={2} value={idea} onChange={e => setIdea(e.target.value)} placeholder="Describe your app in a sentence or two" />
          <Button type="submit" variant="primary" size="lg">
            Start blueprint
          </Button>
        </div>
        <div className="examples">
          <span>For example:</span>
          {IDEAS.map(x => (
            <button key={x} type="button" className="chip" onClick={() => setIdea(x)}>
              {x}
            </button>
          ))}
        </div>
      </form>
      <ProjectList limit={6} title="Your projects" compact />
      <section>
        <div className="home-head">
          <h2>Learn from a finished blueprint</h2>
          <Link to="/app/templates">Use one as a template</Link>
        </div>
        <div className="sheet-grid">
          {DEMOS.map(d => (
            <Link key={d.slug} to={`/demo/${d.slug}`} className="sheet-card">
              <Sheet>
                <SystemDrawing bp={d.blueprint} thumbnail traffic />
              </Sheet>
              <strong>{d.blueprint.project.name}</strong>
              <span>{d.tagline}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

// ── Project list (dashboard + projects page) ────────────────────────────────
export function ProjectList({ limit = 50, title = "Projects", showArchivedToggle, compact }) {
  const nav = useNavigate();
  const toast = useToast();
  const [items, setItems] = useState(null);
  const [error, setError] = useState();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("updated");
  const [view, setView] = useState(() => localStorage.getItem("im-projects-view") || "list");
  const [archived, setArchived] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    try {
      const r = await Projects.list({ q, status, sort, limit, archived: archived ? "true" : "false" });
      if (id === reqId.current) {
        setItems(r.projects);
        setError(undefined);
      }
    } catch (e) {
      if (id === reqId.current) setError(e instanceof ApiError ? e.message : "Could not load projects.");
    }
  }, [q, status, sort, limit, archived]);
  useEffect(() => {
    const t = setTimeout(load, q ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  useEffect(() => {
    localStorage.setItem("im-projects-view", view);
  }, [view]);

  const act = async (fn, ok) => {
    try {
      await fn();
      toast("success", ok);
      load();
    } catch (e) {
      toast("error", "Action failed", e instanceof ApiError ? e.message : undefined);
    }
  };
  const menu = p => [
    { label: "Open", icon: <ExternalLink />, onSelect: () => nav(`/app/p/${p.id}`) },
    { label: "Duplicate", icon: <Copy />, onSelect: () => act(() => Projects.duplicate(p.id), "Project duplicated") },
    p.archivedAt
      ? {
          label: "Unarchive",
          icon: <ArchiveRestore />,
          onSelect: () => act(() => Projects.update(p.id, { archived: false }), "Project restored")
        }
      : { label: "Archive", icon: <Archive />, onSelect: () => act(() => Projects.update(p.id, { archived: true }), "Project archived") },
    { separator: true },
    { label: "Delete", icon: <Trash2 />, danger: true, onSelect: () => setConfirm(p) }
  ];

  const filtering = q || status || archived;
  // A new account sees one clear next step instead of an empty table with filters.
  if (compact && items?.length === 0) return null;
  return (
    <section className="card">
      {compact && (
        <div className="card-header">
          <h2 className="card-title">{title}</h2>
          <Link to="/app/projects">See all projects</Link>
        </div>
      )}
      {!compact && <div className="toolbar">
        <div style={{ width: 240 }}>
          <SearchInput
            placeholder="Search projects"
            value={q}
            onChange={e => setQ(e.target.value)}
            onClear={() => setQ("")}
            aria-label="Search projects"
          />
        </div>
        <select
          className="select"
          style={{ width: 150 }}
          value={status}
          onChange={e => setStatus(e.target.value)}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          <option value="verified">No problems</option>
          <option value="warnings">To review</option>
          <option value="compiler_failed">To fix</option>
          <option value="draft">Draft</option>
          <option value="generating">Generating</option>
          <option value="failed">Generation failed</option>
        </select>
        <select className="select" style={{ width: 150 }} value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort by">
          <option value="updated">Last modified</option>
          <option value="created">Newest</option>
          <option value="name">Name</option>
          <option value="health">Checks passed</option>
        </select>
        {showArchivedToggle && (
          <label className="checkbox">
            <input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />
            Archived
          </label>
        )}
        <span className="grow" />
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { id: "list", label: "", icon: <List />, title: "List view" },
            { id: "grid", label: "", icon: <LayoutGrid />, title: "Grid view" }
          ]}
        />
      </div>}
      {error ? (
        <EmptyState icon={<XCircle />} title="Couldn't load projects" body={error} action={<Button onClick={load}>Retry</Button>} />
      ) : !items ? (
        <div className="stack" style={{ padding: 14 }}>
          {[0, 1, 2].map(i => (
            <Skeleton key={i} h={34} />
          ))}
        </div>
      ) : items.length === 0 ? (
        filtering ? (
          <EmptyState icon={<FolderKanban />} title="No matching projects" body="Try a different search or filter." />
        ) : (
          <EmptyState
            icon={<FilePlus2 />}
            title="No projects yet"
            body="Describe an app and InfraMind will draw its blueprint, or copy a finished one."
            action={
              <div className="row">
                <Button variant="primary" icon={<Plus />} onClick={() => nav("/app/new")}>
                  New blueprint
                </Button>
                <Button onClick={() => nav("/app/templates")}>Browse templates</Button>
              </div>
            }
          />
        )
      ) : view === "list" ? (
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Last modified</th>
                <th>Version</th>
                <th>Checks</th>
                <th style={{ textAlign: "right" }}>Parts</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map(p => (
                <tr key={p.id} className="clickable" onClick={() => nav(`/app/p/${p.id}`)}>
                  <td style={{ maxWidth: 360 }}>
                    <div className="row">
                      <strong className="truncate">{p.name}</strong>
                      <ProjectStatusBadge status={p.status} />
                    </div>
                    <div className="faint truncate" style={{ fontSize: 12 }}>
                      {p.description || "No description"}
                    </div>
                  </td>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>
                    {timeAgo(p.updatedAt)}
                  </td>
                  <td>{p.headVersion ? <span>{p.headVersion}</span> : <span className="faint">None</span>}</td>
                  <td>{p.headVersion ? <CompilerBadge summary={p.compiler} /> : <span className="faint">None</span>}</td>
                  <td className="mono" style={{ textAlign: "right" }}>
                    {p.stats?.components ?? "-"}
                  </td>
                  <td onClick={e => e.stopPropagation()} style={{ width: 40 }}>
                    <Dropdown
                      align="end"
                      items={menu(p)}
                      trigger={pr => (
                        <IconButton label="Project actions" size="sm" {...pr}>
                          <MoreHorizontal />
                        </IconButton>
                      )}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="project-grid">
          {items.map(p => (
            <div
              key={p.id}
              className="project-card card"
              role="link"
              tabIndex={0}
              onClick={() => nav(`/app/p/${p.id}`)}
              onKeyDown={e => e.key === "Enter" && nav(`/app/p/${p.id}`)}
            >
              <div className="row-between">
                <h3 className="truncate">{p.name}</h3>
                <span onClick={e => e.stopPropagation()}>
                  <Dropdown
                    align="end"
                    items={menu(p)}
                    trigger={pr => (
                      <IconButton label="Project actions" size="sm" {...pr}>
                        <MoreHorizontal />
                      </IconButton>
                    )}
                  />
                </span>
              </div>
              <p>{p.description || "No description"}</p>
              <div className="row">{p.headVersion ? <CompilerBadge summary={p.compiler} /> : <ProjectStatusBadge status={p.status} />}</div>
              <div className="project-meta">
                <span className="row" style={{ gap: 4 }}>
                  <Clock />
                  {timeAgo(p.updatedAt)}
                </span>
                {p.headVersion > 0 && (
                  <span className="row" style={{ gap: 4 }}>
                    <GitBranch />v{p.headVersion}
                  </span>
                )}
                {p.stats && (
                  <span className="row" style={{ gap: 4 }}>
                    <Layers />
                    {p.stats.components} components
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        danger
        loading={busy}
        confirmLabel="Delete project"
        title={`Delete ${confirm?.name}?`}
        body={
          <>
            This permanently deletes the project, all {confirm?.headVersion || 0} revision(s), change requests and generation history. This
            cannot be undone.
          </>
        }
        onConfirm={async () => {
          if (!confirm) return;
          setBusy(true);
          await act(() => Projects.remove(confirm.id), "Project deleted");
          setBusy(false);
          setConfirm(null);
        }}
      />
    </section>
  );
}

const ACT_ICON = {
  "blueprint.generated": Sparkles,
  "project.created": FilePlus2,
  "change.accepted": GitCommitHorizontal,
  "repair.applied": Wrench,
  "change.proposed": GitBranch,
  "change.rejected": XCircle,
  "revision.restored": ArchiveRestore,
  "blueprint.failed": AlertTriangle,
  "project.deleted": Trash2
};
export function ActivityList({ items }) {
  if (!items)
    return (
      <div className="stack" style={{ padding: 14 }}>
        {[0, 1, 2, 3].map(i => (
          <Skeleton key={i} h={18} />
        ))}
      </div>
    );
  if (!items.length)
    return (
      <EmptyState icon={<ActivityIcon />} title="No activity yet" body="Blueprints you create, generate and change will show up here." />
    );
  return (
    <div>
      {items.map(a => {
        const I = ACT_ICON[a.type] || CheckCircle2;
        const tone =
          a.type.includes("failed") || a.type.includes("rejected")
            ? "var(--error)"
            : a.type.includes("generated") || a.type.includes("accepted") || a.type.includes("applied")
              ? "var(--success)"
              : "var(--text-3)";
        return (
          <div key={a.id} className="activity-item">
            <span className="activity-dot" style={{ color: tone }}>
              <I />
            </span>
            <div className="grow">
              <div className="wrap-anywhere">{a.message}</div>
              <div className="faint" style={{ fontSize: 12 }}>
                {a.project ? <Link to={`/app/p/${a.project}`}>{a.projectName || "Project"}</Link> : a.projectName}
                {a.projectName ? ", " : ""}
                {timeAgo(a.createdAt)}
              </div>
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
  const fileRef = useRef(null);
  const onImport = async file => {
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const r = await Projects.import(json.blueprint || json);
      toast("success", "Blueprint imported", r.project.name);
      nav(`/app/p/${r.project.id}`);
    } catch (e) {
      toast(
        "error",
        "Import failed",
        e instanceof ApiError
          ? `${e.message} ${Object.values(e.details || {})
              .flat()
              .slice(0, 2)
              .join(" ")}`
          : "The file is not valid JSON."
      );
    }
  };
  return (
    <div className="page">
      <PageHeader
        title="Projects"
        subtitle="Everything you have designed, newest first."
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={e => {
                onImport(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button icon={<Upload />} onClick={() => fileRef.current?.click()}>
              Import a blueprint
            </Button>
          </>
        }
      />
      <ProjectList showArchivedToggle />
    </div>
  );
}

// ── Templates ───────────────────────────────────────────────────────────────
export function TemplatesPage() {
  const nav = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState();
  const use = async slug => {
    setBusy(slug);
    try {
      const r = await Projects.fromTemplate(slug);
      toast("success", "Project created", "You can change anything in this copy.");
      nav(`/app/p/${r.project.id}`);
    } catch (e) {
      toast("error", "Could not create project", e instanceof ApiError ? e.message : undefined);
    } finally {
      setBusy(undefined);
    }
  };
  return (
    <div className="page">
      <PageHeader title="Templates" subtitle="Finished blueprints you can look through, or copy and change." />
      <div className="template-grid">
        {DEMOS.map(d => {
          const r = compile(d.blueprint);
          const s = blueprintStats(d.blueprint);
          return (
            <article key={d.slug} className="template">
              <Sheet
                title={[
                  ["Parts", s.components],
                  ["Collections", s.collections],
                  ["Endpoints", s.endpoints],
                  ["Flows", s.workflows]
                ]}
              >
                <SystemDrawing bp={d.blueprint} thumbnail traffic />
              </Sheet>
              <div className="row-between">
                <h2>{d.blueprint.project.name}</h2>
                <CompilerBadge summary={{ status: r.status, ...r.counts }} />
              </div>
              <p>{d.blueprint.project.summary}</p>
              <div className="row">
                <Button variant="primary" loading={busy === d.slug} onClick={() => use(d.slug)}>
                  Use template
                </Button>
                <Button onClick={() => nav(`/demo/${d.slug}`)}>Look inside</Button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

// ── Activity ────────────────────────────────────────────────────────────────
export function ActivityPage() {
  const [items, setItems] = useState(null);
  useEffect(() => {
    Workspace.activity(100)
      .then(r => setItems(r.activity))
      .catch(() => setItems([]));
  }, []);
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <PageHeader title="Activity" subtitle="What changed across your projects in the last 180 days." />
      <div className="card">
        <ActivityList items={items} />
      </div>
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
  const [pwErr, setPwErr] = useState();
  const [del, setDel] = useState({ open: false, password: "", error: "" });
  const [busy, setBusy] = useState();
  const saveProfile = async () => {
    setBusy("profile");
    try {
      const r = await Auth.update({ displayName: name.trim() });
      setUser(r.user);
      toast("success", "Profile saved");
    } catch (e) {
      toast("error", "Could not save", e instanceof ApiError ? e.message : undefined);
    } finally {
      setBusy(undefined);
    }
  };
  const changePw = async () => {
    setBusy("pw");
    setPwErr(undefined);
    try {
      await Auth.changePassword(pw.current, pw.next);
      setPw({ current: "", next: "" });
      toast("success", "Password changed", "Other sessions were signed out.");
    } catch (e) {
      setPwErr(e instanceof ApiError ? Object.values(e.details || {}).flat()[0] || e.message : "Could not change password.");
    } finally {
      setBusy(undefined);
    }
  };
  const remove = async () => {
    setBusy("del");
    try {
      await Auth.deleteAccount(del.password);
      await signout();
      nav("/");
    } catch (e) {
      setDel(d => ({ ...d, error: e instanceof ApiError ? e.message : "Could not delete account." }));
    } finally {
      setBusy(undefined);
    }
  };
  const setThemePref = t => {
    setTheme(t);
    Auth.update({ preferences: { theme: t } }).catch(() => {});
  };
  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <PageHeader title="Settings" subtitle="Your profile, appearance and account." />
      <div className="stack" style={{ gap: 16 }}>
        <div className="card card-pad stack">
          <div className="card-title">Profile</div>
          <Field label="Display name">{id => <Input id={id} value={name} onChange={e => setName(e.target.value)} maxLength={80} />}</Field>
          <Field label="Email" hint="Email changes are not supported yet.">
            {id => <Input id={id} value={user?.email || ""} disabled />}
          </Field>
          <div>
            <Button
              variant="primary"
              onClick={saveProfile}
              loading={busy === "profile"}
              disabled={!name.trim() || name === user?.displayName}
            >
              Save profile
            </Button>
          </div>
        </div>
        <div className="card card-pad stack">
          <div className="card-title">Appearance</div>
          <Segmented
            label="Theme"
            value={theme}
            onChange={setThemePref}
            options={[
              { id: "dark", label: "Dark" },
              { id: "light", label: "Light" }
            ]}
          />
        </div>
        <div className="card card-pad stack">
          <div className="card-title">AI generation</div>
          {ai.configured ? (
            <div className="row">
              <Badge tone="success">Configured</Badge>
              <span className="muted">
                Model <span className="mono">{ai.model}</span> via OpenRouter.
              </span>
            </div>
          ) : (
            <div className="alert alert-warning">
              <AlertTriangle />
              <span>
                The server has no <span className="mono">OPENROUTER_API_KEY</span>, so generation and AI change requests are disabled.
                Everything else still works, including templates, checks and downloads.
              </span>
            </div>
          )}
        </div>
        <div className="card card-pad stack">
          <div className="card-title">Change password</div>
          {pwErr && <div className="alert alert-error">{pwErr}</div>}
          <Field label="Current password">
            {id => (
              <PasswordInput
                id={id}
                autoComplete="current-password"
                value={pw.current}
                onChange={e => setPw(p => ({ ...p, current: e.target.value }))}
              />
            )}
          </Field>
          <Field label="New password" hint="At least 8 characters with letters and a number.">
            {id => (
              <PasswordInput
                id={id}
                autoComplete="new-password"
                value={pw.next}
                onChange={e => setPw(p => ({ ...p, next: e.target.value }))}
              />
            )}
          </Field>
          <div>
            <Button onClick={changePw} loading={busy === "pw"} disabled={!pw.current || !pw.next}>
              Update password
            </Button>
          </div>
        </div>
        <div className="card card-pad stack" style={{ borderColor: "color-mix(in srgb, var(--error) 35%, var(--border-subtle))" }}>
          <div className="card-title" style={{ color: "var(--error)" }}>
            Delete account
          </div>
          <p className="muted">Deletes your account and every project, revision and change request you own. This cannot be undone.</p>
          <div>
            <Button variant="danger" icon={<Trash2 />} onClick={() => setDel({ open: true, password: "", error: "" })}>
              Delete account…
            </Button>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={del.open}
        onClose={() => setDel(d => ({ ...d, open: false }))}
        title="Delete your account?"
        danger
        confirmLabel="Delete everything"
        loading={busy === "del"}
        onConfirm={remove}
        body={
          <div className="stack">
            {del.error && <div className="alert alert-error">{del.error}</div>}
            <span>Enter your password to confirm.</span>
            <PasswordInput
              autoComplete="current-password"
              value={del.password}
              onChange={e => setDel(d => ({ ...d, password: e.target.value }))}
            />
          </div>
        }
      />
    </div>
  );
}
