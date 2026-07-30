import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Braces, Check, CircleAlert, Database, ListChecks, Network, RotateCcw, Tag, Users, Workflow, X } from "lucide-react";
import { Projects, runEventsUrl, ApiError } from "../lib/api";
import { Button } from "../components/ui";
import { Logo } from "../components/common";
import { SystemDrawing } from "../components/Sheet";
import { PartPicture } from "../components/flow/PartArt";
import { useToast } from "../context/AppContext";
import { cx, plural } from "../lib/format";

/** The pipeline's stages in everyday words: a short name, and what is going on while it runs. */
const STAGE_WORDS = {
  requirements: ["Read your idea", "Reading your idea and listing what it needs"],
  domains: ["Find the topics", "Sorting the needs into topics"],
  components: ["Choose the parts", "Choosing the parts and connecting them"],
  database: ["Shape the data", "Deciding what gets stored"],
  api: ["Write the API", "Writing the requests each part answers"],
  architecture: ["Map the flows", "Working out each flow, step by step"],
  validation: ["Check it all", "Checking that everything fits together"],
  compile: ["Save it", "Saving the first version"]
};
const TALLY = [
  ["requirements", "Requirements", ListChecks],
  ["actors", "People", Users],
  ["domains", "Topics", Tag],
  ["components", "Parts", Network],
  ["collections", "Data", Database],
  ["endpoints", "API requests", Braces],
  ["workflows", "Flows", Workflow]
];
const FINISHED = ["succeeded", "failed", "cancelled"];

/** Follows a run over Server-Sent Events, falling back to the saved copy when the stream drops. */
function useRun(projectId, runId) {
  const [run, setRun] = useState(null);
  const [lost, setLost] = useState(null);
  useEffect(() => {
    if (!runId) return;
    setRun(null);
    setLost(null);
    const es = new EventSource(runEventsUrl(projectId, runId), { withCredentials: true });
    const on = (type, change) =>
      es.addEventListener(type, e => {
        const data = JSON.parse(e.data);
        setRun(r => (type === "snapshot" ? data.run : r && change(r, data)));
      });
    on("snapshot");
    on("stage", (r, { stage }) => ({ ...r, stages: r.stages.map(x => (x.id === stage.id ? { ...x, ...stage } : x)) }));
    on("log", (r, { log }) => ({ ...r, logs: [...r.logs, log] }));
    on("preview", (r, { preview }) => ({ ...r, preview }));
    on("status", (r, { status }) => ({ ...r, status }));
    on("done", (r, d) => ({ ...r, status: d.status, version: d.version ?? r.version, error: d.error || r.error, finishedAt: r.finishedAt || new Date().toISOString() }));
    es.addEventListener("done", () => es.close());
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) return;
      es.close();
      Projects.run(projectId, runId)
        .then(r => setRun(r.run))
        .catch(err => setLost(err instanceof ApiError ? err.message : "Lost connection to the server."));
    };
    return () => es.close();
  }, [projectId, runId]);
  return [run, lost];
}

function useSeconds(run) {
  const done = run && FINISHED.includes(run.status);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [done]);
  if (!run) return 0;
  const start = new Date(run.startedAt || run.createdAt).getTime();
  return Math.max(0, Math.round(((run.finishedAt ? new Date(run.finishedAt).getTime() : now) - start) / 1000));
}

