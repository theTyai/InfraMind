import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, fakeAi, parseSse } from "./helpers.js";

let app, ai, mongoose;
before(async () => ({ app, ai, mongoose } = await setup()));
after(async () => { await mongoose.disconnect(); ai.close(); });

const signup = async (email = `u${Math.random().toString(36).slice(2)}@example.com`) => {
  const agent = request.agent(app);
  const r = await agent.post("/api/auth/signup").send({ email, password: "correct-horse-1", displayName: "Test" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { agent, email, user: r.body.user };
};

const waitForRun = async (agent, pid, runId) => {
  for (let i = 0; i < 100; i++) {
    const r = await agent.get(`/api/projects/${pid}/generations/${runId}`);
    if (["succeeded", "failed", "cancelled"].includes(r.body.run.status)) return r.body.run;
    await new Promise(res => setTimeout(res, 50));
  }
  throw new Error("run did not finish");
};

describe("auth", () => {
  test("signup sets HttpOnly cookies; me works; signin/out", async () => {
    const agent = request.agent(app);
    const r = await agent.post("/api/auth/signup").send({ email: "Ada@Example.com", password: "correct-horse-1" });
    assert.equal(r.status, 201);
    const cookies = r.headers["set-cookie"].join(";");
    assert.match(cookies, /im_access=.*HttpOnly/);
    assert.match(cookies, /im_refresh=.*Path=\/api\/auth.*HttpOnly/);
    assert.equal(r.body.user.email, "ada@example.com");
    assert.equal(r.body.user.passwordHash, undefined);
    assert.equal((await agent.get("/api/auth/me")).status, 200);
    const s1 = await agent.get("/api/auth/session");
    assert.equal(s1.status, 200);
    assert.equal(s1.body.user.email, "ada@example.com");
    assert.equal((await agent.post("/api/auth/signup").send({ email: "ada@example.com", password: "correct-horse-1" })).status, 409);
    await agent.post("/api/auth/signout");
    assert.equal((await agent.get("/api/auth/me")).status, 401);
    const s2 = await agent.get("/api/auth/session");
    assert.equal(s2.status, 200);
    assert.equal(s2.body.user, null);
    assert.equal(s2.body.ai.model, null);
    assert.equal((await request(app).post("/api/auth/signin").send({ email: "ada@example.com", password: "wrong-pass-1" })).status, 401);
    assert.equal((await request(app).post("/api/auth/signin").send({ email: "ada@example.com", password: "correct-horse-1" })).status, 200);
  });

  test("weak passwords are rejected with field errors", async () => {
    const r = await request(app).post("/api/auth/signup").send({ email: "weak@example.com", password: "short" });
    assert.equal(r.status, 400);
    assert.ok(r.body.details.password);
  });

  test("refresh rotates the token and the old one stops working", async () => {
    const { agent } = await signup();
    const jar = agent.jar.getCookie("im_refresh", { domain: "127.0.0.1", path: "/api/auth", secure: false, script: false });
    const oldRefresh = jar?.value;
    const r1 = await agent.post("/api/auth/refresh");
    assert.equal(r1.status, 200);
    if (oldRefresh) {
      const replay = await request(app).post("/api/auth/refresh").set("Cookie", `im_refresh=${oldRefresh}`);
      assert.equal(replay.status, 401);
    }
  });

  test("forgot/reset password flow", async () => {
    const { email } = await signup();
    const f = await request(app).post("/api/auth/forgot-password").send({ email });
    assert.equal(f.status, 200);
    const token = f.headers["x-test-reset-token"];
    assert.ok(token);
    const unknown = await request(app).post("/api/auth/forgot-password").send({ email: "nobody@example.com" });
    assert.deepEqual(unknown.body, f.body, "same response for unknown accounts");
    assert.equal((await request(app).post("/api/auth/reset-password").send({ token, password: "new-password-9" })).status, 200);
    assert.equal((await request(app).post("/api/auth/reset-password").send({ token, password: "new-password-9" })).status, 400, "token is single-use");
    assert.equal((await request(app).post("/api/auth/signin").send({ email, password: "new-password-9" })).status, 200);
  });
});

describe("projects and ownership", () => {
  test("CRUD, listing, search and ownership isolation", async () => {
    const a = await signup();
    const b = await signup();
    const c = await a.agent.post("/api/projects").send({ name: "Alpha", specification: { description: "A marketplace for vintage cameras with escrow." } });
    assert.equal(c.status, 201);
    const pid = c.body.project.id;
    assert.equal((await b.agent.get(`/api/projects/${pid}`)).status, 404, "other users cannot read");
    assert.equal((await b.agent.patch(`/api/projects/${pid}`).send({ name: "Hacked" })).status, 404);
    assert.equal((await b.agent.delete(`/api/projects/${pid}`)).status, 404);
    assert.equal((await request(app).get(`/api/projects/${pid}`)).status, 401);
    assert.equal((await a.agent.get("/api/projects/not-an-id")).status, 400);
    const list = await a.agent.get("/api/projects?q=alp");
    assert.equal(list.body.projects.length, 1);
    assert.equal((await b.agent.get("/api/projects")).body.projects.length, 0);
    const p = await a.agent.patch(`/api/projects/${pid}`).send({ name: "Alpha 2", specification: { scale: "10k users" } });
    assert.equal(p.body.project.name, "Alpha 2");
    assert.equal(p.body.project.specification.description, "A marketplace for vintage cameras with escrow.");
    assert.equal((await a.agent.delete(`/api/projects/${pid}`)).status, 204);
  });

  test("template project gets v1 without any AI call", async () => {
    const { agent } = await signup();
    const before = fakeAi.calls.length;
    const r = await agent.post("/api/projects/from-template").send({ slug: "slotwise" });
    assert.equal(r.status, 201);
    assert.equal(r.body.project.headVersion, 1);
    assert.equal(r.body.project.compiler.errors, 0);
    assert.equal(fakeAi.calls.length, before, "zero AI calls");
    const full = await agent.get(`/api/projects/${r.body.project.id}`);
    assert.equal(full.body.revision.blueprint.project.name, "SlotWise");
  });

  test("import validates blueprints", async () => {
    const { agent } = await signup();
    assert.equal((await agent.post("/api/projects/import").send({ blueprint: { project: {} } })).status, 400);
    const ok = await agent.post("/api/projects/import").send({ blueprint: { project: { name: "Tiny" }, components: [{ id: "CMP-a", name: "A", kind: "backend" }] } });
    assert.equal(ok.status, 201);
  });

  test("dashboard and activity", async () => {
    const { agent } = await signup();
    await agent.post("/api/projects/from-template").send({ slug: "pulseboard" });
    const d = await agent.get("/api/dashboard");
    assert.equal(d.body.stats.totalProjects, 1);
    assert.ok(d.body.stats.totalComponents >= 8);
    const act = await agent.get("/api/activity");
    assert.ok(act.body.activity.some(x => x.type === "project.created"));
  });
});

describe("generation pipeline", () => {
  test("eight real stages stream over SSE and seal v1", async () => {
    fakeAi.mode = "ok";
    const { agent } = await signup();
    const p = await agent.post("/api/projects").send({ name: "Shop", specification: { description: "A multi-vendor marketplace with a shared cart, Stripe payments and seller payouts." } });
    const pid = p.body.project.id;
    const g = await agent.post(`/api/projects/${pid}/generations`).send({});
    assert.equal(g.status, 202);
    assert.equal(g.body.stages.length, 8);
    const runId = g.body.run.id;
    const sse = await agent.get(`/api/projects/${pid}/generations/${runId}/events`).buffer(true).parse((res, cb) => { let d = ""; res.on("data", c => (d += c)); res.on("end", () => cb(null, d)); });
    const events = parseSse(sse.body);
    assert.equal(events[0].event, "snapshot");
    const done = events.find(e => e.event === "done");
    assert.equal(done.data.status, "succeeded", JSON.stringify(done.data));
    const run = await waitForRun(agent, pid, runId);
    assert.ok(run.stages.every(s => s.status === "completed"), JSON.stringify(run.stages));
    assert.ok(run.logs.some(l => /Dropped connection/.test(l.message)), "assembly notes are logged, not hidden");
    const previews = events.filter(e => e.event === "preview").map(e => e.data.preview);
    assert.ok(previews.length >= 1, "the drawing can follow along");
    assert.equal(run.preview.components.length, previews.at(-1).components.length);
    assert.ok(run.preview.connections.every(c => run.preview.components.some(x => x.id === c.from) && run.preview.components.some(x => x.id === c.to)));
    assert.ok(run.preview.endpoints.length > 0 && run.preview.workflows.length > 0);
    const full = await agent.get(`/api/projects/${pid}`);
    assert.equal(full.body.project.headVersion, 1);
    assert.equal(full.body.project.status, "ready");
    const bp = full.body.revision.blueprint;
    assert.ok(bp.components.length >= 10);
    assert.ok(bp.connections.some(c => c.from === "CMP-web"), "name reference resolved to ID");
    assert.ok(!bp.connections.some(c => c.to.includes("ghost")), "unknown reference dropped");
    assert.ok(bp.collections.find(c => c.name === "orders").fields.find(f => f.name === "userId").ref === "COL-users");
    assert.equal(full.body.revision.source, "generate");
    // Replaying a finished run still works (refresh after completion).
    const replay = await agent.get(`/api/projects/${pid}/generations/${runId}/events`).buffer(true).parse((res, cb) => { let d = ""; res.on("data", c => (d += c)); res.on("end", () => cb(null, d)); });
    assert.equal(parseSse(replay.body).at(-1).data.status, "succeeded");
  });

  test("an AI failure fails the run honestly, with no fabricated blueprint", async () => {
    fakeAi.mode = "fail";
    const { agent } = await signup();
    const p = await agent.post("/api/projects").send({ name: "Broken", specification: { description: "Anything long enough to pass the minimum description length check." } });
    const pid = p.body.project.id;
    const g = await agent.post(`/api/projects/${pid}/generations`).send({});
    const run = await waitForRun(agent, pid, g.body.run.id);
    fakeAi.mode = "ok";
    assert.equal(run.status, "failed");
    assert.equal(run.error.stage, "api");
    assert.match(run.error.message, /overloaded/);
    assert.equal(run.stages.find(s => s.id === "api").status, "failed");
    assert.equal(run.stages.find(s => s.id === "validation").status, "pending");
    const full = await agent.get(`/api/projects/${pid}`);
    assert.equal(full.body.project.headVersion, 0);
    assert.equal(full.body.project.status, "failed");
    assert.equal(full.body.revision, null);
  });

  test("invalid JSON from the model is retried once with feedback", async () => {
    fakeAi.mode = "garbage-once";
    const { agent } = await signup();
    const p = await agent.post("/api/projects").send({ name: "Retry", specification: { description: "A booking app for climbing gyms with memberships and day passes." } });
    const g = await agent.post(`/api/projects/${p.body.project.id}/generations`).send({});
    const run = await waitForRun(agent, p.body.project.id, g.body.run.id);
    fakeAi.mode = "ok";
    assert.equal(run.status, "succeeded", JSON.stringify(run.error));
  });

  test("short specifications are rejected before calling the AI", async () => {
    const { agent } = await signup();
    const p = await agent.post("/api/projects").send({ name: "Tiny", specification: { description: "todo app" } });
    const r = await agent.post(`/api/projects/${p.body.project.id}/generations`).send({});
    assert.equal(r.status, 400);
  });
});

describe("change requests, repairs and history", () => {
  test("manual patch → review → accept creates a new immutable revision", async () => {
    const { agent } = await signup();
    const t = await agent.post("/api/projects/from-template").send({ slug: "commerceflow" });
    const pid = t.body.project.id;
    const c = await agent.post(`/api/projects/${pid}/changes`).send({ mode: "manual", title: "Swap cache tech", ops: [{ op: "update", collection: "components", id: "CMP-cache", changes: { technology: "Valkey" } }] });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.change.status, "proposed");
    assert.equal(c.body.analysis.diff.summary.modified, 1);
    assert.ok(c.body.analysis.impact.direct.length > 0);
    // Nothing changed yet.
    assert.equal((await agent.get(`/api/projects/${pid}`)).body.project.headVersion, 1);
    const a = await agent.post(`/api/projects/${pid}/changes/${c.body.change.id}/accept`);
    assert.equal(a.status, 200);
    assert.equal(a.body.revision.version, 2);
    assert.equal((await agent.post(`/api/projects/${pid}/changes/${c.body.change.id}/accept`)).status, 409, "cannot accept twice");
    const revs = await agent.get(`/api/projects/${pid}/revisions`);
    assert.deepEqual(revs.body.revisions.map(r => r.version), [2, 1]);
    assert.match(revs.body.revisions[0].diff.description, /~1 component/);
  });

  test("stale changes are refused", async () => {
    const { agent } = await signup();
    const t = await agent.post("/api/projects/from-template").send({ slug: "commerceflow" });
    const pid = t.body.project.id;
    const mk = (tech) => agent.post(`/api/projects/${pid}/changes`).send({ mode: "manual", ops: [{ op: "update", collection: "components", id: "CMP-cache", changes: { technology: tech } }] });
    const c1 = await mk("A"), c2 = await mk("B");
    assert.equal((await agent.post(`/api/projects/${pid}/changes/${c1.body.change.id}/accept`)).status, 200);
    const r = await agent.post(`/api/projects/${pid}/changes/${c2.body.change.id}/accept`);
    assert.equal(r.status, 409);
    assert.equal((await agent.get(`/api/projects/${pid}/changes/${c2.body.change.id}`)).body.change.status, "stale");
  });

  test("invalid patches are rejected with 422", async () => {
    const { agent } = await signup();
    const t = await agent.post("/api/projects/from-template").send({ slug: "commerceflow" });
    const r = await agent.post(`/api/projects/${t.body.project.id}/changes`).send({ mode: "manual", ops: [{ op: "remove", collection: "components", id: "CMP-nope" }] });
    assert.equal(r.status, 422);
  });

  test("compiler repairs go through review and fix the finding", async () => {
    const { agent } = await signup();
    const t = await agent.post("/api/projects/from-template").send({ slug: "commerceflow" });
    const pid = t.body.project.id;
    const report = (await agent.get(`/api/projects/${pid}/compile`)).body.report;
    const repair = report.repairs[0];
    const c = await agent.post(`/api/projects/${pid}/changes`).send({ mode: "repair", title: repair.title, ops: repair.ops });
    assert.ok(c.body.analysis.compiler.resolved.some(f => f.id === repair.findingId));
    await agent.post(`/api/projects/${pid}/changes/${c.body.change.id}/accept`);
    const after = (await agent.get(`/api/projects/${pid}/compile`)).body.report;
    assert.ok(!after.findings.some(f => f.id === repair.findingId));
    const revs = (await agent.get(`/api/projects/${pid}/revisions`)).body.revisions;
    assert.equal(revs[0].source, "repair");
  });

  test("AI change request proposes, never applies", async () => {
    const { agent } = await signup();
    const t = await agent.post("/api/projects/from-template").send({ slug: "commerceflow" });
    const pid = t.body.project.id;
    const c = await agent.post(`/api/projects/${pid}/changes`).send({ mode: "ai", prompt: "Add a wishlist so shoppers can save products for later." });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.analysis.diff.summary.added, 2);
    assert.equal((await agent.get(`/api/projects/${pid}`)).body.project.headVersion, 1);
    assert.equal((await agent.post(`/api/projects/${pid}/changes/${c.body.change.id}/reject`)).body.change.status, "rejected");
  });

  test("restore appends a new revision; history is never rewritten", async () => {
    const { agent } = await signup();
    const t = await agent.post("/api/projects/from-template").send({ slug: "learnsphere" });
    const pid = t.body.project.id;
    const c = await agent.post(`/api/projects/${pid}/changes`).send({ mode: "manual", ops: [{ op: "remove", collection: "components", id: "CMP-s3" }] });
    await agent.post(`/api/projects/${pid}/changes/${c.body.change.id}/accept`);
    const r = await agent.post(`/api/projects/${pid}/revisions/1/restore`);
    assert.equal(r.status, 201);
    assert.equal(r.body.revision.version, 3);
    assert.equal(r.body.revision.source, "restore");
    assert.ok(r.body.revision.blueprint.components.some(x => x.id === "CMP-s3"));
    const v2 = await agent.get(`/api/projects/${pid}/revisions/2`);
    assert.ok(!v2.body.revision.blueprint.components.some(x => x.id === "CMP-s3"), "v2 unchanged");
  });

  test("revisions cannot be updated at the model level", async () => {
    const { Revision } = await import("../src/models/index.js");
    await assert.rejects(Revision.updateOne({}, { summary: "x" }), /immutable/);
  });

  test("mock server answers from the stored blueprint", async () => {
    const { agent } = await signup();
    const t = await agent.post("/api/projects/from-template").send({ slug: "commerceflow" });
    const pid = t.body.project.id;
    const r = await agent.get(`/api/projects/${pid}/mock/api/products/p_42`);
    assert.equal(r.status, 200);
    assert.equal(r.body.id, "p_42");
    assert.equal(r.headers["x-inframind-endpoint"], "EP-4");
    assert.equal((await agent.get(`/api/projects/${pid}/mock/api/cart`).set("x-mock-auth", "none")).status, 401);
  });
});

test("health reports database and AI status", async () => {
  const r = await request(app).get("/api/health");
  assert.equal(r.body.database, "connected");
  assert.equal(r.body.ai, "configured");
});
