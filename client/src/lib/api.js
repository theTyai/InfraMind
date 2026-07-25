export const API_BASE = import.meta.env.VITE_API_URL?.replace(/\/$/, "") || "";

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let refreshing = null;
async function refreshSession() {
  refreshing ||= fetch(`${API_BASE}/api/auth/refresh`, { method: "POST", credentials: "include" })
    .then(r => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

/** JSON fetch with cookie auth and one transparent refresh on 401. */
export async function api(path, opts = {}) {
  const { method = "GET", body, signal, retry = true } = opts;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: "include",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError(0, "Cannot reach the InfraMind server. Check that the API is running.");
  }
  if (res.status === 401 && retry && !path.startsWith("/api/auth/")) {
    if (await refreshSession()) return api(path, { ...opts, retry: false });
  }
  if (res.status === 204) return undefined;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status}).`, data?.details);
  return data;
}

// ── Types for server payloads ────────────────────────────────────────────────

export const Auth = {
  session: () => api("/api/auth/session"),
  me: () => api("/api/auth/me"),
  signin: (email, password) => api("/api/auth/signin", { method: "POST", body: { email, password } }),
  signup: body => api("/api/auth/signup", { method: "POST", body }),
  signout: () => api("/api/auth/signout", { method: "POST" }),
  forgot: email => api("/api/auth/forgot-password", { method: "POST", body: { email } }),
  reset: (token, password) => api("/api/auth/reset-password", { method: "POST", body: { token, password } }),
  update: body => api("/api/auth/me", { method: "PATCH", body }),
  changePassword: (currentPassword, newPassword) =>
    api("/api/auth/change-password", { method: "POST", body: { currentPassword, newPassword } }),
  deleteAccount: password => api("/api/auth/me", { method: "DELETE", body: { password } })
};

export const Projects = {
  list: (params = {}) => {
    const q = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== "")
        .map(([k, v]) => [k, String(v)])
    );
    return api(`/api/projects?${q}`);
  },
  create: body => api("/api/projects", { method: "POST", body }),
  fromTemplate: (slug, name) => api("/api/projects/from-template", { method: "POST", body: { slug, name } }),
  import: blueprint => api("/api/projects/import", { method: "POST", body: { blueprint } }),
  get: id => api(`/api/projects/${id}`),
  update: (id, body) => api(`/api/projects/${id}`, { method: "PATCH", body }),
  remove: id => api(`/api/projects/${id}`, { method: "DELETE" }),
  duplicate: id => api(`/api/projects/${id}/duplicate`, { method: "POST" }),
  revisions: id => api(`/api/projects/${id}/revisions`),
  revision: (id, v) => api(`/api/projects/${id}/revisions/${v}`),
  restore: (id, v) => api(`/api/projects/${id}/revisions/${v}/restore`, { method: "POST" }),
  generate: id => api(`/api/projects/${id}/generations`, { method: "POST", body: {} }),
  run: (id, runId) => api(`/api/projects/${id}/generations/${runId}`),
  cancelRun: (id, runId) => api(`/api/projects/${id}/generations/${runId}/cancel`, { method: "POST" }),
  changes: id => api(`/api/projects/${id}/changes`),
  change: (id, cid) => api(`/api/projects/${id}/changes/${cid}`),
  proposeAi: (id, prompt) => api(`/api/projects/${id}/changes`, { method: "POST", body: { mode: "ai", prompt } }),
  proposeOps: (id, mode, title, ops) => api(`/api/projects/${id}/changes`, { method: "POST", body: { mode, title, ops } }),
  accept: (id, cid) => api(`/api/projects/${id}/changes/${cid}/accept`, { method: "POST" }),
  reject: (id, cid) => api(`/api/projects/${id}/changes/${cid}/reject`, { method: "POST" }),
  compile: id => api(`/api/projects/${id}/compile`)
};

export const Workspace = {
  dashboard: () => api("/api/dashboard"),
  activity: (limit = 20) => api(`/api/activity?limit=${limit}`)
};

export function runEventsUrl(projectId, runId) {
  return `${API_BASE}/api/projects/${projectId}/generations/${runId}/events`;
}
