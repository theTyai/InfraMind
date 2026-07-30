/**
 * Staged AI generation pipeline.
 *
 * Eight real stages, each persisted to the generation_runs collection and
 * streamed to the browser over SSE. Stages 1–6 are separate model calls that
 * build on each other's output; 6 also runs deterministic assembly; 7 is the
 * compiler; 8 seals an immutable revision. If any stage fails the run fails —
 * there is no fallback that fabricates a blueprint.
 */
import { EventEmitter } from "node:events";
import { compile } from "@inframind/engine";
import { config } from "../config.js";
import { GenerationRun, Project } from "../models/index.js";
import { chatJson, AiError } from "./ai/openrouter.js";
import * as P from "./ai/prompts.js";
import { assembleAnalysis, assembleDomains, assembleComponents, assembleCollections, assembleEndpoints, assembleBehaviour, finalizeBlueprint } from "./assemble.js";
import { createRevision } from "./revisions.js";
import { logActivity } from "./activity.js";

export const STAGES = [
  { id: "requirements", label: "Requirement Analysis" },
  { id: "domains", label: "Domain Identification" },
  { id: "components", label: "Component Discovery" },
  { id: "database", label: "Database Modeling" },
  { id: "api", label: "API Contract Generation" },
  { id: "architecture", label: "Architecture Construction" },
  { id: "validation", label: "Consistency Validation" },
  { id: "compile", label: "Blueprint Compilation" }
];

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
export function cancelRun(runId) {
  const c = controllers.get(String(runId));
  if (c) c.abort();
  return Boolean(c);
}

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

const brief = (items, fmt) => items.map(fmt).join("\n");

export async function startGeneration({ project, ownerId }) {
  const run = await GenerationRun.create({
    project: project._id, owner: ownerId, status: "queued", model: config.OPENROUTER_MODEL,
    stages: STAGES.map(s => ({ ...s, status: "pending" }))
  });
  await Project.updateOne({ _id: project._id }, { status: "generating" });
  const controller = new AbortController();
  controllers.set(String(run._id), controller);
  // Detached from the HTTP request on purpose: closing the tab does not kill the run.
  execute(run._id, project, ownerId, controller.signal)
    .catch(err => console.error("[pipeline] unexpected", err))
    .finally(() => controllers.delete(String(run._id)));
  return run;
}

