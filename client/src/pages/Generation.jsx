import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Braces, Check, CircleAlert, Database, ListChecks, Network, Play, RotateCcw, Tag, Users, Workflow, X } from "lucide-react";
import { Projects, runEventsUrl, ApiError } from "../lib/api";
import { Button } from "../components/ui";
import { Logo } from "../components/common";
import { SystemDrawing } from "../components/Sheet";
import { PartPicture } from "../components/flow/PartArt";
import { useToast } from "../context/AppContext";
import { cx, money, plural } from "../lib/format";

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

// The server sends something at least every 16 seconds, so a longer silence means the connection is dead.
const SILENCE_MS = 40_000;
const RECONNECT_MS = [1000, 2000, 4000, 8000, 15000, 15000, 30000];

/**
 * Follows a run over Server-Sent Events. When the connection drops it looks up
 * the saved copy and connects again, so a server restart only shows as a pause.
 * Changing `attempt` follows the same run again after it was continued.
 */
function useRun(projectId, runId, attempt) {
  const [run, setRun] = useState(null);
  const [lost, setLost] = useState(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!runId) return;
    let es, timer, silence, tries = 0, over = false;
    setLost(null);
    const connect = () => {
      es = new EventSource(runEventsUrl(projectId, runId), { withCredentials: true });
      const alive = () => {
        clearTimeout(silence);
        silence = setTimeout(dropped, SILENCE_MS);
      };
      alive();
      es.addEventListener("ping", alive);
      const on = (type, change) =>
        es.addEventListener(type, e => {
          alive();
          const data = JSON.parse(e.data);
          setRun(r => (type === "snapshot" ? data.run : r && change(r, data)));
        });
      on("snapshot");
      on("stage", (r, { stage }) => ({ ...r, stages: r.stages.map(x => (x.id === stage.id ? { ...x, ...stage } : x)) }));
      on("log", (r, { log }) => ({ ...r, logs: [...r.logs, log] }));
      on("preview", (r, { preview }) => ({ ...r, preview }));
      on("status", (r, { status }) => ({ ...r, status }));
      on("done", (r, d) => ({ ...r, status: d.status, version: d.version ?? r.version, error: d.error || r.error, finishedAt: r.finishedAt || new Date().toISOString() }));
      es.addEventListener("snapshot", () => {
        tries = 0;
        setWaiting(false);
      });
      es.addEventListener("done", () => {
        clearTimeout(silence);
        es.close();
        // Read the final record too: it says whether the run can be continued and what it cost.
        Projects.run(projectId, runId)
          .then(r => !over && setRun(r.run))
          .catch(() => {});
      });
      es.onerror = dropped;
    };
    const dropped = () => {
      clearTimeout(silence);
      es.close();
      Projects.run(projectId, runId)
        .then(r => {
          if (over) return;
          setRun(r.run);
          if (!FINISHED.includes(r.run.status)) again();
        })
        .catch(err => {
          if (over) return;
          // 0 and 5xx mean the server is away for a moment. Anything else will not fix itself.
          if (!(err instanceof ApiError) || (err.status > 0 && err.status < 500)) setLost(err.message);
          else again();
        });
    };
    const again = () => {
      if (tries >= RECONNECT_MS.length) {
        setWaiting(false);
        setLost("The server is not answering. Your blueprint is not lost: reload this page in a few minutes.");
        return;
      }
      setWaiting(true);
      timer = setTimeout(connect, RECONNECT_MS[tries]);
      tries += 1;
    };
    connect();
    return () => {
      over = true;
      clearTimeout(timer);
      clearTimeout(silence);
      es.close();
    };
  }, [projectId, runId, attempt]);
  return [run, lost, waiting];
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
  const [attempt, setAttempt] = useState(0);
  const [run, lost, waiting] = useRun(projectId, runId, attempt);
  const seconds = useSeconds(run);

  useEffect(() => {
    Projects.get(projectId)
      .then(r => setProject(r.project))
      .catch(() => {});
  }, [projectId]);

  const resume = async () => {
    setRetrying("resume");
    try {
      await Projects.resumeRun(projectId, runId);
      setAttempt(n => n + 1);
    } catch (e) {
      toast("error", "Could not continue", e instanceof ApiError ? e.message : undefined);
    } finally {
      setRetrying(false);
    }
  };
  const retry = async () => {
    setRetrying("restart");
    try {
      const r = await Projects.generate(projectId, run?.model);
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
  const doneStages = run?.stages.filter(s => s.status === "completed").length || 0;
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
        ? run.resumable
          ? `${plural(doneStages, "stage")} of ${run.stages.length} finished and kept. Continue from there, or start over.`
          : "Nothing from this attempt was saved."
        : waiting
          ? "Reconnecting to the server…"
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
          <div className="making-again">
            {run.resumable && (
              <Button className="btn-pencil" size="lg" icon={<Play />} onClick={resume} loading={retrying === "resume"} disabled={!!retrying}>
                Continue
              </Button>
            )}
            <Button
              className={run.resumable ? "btn-on-sheet" : "btn-pencil"}
              size="lg"
              icon={<RotateCcw />}
              onClick={retry}
              loading={retrying === "restart"}
              disabled={!!retrying}
            >
              {run.resumable ? "Start over" : "Try again"}
            </Button>
          </div>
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
          {run.usage?.promptTokens > 0 && (
            <p>
              Used {(run.usage.promptTokens + run.usage.completionTokens).toLocaleString()} tokens
              {run.usage.cost != null && `, ${money(run.usage.cost)}`}
            </p>
          )}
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
