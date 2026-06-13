/** Tiny builders that keep the hand-written demo blueprints readable. */
export const field = (name, type, opts = {}) => ({
  name, type,
  required: !!opts.required, unique: !!opts.unique, index: !!opts.index, primary: !!opts.primary,
  ref: opts.ref || null, description: opts.description || ""
});
export const id = () => field("_id", "ObjectId", { primary: true, required: true });
export const ts = () => [field("createdAt", "Date", { required: true }), field("updatedAt", "Date", { required: true })];

export const ep = (id, method, path, opts = {}) => ({
  id, method, path,
  summary: opts.summary || "",
  description: opts.description || "",
  component: opts.component || null,
  auth: opts.auth || "user",
  collections: opts.collections || [],
  requirements: opts.requirements || [],
  idempotent: !!opts.idempotent,
  rateLimited: !!opts.rateLimited,
  query: opts.query || [],
  requestBody: opts.body ?? null,
  responses: opts.responses || [{ status: method === "POST" ? 201 : method === "DELETE" ? 204 : 200, description: "Success", body: opts.response ?? null }]
});

export const q = (name, type = "string", description = "", required = false) => ({ name, type, description, required });
export const res = (status, description, body = null) => ({ status, description, body });
export const st = (id, name, opts = {}) => ({ id, name, terminal: !!opts.terminal, failure: !!opts.failure });
export const tr = (from, to, event, opts = {}) => ({ from, to, event, guard: opts.guard || "", action: opts.action || "", endpoint: opts.endpoint || null });
