import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { safeParseBlueprint, analyzeImpact, applyPatch, PatchError, compile, mockRequest } from "@inframind/engine";
import { getDemo } from "@inframind/engine/demos";
import { config } from "../config.js";
import { Project, Revision, GenerationRun, ChangeRequest, CodeEdit, CodeRun } from "../models/index.js";
import { HttpError, parse, assertObjectId, notFound } from "../lib/http.js";
import { requireAuth } from "../middleware/auth.js";
import { idempotent } from "../middleware/idempotency.js";
import { createRevision, loadProject, loadRevision } from "../services/revisions.js";
import { startGeneration, resumeGeneration, canResume, subscribe, cancelRun, isActive, FINISHED, STAGES } from "../services/pipeline.js";
import { proposeAiChange, proposeDesign } from "../services/changes.js";
import { logActivity } from "../services/activity.js";
import codeRoutes from "./code.js";

const router = Router();
router.use(requireAuth);

const aiLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: config.isTest ? 1000 : config.GENERATIONS_PER_HOUR,
  keyGenerator: (req) => req.userId,
  standardHeaders: true, legacyHeaders: false,
  message: { error: "You have reached the hourly limit for AI requests. Please try again later." }
});

const SpecSchema = z.object({
  description: z.string().trim().max(12000).default(""),
  targetUsers: z.string().trim().max(2000).default(""),
  coreFeatures: z.string().trim().max(4000).default(""),
  scale: z.string().trim().max(300).default(""),
  stack: z.string().trim().max(600).default(""),
  auth: z.string().trim().max(600).default(""),
  integrations: z.string().trim().max(1000).default(""),
  constraints: z.string().trim().max(2000).default("")
}).partial();

const summary = (p) => ({
  id: String(p._id), name: p.name, description: p.description, status: p.status, template: p.template,
  headVersion: p.headVersion, stats: p.stats, compiler: p.compiler,
  createdAt: p.createdAt, updatedAt: p.updatedAt, lastOpenedAt: p.lastOpenedAt, archivedAt: p.archivedAt
});

async function ownedProject(req) {
  assertObjectId(req.params.id, "project ID");
  return loadProject(req.params.id, req.userId);
}

// ─── list / create ──────────────────────────────────────────────────────────
router.get("/", async (req, res) => {
  const q = parse(z.object({
    q: z.string().trim().max(100).optional(),
    status: z.enum(["draft", "generating", "ready", "failed", "verified", "warnings", "compiler_failed"]).optional(),
    sort: z.enum(["updated", "created", "name", "health"]).default("updated"),
    archived: z.enum(["true", "false"]).default("false"),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    page: z.coerce.number().int().min(1).default(1)
  }), req.query);
  const filter = { owner: req.userId, archivedAt: q.archived === "true" ? { $ne: null } : null };
  if (q.q) filter.$or = [{ name: { $regex: q.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }, { description: { $regex: q.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }];
  if (q.status) {
    if (["verified", "warnings"].includes(q.status)) filter["compiler.status"] = q.status;
    else if (q.status === "compiler_failed") filter["compiler.status"] = "failed";
    else filter.status = q.status;
  }
  const sort = { updated: { updatedAt: -1 }, created: { createdAt: -1 }, name: { name: 1 }, health: { "compiler.health": -1 } }[q.sort];
  const [items, total] = await Promise.all([
    Project.find(filter).sort(sort).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    Project.countDocuments(filter)
  ]);
  res.json({ projects: items.map(summary), total, page: q.page, limit: q.limit });
});

router.post("/", idempotent, async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(1, "Give your project a name.").max(120),
    description: z.string().trim().max(600).default(""),
    specification: SpecSchema.default({}),
    template: z.string().trim().max(40).nullable().optional()
  }), req.body, "Please fix the highlighted fields.");
  const project = await Project.create({ owner: req.userId, name: body.name, description: body.description, specification: body.specification, template: body.template || null });
  logActivity(req.userId, "project.created", `Created project ${project.name}`, { project });
  res.status(201).json({ project: summary(project) });
});

