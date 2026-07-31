import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Eye, Sparkles, AlertTriangle, ArrowLeft, Loader2, FileText, XCircle } from "lucide-react";
import { getDemo } from "@inframind/engine/demos";
import { WorkspaceProvider, WORKSPACES, ARCH_VIEWS, useWorkspace } from "./WorkspaceContext";
import { WorkspaceShell } from "./WorkspaceShell";
import { Projects } from "../lib/api";
import { Button, EmptyState, Spinner } from "../components/ui";
import { Logo } from "../components/common";
import { useAuth, useToast } from "../context/AppContext";
import { timeAgo } from "../lib/format";

const OverviewWorkspace = lazy(() => import("./overview/OverviewWorkspace"));
const ArchitectureWorkspace = lazy(() => import("./architecture/ArchitectureWorkspace"));
const ImpactWorkspace = lazy(() => import("./impact/ImpactWorkspace"));
const ValidateWorkspace = lazy(() => import("./validate/ValidateWorkspace"));
const BuildWorkspace = lazy(() => import("./build/BuildWorkspace"));

function useRouteWorkspace() {
  const { ws, sub } = useParams();
  const workspace = WORKSPACES.includes(ws || "") ? ws : "overview";
  const archView = ARCH_VIEWS.includes(sub || "") ? sub : "topology";
  return { workspace, archView, buildView: sub === "versions" ? "versions" : "files" };
}

function Loading() {
  return (
    <div style={{ height: "100%", display: "grid", placeItems: "center" }}>
      <Spinner />
    </div>
  );
}

function WorkspaceContent() {
  const { workspace, viewingVersion, headVersion, viewVersion } = useWorkspace();
  const flush = workspace === "architecture" || workspace === "build";
  const banner =
    viewingVersion != null ? (
      <div className="ws-banner">
        <Eye />
        You are looking at version {viewingVersion}, which can't be edited. The current version is {headVersion}.
        <button className="link-btn" onClick={() => viewVersion(null)}>
          Go to the current version
        </button>
      </div>
    ) : null;
  return (
    <WorkspaceShell flush={flush} banner={banner}>
      <Suspense fallback={<Loading />}>
        {workspace === "overview" && <OverviewWorkspace />}
        {workspace === "architecture" && <ArchitectureWorkspace />}
        {workspace === "impact" && <ImpactWorkspace />}
        {workspace === "validate" && <ValidateWorkspace />}
        {workspace === "build" && <BuildWorkspace />}
      </Suspense>
    </WorkspaceShell>
  );
}

export function DemoWorkspacePage() {
  const { slug = "" } = useParams();
  const { workspace, archView, buildView } = useRouteWorkspace();
  const demo = getDemo(slug);
  useEffect(() => {
    if (demo) document.title = `${demo.blueprint.project.name}, InfraMind demo`;
  }, [demo]);
  if (!demo) {
    return (
      <div style={{ height: "100vh", display: "grid", placeItems: "center" }}>
        <EmptyState
          icon={<AlertTriangle />}
          title="Demo not found"
          body={`There is no demo called “${slug}”.`}
          action={
            <Link to="/" className="btn">
              Back home
            </Link>
          }
        />
      </div>
    );
  }
  return (
    <WorkspaceProvider
      mode="demo"
      basePath={`/demo/${slug}`}
      headBlueprint={demo.blueprint}
      viewingVersion={null}
      workspace={workspace}
      archView={archView}
      buildView={buildView}
      onViewVersion={() => {}}
      onReload={async () => {}}
    >
      <WorkspaceContent />
    </WorkspaceProvider>
  );
}

