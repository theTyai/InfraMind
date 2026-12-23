import mongoose from "mongoose";
import { redactSecrets } from "@systemwright/engine";

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
    this.expose = true;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const notFound = (msg = "Not found.") => new HttpError(404, msg);
export const conflict = (msg, details) => new HttpError(409, msg, details);

/** Validate `data` with a zod schema or throw a 400 with field errors. */
export function parse(schema, data, message = "Invalid request.") {
  const r = schema.safeParse(data);
  if (!r.success) throw badRequest(message, r.error.flatten().fieldErrors);
  return r.data;
}

export function assertObjectId(id, what = "ID") {
  if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id) || String(new mongoose.Types.ObjectId(id)) !== id) {
    throw badRequest(`Invalid ${what}.`);
  }
}

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: "Endpoint not found." });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (res.headersSent) return res.end();
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "Request body is too large." });
  if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Malformed JSON body." });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  if (err?.name === "CastError") return res.status(400).json({ error: "Invalid identifier." });
  if (err?.code === 11000) return res.status(409).json({ error: "That record already exists." });
  console.error(`[error] ${req.method} ${req.path}: ${redactSecrets(String(err?.stack || err))}`);
  res.status(500).json({ error: "Something went wrong on our side. Please try again." });
}
