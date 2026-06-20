import { parseBlueprint, compile, summarize, blueprintStats, contentHash, diffBlueprints, describeDiff } from "@inframind/engine";
import { Project, Revision, User } from "../models/index.js";
import { HttpError } from "../lib/http.js";

/**
 * Append an immutable revision and move the project head to it.
 *
 * Works on a standalone MongoDB (no multi-document transactions needed):
 *  1. atomically claim the next version number with $inc, optionally only if
 *     the head is still at `expectedHeadVersion` (optimistic concurrency);
 *  2. insert the revision (unique {project, version} index guards duplicates);
 *  3. advance the head only if it has not moved past this version.
 */
export async function createRevision(projectId, ownerId, {
  blueprint, source, summary = "", specification = null, expectedHeadVersion = undefined,
  changeRequest = null, generationRun = null, preserveName = false
}) {
  const bp = parseBlueprint(blueprint);
  const report = compile(bp);
  const compiler = summarize(report);
  const stats = blueprintStats(bp);

  const filter = { _id: projectId, owner: ownerId };
  if (expectedHeadVersion !== undefined) filter.headVersion = expectedHeadVersion;
  const claimed = await Project.findOneAndUpdate(filter, { $inc: { revisionCounter: 1 } }, { new: true });
  if (!claimed) {
    const exists = await Project.exists({ _id: projectId, owner: ownerId });
    if (!exists) throw new HttpError(404, "Project not found.");
    throw new HttpError(409, "The blueprint changed since this was prepared. Review the latest revision and try again.", { code: ["stale"] });
  }
  const version = claimed.revisionCounter;
  const parentVersion = claimed.headVersion || null;

  let diff = null;
  if (parentVersion) {
    const parent = await Revision.findOne({ project: projectId, version: parentVersion }, { blueprint: 1 }).lean();
    if (parent) {
      const d = diffBlueprints(parent.blueprint, bp);
      diff = { added: d.summary.added, modified: d.summary.modified, removed: d.summary.removed, description: describeDiff(d) };
    }
  }
  const author = await User.findById(ownerId, { displayName: 1, email: 1 }).lean();
  const revision = await Revision.create({
    project: projectId, owner: ownerId, version, parentVersion, source,
    summary: summary.slice(0, 600),
    author: { id: ownerId, name: author?.displayName || author?.email || "" },
    specification: specification ?? claimed.specification ?? null,
    blueprint: bp,
    contentHash: contentHash(bp),
    compiler, stats, diff, changeRequest, generationRun
  });

  const update = {
    headRevision: revision._id, headVersion: version, status: "ready",
    stats, compiler
  };
  if (!preserveName && source === "generate" && bp.project?.name) update.name = bp.project.name.slice(0, 120);
  if (source === "generate" && bp.project?.summary && !claimed.description) update.description = bp.project.summary.slice(0, 600);
  await Project.updateOne({ _id: projectId, headVersion: { $lt: version } }, { $set: update });
  return { revision, report, version };
}

/** Load the head blueprint (or a specific version) for a project the user owns. */
export async function loadRevision(projectId, ownerId, version = null) {
  const project = await Project.findOne({ _id: projectId, owner: ownerId });
  if (!project) throw new HttpError(404, "Project not found.");
  const v = version ?? project.headVersion;
  if (!v) return { project, revision: null };
  const revision = await Revision.findOne({ project: projectId, version: v }).lean();
  if (!revision) throw new HttpError(404, `Version ${v} not found.`);
  return { project, revision };
}
