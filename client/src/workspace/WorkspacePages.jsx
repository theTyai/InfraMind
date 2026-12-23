import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Eye, Sparkles, AlertTriangle, ArrowLeft, Loader2, FileText, XCircle } from "lucide-react";
import { getDemo } from "@systemwright/engine/demos";
import { WorkspaceProvider, useWorkspace } from "./WorkspaceContext";
import { ORDER, PAGES } from "./pages";
import { WorkspaceShell } from "./WorkspaceShell";
import { CodeProvider } from "./code/CodeContext";
import { Projects } from "../lib/api";
import { Button, EmptyState, Spinner } from "../components/ui";
import { Logo } from "../components/common";
import { useAuth, useToast } from "../context/AppContext";
import { timeAgo } from "../lib/format";

const OverviewWorkspace = lazy(() => import("./overview/OverviewWorkspace"));
const ArchitectureWorkspace = lazy(() => import("./architecture/ArchitectureWorkspace"));
const ImpactWorkspace = lazy(() => import("./impact/ImpactWorkspace"));
const HldWorkspace = lazy(() => import("./design/HldWorkspace"));
const LldWorkspace = lazy(() => import("./design/LldWorkspace"));
const TestsWorkspace = lazy(() => import("./design/TestsWorkspace"));
const ValidateWorkspace = lazy(() => import("./validate/ValidateWorkspace"));
const BuildWorkspace = lazy(() => import("./build/BuildWorkspace"));
const CodeWorkspace = lazy(() => import("./code/CodeWorkspace"));

const WORKSPACES = new Set(ORDER.map(id => PAGES[id].ws));

/** The page, the item it shows and the level of the map all come from the address. */
function useRouteWorkspace() {
  const { ws, sub } = useParams();
  const [params] = useSearchParams();
  return { workspace: WORKSPACES.has(ws) ? ws : "overview", sub, at: params.get("at"), level: params.get("level"), fn: params.get("fn") };
}

function Loading() {
  return (
    <div className="center-fill">
      <Spinner />
    </div>
  );
}

function WorkspaceContent() {
  const { workspace, viewingVersion, headVersion, viewVersion } = useWorkspace();
  const flush = ["architecture", "build", "hld", "lld", "code"].includes(workspace);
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
        {workspace === "hld" && <HldWorkspace />}
        {workspace === "lld" && <LldWorkspace />}
        {workspace === "tests" && <TestsWorkspace />}
        {workspace === "impact" && <ImpactWorkspace />}
        {workspace === "validate" && <ValidateWorkspace />}
        {workspace === "build" && <BuildWorkspace />}
        {workspace === "code" && <CodeWorkspace />}
      </Suspense>
    </WorkspaceShell>
  );
}

export function DemoWorkspacePage() {
  const { slug = "" } = useParams();
  const route = useRouteWorkspace();
  const demo = getDemo(slug);
  useEffect(() => {
    if (demo) document.title = `${demo.blueprint.project.name}, Systemwright demo`;
  }, [demo]);
  if (!demo) {
    return (
      <div className="center-page">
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
      {...route}
      onViewVersion={() => {}}
      onReload={async () => {}}
    >
      <CodeProvider>
        <WorkspaceContent />
      </CodeProvider>
    </WorkspaceProvider>
  );
}

export function ProjectWorkspacePage() {
  const { projectId = "" } = useParams();
  const route = useRouteWorkspace();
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
    if (state) document.title = `${state.project.name}, Systemwright`;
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
      <div className="center-page">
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
      <div className="center-page">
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
      {...route}
      onViewVersion={n =>
        setParams(
          p => {
            const next = new URLSearchParams(p);
            n ? next.set("v", n) : next.delete("v");
            return next;
          },
          { replace: true }
        )
      }
      onReload={load}
      setProjectName={async name => {
        const r = await Projects.update(projectId, { name });
        setState(s => (s ? { ...s, project: { ...s.project, ...r.project } } : s));
      }}
    >
      <CodeProvider>
        <WorkspaceContent />
      </CodeProvider>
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
    <div className="draft">
      <header className="simple-bar">
        <Logo to="/app" compact />
        <Link to="/app/projects" className="ws-back">
          <ArrowLeft />
          All projects
        </Link>
      </header>
      <div className="ws-page narrow arrive">
        <div className="ws-page-head">
          <div>
            <h1 className="display">{project.name}</h1>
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
                  <div className="section-title">
                    {k}
                  </div>
                  <p className="as-typed">{v}</p>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
