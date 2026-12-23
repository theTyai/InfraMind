import { parseBlueprint, compile, summarize, blueprintStats, contentHash, diffBlueprints, describeDiff } from "@systemwright/engine";
import { ChangeRequest, Project, Revision, User } from "../models/index.js";
import { HttpError } from "../lib/http.js";

/*
 * How a version is saved
 *
 * A save touches two documents, the revision and the project, and MongoDB only
 * guarantees one document at a time. So the revision alone decides:
 *
 *  1. Insert the revision as version head + 1. The unique (project, version)
 *     index lets exactly one writer have that number. This insert IS the save.
 *  2. Move the project's head pointer to it. That pointer is only a shortcut.
 *
 * If the server stops between 1 and 2, nothing is lost: whoever reads or writes
 * the project next finds the newer revision and finishes step 2 (`settleHead`).
 */

const MAX_ATTEMPTS = 5;
const isDuplicate = (err, field) => err?.code === 11000 && Boolean(err.keyPattern?.[field]);

/** Step 2: point the project at `revision`, but only from the version right before it. */
async function advanceHead(project, revision) {
  const set = { headRevision: revision._id, headVersion: revision.version, status: "ready", stats: revision.stats, compiler: revision.compiler };
  if (revision.source === "generate") {
    if (revision.blueprint?.project?.name) set.name = revision.blueprint.project.name.slice(0, 120);
    if (!project.description && revision.blueprint?.project?.summary) set.description = revision.blueprint.project.summary.slice(0, 600);
  }
  await Project.updateOne({ _id: project._id, headVersion: revision.version - 1 }, { $set: set });
  if (revision.changeRequest) {
    await ChangeRequest.updateOne({ _id: revision.changeRequest, resultVersion: null }, { status: "accepted", resultVersion: revision.version, decidedAt: revision.createdAt });
  }
}

/** Finish saves that stopped half-way. Returns the project with an up-to-date head. */
export async function settleHead(project) {
  let current = project;
  for (;;) {
    const next = await Revision.findOne({ project: current._id, version: current.headVersion + 1 }).lean();
    if (!next) return current;
    await advanceHead(current, next);
    const fresh = await Project.findById(current._id);
    if (!fresh || fresh.headVersion <= current.headVersion) return fresh || current;
    current = fresh;
  }
}

/**
 * Append an immutable revision. With `expectedHeadVersion` the save is refused
 * if anyone saved in the meantime; without it the revision goes on top.
 */
export async function createRevision(projectId, ownerId, {
  blueprint, source, summary = "", specification = null, expectedHeadVersion = undefined, changeRequest = null, generationRun = null
}) {
  const bp = parseBlueprint(blueprint);
  const report = compile(bp);
  const compiler = summarize(report);
  const stats = blueprintStats(bp);
  const author = await User.findById(ownerId, { displayName: 1, email: 1 }).lean();
  const stale = () => new HttpError(409, "The blueprint changed since this was prepared. Review the latest version and try again.", { code: ["stale"] });

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const found = await Project.findOne({ _id: projectId, owner: ownerId });
    if (!found) throw new HttpError(404, "Project not found.");
    const project = await settleHead(found);
    if (expectedHeadVersion !== undefined && project.headVersion !== expectedHeadVersion) throw stale();

    const parentVersion = project.headVersion || null;
    const parent = parentVersion ? await Revision.findOne({ project: projectId, version: parentVersion }, { blueprint: 1 }).lean() : null;
    let diff = null;
    if (parent) {
      const d = diffBlueprints(parent.blueprint, bp);
      diff = { added: d.summary.added, modified: d.summary.modified, removed: d.summary.removed, description: describeDiff(d) };
    }
    let revision;
    try {
      revision = await Revision.create({
        project: projectId, owner: ownerId, version: project.headVersion + 1, parentVersion, source,
        summary: summary.slice(0, 600),
        author: { id: ownerId, name: author?.displayName || author?.email || "" },
        specification: specification ?? project.specification ?? null,
        blueprint: bp, contentHash: contentHash(bp), compiler, stats, diff, changeRequest, generationRun
      });
    } catch (err) {
      // Someone else took this version number first. Look again and decide.
      if (isDuplicate(err, "version")) continue;
      if (isDuplicate(err, "changeRequest")) throw new HttpError(409, "This change was already accepted.");
      if (isDuplicate(err, "generationRun")) {
        const saved = await Revision.findOne({ generationRun });
        return { revision: saved, report, version: saved.version };
      }
      throw err;
    }
    await advanceHead(project, revision);
    // Deleting a project may have overtaken this save; do not leave a stray revision behind.
    if (!await Project.exists({ _id: projectId })) {
      await Revision.deleteOne({ _id: revision._id });
      throw new HttpError(404, "Project not found.");
    }
    return { revision, report, version: revision.version };
  }
  throw stale();
}

/** The project if this user owns it, with its head up to date. */
export async function loadProject(projectId, ownerId) {
  const project = await Project.findOne({ _id: projectId, owner: ownerId });
  if (!project) throw new HttpError(404, "Project not found.");
  return settleHead(project);
}

/** Load the head blueprint (or a specific version) for a project the user owns. */
export async function loadRevision(projectId, ownerId, version = null) {
  const project = await loadProject(projectId, ownerId);
  const v = version ?? project.headVersion;
  if (!v) return { project, revision: null };
  const revision = await Revision.findOne({ project: projectId, version: v }).lean();
  if (!revision) throw new HttpError(404, `Version ${v} not found.`);
  return { project, revision };
}