/** Start a project from a prebuilt template: the template blueprint becomes v1. No AI involved. */
router.post("/from-template", idempotent, async (req, res) => {
  const body = parse(z.object({ slug: z.string(), name: z.string().trim().min(1).max(120).optional() }), req.body);
  const demo = getDemo(body.slug);
  if (!demo) throw notFound("Template not found.");
  const bp = structuredClone(demo.blueprint);
  if (body.name) bp.project.name = body.name;
  const project = await Project.create({ owner: req.userId, name: bp.project.name, description: bp.project.summary.slice(0, 600), template: demo.slug, specification: { description: bp.project.summary } });
  await createRevision(project._id, req.userId, { blueprint: bp, source: "import", summary: `Created from the ${demo.blueprint.project.name} template` });
  logActivity(req.userId, "project.created", `Created ${project.name} from the ${demo.blueprint.project.name} template`, { project });
  res.status(201).json({ project: summary(await Project.findById(project._id)) });
});

router.post("/import", idempotent, async (req, res) => {
  const body = parse(z.object({ blueprint: z.unknown(), name: z.string().trim().max(120).optional() }), req.body);
  const r = safeParseBlueprint(body.blueprint);
  if (!r.success) throw new HttpError(400, "That file is not a valid InfraMind blueprint.", { blueprint: r.error.issues.slice(0, 5).map(i => `${i.path.join(".")}: ${i.message}`) });
  const bp = r.data;
  if (body.name) bp.project.name = body.name;
  const project = await Project.create({ owner: req.userId, name: bp.project.name.slice(0, 120), description: (bp.project.summary || "").slice(0, 600) });
  await createRevision(project._id, req.userId, { blueprint: bp, source: "import", summary: "Imported blueprint" });
  logActivity(req.userId, "project.created", `Imported ${project.name}`, { project });
  res.status(201).json({ project: summary(await Project.findById(project._id)) });
});

// ─── one project ────────────────────────────────────────────────────────────
router.get("/:id", async (req, res) => {
  const project = await ownedProject(req);
  project.lastOpenedAt = new Date();
  await Project.updateOne({ _id: project._id }, { lastOpenedAt: project.lastOpenedAt }, { timestamps: false });
  const [revision, lastRun] = await Promise.all([
    project.headVersion ? Revision.findOne({ project: project._id, version: project.headVersion }).lean() : null,
    GenerationRun.findOne({ project: project._id }).sort({ createdAt: -1 }).select("-logs -checkpoint").lean()
  ]);
  res.json({
    project: { ...summary(project), specification: project.specification },
    revision: revision ? revisionView(revision, true) : null,
    lastRun: lastRun ? runView(lastRun) : null
  });
});

router.patch("/:id", async (req, res) => {
  const project = await ownedProject(req);
  const body = parse(z.object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(600).optional(),
    specification: SpecSchema.optional(),
    archived: z.boolean().optional()
  }), req.body);
  // Set only what was sent, field by field, so two open tabs do not undo each other's edits.
  const set = {};
  if (body.name !== undefined) set.name = body.name;
  if (body.description !== undefined) set.description = body.description;
  for (const [key, value] of Object.entries(body.specification || {})) set[`specification.${key}`] = value;
  if (body.archived !== undefined) set.archivedAt = body.archived ? new Date() : null;
  const saved = await Project.findOneAndUpdate({ _id: project._id, owner: req.userId }, { $set: set }, { returnDocument: "after" });
  if (!saved) throw notFound("Project not found.");
  res.json({ project: { ...summary(saved), specification: saved.specification } });
});

router.delete("/:id", async (req, res) => {
  const project = await ownedProject(req);
  for (const run of await GenerationRun.find({ project: project._id, active: true }, { _id: 1 })) await cancelRun(run._id);
  await Promise.all([
    Revision.deleteMany({ project: project._id }),
    GenerationRun.deleteMany({ project: project._id }),
    ChangeRequest.deleteMany({ project: project._id }),
    CodeEdit.deleteMany({ project: project._id }),
    CodeRun.deleteMany({ project: project._id })
  ]);
  await project.deleteOne();
  logActivity(req.userId, "project.deleted", `Deleted project ${project.name}`);
  res.status(204).end();
});

