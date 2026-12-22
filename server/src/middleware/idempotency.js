import crypto from "node:crypto";
import { IdempotencyKey } from "../models/index.js";
import { HttpError } from "../lib/http.js";

const KEEP_MS = 24 * 3600_000;
const LOCK_MS = 5 * 60_000;

/**
 * Makes a request safe to send twice. The first request with a given
 * Idempotency-Key does the work and its successful answer is stored; a repeat
 * gets that same answer without doing the work again. Failures are not stored,
 * so they can be tried again with the same key. Without the header nothing changes.
 */
export async function idempotent(req, res, next) {
  const key = req.get("idempotency-key");
  if (!key) return next();
  if (!/^[\w-]{8,200}$/.test(key)) throw new HttpError(400, "Idempotency-Key must be 8 to 200 letters, digits or dashes.");
  const request = crypto.createHash("sha256").update(`${req.method} ${req.originalUrl.split("?")[0]} ${JSON.stringify(req.body ?? null)}`).digest("hex");
  const now = new Date();
  const lock = { request, lockedUntil: new Date(+now + LOCK_MS), status: null, body: null, expiresAt: new Date(+now + KEEP_MS) };
  let mine;
  try {
    mine = await IdempotencyKey.create({ owner: req.userId, key, ...lock });
  } catch (err) {
    if (err?.code !== 11000) throw err;
    const seen = await IdempotencyKey.findOne({ owner: req.userId, key }).lean();
    if (seen && seen.request !== request) throw new HttpError(422, "This Idempotency-Key was already used for a different request.");
    if (seen?.status) return res.set("Idempotency-Replayed", "true").status(seen.status).json(seen.body);
    // The server that started this may have stopped half-way; take over once its lock runs out.
    mine = await IdempotencyKey.findOneAndUpdate({ owner: req.userId, key, status: null, lockedUntil: { $lt: now } }, lock, { returnDocument: "after" });
    if (!mine) throw new HttpError(409, "The same request is still being worked on. Try again in a moment.", { code: ["in_progress"] });
  }
  const held = { _id: mine._id, lockedUntil: mine.lockedUntil };
  const json = res.json.bind(res);
  res.json = (body) => {
    const done = res.statusCode < 300
      ? IdempotencyKey.updateOne(held, { status: res.statusCode, body: JSON.parse(JSON.stringify(body ?? null)) })
      : IdempotencyKey.deleteOne(held);
    done.catch(err => console.warn("[idempotency]", err.message)).finally(() => json(body));
    return res;
  };
  next();
}
