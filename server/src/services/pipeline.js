/**
 * Staged AI generation pipeline.
 *
 * Nine real stages, each saved to the generation_runs collection and streamed
 * to the browser over SSE. Stages 1 to 7 are separate model calls that build on
 * each other's output, each followed by deterministic assembly; 8 is the
 * compiler; 9 seals an immutable revision. If a stage fails the run fails: there
 * is no fallback that makes up a blueprint. Only the written detail of stage 7
 * may be missing, because the design is complete without it, and the log says so.
 *
 * A run survives its server. Every finished stage is saved as a checkpoint, and
 * the server working on a run holds a lease that it keeps renewing. When the
 * lease lapses, `recoverRuns` picks the run up after its last finished stage.
 * Every write names the lease holder, so a server that lost a run cannot
 * interfere with the one that took over.
 */
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { compile, redactSecrets, stampModules } from "@systemwright/engine";
import { config } from "../config.js";
import { GenerationRun, Project } from "../models/index.js";
import { HttpError } from "../lib/http.js";
import { chatJson, AiError } from "./ai/openrouter.js";
import * as P from "./ai/prompts.js";
import { assembleAnalysis, assembleDomains, assembleComponents, assembleCollections, assembleEndpoints, assembleBehaviour, finalizeBlueprint } from "./assemble.js";
import { pickTargets, writeDesign } from "./design.js";
import { createRevision } from "./revisions.js";
import { logActivity } from "./activity.js";

export const STAGES = [
  { id: "requirements", label: "Requirement Analysis" },
  { id: "domains", label: "Domain Identification" },
  { id: "components", label: "Component Discovery" },
  { id: "database", label: "Database Modeling" },
  { id: "api", label: "API Contract Generation" },
  { id: "architecture", label: "Architecture Construction" },
  { id: "design", label: "Implementation Design" },
  { id: "validation", label: "Consistency Validation" },
  { id: "compile", label: "Blueprint Compilation" }
];
/** These two only take a moment and work on the checkpoint, so they always run again. */
const LOCAL_STAGES = ["validation", "compile"];
export const FINISHED = ["succeeded", "failed", "cancelled"];

const WORKER = crypto.randomUUID();
const MAX_RECOVERIES = 3;
/** Older than this, nobody is waiting any more: offer to continue instead of spending tokens unasked. */
const RECOVER_WITHIN_MS = 30 * 60_000;
const INTERRUPTED = "The server stopped while this was being drawn. Continue to pick up after the last finished stage.";
const lease = () => new Date(Date.now() + config.GENERATION_LEASE_SEC * 1000);

/** In-process fan-out of live run events. Persisted state lives in MongoDB. */
const bus = new EventEmitter();
bus.setMaxListeners(500);
const controllers = new Map();

export function subscribe(runId, fn) {
  const key = String(runId);
  bus.on(key, fn);
  return () => bus.off(key, fn);
}
export function isActive(runId) { return controllers.has(String(runId)); }

/** The names and links found so far: enough to draw, without descriptions or field details. */
export function previewOf(bp) {
  const names = (list = []) => list.map(x => x.title || x.name);
  return {
    requirements: names(bp.requirements),
    actors: names(bp.actors),
    domains: names(bp.domains),
    components: (bp.components || []).map(({ id, name, kind, technology }) => ({ id, name, kind, technology })),
    connections: (bp.connections || []).map(({ id, from, to, kind }) => ({ id, from, to, kind })),
    collections: names(bp.collections),
    endpoints: (bp.endpoints || []).map(({ method, path }) => `${method} ${path}`),
    workflows: names(bp.workflows)
  };
}

const lines = (items, fmt) => items.map(fmt).join("\n");

/** Move a run to its end state, once. Returns false when it had already ended. */
async function finish(runId, status, error, filter = {}) {
  const run = await GenerationRun.findOneAndUpdate({ _id: runId, active: true, ...filter }, {
    $set: { status, finishedAt: new Date(), error, "stages.$[now].status": "failed", "stages.$[now].finishedAt": new Date(), "stages.$[now].detail": error.message },
    $unset: { active: 1 }
  }, { arrayFilters: [{ "now.status": "active" }], returnDocument: "after", projection: { checkpoint: 0 } });
  if (!run) return false;
  // The project keeps its previous version if it had one; otherwise it is marked failed.
  await Project.updateOne({ _id: run.project }, [{ $set: { status: { $cond: [{ $gt: ["$headVersion", 0] }, "ready", "failed"] } } }], { updatePipeline: true });
  await logActivity(run.owner, "blueprint.failed", `Generation ${status === "cancelled" ? "cancelled" : "failed"}: ${error.message}`.slice(0, 400), { project: await Project.findById(run.project, { name: 1 }) });
  bus.emit(String(runId), { type: "done", status, error });
  return true;
}