router.post("/:id/duplicate", idempotent, async (req, res) => {
  const src = await ownedProject(req);
  const copy = await Project.create({ owner: req.userId, name: `${src.name} (copy)`.slice(0, 120), description: src.description, specification: src.specification, template: src.template });
  if (src.headVersion) {
    const head = await Revision.findOne({ project: src._id, version: src.headVersion }).lean();
    await createRevision(copy._id, req.userId, { blueprint: head.blueprint, source: "import", summary: `Duplicated from ${src.name} v${src.headVersion}` });
    const edits = await CodeEdit.find({ project: src._id }).lean();
    if (edits.length) await CodeEdit.insertMany(edits.map(({ path, content, base, problem }) => ({ project: copy._id, owner: req.userId, path, content, base, problem, version: 1 })));
  }
  logActivity(req.userId, "project.created", `Duplicated ${src.name}`, { project: copy });
  res.status(201).json({ project: summary(await Project.findById(copy._id)) });
});

// ─── revisions ──────────────────────────────────────────────────────────────
function revisionView(r, withBlueprint = false) {
  return {
    id: String(r._id), version: r.version, parentVersion: r.parentVersion, source: r.source, summary: r.summary,
    author: r.author?.name || "", createdAt: r.createdAt, contentHash: r.contentHash,
    compiler: r.compiler, stats: r.stats, diff: r.diff || null,
    ...(withBlueprint ? { blueprint: r.blueprint, specification: r.specification } : {})
  };
}

router.get("/:id/revisions", async (req, res) => {
  const project = await ownedProject(req);
  const revs = await Revision.find({ project: project._id }).select("-blueprint -specification").sort({ version: -1 }).limit(200).lean();
  res.json({ revisions: revs.map(r => revisionView(r)), headVersion: project.headVersion });
});

router.get("/:id/revisions/:version", async (req, res) => {
  const project = await ownedProject(req);
  const version = parse(z.coerce.number().int().min(1), req.params.version, "Invalid version.");
  const rev = await Revision.findOne({ project: project._id, version }).lean();
  if (!rev) throw notFound(`Version ${version} not found.`);
  res.json({ revision: revisionView(rev, true) });
});

/** Restoring never rewrites history: it appends a new revision with the old content. */
router.post("/:id/revisions/:version/restore", idempotent, async (req, res) => {
  const project = await ownedProject(req);
  const version = parse(z.coerce.number().int().min(1), req.params.version, "Invalid version.");
  const rev = await Revision.findOne({ project: project._id, version }).lean();
  if (!rev) throw notFound(`Version ${version} not found.`);
  if (version === project.headVersion) throw new HttpError(400, "That version is already current.");
  const { revision } = await createRevision(project._id, req.userId, {
    blueprint: rev.blueprint, source: "restore", summary: `Restored content of v${version}`,
    specification: rev.specification, expectedHeadVersion: project.headVersion
  });
  logActivity(req.userId, "revision.restored", `Restored v${version} as v${revision.version}`, { project });
  res.status(201).json({ revision: revisionView(revision.toObject(), true) });
});

// ─── generation (SSE) ───────────────────────────────────────────────────────
function runView(r) {
  return {
    id: String(r._id), status: r.status, model: r.model, resumable: canResume(r), recoveries: r.recoveries || 0, stages: r.stages, logs: r.logs || [], error: r.error?.message ? r.error : null,
    preview: r.preview || null, usage: r.usage, version: r.version, createdAt: r.createdAt, startedAt: r.startedAt, finishedAt: r.finishedAt
  };
}