async function execute(runId, project, ownerId, signal) {
  const id = String(runId);
  const emit = (type, data) => bus.emit(id, { type, ...data });
  const log = async (stage, level, message) => {
    const entry = { at: new Date(), stage, level, message };
    await GenerationRun.updateOne({ _id: runId }, { $push: { logs: { $each: [entry], $slice: -500 } } });
    emit("log", { log: entry });
  };
  const setStage = async (stageId, status, detail) => {
    const now = new Date();
    const set = { "stages.$.status": status };
    if (status === "active") set["stages.$.startedAt"] = now;
    else set["stages.$.finishedAt"] = now;
    if (detail) set["stages.$.detail"] = detail;
    await GenerationRun.updateOne({ _id: runId, "stages.id": stageId }, { $set: set });
    emit("stage", { stage: { id: stageId, status, detail: detail || "", at: now } });
  };
  const usage = { promptTokens: 0, completionTokens: 0 };
  const onUsage = (u) => { usage.promptTokens += u?.prompt_tokens || 0; usage.completionTokens += u?.completion_tokens || 0; };
  const spec = { name: project.name, ...(project.specification?.toObject?.() || project.specification || {}) };
  const specText = P.specToText(spec);
  const notes = [];
  const bp = {};
  let current = null;

  const stage = async (stageId, fn) => {
    if (signal.aborted) throw new AiError("Generation was cancelled.", { code: "cancelled" });
    current = stageId;
    await setStage(stageId, "active");
    const started = Date.now();
    const detail = await fn();
    if (stageId !== "validation" && stageId !== "compile") {
      const preview = previewOf(bp);
      await GenerationRun.updateOne({ _id: runId }, { $set: { preview } });
      emit("preview", { preview });
    }
    await setStage(stageId, "completed", detail);
    await log(stageId, "success", `${STAGES.find(s => s.id === stageId).label} finished in ${((Date.now() - started) / 1000).toFixed(1)}s${detail ? ` — ${detail}` : ""}`);
  };

  try {
    await GenerationRun.updateOne({ _id: runId }, { status: "running", startedAt: new Date() });
    emit("status", { status: "running" });
    await log(null, "info", `Using model ${config.OPENROUTER_MODEL}.`);
    await stage("requirements", async () => {
      await log("requirements", "info", "Reading the specification and extracting requirements, actors and assumptions…");
      const out = await chatJson({ system: P.SYSTEM, user: P.analysisPrompt(specText), schema: P.AnalysisSchema, signal, onUsage });
      Object.assign(bp, assembleAnalysis(out));
      if (project.name && project.name !== "Untitled blueprint") bp.project.name = project.name;
      return `${bp.requirements.length} requirements, ${bp.actors.length} actors, ${bp.assumptions.length} assumptions`;
    });

    await stage("domains", async () => {
      const ctx = brief(bp.requirements, r => `${r.id} [${r.priority}] ${r.title}`) + "\n" + brief(bp.actors, a => `${a.id} ${a.name} (${a.kind})`);
      const out = assembleDomains(await chatJson({ system: P.SYSTEM, user: P.domainPrompt(specText, ctx), schema: P.DomainSchema, signal, onUsage }));
      bp.domains = out.domains;
      bp.roadmap = out.roadmap;
      for (const d of out.domains) await log("domains", "info", `Domain “${d.name}”: ${d.entities.slice(0, 6).join(", ")}`);
      return `${out.domains.length} domains, ${out.domains.reduce((n, d) => n + d.entities.length, 0)} entities`;
    });

    await stage("components", async () => {
      const ctx = [
        "Requirements:", brief(bp.requirements, r => `${r.id} ${r.title}`),
        "Domains:", brief(bp.domains, d => `${d.name}: ${d.entities.join(", ")}`),
        `Stack preference: ${JSON.stringify(bp.project.stack)}`
      ].join("\n");
      const out = await chatJson({ system: P.SYSTEM, user: P.componentPrompt(specText, ctx), schema: P.ComponentSchema, signal, onUsage });
      Object.assign(bp, assembleComponents(out, bp, notes));
      return `${bp.components.length} components, ${bp.connections.length} connections, ${bp.decisions.length} decisions`;
    });

    await stage("database", async () => {
      const ctx = [
        "Domains and entities:", brief(bp.domains, d => `${d.name}: ${d.entities.join(", ")}`),
        "Components:", brief(bp.components, c => `${c.id} ${c.name} (${c.kind})`)
      ].join("\n");
      const out = await chatJson({ system: P.SYSTEM, user: P.collectionPrompt(specText, ctx), schema: P.CollectionSchema, signal, onUsage });
      Object.assign(bp, assembleCollections(out, bp, notes));
      return `${bp.collections.length} collections, ${bp.collections.reduce((n, c) => n + c.fields.length, 0)} fields`;
    });

    await stage("api", async () => {
      const ctx = [
        "Requirements:", brief(bp.requirements, r => `${r.id} ${r.title}`),
        "Actors:", brief(bp.actors, a => `${a.id} ${a.name}`),
        "Components:", brief(bp.components.filter(c => ["backend", "gateway", "auth", "worker"].includes(c.kind)), c => `${c.id} ${c.name} (${c.kind})`),
        "Collections:", brief(bp.collections, c => `${c.id} ${c.name}: ${c.fields.map(f => f.name).join(", ")}`)
      ].join("\n");
      const out = await chatJson({ system: P.SYSTEM, user: P.endpointPrompt(specText, ctx), schema: P.EndpointSchema, signal, onUsage, maxTokens: Math.max(config.OPENROUTER_MAX_TOKENS, 8000) });
      Object.assign(bp, assembleEndpoints(out, bp, notes));
      return `${bp.endpoints.length} endpoints`;
    });

    await stage("architecture", async () => {
      const ctx = [
        "Requirements:", brief(bp.requirements, r => `${r.id} ${r.title}`),
        "Actors:", brief(bp.actors, a => `${a.id} ${a.name}`),
        "Endpoints:", brief(bp.endpoints, e => `${e.id} ${e.method} ${e.path} — ${e.summary}`)
      ].join("\n");
      const out = await chatJson({ system: P.SYSTEM, user: P.behaviourPrompt(specText, ctx), schema: P.BehaviourSchema, signal, onUsage });
      Object.assign(bp, assembleBehaviour(out, bp, notes));
      for (const n of notes.slice(0, 20)) await log("architecture", "warn", n);
      if (notes.length > 20) await log("architecture", "warn", `…and ${notes.length - 20} more normalisation notes.`);
      return `${bp.workflows.length} workflows, ${bp.tests.length} tests${notes.length ? `, ${notes.length} references normalised` : ""}`;
    });

    let final;
    let report;
    await stage("validation", async () => {
      final = finalizeBlueprint(bp);
      report = compile(final);
      for (const s of report.suites) {
        await log("validation", s.verification === "unverified" ? "warn" : "info", `${s.name}: ${s.verification.replace("_", " ")} (${s.passed}/${s.evaluated} rules passed${s.notEvaluated ? `, ${s.notEvaluated} not evaluated` : ""})`);
      }
      return `${report.status.replace("_", " ")}, health ${report.health}% — ${report.counts.errors} errors, ${report.counts.warnings} warnings, ${report.repairs.length} repairs proposed`;
    });

    let version;
    await stage("compile", async () => {
      const r = await createRevision(project._id, ownerId, {
        blueprint: final, source: "generate",
        summary: `Generated from specification (${report.status}, health ${report.health}%)`,
        specification: spec, generationRun: runId
      });
      version = r.version;
      await GenerationRun.updateOne({ _id: runId }, { revision: r.revision._id, version });
      return `Saved as v${version}`;
    });

    await GenerationRun.updateOne({ _id: runId }, { status: "succeeded", finishedAt: new Date(), usage });
    logActivity(ownerId, "blueprint.generated", `Generated blueprint v${version}`, { project, meta: { version, status: report.status } });
    emit("done", { status: "succeeded", version });
  } catch (err) {
    const cancelled = signal.aborted || err?.code === "cancelled";
    const message = cancelled ? "Generation was cancelled." : err?.message || "Generation failed.";
    if (current) await setStage(current, "failed", message).catch(() => {});
    await log(current, "error", message).catch(() => {});
    await GenerationRun.updateOne({ _id: runId }, {
      status: cancelled ? "cancelled" : "failed", finishedAt: new Date(), usage,
      error: { message, stage: current, retryable: err instanceof AiError ? err.retryable : true }
    }).catch(() => {});
    // Project keeps its previous head if it had one; otherwise it is marked failed.
    await Project.updateOne({ _id: project._id }, [{ $set: { status: { $cond: [{ $gt: ["$headVersion", 0] }, "ready", "failed"] } } }], { updatePipeline: true }).catch(() => {});
    logActivity(ownerId, "blueprint.failed", `Generation ${cancelled ? "cancelled" : "failed"}: ${message}`.slice(0, 400), { project });
    emit("done", { status: cancelled ? "cancelled" : "failed", error: { message, stage: current } });
  }
}
