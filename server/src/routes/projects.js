import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { safeParseBlueprint, analyzeImpact, applyPatch, PatchError, compile, mockRequest } from "@inframind/engine";
import { getDemo } from "@inframind/engine/demos";
import { config } from "../config.js";
import { Project, Revision, GenerationRun, ChangeRequest } from "../models/index.js";
import { HttpError, parse, assertObjectId, notFound } from "../lib/http.js";
import { requireAuth } from "../middleware/auth.js";
import { createRevision, loadRevision } from "../services/revisions.js";
import { startGeneration, subscribe, cancelRun, isActive, STAGES } from "../services/pipeline.js";
import { proposeAiChange } from "../services/changes.js";
import { logActivity } from "../services/activity.js";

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
  const p = await Project.findOne({ _id: req.params.id, owner: req.userId });
  if (!p) throw notFound("Project not found.");
  return p;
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

router.post("/", async (req, res) => {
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
router.post("/from-template", async (req, res) => {
  const body = parse(z.object({ slug: z.string(), name: z.string().trim().min(1).max(120).optional() }), req.body);
  const demo = getDemo(body.slug);
  if (!demo) throw notFound("Template not found.");
  const bp = structuredClone(demo.blueprint);
  if (body.name) bp.project.name = body.name;
  const project = await Project.create({ owner: req.userId, name: bp.project.name, description: bp.project.summary.slice(0, 600), template: demo.slug, specification: { description: bp.project.summary } });
  await createRevision(project._id, req.userId, { blueprint: bp, source: "import", summary: `Created from the ${demo.blueprint.project.name} template`, preserveName: true });
  logActivity(req.userId, "project.created", `Created ${project.name} from the ${demo.blueprint.project.name} template`, { project });
  res.status(201).json({ project: summary(await Project.findById(project._id)) });
});

router.post("/import", async (req, res) => {
  const body = parse(z.object({ blueprint: z.unknown(), name: z.string().trim().max(120).optional() }), req.body);
  const r = safeParseBlueprint(body.blueprint);
  if (!r.success) throw new HttpError(400, "That file is not a valid InfraMind blueprint.", { blueprint: r.error.issues.slice(0, 5).map(i => `${i.path.join(".")}: ${i.message}`) });
  const bp = r.data;
  if (body.name) bp.project.name = body.name;
  const project = await Project.create({ owner: req.userId, name: bp.project.name.slice(0, 120), description: (bp.project.summary || "").slice(0, 600) });
  await createRevision(project._id, req.userId, { blueprint: bp, source: "import", summary: "Imported blueprint", preserveName: true });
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
    GenerationRun.findOne({ project: project._id }).sort({ createdAt: -1 }).select("-logs").lean()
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
  if (body.name !== undefined) project.name = body.name;
  if (body.description !== undefined) project.description = body.description;
  if (body.specification) project.specification = { ...(project.specification?.toObject?.() || {}), ...body.specification };
  if (body.archived !== undefined) project.archivedAt = body.archived ? new Date() : null;
  await project.save();
  res.json({ project: { ...summary(project), specification: project.specification } });
});

router.delete("/:id", async (req, res) => {
  const project = await ownedProject(req);
  for (const run of await GenerationRun.find({ project: project._id, status: { $in: ["queued", "running"] } }, { _id: 1 })) cancelRun(run._id);
  await Promise.all([
    Revision.deleteMany({ project: project._id }),
    GenerationRun.deleteMany({ project: project._id }),
    ChangeRequest.deleteMany({ project: project._id })
  ]);
  await project.deleteOne();
  logActivity(req.userId, "project.deleted", `Deleted project ${project.name}`);
  res.status(204).end();
});

router.post("/:id/duplicate", async (req, res) => {
  const src = await ownedProject(req);
  const copy = await Project.create({ owner: req.userId, name: `${src.name} (copy)`.slice(0, 120), description: src.description, specification: src.specification, template: src.template });
  if (src.headVersion) {
    const head = await Revision.findOne({ project: src._id, version: src.headVersion }).lean();
    await createRevision(copy._id, req.userId, { blueprint: head.blueprint, source: "import", summary: `Duplicated from ${src.name} v${src.headVersion}`, preserveName: true });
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
router.post("/:id/revisions/:version/restore", async (req, res) => {
  const project = await ownedProject(req);
  const version = parse(z.coerce.number().int().min(1), req.params.version, "Invalid version.");
  const rev = await Revision.findOne({ project: project._id, version }).lean();
  if (!rev) throw notFound(`Version ${version} not found.`);
  if (version === project.headVersion) throw new HttpError(400, "That version is already current.");
  const { revision } = await createRevision(project._id, req.userId, {
    blueprint: rev.blueprint, source: "restore", summary: `Restored content of v${version}`,
    specification: rev.specification, expectedHeadVersion: project.headVersion, preserveName: true
  });
  logActivity(req.userId, "revision.restored", `Restored v${version} as v${revision.version}`, { project });
  res.status(201).json({ revision: revisionView(revision.toObject(), true) });
});

// ─── generation (SSE) ───────────────────────────────────────────────────────
function runView(r) {
  return {
    id: String(r._id), status: r.status, model: r.model, stages: r.stages, logs: r.logs || [], error: r.error?.message ? r.error : null,
    preview: r.preview || null, usage: r.usage, version: r.version, createdAt: r.createdAt, startedAt: r.startedAt, finishedAt: r.finishedAt
  };
}

router.post("/:id/generations", aiLimiter, async (req, res) => {
  const project = await ownedProject(req);
  if (!config.aiConfigured) throw new HttpError(503, "AI generation is not configured on this server. Set OPENROUTER_API_KEY in server/.env and restart. You can still start from a template or import a blueprint.", { code: ["ai_not_configured"] });
  const desc = project.specification?.description || "";
  if (desc.trim().length < 30) throw new HttpError(400, "Describe your application in at least 30 characters before generating.", { description: ["Describe your application in at least 30 characters."] });
  const running = await GenerationRun.findOne({ project: project._id, status: { $in: ["queued", "running"] } });
  if (running && isActive(running._id)) throw new HttpError(409, "A generation is already running for this project.", { runId: [String(running._id)] });
  if (running) await GenerationRun.updateOne({ _id: running._id }, { status: "failed", error: { message: "Interrupted by a server restart.", retryable: true } });
  const run = await startGeneration({ project, ownerId: req.userId });
  logActivity(req.userId, "blueprint.generation_started", "Started blueprint generation", { project });
  res.status(202).json({ run: runView(run.toObject()), stages: STAGES });
});

router.get("/:id/generations/:runId", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.runId, "run ID");
  const run = await GenerationRun.findOne({ _id: req.params.runId, project: project._id }).lean();
  if (!run) throw notFound("Run not found.");
  res.json({ run: runView(run) });
});

router.post("/:id/generations/:runId/cancel", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.runId, "run ID");
  const run = await GenerationRun.findOne({ _id: req.params.runId, project: project._id });
  if (!run) throw notFound("Run not found.");
  const cancelled = cancelRun(run._id);
  res.json({ cancelled });
});

/**
 * Server-Sent Events. First replays the persisted state (so a refresh or a
 * late subscriber sees everything), then streams live events until done.
 */
router.get("/:id/generations/:runId/events", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.runId, "run ID");
  const run = await GenerationRun.findOne({ _id: req.params.runId, project: project._id }).lean();
  if (!run) throw notFound("Run not found.");
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  let unsubscribe = () => {};
  const finished = ["succeeded", "failed", "cancelled"].includes(run.status);
  if (!finished && isActive(run._id)) {
    // Subscribe before snapshotting so nothing slips between the two.
    const buffer = [];
    let live = false;
    unsubscribe = subscribe(run._id, (evt) => {
      if (!live) return buffer.push(evt);
      send(evt.type, evt);
      if (evt.type === "done") { unsubscribe(); res.end(); }
    });
    const fresh = await GenerationRun.findById(run._id).lean();
    send("snapshot", { run: runView(fresh) });
    live = true;
    const known = new Set(fresh.logs.map(l => `${+new Date(l.at)}|${l.message}`));
    for (const evt of buffer) {
      if (evt.type === "log" && known.has(`${+new Date(evt.log.at)}|${evt.log.message}`)) continue;
      send(evt.type, evt);
      if (evt.type === "done") { unsubscribe(); return res.end(); }
    }
    if (["succeeded", "failed", "cancelled"].includes(fresh.status)) {
      send("done", { type: "done", status: fresh.status, version: fresh.version, error: fresh.error?.message ? fresh.error : null });
      unsubscribe();
      return res.end();
    }
    const heartbeat = setInterval(() => res.write(": ping\n\n"), 15000);
    req.on("close", () => { clearInterval(heartbeat); unsubscribe(); });
  } else {
    send("snapshot", { run: runView(run) });
    const status = finished ? run.status : "failed";
    send("done", { type: "done", status, version: run.version, error: run.error?.message ? run.error : (finished ? null : { message: "This run was interrupted (server restarted). Start a new generation." }) });
    res.end();
  }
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
  z.object({ mode: z.enum(["manual", "repair"]), title: z.string().trim().max(400).default(""), ops: z.array(z.record(z.string(), z.any())).min(1).max(200) })
]);