/** Stop a run, wherever it is being worked on. */
export async function cancelRun(runId) {
  const run = await GenerationRun.findById(runId, { stages: 1 }).lean();
  const stage = run?.stages.find(s => s.status === "active")?.id || null;
  const stopped = await finish(runId, "cancelled", { message: "Generation was cancelled.", stage, retryable: true });
  controllers.get(String(runId))?.abort("cancelled");
  return stopped;
}

function launch(run) {
  const id = String(run._id);
  const controller = new AbortController();
  controllers.set(id, controller);
  const beat = setInterval(async () => {
    const r = await GenerationRun.updateOne({ _id: run._id, worker: WORKER, active: true }, { leaseUntil: lease() }).catch(() => null);
    if (r && !r.matchedCount) controller.abort("lost");
  }, config.GENERATION_LEASE_SEC * 1000 / 3);
  const limit = setTimeout(() => controller.abort("timeout"), config.GENERATION_TIMEOUT_MIN * 60_000);
  // Detached from the HTTP request on purpose: closing the tab does not stop the run.
  execute(run, controller.signal)
    .catch(err => console.error("[pipeline]", redactSecrets(String(err?.stack || err))))
    .finally(() => { clearInterval(beat); clearTimeout(limit); controllers.delete(id); });
}

export async function startGeneration({ project, ownerId, model }) {
  let run;
  try {
    run = await GenerationRun.create({
      project: project._id, owner: ownerId, status: "queued", active: true, worker: WORKER, leaseUntil: lease(), model,
      specification: { name: project.name, ...(project.specification?.toObject?.() || project.specification || {}) },
      stages: STAGES.map(s => ({ ...s, status: "pending" }))
    });
  } catch (err) {
    if (err?.code === 11000) throw await alreadyRunning(project._id);
    throw err;
  }
  await Project.updateOne({ _id: project._id }, { status: "generating" });
  launch(run);
  return run;
}

async function alreadyRunning(projectId) {
  const other = await GenerationRun.findOne({ project: projectId, active: true }, { _id: 1 }).lean();
  return new HttpError(409, "A generation is already running for this project.", other ? { runId: [String(other._id)] } : undefined);
}

export const canResume = (run) => ["failed", "cancelled"].includes(run.status) && Boolean(run.specification) && run.stages[0]?.status === "completed";

/** Continue a stopped run after its last finished stage. */
export async function resumeGeneration(run) {
  if (!canResume(run)) throw new HttpError(409, "There is nothing to continue. Start a new generation instead.");
  let next;
  try {
    next = await GenerationRun.findOneAndUpdate({ _id: run._id, status: run.status }, {
      $set: { status: "queued", active: true, worker: WORKER, leaseUntil: lease(), recoveries: 0, startedAt: new Date(), stages: rewind(run.stages) },
      $unset: { error: 1, finishedAt: 1 }
    }, { returnDocument: "after" });
  } catch (err) {
    if (err?.code === 11000) throw await alreadyRunning(run.project);
    throw err;
  }
  if (!next) throw new HttpError(409, "This generation is already being continued.");
  await Project.updateOne({ _id: run.project }, { status: "generating" });
  launch(next);
  return next;
}

/** Everything that did not finish goes back to waiting. What it already cost stays on the record. */
const rewind = (stages) => STAGES.map(known => {
  // Stages that were added since this run started are still to come.
  const s = stages.find(x => x.id === known.id);
  if (!s) return { ...known, status: "pending" };
  const { startedAt, finishedAt, detail, ...rest } = s.toObject?.() || s;
  return s.status === "completed" && !LOCAL_STAGES.includes(s.id) ? { ...rest, startedAt, finishedAt, detail } : { ...rest, status: "pending" };
});

