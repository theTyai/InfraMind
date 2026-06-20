import { Activity } from "../models/index.js";

/** Fire-and-forget activity logging; failures never break the request. */
export function logActivity(owner, type, message, { project = null, meta = null } = {}) {
  return Activity.create({
    owner,
    project: project?._id || project || null,
    projectName: project?.name || "",
    type,
    message: String(message).slice(0, 400),
    meta
  }).catch(err => console.warn("[activity]", err.message));
}