export function ProjectWorkspacePage() {
  const { projectId = "" } = useParams();
  const { workspace, archView, buildView } = useRouteWorkspace();
  const [params, setParams] = useSearchParams();
  const v = params.get("v") ? Number(params.get("v")) : null;
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(null);

  const load = useCallback(async () => {
    try {
      setState(await Projects.get(projectId));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [projectId]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (state) document.title = `${state.project.name}, InfraMind`;
  }, [state]);
  useEffect(() => {
    if (!v || !state?.revision || v === state.revision.version) {
      setVersion(null);
      return;
    }
    let live = true;
    Projects.revision(projectId, v)
      .then(r => live && setVersion(r.revision))
      .catch(() => live && setParams({}, { replace: true }));
    return () => {
      live = false;
    };
  }, [v, state?.revision, projectId, setParams]);

  if (error) {
    return (
      <div style={{ height: "100vh", display: "grid", placeItems: "center" }}>
        <EmptyState
          icon={<XCircle />}
          title="Could not open this project"
          body={error}
          action={
            <div className="row">
              <Button onClick={load}>Retry</Button>
              <Link to="/app/projects" className="btn btn-ghost">
                All projects
              </Link>
            </div>
          }
        />
      </div>
    );
  }
  if (!state)
    return (
      <div style={{ height: "100vh" }}>
        <Loading />
      </div>
    );
  if (!state.revision?.blueprint) return <DraftProject project={state.project} lastRun={state.lastRun} />;

  const viewing = version && v ? v : null;
  return (
    <WorkspaceProvider
      mode="project"
      basePath={`/app/p/${projectId}`}
      projectId={projectId}
      project={state.project}
      headRevision={state.revision}
      headBlueprint={state.revision.blueprint}
      versionBlueprint={viewing ? version?.blueprint : null}
      viewingVersion={viewing}
      workspace={workspace}
      archView={archView}
      buildView={buildView}
      onViewVersion={n => setParams(n ? { v: String(n) } : {}, { replace: true })}
      onReload={load}
      setProjectName={async name => {
        const r = await Projects.update(projectId, { name });
        setState(s => (s ? { ...s, project: { ...s.project, ...r.project } } : s));
      }}
    >
      <WorkspaceContent />
    </WorkspaceProvider>
  );
}

/** A project without any revision yet: show its specification and the latest generation attempt. */
function DraftProject({ project, lastRun }) {
  const nav = useNavigate();
  const { ai } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const spec = project.specification || {};
  const running = lastRun && (lastRun.status === "running" || lastRun.status === "queued");
  const generate = async () => {
    setBusy(true);
    try {
      const r = await Projects.generate(project.id);
      nav(`/app/p/${project.id}/generate?run=${r.run.id}`);
    } catch (e) {
      toast("error", "Could not start generation", e.message);
    } finally {
      setBusy(false);
    }
  };
  const rows = [
    ["Description", spec.description],
    ["Who uses it", spec.targetUsers],
    ["Main features", spec.coreFeatures],
    ["How busy", spec.scale],
    ["Technology", spec.stack],
    ["Sign-in", spec.auth],
    ["Connects to", spec.integrations],
    ["Must respect", spec.constraints]
  ];
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <header className="simple-bar">
        <Logo to="/app" compact />
        <Link to="/app/projects" className="ws-back">
          <ArrowLeft />
          All projects
        </Link>
      </header>
      <div className="ws-page" style={{ maxWidth: 860 }}>
        <div className="ws-page-head">
          <div>
            <h1 className="page-title">{project.name}</h1>
            <p>Your description is saved. Generate the blueprint when you are ready.</p>
          </div>
          <div className="row">
            {running ? (
              <Button
                variant="primary"
                icon={<Loader2 className="spin" />}
                onClick={() => nav(`/app/p/${project.id}/generate?run=${lastRun.id}`)}
              >
                View generation
              </Button>
            ) : (
              <Button variant="primary" size="lg" icon={<Sparkles />} loading={busy} disabled={!ai.configured} onClick={generate}>
                Generate blueprint
              </Button>
            )}
          </div>
        </div>
        {!ai.configured && (
          <div className="alert alert-warning">
            <AlertTriangle />
            This server has no AI key yet (OPENROUTER_API_KEY), so it can't generate. You can start from a template instead.
          </div>
        )}
        {lastRun && lastRun.status === "failed" && (
          <div className="alert alert-error">
            <XCircle />
            <div>
              <strong>The last generation failed</strong> {timeAgo(lastRun.finishedAt || lastRun.createdAt)} at stage “
              {lastRun.error?.stage}”: {lastRun.error?.message}
              <div>
                <button className="link-btn" onClick={() => nav(`/app/p/${project.id}/generate?run=${lastRun.id}`)}>
                  See the run log
                </button>
              </div>
            </div>
          </div>
        )}
        {lastRun && lastRun.status === "cancelled" && <div className="alert alert-info">The last generation was cancelled.</div>}
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <FileText />
              Your description
            </div>
          </div>
          <div className="card-pad stack">
            {rows.filter(([, v]) => v).length === 0 && <p className="faint">No specification fields were filled in.</p>}
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <div className="section-title" style={{ marginBottom: 4 }}>
                    {k}
                  </div>
                  <p style={{ whiteSpace: "pre-wrap" }}>{v}</p>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