router.post("/:id/generations", idempotent, aiLimiter, async (req, res) => {
  const project = await ownedProject(req);
  if (!config.aiConfigured) throw new HttpError(503, "AI generation is not configured on this server. Set OPENROUTER_API_KEY in server/.env and restart. You can still start from a template or import a blueprint.", { code: ["ai_not_configured"] });
  const desc = project.specification?.description || "";
  if (desc.trim().length < 30) throw new HttpError(400, "Describe your application in at least 30 characters before generating.", { description: ["Describe your application in at least 30 characters."] });
  const { model } = parse(z.object({ model: z.enum(config.models).default(config.OPENROUTER_MODEL) }), req.body ?? {}, "Choose one of the models this server offers.");
  const run = await startGeneration({ project, ownerId: req.userId, model });
  logActivity(req.userId, "blueprint.generation_started", "Started blueprint generation", { project });
  res.status(202).json({ run: runView(run.toObject()), stages: STAGES });
});

/** Continue a failed or stopped run. Finished stages are kept, so only the rest is paid for. */
router.post("/:id/generations/:runId/resume", idempotent, aiLimiter, async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.runId, "run ID");
  if (!config.aiConfigured) throw new HttpError(503, "AI generation is not configured on this server.", { code: ["ai_not_configured"] });
  const run = await GenerationRun.findOne({ _id: req.params.runId, project: project._id });
  if (!run) throw notFound("Run not found.");
  const next = await resumeGeneration(run);
  logActivity(req.userId, "blueprint.generation_started", "Continued blueprint generation", { project });
  res.status(202).json({ run: runView(next.toObject()), stages: STAGES });
});

router.get("/:id/generations/:runId", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.runId, "run ID");
  const run = await GenerationRun.findOne({ _id: req.params.runId, project: project._id }).select("-checkpoint").lean();
  if (!run) throw notFound("Run not found.");
  res.json({ run: runView(run) });
});

router.post("/:id/generations/:runId/cancel", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.runId, "run ID");
  if (!await GenerationRun.exists({ _id: req.params.runId, project: project._id })) throw notFound("Run not found.");
  const cancelled = await cancelRun(req.params.runId);
  res.json({ cancelled });
});

/**
 * Server-Sent Events. Starts with the saved state, so a refresh or a dropped
 * connection misses nothing, then streams live events until the run ends. When
 * another server is doing the work, or a restarted one is about to take over,
 * the saved state is sent again whenever it changes.
 */
router.get("/:id/generations/:runId/events", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.runId, "run ID");
  const load = () => GenerationRun.findOne({ _id: req.params.runId, project: project._id }).select("-checkpoint").lean();
  if (!await load()) throw notFound("Run not found.");
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });

  let timer = null, ended = false, sentAt = 0;
  const send = (event, data) => { if (!ended) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  const close = () => { if (ended) return; ended = true; clearInterval(timer); unsubscribe(); res.end(); };
  const snapshot = (run) => {
    sentAt = +run.updatedAt;
    send("snapshot", { run: runView(run) });
    if (!FINISHED.includes(run.status)) return;
    send("done", { type: "done", status: run.status, version: run.version, error: run.error?.message ? run.error : null });
    close();
  };
  // Listen before reading the saved state, so nothing slips between the two.
  let waiting = [];
  const live = (evt) => {
    if (waiting) return waiting.push(evt);
    send(evt.type, evt);
    if (evt.type === "done") close();
  };
  const unsubscribe = subscribe(req.params.runId, live);
  req.on("close", close);

  const first = await load();
  if (!first) return close();
  snapshot(first);
  const known = new Set(first.logs.map(l => `${+new Date(l.at)}|${l.message}`));
  const early = waiting;
  waiting = null;
  for (const evt of early) if (evt.type !== "log" || !known.has(`${+new Date(evt.log.at)}|${evt.log.message}`)) live(evt);
  if (ended) return;

  let beats = 0;
  timer = setInterval(async () => {
    if ((beats += 1) % 8 === 0) send("ping", {});
    if (isActive(req.params.runId)) return;
    const run = await load().catch(() => undefined);
    if (run === null) close();
    else if (run && !ended && +run.updatedAt !== sentAt) snapshot(run);
  }, 2000);
});