export default function Generation() {
  const { projectId = "" } = useParams();
  const [params] = useSearchParams();
  const runId = params.get("run") || "";
  const nav = useNavigate();
  const toast = useToast();
  const [project, setProject] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const [run, lost] = useRun(projectId, runId);
  const seconds = useSeconds(run);

  useEffect(() => {
    Projects.get(projectId)
      .then(r => setProject(r.project))
      .catch(() => {});
  }, [projectId]);

  const retry = async () => {
    setRetrying(true);
    try {
      const r = await Projects.generate(projectId);
      nav(`/app/p/${projectId}/generate?run=${r.run.id}`, { replace: true });
    } catch (e) {
      toast("error", "Could not restart", e instanceof ApiError ? e.message : undefined);
    } finally {
      setRetrying(false);
    }
  };

  const name = project?.name || "your blueprint";
  const status = run?.status;
  const stopped = status === "failed" || status === "cancelled";
  const active = run?.stages.find(s => s.status === "active");
  const found = run?.preview;
  const failedStage = run?.stages.find(s => s.id === run.error?.stage);
  const headline =
    status === "succeeded"
      ? `${project?.name || "Your blueprint"} is ready`
      : status === "failed"
        ? "The drawing stopped"
        : status === "cancelled"
          ? "You stopped the drawing"
          : `Drawing ${name}`;
  const now =
    status === "succeeded"
      ? `Finished in ${plural(seconds, "second")}. Every part, request and flow is ready to explore.`
      : stopped
        ? "Nothing from this attempt was saved."
        : active
          ? `${STAGE_WORDS[active.id]?.[1] || active.label}…`
          : "Getting started…";

  return (
    <div className="making">
      <header className="making-top">
        <Logo to="/app" compact />
        <Link to="/app/projects" className="making-back">
          <ArrowLeft aria-hidden />
          All projects
        </Link>
        {!stopped && status !== "succeeded" && <span className="making-note">You can leave this page. It keeps going without you.</span>}
      </header>

      <div className="making-head">
        <div>
          <h1>{headline}</h1>
          <p key={now} className="journey-text" role="status">
            {now}
          </p>
        </div>
        {status === "succeeded" && (
          <Link to={`/app/p/${projectId}`} className="btn btn-lg btn-pencil">
            Open {name}
          </Link>
        )}
        {stopped && (
          <Button className="btn-pencil" size="lg" icon={<RotateCcw />} onClick={retry} loading={retrying}>
            Try again
          </Button>
        )}
        {run && !stopped && status !== "succeeded" && (
          <div className="making-wait">
            <span className="making-clock">{seconds} s</span>
            <button className="btn btn-on-sheet" onClick={() => Projects.cancelRun(projectId, runId).catch(() => {})}>
              Stop
            </button>
          </div>
        )}
      </div>

      {(lost || run?.error) && (
        <div className="making-error" role="alert">
          <CircleAlert aria-hidden />
          <p>
            {lost || (
              <>
                {failedStage && <strong>It stopped at “{STAGE_WORDS[failedStage.id]?.[0] || failedStage.label}”. </strong>}
                {run.error.message}
              </>
            )}
          </p>
        </div>
      )}

      <div className="making-body">
        <div className="making-board">
          {found?.components?.length ? (
            <Drawn name={name} found={found} moving={!stopped} />
          ) : (
            <Reading text={project?.specification?.description || project?.description || ""} found={found} busy={!stopped && !lost} />
          )}
        </div>
        <aside className="making-found" aria-label="Found so far">
          <h2>Found so far</h2>
          <ul>
            {TALLY.map(([key, label, Icon]) => (
              <Found key={key} label={label} icon={<Icon aria-hidden />} items={found?.[key] || []} />
            ))}
          </ul>
        </aside>
      </div>

      <ol className="making-stages" aria-label="Stages">
        {(run?.stages || Object.keys(STAGE_WORDS).map(id => ({ id, status: "pending" }))).map(s => (
          <li key={s.id} className={s.status} aria-current={s.status === "active" ? "step" : undefined}>
            <span className="making-mark" aria-hidden>
              {s.status === "completed" && <Check />}
              {s.status === "failed" && <X />}
            </span>
            {STAGE_WORDS[s.id]?.[0] || s.label}
          </li>
        ))}
      </ol>
      {run && <Log run={run} />}
    </div>
  );
}

/** Before there are parts: the person's own words being read, and the needs found in them. */
function Reading({ text, found, busy }) {
  const notes = found?.requirements || [];
  const kinds = ["frontend", "gateway", "backend", "database"];
  return (
    <div className="reading">
      {text && (
        <div className={cx("reading-page", busy && "busy")}>
          <p>{text}</p>
        </div>
      )}
      {notes.length > 0 ? (
        <ul className="reading-notes" aria-label="Requirements">
          {notes.slice(0, 9).map((n, i) => (
            <li key={n} style={{ "--i": i }}>
              {n}
            </li>
          ))}
        </ul>
      ) : (
        <div className="reading-parts" aria-hidden>
          {kinds.map((k, i) => (
            <span key={k} style={{ "--i": i }}>
              <PartPicture kind={k} size={116} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Drawn({ name, found, moving }) {
  const { components, connections } = found;
  const bp = useMemo(() => ({ project: { name }, components, connections }), [name, components, connections]);
  return <SystemDrawing bp={bp} mode="LR" plot traffic={moving} />;
}

function Found({ label, icon, items }) {
  const names = items.map(x => (typeof x === "string" ? x : x.name));
  return (
    <li className={cx(names.length > 0 && "has")}>
      {icon}
      <div>
        <strong>{label}</strong>
        <span className="truncate" title={names.join(", ")}>
          {names.length ? names.slice(0, 4).join(", ") : "Not yet"}
        </span>
      </div>
      <b key={names.length}>{names.length || ""}</b>
    </li>
  );
}

function Log({ run }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (open) ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [open, run.logs.length]);
  return (
    <div className="making-log">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open}>
        {open ? "Hide" : "Show"} technical log
      </button>
      {open && (
        <div ref={ref} className="making-log-lines" tabIndex={0} role="log">
          <p>Model: {run.model}</p>
          {run.logs.map((l, i) => (
            <p key={i} className={l.level}>
              <time>{new Date(l.at).toLocaleTimeString([], { hour12: false })}</time> {l.message}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