/** Take over runs whose server stopped. Called at start-up and every few seconds after. */
export async function recoverRuns() {
  const now = new Date();
  const lapsed = await GenerationRun.find({ active: true, leaseUntil: { $lt: now } }, { checkpoint: 0 });
  for (const run of lapsed) {
    if (isActive(run._id)) continue;
    const mine = { leaseUntil: run.leaseUntil };
    if (run.recoveries >= MAX_RECOVERIES || now - run.leaseUntil > RECOVER_WITHIN_MS || !config.aiConfigured) {
      await finish(run._id, "failed", { message: INTERRUPTED, stage: run.stages.find(s => s.status === "active")?.id || null, retryable: true }, mine);
      continue;
    }
    const next = await GenerationRun.findOneAndUpdate({ _id: run._id, active: true, ...mine },
      { $set: { worker: WORKER, leaseUntil: lease(), stages: rewind(run.stages) }, $inc: { recoveries: 1 } }, { returnDocument: "after" });
    if (next) launch(next);
  }
  // Runs from before leases existed cannot be continued.
  await GenerationRun.updateMany({ status: { $in: ["queued", "running"] }, active: { $exists: false } },
    { status: "failed", finishedAt: now, error: { message: "Interrupted by a server restart. Start a new generation.", retryable: true } });
}

/** On shutdown, hand unfinished runs back so the next server continues them straight away. */
export async function releaseRuns() {
  for (const c of controllers.values()) c.abort("shutdown");
  await GenerationRun.updateMany({ worker: WORKER, active: true }, { leaseUntil: new Date() });
}