// ─── change requests ────────────────────────────────────────────────────────
function changeView(c) {
  return {
    id: String(c._id), baseVersion: c.baseVersion, source: c.source, prompt: c.prompt, rationale: c.rationale, ops: c.ops,
    diff: c.diff, impact: c.impact, compilerBefore: c.compilerBefore, compilerAfter: c.compilerAfter,
    status: c.status, resultVersion: c.resultVersion, createdAt: c.createdAt, decidedAt: c.decidedAt
  };
}

const ChangeBody = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("ai"), prompt: z.string().trim().min(8, "Describe the change in a sentence or two.").max(4000) }),
  z.object({ mode: z.literal("design"), modules: z.array(z.string().max(80)).min(1, "Choose at least one module.").max(8) }),
  z.object({ mode: z.enum(["manual", "repair"]), title: z.string().trim().max(400).default(""), ops: z.array(z.record(z.string(), z.any())).min(1).max(200) })
]);

router.post("/:id/changes", idempotent, async (req, res, next) => {
  if (["ai", "design"].includes(req.body?.mode)) return aiLimiter(req, res, next);
  next();
}, async (req, res) => {
  const project = await ownedProject(req);
  const body = parse(ChangeBody, req.body, "Please describe the change.");
  if (!project.headVersion) throw new HttpError(400, "Generate or import a blueprint before proposing changes.");
  const head = await Revision.findOne({ project: project._id, version: project.headVersion }).lean();
  let ops, rationale = "", analysis;
  const byAi = ["ai", "design"].includes(body.mode);
  if (byAi) {
    if (!config.aiConfigured) throw new HttpError(503, "AI is not configured on this server. Set OPENROUTER_API_KEY, or edit the blueprint with a manual patch.", { code: ["ai_not_configured"] });
    const r = await (body.mode === "ai" ? proposeAiChange(head.blueprint, body.prompt) : proposeDesign(head.blueprint, body.modules)).catch(err => { throw new HttpError(502, err.message); });
    ({ ops, rationale, analysis } = r);
  } else {
    ops = body.ops;
    rationale = body.title;
    try { analysis = analyzeImpact(head.blueprint, ops); } catch (err) {
      if (err instanceof PatchError) throw new HttpError(422, err.message);
      throw err;
    }
  }
  const change = await ChangeRequest.create({
    project: project._id, owner: req.userId, baseVersion: project.headVersion,
    source: byAi ? "ai" : body.mode, prompt: { ai: body.prompt, design: "Write implementation detail" }[body.mode] ?? body.title, rationale, ops,
    diff: { ...analysis.diff.summary, description: analysis.description },
    impact: { direct: analysis.impact.direct.length, transitive: analysis.impact.transitive.length, potential: analysis.impact.potential.length, breaking: analysis.breaking.filter(b => b.level === "breaking").length, risk: analysis.risk },
    compilerBefore: analysis.compiler.before, compilerAfter: analysis.compiler.after
  });
  logActivity(req.userId, "change.proposed", `Proposed change: ${analysis.description}`, { project, meta: { changeId: String(change._id) } });
  res.status(201).json({ change: changeView(change), analysis: analysisView(analysis) });
});

function analysisView(a) {
  return { proposed: a.proposed, diff: a.diff, description: a.description, changed: a.changed, impact: a.impact, breaking: a.breaking, fields: a.fields, affected: a.affected, design: a.design, compiler: { before: a.compiler.before, after: a.compiler.after, introduced: a.compiler.introduced, resolved: a.compiler.resolved }, risk: a.risk };
}

router.get("/:id/changes", async (req, res) => {
  const project = await ownedProject(req);
  const items = await ChangeRequest.find({ project: project._id }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ changes: items.map(changeView) });
});

