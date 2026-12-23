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
  const { method = "GET", body, signal, key, retry = true } = opts;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: "include",
      headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...(key && { "Idempotency-Key": key }) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError(0, "Cannot reach the Systemwright server. Check that the API is running.");
  }
  if (res.status === 401 && retry && !path.startsWith("/api/auth/")) {
    if (await refreshSession()) return api(path, { ...opts, retry: false });
  }
  if (res.status === 204) return undefined;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status}).`, data?.details);
  return data;
}

const wait = ms => new Promise(done => setTimeout(done, ms));

/**
 * POST something that must happen once. Every attempt carries the same key, so
 * when the connection drops half-way it can be sent again without creating a
 * second project, change or paid AI request.
 */
export async function send(path, body, { tries = 4, pause = 700 } = {}) {
  const key = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await api(path, { method: "POST", body, key });
    } catch (err) {
      const again = err.status === 0 || err.details?.code?.includes("in_progress");
      if (!again || attempt >= tries) throw err;
      await wait(pause * attempt);
    }
  }
}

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
  create: body => send("/api/projects", body),
  fromTemplate: (slug, name) => send("/api/projects/from-template", { slug, name }),
  import: blueprint => send("/api/projects/import", { blueprint }),
  get: id => api(`/api/projects/${id}`),
  update: (id, body) => api(`/api/projects/${id}`, { method: "PATCH", body }),
  remove: id => api(`/api/projects/${id}`, { method: "DELETE" }),
  duplicate: id => send(`/api/projects/${id}/duplicate`),
  revisions: id => api(`/api/projects/${id}/revisions`),
  revision: (id, v) => api(`/api/projects/${id}/revisions/${v}`),
  restore: (id, v) => send(`/api/projects/${id}/revisions/${v}/restore`),
  generate: (id, model) => send(`/api/projects/${id}/generations`, model ? { model } : {}),
  resumeRun: (id, runId) => send(`/api/projects/${id}/generations/${runId}/resume`),
  run: (id, runId) => api(`/api/projects/${id}/generations/${runId}`),
  cancelRun: (id, runId) => api(`/api/projects/${id}/generations/${runId}/cancel`, { method: "POST" }),
  changes: id => api(`/api/projects/${id}/changes`),
  change: (id, cid) => api(`/api/projects/${id}/changes/${cid}`),
  proposeAi: (id, prompt) => send(`/api/projects/${id}/changes`, { mode: "ai", prompt }),
  proposeOps: (id, mode, title, ops) => send(`/api/projects/${id}/changes`, { mode, title, ops }),
  /** Asks the AI to write the implementation detail of these modules. Comes back as a change to look at. */
  proposeDesign: (id, modules) => send(`/api/projects/${id}/changes`, { mode: "design", modules }),
  accept: (id, cid) => send(`/api/projects/${id}/changes/${cid}/accept`),
  reject: (id, cid) => api(`/api/projects/${id}/changes/${cid}/reject`, { method: "POST" }),
  compile: id => api(`/api/projects/${id}/compile`),
  /** What you changed in the generated code, and what your last recorded run said. */
  code: id => api(`/api/projects/${id}/code`),
  saveFile: (id, body) => api(`/api/projects/${id}/code/file`, { method: "PUT", body }),
  dropFile: (id, path) => api(`/api/projects/${id}/code/file?path=${encodeURIComponent(path)}`, { method: "DELETE" }),
  saveRun: (id, record) => api(`/api/projects/${id}/code/run`, { method: "PUT", body: { record } }),
  dropRun: id => api(`/api/projects/${id}/code/run`, { method: "DELETE" }),
  /** Asks the AI for one function. It comes back checked, and is saved only if you say so. */
  draftFunction: (id, body) => send(`/api/projects/${id}/code/draft`, body)
};

export const Workspace = {
  dashboard: () => api("/api/dashboard"),
  estimate: characters => api(`/api/ai/estimate?characters=${characters}`),
  activity: (limit = 20) => api(`/api/activity?limit=${limit}`)
};

export function runEventsUrl(projectId, runId) {
  return `${API_BASE}/api/projects/${projectId}/generations/${runId}/events`;
}
