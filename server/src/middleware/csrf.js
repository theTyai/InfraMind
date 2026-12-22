import { config } from "../config.js";
import { HttpError } from "../lib/http.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const allowed = new Set([config.APP_URL, ...config.CLIENT_ORIGIN.split(",")].map(s => s.trim().replace(/\/$/, "")).filter(Boolean));

/**
 * Blocks other websites from using a visitor's cookies to change things.
 * Browsers state where a request comes from in headers a page cannot forge.
 * Tools that send neither header (curl, tests) have no visitor's cookies to abuse.
 */
export function sameOriginOnly(req, _res, next) {
  if (SAFE.has(req.method)) return next();
  const site = req.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return next();
  const origin = req.get("origin");
  if (!site && !origin) return next();
  if (origin && allowed.has(origin)) return next();
  // Older browsers without Sec-Fetch-Site: compare with the address the request was sent to.
  if (origin && !site) {
    const hosts = [req.get("host"), req.get("x-forwarded-host")].filter(Boolean);
    try { if (hosts.includes(new URL(origin).host)) return next(); } catch { /* "null" origin */ }
  }
  next(new HttpError(403, "This request came from another website, so it was blocked.", { code: ["cross_site"] }));
}
