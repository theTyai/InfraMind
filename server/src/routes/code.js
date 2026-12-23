/** A project's code: what the developer changed, and what a recorded run said. */
import { Router } from "express";
import { z } from "zod";
import { buildImplementation, contentHash, findSecrets, functionIn, readVerification } from "@systemwright/engine";
import { config } from "../config.js";
import { CodeEdit, CodeRun, Revision } from "../models/index.js";
import { HttpError, conflict, notFound, parse } from "../lib/http.js";
import { idempotent } from "../middleware/idempotency.js";
import { logActivity } from "../services/activity.js";
import { draftFunction, syntaxProblem } from "../services/code.js";

const MOST_EDITS = 300;
const Path = z.string().min(1).max(240).regex(/^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[\w@.\-/ ]+$/, "This is not a path inside the project.");

const editView = (e) => ({ path: e.path, content: e.content, base: e.base, version: e.version, problem: e.problem, hash: contentHash(e.content), updatedAt: e.updatedAt });

/** `ownedProject` and the limit on AI requests come from the project routes, so the same rules apply. */
export default function codeRoutes({ ownedProject, aiLimiter }) {
  const router = Router({ mergeParams: true });

  /** The current blueprint of the project. Saving against an older one is refused, not guessed at. */
  async function current(req, version) {
    const project = await ownedProject(req);
    if (!project.headVersion) throw new HttpError(400, "This project has no blueprint yet, so it has no code.");
    if (version !== undefined && version !== project.headVersion) throw conflict(`The blueprint is at version ${project.headVersion} now. Load the page again before you save.`, { code: ["stale"] });
    const { blueprint } = await Revision.findOne({ project: project._id, version: project.headVersion }).select("blueprint").lean();
    return { project, blueprint, impl: buildImplementation(blueprint) };
  }

  router.get("/", async (req, res) => {
    const project = await ownedProject(req);
    const [edits, run] = await Promise.all([CodeEdit.find({ project: project._id }).sort({ path: 1 }).lean(), CodeRun.findOne({ project: project._id }).lean()]);
    res.json({ edits: edits.map(editView), run: run ? { ...JSON.parse(run.record), loadedAt: run.updatedAt } : null });
  });

  router.put("/file", async (req, res) => {
    const body = parse(z.object({ path: Path, content: z.string().max(150_000), version: z.number().int(), seen: z.string().max(80).nullable().default(null) }), req.body, "This file could not be saved.");
    const secrets = findSecrets(body.content);
    if (secrets.length) throw new HttpError(400, `This text contains what looks like a secret (${secrets.join(", ")}). Keep it in server/.env, which is never shared.`);
    const { project, impl } = await current(req, body.version);
    const file = impl.files.find(f => f.path === body.path);
    const old = await CodeEdit.findOne({ project: project._id, path: body.path });
    // `seen` is the version of the edit the writer started from. Another tab may have saved since.
    if ((old ? contentHash(old.content) : null) !== body.seen) throw conflict("This file was changed somewhere else in the meantime. Load the page again to see it.", { code: ["changed"] });
    if (!file && !old) throw notFound("The blueprint has no file with this path.");
    if (file && body.content === file.content) {
      await old?.deleteOne();
      return res.json({ edit: null });
    }
    if (!old && await CodeEdit.countDocuments({ project: project._id }) >= MOST_EDITS) throw new HttpError(400, `You can keep up to ${MOST_EDITS} changed files here. Download the project and go on in your editor.`);
    const edit = await CodeEdit.findOneAndUpdate(
      { project: project._id, path: body.path },
      { $set: { content: body.content, base: file ? file.content : old.base, version: project.headVersion, problem: syntaxProblem(body.path, body.content) || "", owner: req.userId } },
      { upsert: true, returnDocument: "after" }
    );
    if (!old) logActivity(req.userId, "code.edited", `Changed ${body.path.split("/").pop()}`, { project });
    res.json({ edit: editView(edit) });
  });

  /** Gives up your version of a file. The generated one takes its place. */
  router.delete("/file", async (req, res) => {
    const project = await ownedProject(req);
    const { path } = parse(z.object({ path: Path }), req.query);
    const { deletedCount } = await CodeEdit.deleteOne({ project: project._id, path });
    if (!deletedCount) throw notFound("You have no version of this file.");
    res.status(204).end();
  });

  /** Keeps what `npm run verify` wrote on the developer's computer. It proves something only for files with the same fingerprint. */
  router.put("/run", async (req, res) => {
    const project = await ownedProject(req);
    let record;
    try { record = readVerification(req.body?.record); } catch (err) { throw new HttpError(400, err.message); }
    await CodeRun.findOneAndUpdate({ project: project._id }, { $set: { record: JSON.stringify(record), owner: req.userId } }, { upsert: true });
    res.json({ run: record });
  });
  router.delete("/run", async (req, res) => {
    const project = await ownedProject(req);
    await CodeRun.deleteOne({ project: project._id });
    res.status(204).end();
  });

  /** One function written by the AI, checked and sent back. Nothing is saved. */
  router.post("/draft", idempotent, aiLimiter, async (req, res) => {
    const body = parse(z.object({ path: Path, fn: z.string().regex(/^\w{1,80}$/), wish: z.string().trim().max(2000).default(""), version: z.number().int() }), req.body);
    const { project, blueprint, impl } = await current(req, body.version);
    if (!config.aiConfigured) throw new HttpError(503, "AI is not configured on this server. Set OPENROUTER_API_KEY, or write the function yourself.", { code: ["ai_not_configured"] });
    const file = impl.files.find(f => f.path === body.path);
    if (!file || !/^server\/src\/.*\.js$/.test(file.path)) throw notFound("The AI can only write functions of the server.");
    const content = (await CodeEdit.findOne({ project: project._id, path: body.path }).lean())?.content ?? file.content;
    if (!functionIn(content, body.fn)) throw notFound(`There is no function ${body.fn} in this file.`);
    const draft = await draftFunction(blueprint, file, content, body.fn, body.wish).catch(err => { throw new HttpError(502, err.message); });
    res.json(draft);
  });
  return router;
}
