import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ThemeProvider, ToastProvider, AuthProvider } from "../src/context/AppContext";
import { send } from "../src/lib/api";
import Generation from "../src/pages/Generation";
import NewBlueprint from "../src/pages/NewBlueprint";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const STAGES = ["requirements", "domains", "components", "database", "api", "architecture", "validation", "compile"];
const run = (done, extra = {}) => ({
  id: "r1", status: "running", model: "test/small", resumable: false, logs: [], preview: null, version: null, error: null,
  usage: { promptTokens: 900, completionTokens: 300, cost: 0.02 }, createdAt: new Date().toISOString(),
  stages: STAGES.map((id, i) => ({ id, label: id, status: i < done ? "completed" : i === done ? "active" : "pending" })),
  ...extra
});

let answers, calls, streams;
class FakeEventSource {
  constructor(url) {
    this.url = url;
    this.on = {};
    streams.push(this);
  }
  addEventListener(type, fn) {
    (this.on[type] ||= []).push(fn);
  }
  emit(type, data) {
    act(() => this.on[type]?.forEach(fn => fn({ data: JSON.stringify(data) })));
  }
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  calls = [];
  streams = [];
  answers = {
    "/api/auth/session": () => json({ user: { id: "u", email: "a@b.co" }, ai: { configured: true, model: "test/small", models: ["test/small", "test/large"] } }),
    "/api/projects/p1": () => json({ project: { id: "p1", name: "Shop", specification: {} } })
  };
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("fetch", vi.fn(async (url, opts = {}) => {
    calls.push({ url, method: opts.method || "GET", key: opts.headers?.["Idempotency-Key"], body: opts.body && JSON.parse(opts.body) });
    const answer = answers[`${opts.method === "POST" ? "POST " : ""}${url.split("?")[0]}`];
    if (!answer) return json({ error: "Not found" }, 404);
    return answer();
  }));
});
afterEach(() => vi.useRealTimers());

const show = (path, element) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/app/new" element={element} />
              <Route path="/app/p/:projectId/generate" element={element} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </MemoryRouter>
  );

describe("sending something once", () => {
  it("repeats with the same key after a dropped connection", async () => {
    let n = 0;
    answers["POST /api/projects"] = () => {
      n += 1;
      if (n === 1) throw new TypeError("network");
      if (n === 2) return json({ error: "busy", details: { code: ["in_progress"] } }, 409);
      return json({ project: { id: "p1" } }, 201);
    };
    expect((await send("/api/projects", { name: "Shop" }, { pause: 1 })).project.id).toBe("p1");
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map(c => c.key)).size).toBe(1);
    expect(calls[0].key).toMatch(/^[\w-]{8,}$/);
  });
  it("does not repeat a real refusal, and new actions get new keys", async () => {
    answers["POST /api/projects"] = () => json({ error: "No" }, 400);
    await expect(send("/api/projects", {}, { pause: 1 })).rejects.toThrow("No");
    await expect(send("/api/projects", {}, { pause: 1 })).rejects.toThrow("No");
    expect(calls).toHaveLength(2);
    expect(calls[0].key).not.toBe(calls[1].key);
  });
});

describe("generation page", () => {
  it("continues a failed run from its finished stages", async () => {
    show("/app/p/p1/generate?run=r1", <Generation />);
    const failed = run(4, { status: "failed", resumable: true, error: { stage: "api", message: "The provider is down." } });
    failed.stages[4].status = "failed";
    answers["/api/projects/p1/generations/r1"] = () => json({ run: failed });
    streams[0].emit("snapshot", { run: failed });
    expect(await screen.findByText(/4 stages of 8 finished and kept/)).toBeInTheDocument();
    expect(screen.getByText(/The provider is down/)).toBeInTheDocument();
    answers["POST /api/projects/p1/generations/r1/resume"] = () => json({ run: run(4) }, 202);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(streams).toHaveLength(2);
    streams[1].emit("snapshot", { run: run(4) });
    expect(screen.getByRole("heading", { name: "Drawing Shop" })).toBeInTheDocument();
    expect(screen.queryByText(/The provider is down/)).not.toBeInTheDocument();
  });

  it("connects again when the server restarts", async () => {
    show("/app/p/p1/generate?run=r1", <Generation />);
    streams[0].emit("snapshot", { run: run(2) });
    answers["/api/projects/p1/generations/r1"] = () => { throw new TypeError("network"); };
    vi.useFakeTimers();
    await act(async () => { streams[0].onerror(); await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByText("Reconnecting to the server…")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(streams).toHaveLength(2);
    streams[1].emit("snapshot", { run: run(3) });
    expect(screen.queryByText("Reconnecting to the server…")).not.toBeInTheDocument();
  });
});

describe("a silent connection", () => {
  it("is replaced, while pings keep a healthy one open", async () => {
    vi.useFakeTimers();
    show("/app/p/p1/generate?run=r1", <Generation />);
    answers["/api/projects/p1/generations/r1"] = () => json({ run: run(2) });
    streams[0].emit("snapshot", { run: run(2) });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    streams[0].emit("ping", {});
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(streams).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
    expect(streams).toHaveLength(2);
    expect(streams[0].closed).toBe(true);
  });
});

describe("new blueprint page", () => {
  it("shows the approximate cost and uses the chosen model", async () => {
    answers["/api/ai/estimate"] = () => json({ basis: "rough", models: [{ id: "test/small", name: "Small", cost: 0.004 }, { id: "test/large", name: "Large", cost: 0.25 }] });
    answers["POST /api/projects"] = () => json({ project: { id: "p1" } }, 201);
    answers["POST /api/projects/p1/generations"] = () => json({ run: { id: "r1" } }, 202);
    show("/app/new", <NewBlueprint />);
    await userEvent.selectOptions(await screen.findByLabelText("AI model"), "test/large");
    expect(screen.getByText(/about \$0\.25 \(a rough guess\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clinic patient portal" }));
    await userEvent.click(screen.getByRole("button", { name: "Generate blueprint" }));
    expect(calls.find(c => c.url.endsWith("/generations")).body).toEqual({ model: "test/large" });
  });
});