router.get("/:id/changes/:cid", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.cid, "change ID");
  const change = await ChangeRequest.findOne({ _id: req.params.cid, project: project._id }).lean();
  if (!change) throw notFound("Change request not found.");
  const base = await Revision.findOne({ project: project._id, version: change.baseVersion }).lean();
  let analysis = null;
  if (base) { try { analysis = analysisView(analyzeImpact(base.blueprint, change.ops)); } catch { analysis = null; } }
  res.json({ change: changeView(change), analysis });
});

router.post("/:id/changes/:cid/accept", idempotent, async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.cid, "change ID");
  const change = await ChangeRequest.findOne({ _id: req.params.cid, project: project._id });
  if (!change) throw notFound("Change request not found.");
  if (change.status !== "proposed") throw new HttpError(409, `This change was already ${change.status}.`);
  if (change.baseVersion !== project.headVersion) {
    // Only if it is still open: a request that just accepted this same change must keep its result.
    const closed = await ChangeRequest.findOneAndUpdate({ _id: change._id, status: "proposed", resultVersion: null }, { status: "stale", decidedAt: new Date() });
    if (!closed) throw new HttpError(409, "This change was already accepted.");
    throw new HttpError(409, `The blueprint moved to v${project.headVersion} after this change was proposed against v${change.baseVersion}. Propose it again.`, { code: ["stale"] });
  }
  const base = await Revision.findOne({ project: project._id, version: change.baseVersion }).lean();
  let next;
  try { next = applyPatch(base.blueprint, change.ops); } catch (err) { throw new HttpError(422, err.message); }
  const { revision } = await createRevision(project._id, req.userId, {
    blueprint: next, source: change.source === "repair" ? "repair" : "change",
    summary: (change.prompt || change.diff?.description || "Applied change").slice(0, 600),
    expectedHeadVersion: change.baseVersion, changeRequest: change._id
  });
  // createRevision marked the change as accepted together with the version it became.
  const accepted = await ChangeRequest.findById(change._id).lean();
  logActivity(req.userId, change.source === "repair" ? "repair.applied" : "change.accepted", `Accepted change as v${revision.version}: ${change.diff?.description || ""}`.slice(0, 400), { project });
  res.json({ change: changeView(accepted), revision: revisionView(revision.toObject(), true) });
});

router.post("/:id/changes/:cid/reject", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.cid, "change ID");
  const change = await ChangeRequest.findOneAndUpdate(
    { _id: req.params.cid, project: project._id, status: "proposed" },
    { status: "rejected", decidedAt: new Date() }, { returnDocument: "after" }
  );
  if (!change) throw new HttpError(409, "Only proposed changes can be rejected.");
  logActivity(req.userId, "change.rejected", `Rejected change: ${change.diff?.description || ""}`, { project });
  res.json({ change: changeView(change) });
});

// ─── compiler (server-side verification of the stored head) ────────────────
router.get("/:id/compile", async (req, res) => {
  const { revision } = await loadRevision(req.params.id, req.userId);
  if (!revision) throw new HttpError(400, "This project has no blueprint yet.");
  res.json({ version: revision.version, report: compile(revision.blueprint) });
});

// ─── code ───────────────────────────────────────────────────────────────────
router.use("/:id/code", codeRoutes({ ownedProject, aiLimiter }));

// ─── live mock server ───────────────────────────────────────────────────────
router.all("/:id/mock/*path", async (req, res) => {
  const { revision } = await loadRevision(req.params.id, req.userId);
  if (!revision) throw new HttpError(400, "This project has no blueprint yet.");
  const path = "/" + [].concat(req.params.path).join("/");
  const out = mockRequest(revision.blueprint, {
    method: req.method, path, body: req.body,
    headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), String(v)])),
    authenticated: req.get("x-mock-auth") !== "none",
    role: req.get("x-mock-role") || undefined,
    forceStatus: req.get("x-mock-status") ? Number(req.get("x-mock-status")) : undefined
  });
  res.set(out.headers).set("x-inframind-endpoint", out.endpointId || "none").status(out.status);
  return out.body == null ? res.end() : res.json(out.body);
});

export default router;
