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
import { compile, blueprintStats } from "@systemwright/engine";
import { DEMOS } from "@systemwright/engine/demos";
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
  PasswordInput,
  Badge,
} from "../components/ui";
import { Bench, SystemDrawing } from "../components/Bench";
import { IdeaBar } from "../components/IdeaBar";
import { CompilerBadge, PageHeader, ProjectStatusBadge } from "../components/common";
import { setMotionPaused, useMotionPaused } from "../lib/motion";
import { useAuth, useTheme, useToast } from "../context/AppContext";
import { cx, greeting, timeAgo } from "../lib/format";
import { Auth } from "../lib/api";

// ── Dashboard ───────────────────────────────────────────────────────────────
const IDEAS = ["A booking app for a barber shop", "An online store with several sellers", "A course platform with quizzes"];

export function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [idea, setIdea] = useState("");
  const name = user?.displayName?.split(" ")[0];
  const start = text => nav(text ? `/app/new?idea=${encodeURIComponent(text)}` : "/app/new");
  return (
    <div className="page home">
      <section className="composer">
        <h1 className="display">
          {greeting()}
          {name ? `, ${name}` : ""}. What are you building?
        </h1>
        <IdeaBar
          id="idea"
          label="What are you building?"
          value={idea}
          onChange={setIdea}
          placeholder="Describe your app in a sentence or two"
          action="Start blueprint"
          onSubmit={start}
        />
        <div className="examples">
          <span>For example:</span>
          {IDEAS.map(x => (
            <button key={x} type="button" className="chip" onClick={() => setIdea(x)}>
              {x}
            </button>
          ))}
        </div>
      </section>
      <ProjectList limit={6} title="Your projects" compact />
      <section>
        <div className="home-head">
          <h2>Learn from a finished blueprint</h2>
          <Link to="/app/templates">Use one as a template</Link>
        </div>
        <div className="demo-shelf">
          {DEMOS.map(d => (
            <Link key={d.slug} to={`/demo/${d.slug}`} className="demo-card">
              <Bench>
                <SystemDrawing bp={d.blueprint} thumbnail />
              </Bench>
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
        <div>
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
        <select className="select" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort by">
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
        <div className="stack card-pad">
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
            body="Describe an app and Systemwright will draw its blueprint, or copy a finished one."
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
                <th className="hide-sm">Version</th>
                <th>Checks</th>
                <th className="hide-sm" style={{ textAlign: "right" }}>Parts</th>
                <th />
              </tr>
            </thead>
            <tbody className="in-turn">
              {items.map(p => (
                <tr key={p.id} className="clickable" onClick={() => nav(`/app/p/${p.id}`)}>
                  <td style={{ maxWidth: 360 }}>
                    <div className="row">
                      <strong className="truncate project-name">{p.name}</strong>
                      <ProjectStatusBadge status={p.status} />
                    </div>
                    <div className="muted truncate">
                      {p.description || "No description"}
                    </div>
                  </td>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>
                    {timeAgo(p.updatedAt)}
                  </td>
                  <td className="hide-sm">{p.headVersion ? <span>{p.headVersion}</span> : <span className="faint">None</span>}</td>
                  <td>{p.headVersion ? <CompilerBadge summary={p.compiler} /> : <span className="faint">None</span>}</td>
                  <td className="hide-sm" style={{ textAlign: "right" }}>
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
      <div className="stack card-pad">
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
    <ol className="activity in-turn">
      {items.map(a => {
        const I = ACT_ICON[a.type] || CheckCircle2;
        const tone = /failed|rejected/.test(a.type) ? "bad" : /generated|accepted|applied/.test(a.type) ? "good" : "";
        return (
          <li key={a.id} className="activity-item">
            <span className={cx("activity-dot", tone)}>
              <I aria-hidden />
            </span>
            <div>
              <strong className="wrap-anywhere">{a.message}</strong>
              <div className="muted">
                {a.project ? <Link to={`/app/p/${a.project}`}>{a.projectName || "Project"}</Link> : a.projectName}
                {a.projectName ? ", " : ""}
                {timeAgo(a.createdAt)}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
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
              <Bench
                facts={[
                  ["Parts", s.components],
                  ["Collections", s.collections],
                  ["Endpoints", s.endpoints],
                  ["Flows", s.workflows]
                ]}
              >
                <SystemDrawing bp={d.blueprint} thumbnail />
              </Bench>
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
    <div className="page" style={{ maxWidth: 960 }}>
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
  const paused = useMotionPaused();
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
    <div className="page">
      <PageHeader title="Settings" subtitle="Your profile, appearance and account." />
      <div className="settings">
        <section>
          <h2>Profile</h2>
          <div className="stack">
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
        </section>
        <section>
          <h2>Appearance</h2>
          <div className="stack">
          <Segmented
            label="Theme"
            value={theme}
            onChange={setThemePref}
            options={[
              { id: "dark", label: "Dark" },
              { id: "light", label: "Light" }
            ]}
          />
          <label className="row">
            <input type="checkbox" role="switch" checked={!paused} onChange={e => setMotionPaused(!e.target.checked)} />
            Play animations by themselves
          </label>
          </div>
        </section>
        <section>
          <h2>AI generation</h2>
          <div className="stack">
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
        </section>
        <section>
          <h2>Change password</h2>
          <div className="stack">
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
        </section>
        <section>
          <h2>Delete account</h2>
          <div className="stack">
          <p className="muted">Deletes your account and every project, revision and change request you own. This cannot be undone.</p>
          <div>
            <Button variant="danger" icon={<Trash2 />} onClick={() => setDel({ open: true, password: "", error: "" })}>
              Delete account…
            </Button>
          </div>
          </div>
        </section>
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