router.post("/:id/changes", async (req, res, next) => {
  if (req.body?.mode === "ai") return aiLimiter(req, res, next);
  next();
}, async (req, res) => {
  const project = await ownedProject(req);
  const body = parse(ChangeBody, req.body, "Please describe the change.");
  if (!project.headVersion) throw new HttpError(400, "Generate or import a blueprint before proposing changes.");
  const head = await Revision.findOne({ project: project._id, version: project.headVersion }).lean();
  let ops, rationale = "", analysis;
  if (body.mode === "ai") {
    if (!config.aiConfigured) throw new HttpError(503, "AI is not configured on this server. Set OPENROUTER_API_KEY, or edit the blueprint with a manual patch.", { code: ["ai_not_configured"] });
    const r = await proposeAiChange(head.blueprint, body.prompt).catch(err => { throw new HttpError(502, err.message); });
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
    source: body.mode, prompt: body.mode === "ai" ? body.prompt : body.title, rationale, ops,
    diff: { ...analysis.diff.summary, description: analysis.description },
    impact: { direct: analysis.impact.direct.length, transitive: analysis.impact.transitive.length, potential: analysis.impact.potential.length, risk: analysis.risk },
    compilerBefore: analysis.compiler.before, compilerAfter: analysis.compiler.after
  });
  logActivity(req.userId, "change.proposed", `Proposed change: ${analysis.description}`, { project, meta: { changeId: String(change._id) } });
  res.status(201).json({ change: changeView(change), analysis: analysisView(analysis) });
});

