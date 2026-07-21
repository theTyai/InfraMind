import type { Blueprint, CompilerSummary, CompilerReport, PatchOp, BlueprintDiff, ImpactEntry, Finding, BlueprintStats } from "@inframind/engine";

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "";

export class ApiError extends Error {
  status: number;
  details?: Record<string, string[]>;
  constructor(status: number, message: string, details?: Record<string, string[]>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let refreshing: Promise<boolean> | null = null;
async function refreshSession(): Promise<boolean> {
  refreshing ||= fetch(`${API_BASE}/api/auth/refresh`, { method: "POST", credentials: "include" })
    .then(r => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

type Opts = { method?: string; body?: unknown; signal?: AbortSignal; retry?: boolean };

/** JSON fetch with cookie auth and one transparent refresh on 401. */
export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const { method = "GET", body, signal, retry = true } = opts;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: "include",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal
    });
  } catch (err: any) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError(0, "Cannot reach the InfraMind server. Check that the API is running.");
  }
  if (res.status === 401 && retry && !path.startsWith("/api/auth/")) {
    if (await refreshSession()) return api<T>(path, { ...opts, retry: false });
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status}).`, data?.details);
  return data as T;
}

// ── Types for server payloads ────────────────────────────────────────────────
export interface User { id: string; email: string; displayName: string; preferences: { theme?: "dark" | "light"; [k: string]: unknown }; createdAt: string; }
export interface Specification { description?: string; targetUsers?: string; coreFeatures?: string; scale?: string; stack?: string; auth?: string; integrations?: string; constraints?: string; }
export interface ProjectSummary {
  id: string; name: string; description: string; status: "draft" | "generating" | "ready" | "failed"; template: string | null;
  headVersion: number; stats: BlueprintStats | null; compiler: CompilerSummary; createdAt: string; updatedAt: string; lastOpenedAt: string | null; archivedAt: string | null;
  specification?: Specification;
}
export interface RevisionView {
  id: string; version: number; parentVersion: number | null; source: "generate" | "change" | "repair" | "restore" | "import" | "manual";
  summary: string; author: string; createdAt: string; contentHash: string; compiler: CompilerSummary; stats: BlueprintStats | null;
  diff: { added: number; modified: number; removed: number; description: string } | null;
  blueprint?: Blueprint; specification?: Specification;
}
export interface RunStage { id: string; label: string; status: "pending" | "active" | "completed" | "failed" | "skipped"; startedAt?: string; finishedAt?: string; detail?: string; }
export interface RunLog { at: string; stage: string | null; level: "info" | "success" | "warn" | "error"; message: string; }
export interface RunView { id: string; status: "queued" | "running" | "succeeded" | "failed" | "cancelled"; model: string; stages: RunStage[]; logs: RunLog[]; error: { message: string; stage: string; retryable: boolean } | null; version: number | null; createdAt: string; startedAt?: string; finishedAt?: string; }
export interface ChangeView { id: string; baseVersion: number; source: "ai" | "manual" | "repair" | "restore"; prompt: string; rationale: string; ops: PatchOp[]; diff: { added: number; modified: number; removed: number; description: string }; impact: { direct: number; transitive: number; potential: number; risk: string }; compilerBefore: CompilerSummary; compilerAfter: CompilerSummary; status: "proposed" | "accepted" | "rejected" | "stale"; resultVersion: number | null; createdAt: string; decidedAt: string | null; }
export interface AnalysisView { proposed: Blueprint; diff: BlueprintDiff; description: string; changed: { added: string[]; modified: string[]; removed: string[] }; impact: { direct: ImpactEntry[]; transitive: ImpactEntry[]; potential: ImpactEntry[]; total: number }; compiler: { before: CompilerSummary; after: CompilerSummary; introduced: Finding[]; resolved: Finding[] }; risk: "low" | "medium" | "high"; }
export interface ActivityItem { id: string; type: string; message: string; project: string | null; projectName: string; createdAt: string; }
export interface DashboardStats { totalProjects: number; validatedBlueprints: number; blueprintsWithWarnings: number; totalComponents: number; totalEndpoints: number; recentRevisions: number; }

export const Auth = {
  session: () => api<{ user: User | null; ai: { configured: boolean; model: string | null } }>("/api/auth/session"),
  me: () => api<{ user: User; ai: { configured: boolean; model: string | null } }>("/api/auth/me"),
  signin: (email: string, password: string) => api<{ user: User }>("/api/auth/signin", { method: "POST", body: { email, password } }),
  signup: (body: { email: string; password: string; displayName?: string }) => api<{ user: User }>("/api/auth/signup", { method: "POST", body }),
  signout: () => api("/api/auth/signout", { method: "POST" }),
  forgot: (email: string) => api<{ message: string }>("/api/auth/forgot-password", { method: "POST", body: { email } }),
  reset: (token: string, password: string) => api("/api/auth/reset-password", { method: "POST", body: { token, password } }),
  update: (body: { displayName?: string; preferences?: Record<string, unknown> }) => api<{ user: User }>("/api/auth/me", { method: "PATCH", body }),
  changePassword: (currentPassword: string, newPassword: string) => api("/api/auth/change-password", { method: "POST", body: { currentPassword, newPassword } }),
  deleteAccount: (password: string) => api("/api/auth/me", { method: "DELETE", body: { password } })
};

export const Projects = {
  list: (params: Record<string, string | number | undefined> = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
    return api<{ projects: ProjectSummary[]; total: number }>(`/api/projects?${q}`);
  },
  create: (body: { name: string; description?: string; specification?: Specification; template?: string | null }) => api<{ project: ProjectSummary }>("/api/projects", { method: "POST", body }),
  fromTemplate: (slug: string, name?: string) => api<{ project: ProjectSummary }>("/api/projects/from-template", { method: "POST", body: { slug, name } }),
  import: (blueprint: unknown) => api<{ project: ProjectSummary }>("/api/projects/import", { method: "POST", body: { blueprint } }),
  get: (id: string) => api<{ project: ProjectSummary; revision: RevisionView | null; lastRun: RunView | null }>(`/api/projects/${id}`),
  update: (id: string, body: { name?: string; description?: string; specification?: Specification; archived?: boolean }) => api<{ project: ProjectSummary }>(`/api/projects/${id}`, { method: "PATCH", body }),
  remove: (id: string) => api(`/api/projects/${id}`, { method: "DELETE" }),
  duplicate: (id: string) => api<{ project: ProjectSummary }>(`/api/projects/${id}/duplicate`, { method: "POST" }),
  revisions: (id: string) => api<{ revisions: RevisionView[]; headVersion: number }>(`/api/projects/${id}/revisions`),
  revision: (id: string, v: number) => api<{ revision: RevisionView }>(`/api/projects/${id}/revisions/${v}`),
  restore: (id: string, v: number) => api<{ revision: RevisionView }>(`/api/projects/${id}/revisions/${v}/restore`, { method: "POST" }),
  generate: (id: string) => api<{ run: RunView; stages: { id: string; label: string }[] }>(`/api/projects/${id}/generations`, { method: "POST", body: {} }),
  run: (id: string, runId: string) => api<{ run: RunView }>(`/api/projects/${id}/generations/${runId}`),
  cancelRun: (id: string, runId: string) => api(`/api/projects/${id}/generations/${runId}/cancel`, { method: "POST" }),
  changes: (id: string) => api<{ changes: ChangeView[] }>(`/api/projects/${id}/changes`),
  change: (id: string, cid: string) => api<{ change: ChangeView; analysis: AnalysisView | null }>(`/api/projects/${id}/changes/${cid}`),
  proposeAi: (id: string, prompt: string) => api<{ change: ChangeView; analysis: AnalysisView }>(`/api/projects/${id}/changes`, { method: "POST", body: { mode: "ai", prompt } }),
  proposeOps: (id: string, mode: "manual" | "repair", title: string, ops: PatchOp[]) => api<{ change: ChangeView; analysis: AnalysisView }>(`/api/projects/${id}/changes`, { method: "POST", body: { mode, title, ops } }),
  accept: (id: string, cid: string) => api<{ change: ChangeView; revision: RevisionView }>(`/api/projects/${id}/changes/${cid}/accept`, { method: "POST" }),
  reject: (id: string, cid: string) => api<{ change: ChangeView }>(`/api/projects/${id}/changes/${cid}/reject`, { method: "POST" }),
  compile: (id: string) => api<{ version: number; report: CompilerReport }>(`/api/projects/${id}/compile`)
};

export const Workspace = {
  dashboard: () => api<{ stats: DashboardStats }>("/api/dashboard"),
  activity: (limit = 20) => api<{ activity: ActivityItem[] }>(`/api/activity?limit=${limit}`)
};

export function runEventsUrl(projectId: string, runId: string) {
  return `${API_BASE}/api/projects/${projectId}/generations/${runId}/events`;
}
