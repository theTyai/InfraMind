/**
 * Deterministic mock API engine. Matches a request against blueprint endpoints
 * and answers from the declared contract. Used by the in-browser API explorer
 * (demos and projects) and by the server's /api/mock/:projectId/* route.
 */
import { examplePayload, pathParams } from "./exporters.js";

function compileRoute(path) {
  const names = pathParams(path);
  const pattern = String(path).replace(/\/+$/, "")
    .replace(/[.*+?^$()|[\]\\]/g, "\\$&")
    .replace(/:([A-Za-z_]\w*)/g, "([^/]+)")
    .replace(/\{[^}]+\}/g, "([^/]+)");
  return { regex: new RegExp(`^${pattern || ""}/?$`), names };
}

/** Find the endpoint for a method + path. Static routes win over parameter routes. */
export function matchEndpoint(bp, method, path) {
  const clean = String(path || "/").split("?")[0];
  const candidates = [];
  for (const ep of bp.endpoints || []) {
    if (ep.method !== String(method).toUpperCase()) continue;
    const { regex, names } = compileRoute(ep.path);
    const m = regex.exec(clean);
    if (m) candidates.push({ ep, params: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])])), score: names.length });
  }
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0] || null;
}

function substitute(value, params) {
  if (typeof value === "string") {
    let out = value;
    for (const [k, v] of Object.entries(params)) out = out.replaceAll(`:${k}`, v).replaceAll(`{${k}}`, v);
    return out;
  }
  if (Array.isArray(value)) return value.map(v => substitute(v, params));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, (k === "id" || k === "_id") && params.id ? params.id : substitute(v, params)]));
  }
  return value;
}

/**
 * Simulate a request.
 * @param {object} req { method, path, headers?, body?, authenticated?, role?, forceStatus? }
 * @returns {{ status, body, endpointId, matched, latencyMs, headers }}
 */
export function mockRequest(bp, req) {
  const started = Date.now();
  const match = matchEndpoint(bp, req.method, req.path);
  const done = (status, body, endpointId = null) => ({
    status, body, endpointId, matched: !!endpointId,
    headers: { "content-type": "application/json", "x-systemwright-mock": "true" },
    latencyMs: Date.now() - started
  });
  if (!match) return done(404, { error: "No endpoint in this blueprint matches the request.", method: req.method, path: req.path });
  const { ep, params } = match;
  const authed = req.authenticated ?? !!(req.headers?.authorization || req.headers?.cookie);
  if (ep.auth !== "public" && !authed) return done(401, { error: "Authentication required", endpoint: ep.id }, ep.id);
  if (ep.auth === "admin" && req.role && req.role !== "admin") return done(403, { error: "Admin role required", endpoint: ep.id }, ep.id);
  if (ep.idempotent && !(req.headers?.["idempotency-key"] || req.headers?.["Idempotency-Key"])) {
    return done(400, { error: "Idempotency-Key header is required", endpoint: ep.id }, ep.id);
  }
  if (["POST", "PUT", "PATCH"].includes(ep.method) && ep.requestBody != null && ep.requestBody !== "") {
    const expected = examplePayload(ep.requestBody);
    let body = req.body;
    if (typeof body === "string") { try { body = body.trim() ? JSON.parse(body) : undefined; } catch { return done(400, { error: "Request body is not valid JSON", endpoint: ep.id }, ep.id); } }
    if (body == null || typeof body !== "object") return done(400, { error: "Request body is required", endpoint: ep.id }, ep.id);
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      const missing = Object.keys(expected).filter(k => !(k in body));
      if (missing.length) return done(422, { error: "Validation failed", missing, endpoint: ep.id }, ep.id);
    }
  }
  const responses = ep.responses || [];
  const chosen = (req.forceStatus && responses.find(r => r.status === Number(req.forceStatus)))
    || responses.find(r => r.status >= 200 && r.status < 300)
    || { status: 200, body: { ok: true } };
  const body = chosen.body == null ? (chosen.status === 204 ? null : { ok: true }) : substitute(examplePayload(chosen.body), params);
  return done(chosen.status, body, ep.id);
}