function analysisView(a) {
  return { proposed: a.proposed, diff: a.diff, description: a.description, changed: a.changed, impact: a.impact, compiler: { before: a.compiler.before, after: a.compiler.after, introduced: a.compiler.introduced, resolved: a.compiler.resolved }, risk: a.risk };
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

router.post("/:id/changes/:cid/accept", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.cid, "change ID");
  const change = await ChangeRequest.findOne({ _id: req.params.cid, project: project._id });
  if (!change) throw notFound("Change request not found.");
  if (change.status !== "proposed") throw new HttpError(409, `This change was already ${change.status}.`);
  if (change.baseVersion !== project.headVersion) {
    change.status = "stale"; change.decidedAt = new Date(); await change.save();
    throw new HttpError(409, `The blueprint moved to v${project.headVersion} after this change was proposed against v${change.baseVersion}. Propose it again.`, { code: ["stale"] });
  }
  const base = await Revision.findOne({ project: project._id, version: change.baseVersion }).lean();
  let next;
  try { next = applyPatch(base.blueprint, change.ops); } catch (err) { throw new HttpError(422, err.message); }
  const { revision } = await createRevision(project._id, req.userId, {
    blueprint: next, source: change.source === "repair" ? "repair" : "change",
    summary: (change.prompt || change.diff?.description || "Applied change").slice(0, 600),
    expectedHeadVersion: change.baseVersion, changeRequest: change._id, preserveName: true
  });
  change.status = "accepted"; change.resultVersion = revision.version; change.decidedAt = new Date();
  await change.save();
  logActivity(req.userId, change.source === "repair" ? "repair.applied" : "change.accepted", `Accepted change as v${revision.version}: ${change.diff?.description || ""}`.slice(0, 400), { project });
  res.json({ change: changeView(change), revision: revisionView(revision.toObject(), true) });
});

router.post("/:id/changes/:cid/reject", async (req, res) => {
  const project = await ownedProject(req);
  assertObjectId(req.params.cid, "change ID");
  const change = await ChangeRequest.findOneAndUpdate(
    { _id: req.params.cid, project: project._id, status: "proposed" },
    { status: "rejected", decidedAt: new Date() }, { new: true }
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
