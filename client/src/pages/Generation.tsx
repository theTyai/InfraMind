import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Check, X, RotateCcw, Square, ArrowRight, CircleAlert, Info, CheckCircle2, AlertTriangle } from "lucide-react";
import { Projects, runEventsUrl, ApiError, type RunView, type RunStage, type RunLog } from "../lib/api";
import { Button, Badge, Breadcrumbs } from "../components/ui";
import { useToast } from "../context/AppContext";
import { cx } from "../lib/format";

/** Live generation screen driven by real Server-Sent Events from the pipeline. */
export default function Generation() {
  const { projectId = "" } = useParams();
  const [params] = useSearchParams();
  const runId = params.get("run") || "";
  const nav = useNavigate();
  const toast = useToast();
  const [run, setRun] = useState<RunView | null>(null);
  const [projectName, setProjectName] = useState("");
  const [connError, setConnError] = useState<string>();
  const [retrying, setRetrying] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => { Projects.get(projectId).then(r => setProjectName(r.project.name)).catch(() => {}); }, [projectId]);

  useEffect(() => {
    if (!runId) return;
    setConnError(undefined);
    const es = new EventSource(runEventsUrl(projectId, runId), { withCredentials: true });
    const patchStage = (s: Partial<RunStage> & { id: string }) => setRun(r => r && ({ ...r, stages: r.stages.map(x => x.id === s.id ? { ...x, ...s } : x) }));
    es.addEventListener("snapshot", (e) => setRun(JSON.parse((e as MessageEvent).data).run));
    es.addEventListener("stage", (e) => { const { stage } = JSON.parse((e as MessageEvent).data); patchStage(stage); });
    es.addEventListener("log", (e) => { const { log } = JSON.parse((e as MessageEvent).data); setRun(r => r && ({ ...r, logs: [...r.logs, log as RunLog] })); });
    es.addEventListener("status", (e) => { const d = JSON.parse((e as MessageEvent).data); setRun(r => r && ({ ...r, status: d.status })); });
    es.addEventListener("done", (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      setRun(r => r && ({ ...r, status: d.status, version: d.version ?? r.version, error: d.error || r.error }));
      es.close();
    });
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) return;
      es.close();
      // Fall back to the persisted run so the screen is never stuck.
      Projects.run(projectId, runId).then(r => setRun(r.run)).catch(err => setConnError(err instanceof ApiError ? err.message : "Lost connection to the server."));
    };
    return () => es.close();
  }, [projectId, runId]);

  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [run?.logs.length]);

  const retry = async () => {
    setRetrying(true);
    try { const r = await Projects.generate(projectId); nav(`/app/p/${projectId}/generate?run=${r.run.id}`, { replace: true }); }
    catch (e) { toast("error", "Could not restart", e instanceof ApiError ? e.message : undefined); }
    finally { setRetrying(false); }
  };
  const cancel = async () => { await Projects.cancelRun(projectId, runId).catch(() => {}); };

  const done = run && ["succeeded", "failed", "cancelled"].includes(run.status);
  const completed = run?.stages.filter(s => s.status === "completed").length || 0;
  const pct = run ? Math.round((completed / run.stages.length) * 100) : 0;
  const elapsed = run?.startedAt ? Math.round(((run.finishedAt ? new Date(run.finishedAt).getTime() : Date.now()) - new Date(run.startedAt).getTime()) / 1000) : 0;

  return (
    <div className="page" style={{ maxWidth: 1040 }}>
      <Breadcrumbs items={[{ label: "Projects", to: "/app/projects" }, { label: projectName || "Project", to: `/app/p/${projectId}` }, { label: "Generation" }]} />
      <div className="row-between" style={{ margin: "16px 0 8px", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">{run?.status === "succeeded" ? "Blueprint ready" : run?.status === "failed" ? "Generation failed" : run?.status === "cancelled" ? "Generation cancelled" : "Generating engineering blueprint"}</h1>
          <p className="page-subtitle">{run ? <>Model <span className="mono">{run.model}</span> · {completed}/{run.stages.length} stages · {elapsed}s</> : "Connecting…"}</p>
        </div>
        <div className="row">
          {!done && run && <Button icon={<Square />} onClick={cancel}>Cancel</Button>}
          {(run?.status === "failed" || run?.status === "cancelled") && <Button variant="primary" icon={<RotateCcw />} onClick={retry} loading={retrying}>Retry generation</Button>}
          {run?.status === "succeeded" && <Button variant="primary" icon={<ArrowRight />} onClick={() => nav(`/app/p/${projectId}`)}>Open workspace</Button>}
        </div>
      </div>
      <div className="meter" style={{ marginBottom: 20 }}><span style={{ width: `${pct}%`, background: run?.status === "failed" ? "var(--error)" : run?.status === "succeeded" ? "var(--success)" : undefined }} /></div>
      {connError && <div className="alert alert-error" style={{ marginBottom: 12 }}><CircleAlert />{connError}</div>}
      {run?.error && <div className="alert alert-error" style={{ marginBottom: 16 }} role="alert"><CircleAlert /><div><strong>{run.error.stage ? `Failed during ${run.stages.find(s => s.id === run.error!.stage)?.label || run.error.stage}.` : "Failed."}</strong> {run.error.message}<div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Nothing was saved from this run. {run.error.retryable ? "You can retry." : "Fix the configuration and retry."}</div></div></div>}
      <div className="gen" style={{ padding: 0 }}>
        <div className="card card-pad">
          <div className="gen-stages">
            {(run?.stages || []).map((s, i) => (
              <div key={s.id} className={cx("gen-stage", s.status)}>
                <div className="gen-dot">{s.status === "completed" ? <Check /> : s.status === "failed" ? <X /> : s.status === "active" ? <span className="spinner" style={{ width: 11, height: 11 }} /> : i + 1}</div>
                <div><div className="l">{s.label}</div>{s.detail && <div className="d">{s.detail}</div>}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="stack">
          <div className="row-between"><span className="section-title">Live log</span>{run && <Badge tone={run.status === "succeeded" ? "success" : run.status === "failed" ? "error" : run.status === "cancelled" ? "warning" : "accent"} dot>{run.status}</Badge>}</div>
          <div className="logs" ref={logRef} aria-live="polite">
            {(run?.logs || []).map((l, i) => (
              <div key={i} className={`log ${l.level}`}>
                <span className="t">{new Date(l.at).toLocaleTimeString([], { hour12: false })}</span>
                <span className="i">{l.level === "success" ? <CheckCircle2 width={12} /> : l.level === "warn" ? <AlertTriangle width={12} /> : l.level === "error" ? <CircleAlert width={12} /> : <Info width={12} />}</span>
                <span className="m">{l.message}</span>
              </div>
            ))}
            {!run && <div className="log info"><span /><span /><span className="m">Waiting for the pipeline…</span></div>}
          </div>
        </div>
      </div>
    </div>
  );
}