async function execute(run, signal) {
  const runId = run._id, ownerId = run.owner, projectId = run.project;
  const id = String(runId);
  const held = { _id: runId, worker: WORKER, active: true };
  const emit = (type, data) => bus.emit(id, { type, ...data });
  const stop = () => new AiError("Generation was stopped.", { code: "cancelled" });
  /** Write to the run, but only while it is still ours. */
  const save = async (update, filter = {}) => {
    const r = await GenerationRun.updateOne({ ...held, ...filter }, update);
    if (!r.matchedCount) throw stop();
  };
  const log = async (stage, level, text) => {
    const entry = { at: new Date(), stage, level, message: redactSecrets(text) };
    await save({ $push: { logs: { $each: [entry], $slice: -500 } } });
    emit("log", { log: entry });
  };

  const bp = run.checkpoint?.bp || {};
  const notes = run.checkpoint?.notes || [];
  const spec = run.specification || {};
  const specText = P.specToText(spec);
  const finished = new Set(run.stages.filter(s => s.status === "completed").map(s => s.id));
  let current = null;

  const onUsage = async (u) => {
    const prompt = u?.prompt_tokens || 0, completion = u?.completion_tokens || 0, cost = Number.isFinite(u?.cost) ? u.cost : null;
    // Counted straight away, so what was spent is known even if the run stops here.
    await save({ $inc: {
      "usage.promptTokens": prompt, "usage.completionTokens": completion, ...(cost == null ? {} : { "usage.cost": cost, "stages.$.cost": cost }),
      "stages.$.calls": 1, "stages.$.promptTokens": prompt, "stages.$.completionTokens": completion
    } }, { "stages.id": current });
  };
  const onRetry = ({ reason, waitMs, attempt, of }) => log(current, "warn", `${reason.replace(/[.!?]?$/, ".")} Trying again${waitMs ? ` in ${(waitMs / 1000).toFixed(1)}s` : ""} (${attempt} of ${of}).`);
  const ask = (options) => chatJson({ system: P.SYSTEM, model: run.model, signal, onUsage, onRetry, ...options });

  const begin = async (stageId) => {
    if (signal.aborted) throw stop();
    current = stageId;
    const at = new Date();
    await save({ $set: { "stages.$.status": "active", "stages.$.startedAt": at } }, { "stages.id": stageId });
    emit("stage", { stage: { id: stageId, status: "active", detail: "", at } });
  };
  const stage = async (stageId, fn) => {
    if (finished.has(stageId)) return;
    await begin(stageId);
    const started = Date.now();
    const detail = await fn();
    const set = { "stages.$.status": "completed", "stages.$.finishedAt": new Date(), "stages.$.detail": detail };
    if (!LOCAL_STAGES.includes(stageId)) Object.assign(set, { checkpoint: { bp, notes }, preview: previewOf(bp) });
    // The checkpoint and the tick are one write: a stage counts as done only if its result is saved.
    await save({ $set: set }, { "stages.id": stageId });
    if (set.preview) emit("preview", { preview: set.preview });
    emit("stage", { stage: { id: stageId, status: "completed", detail, at: new Date() } });
    await log(stageId, "success", `${STAGES.find(s => s.id === stageId).label} finished in ${((Date.now() - started) / 1000).toFixed(1)}s${detail ? ` — ${detail}` : ""}`);
  };

  try {
    await save({ $set: { status: "running", startedAt: run.startedAt || new Date() } });
    emit("status", { status: "running" });
    await log(null, "info", finished.size ? `Continuing after ${STAGES.find(s => s.id === [...finished].at(-1)).label}, with model ${run.model}.` : `Using model ${run.model}.`);
    await stage("requirements", async () => {
      await log("requirements", "info", "Reading the specification and extracting requirements, actors and assumptions…");
      const out = await ask({ user: P.analysisPrompt(specText), schema: P.AnalysisSchema });
      Object.assign(bp, assembleAnalysis(out));
      if (spec.name && spec.name !== "Untitled blueprint") bp.project.name = spec.name;
      return `${bp.requirements.length} requirements, ${bp.actors.length} actors, ${bp.assumptions.length} assumptions`;
    });

    await stage("domains", async () => {
      const ctx = P.quoted("context", [lines(bp.requirements, r => `${r.id} [${r.priority}] ${r.title}`), lines(bp.actors, a => `${a.id} ${a.name} (${a.kind})`)].join("\n"));
      const out = assembleDomains(await ask({ user: P.domainPrompt(specText, ctx), schema: P.DomainSchema }));
      bp.domains = out.domains;
      bp.roadmap = out.roadmap;
      for (const d of out.domains) await log("domains", "info", `Domain “${d.name}”: ${d.entities.slice(0, 6).join(", ")}`);
      return `${out.domains.length} domains, ${out.domains.reduce((n, d) => n + d.entities.length, 0)} entities`;
    });

    await stage("components", async () => {
      const ctx = P.quoted("context", [
        "Requirements:", lines(bp.requirements, r => `${r.id} ${r.title}`),
        "Domains:", lines(bp.domains, d => `${d.name}: ${d.entities.join(", ")}`),
        `Stack preference: ${JSON.stringify(bp.project.stack)}`
      ].join("\n"));
      const out = await ask({ user: P.componentPrompt(specText, ctx), schema: P.ComponentSchema });
      Object.assign(bp, assembleComponents(out, bp, notes));
      return `${bp.components.length} components, ${bp.connections.length} connections, ${bp.decisions.length} decisions`;
    });

    await stage("database", async () => {
      const ctx = P.quoted("context", [
        "Domains and entities:", lines(bp.domains, d => `${d.name}: ${d.entities.join(", ")}`),
        "Components:", lines(bp.components, c => `${c.id} ${c.name} (${c.kind})`)
      ].join("\n"));
      const out = await ask({ user: P.collectionPrompt(specText, ctx), schema: P.CollectionSchema });
      Object.assign(bp, assembleCollections(out, bp, notes));
      return `${bp.collections.length} collections, ${bp.collections.reduce((n, c) => n + c.fields.length, 0)} fields`;
    });

    await stage("api", async () => {
      const ctx = P.quoted("context", [
        "Requirements:", lines(bp.requirements, r => `${r.id} ${r.title}`),
        "Actors:", lines(bp.actors, a => `${a.id} ${a.name}`),
        "Components:", lines(bp.components.filter(c => ["backend", "gateway", "auth", "worker"].includes(c.kind)), c => `${c.id} ${c.name} (${c.kind})`),
        "Collections:", lines(bp.collections, c => `${c.id} ${c.name}: ${c.fields.map(f => f.name).join(", ")}`)
      ].join("\n"));
      const out = await ask({ user: P.endpointPrompt(specText, ctx), schema: P.EndpointSchema, maxTokens: Math.max(config.OPENROUTER_MAX_TOKENS, 8000) });
      Object.assign(bp, assembleEndpoints(out, bp, notes));
      return `${bp.endpoints.length} endpoints`;
    });

    await stage("architecture", async () => {
      const ctx = P.quoted("context", [
        "Requirements:", lines(bp.requirements, r => `${r.id} ${r.title}`),
        "Actors:", lines(bp.actors, a => `${a.id} ${a.name}`),
        "Endpoints:", lines(bp.endpoints, e => `${e.id} ${e.method} ${e.path} — ${e.summary}`)
      ].join("\n"));
      const out = await ask({ user: P.behaviourPrompt(specText, ctx), schema: P.BehaviourSchema });
      Object.assign(bp, assembleBehaviour(out, bp, notes));
      for (const n of notes.slice(0, 20)) await log("architecture", "warn", n);
      if (notes.length > 20) await log("architecture", "warn", `…and ${notes.length - 20} more normalisation notes.`);
      return `${bp.workflows.length} workflows, ${bp.tests.length} tests${notes.length ? `, ${notes.length} references normalised` : ""}`;
    });

    await stage("design", async () => {
      // The derived design needs every default in place, so it is read from the finished blueprint.
      const whole = finalizeBlueprint(bp);
      const targets = pickTargets(whole);
      if (!targets.length) return "Nothing here needs more detail";
      const count = targets.reduce((n, t) => n + t.functions.length, 0);
      await log("design", "info", `Writing steps, edge cases and rollback for ${count} functions in ${targets.length} modules…`);
      const dropped = [];
      try {
        bp.modules = await writeDesign(o => ask({ ...o, maxTokens: Math.max(config.OPENROUTER_MAX_TOKENS, 8000) }), whole, targets, dropped);
      } catch (err) {
        if (!(err instanceof AiError) || signal.aborted) throw err;
        bp.modules = [];
        await log("design", "warn", `${err.message} The design is saved without written detail. You can ask for it later under Low-level design.`);
        return "No written detail";
      }
      bp.modules = stampModules({ ...whole, modules: bp.modules }).modules;
      for (const n of dropped.slice(0, 10)) await log("design", "warn", n);
      return `${bp.modules.reduce((n, m) => n + m.methods.length, 0)} functions described in ${bp.modules.length} modules`;
    });

    let final;
    let report;
    await stage("validation", async () => {
      final = finalizeBlueprint(bp);
      report = compile(final);
      for (const s of report.suites) {
        await log("validation", s.verification === "unverified" ? "warn" : "info", `${s.name}: ${s.verification.replace("_", " ")} (${s.passed}/${s.evaluated} rules passed${s.notEvaluated ? `, ${s.notEvaluated} not evaluated` : ""})`);
      }
      return `${report.status.replace("_", " ")}, health ${report.health}%, coverage ${report.coverage.percent}% — ${report.counts.errors} errors, ${report.counts.warnings} warnings, ${report.repairs.length} repairs proposed`;
    });

    await begin("compile");
    const { revision, version } = await createRevision(projectId, ownerId, {
      blueprint: final, source: "generate",
      summary: `Generated from specification (${report.status}, health ${report.health}%)`,
      specification: spec, generationRun: runId
    });
    // The version exists now, so the run succeeded, even if someone pressed Stop a moment ago.
    const detail = `Saved as v${version}`, at = new Date();
    await GenerationRun.updateOne({ _id: runId }, {
      $set: { status: "succeeded", finishedAt: at, revision: revision._id, version, checkpoint: null, "stages.$[last].status": "completed", "stages.$[last].finishedAt": at, "stages.$[last].detail": detail },
      $unset: { active: 1, error: 1 }
    }, { arrayFilters: [{ "last.id": "compile" }] });
    emit("stage", { stage: { id: "compile", status: "completed", detail, at } });
    emit("done", { status: "succeeded", version });
    logActivity(ownerId, "blueprint.generated", `Generated blueprint v${version}`, { project: await Project.findById(projectId, { name: 1 }), meta: { version, status: report.status } });
  } catch (err) {
    // Cancelled runs are already closed, and handed-over runs belong to another server now.
    if (["cancelled", "lost", "shutdown"].includes(signal.reason)) return;
    const message = signal.reason === "timeout" ? `This took longer than ${config.GENERATION_TIMEOUT_MIN} minutes, so it was stopped.` : redactSecrets(err?.message || "Generation failed.");
    await log(current, "error", message).catch(() => {});
    await finish(runId, "failed", { message, stage: current, retryable: err instanceof AiError ? err.retryable : true }, { worker: WORKER });
  }
}
