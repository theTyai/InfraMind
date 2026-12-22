/** Saves under pressure, interrupted servers and unreliable AI answers. */
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { setup, fakeAi, parseSse, signUp, until, waitForRun } from "./helpers.js";

let app, ai, mongoose, models, pipeline;
before(async () => {
  ({ app, ai, mongoose } = await setup());
  models = await import("../src/models/index.js");
  pipeline = await import("../src/services/pipeline.js");
});
after(async () => { await mongoose.disconnect(); ai.close(); });
beforeEach(() => Object.assign(fakeAi, { mode: "ok", calls: [], prompts: [], models: [], failures: 0, headers: {}, delayMs: 0 }));

const SPEC = { description: "A multi-vendor marketplace with a shared cart, Stripe payments and seller payouts." };
const setTech = (technology) => ({ mode: "manual", ops: [{ op: "update", collection: "components", id: "CMP-cache", changes: { technology } }] });
const template = async () => {
  const { agent, user } = await signUp(app);
  const r = await agent.post("/api/projects/from-template").send({ slug: "commerceflow" });
  return { agent, user, pid: r.body.project.id };
};
const draft = async (specification = SPEC) => {
  const { agent } = await signUp(app);
  const r = await agent.post("/api/projects").send({ name: "Shop", specification });
  return { agent, pid: r.body.project.id };
};
const events = async (agent, pid, runId) => parseSse((await agent.get(`/api/projects/${pid}/generations/${runId}/events`).buffer(true)
  .parse((res, cb) => { let d = ""; res.on("data", c => (d += c)); res.on("end", () => cb(null, d)); })).body);

describe("saving versions at the same time", () => {
  test("of ten changes accepted at once exactly one wins, and none is lost silently", async () => {
    const { agent, pid } = await template();
    const changes = [];
    for (let i = 0; i < 10; i += 1) changes.push((await agent.post(`/api/projects/${pid}/changes`).send(setTech(`T${i}`))).body.change.id);
    const results = await Promise.all(changes.map(id => agent.post(`/api/projects/${pid}/changes/${id}/accept`)));
    assert.deepEqual(results.map(r => r.status).sort(), [200, ...Array(9).fill(409)]);
    const winner = results.findIndex(r => r.status === 200);
    const full = (await agent.get(`/api/projects/${pid}`)).body;
    assert.equal(full.project.headVersion, 2);
    assert.equal(full.revision.blueprint.components.find(c => c.id === "CMP-cache").technology, `T${winner}`);
    assert.equal(await models.Revision.countDocuments({ project: pid }), 2, "no stray versions");
    const list = (await agent.get(`/api/projects/${pid}/changes`)).body.changes;
    assert.equal(list.filter(c => c.status === "accepted").length, 1);
    assert.equal(list.find(c => c.status === "accepted").id, changes[winner]);
  });

  test("accepting the same change twice at once saves it once and keeps it accepted", async () => {
    const { agent, pid } = await template();
    const id = (await agent.post(`/api/projects/${pid}/changes`).send(setTech("Valkey"))).body.change.id;
    const results = await Promise.all([1, 2, 3, 4].map(() => agent.post(`/api/projects/${pid}/changes/${id}/accept`)));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409, 409, 409]);
    assert.equal(await models.Revision.countDocuments({ project: pid }), 2);
    const change = (await agent.get(`/api/projects/${pid}/changes/${id}`)).body.change;
    assert.deepEqual([change.status, change.resultVersion], ["accepted", 2]);
  });

  test("a save that stopped before the project was updated is finished on the next read", async () => {
    const { agent, pid } = await template();
    const c = (await agent.post(`/api/projects/${pid}/changes`).send(setTech("Valkey"))).body.change;
    // Exactly what a crash leaves behind: the revision is there, the head pointer and the change are not updated.
    const { _id, ...v1 } = await models.Revision.findOne({ project: pid }).lean();
    const blueprint = structuredClone(v1.blueprint);
    blueprint.components.find(x => x.id === "CMP-cache").technology = "Valkey";
    await models.Revision.create({ ...v1, version: 2, parentVersion: 1, source: "change", blueprint, changeRequest: c.id });
    const full = (await agent.get(`/api/projects/${pid}`)).body;
    assert.equal(full.project.headVersion, 2);
    assert.equal(full.revision.version, 2);
    assert.equal((await agent.get(`/api/projects/${pid}/changes/${c.id}`)).body.change.status, "accepted");
    const next = (await agent.post(`/api/projects/${pid}/changes`).send(setTech("Dragonfly"))).body.change;
    assert.equal((await agent.post(`/api/projects/${pid}/changes/${next.id}/accept`)).body.revision.version, 3);
  });

  test("two tabs editing different parts of the description keep both edits", async () => {
    const { agent, pid } = await draft();
    await Promise.all([
      agent.patch(`/api/projects/${pid}`).send({ specification: { scale: "10k users" } }),
      agent.patch(`/api/projects/${pid}`).send({ specification: { auth: "Magic links" } })
    ]);
    const { specification } = (await agent.get(`/api/projects/${pid}`)).body.project;
    assert.deepEqual([specification.scale, specification.auth, specification.description], ["10k users", "Magic links", SPEC.description]);
  });

  test("every version of a project stays readable and its diff matches its neighbour", async () => {
    const { diffBlueprints } = await import("@inframind/engine");
    const { agent, pid } = await template();
    const edits = [setTech("A"), { mode: "manual", ops: [{ op: "remove", collection: "components", id: "CMP-shippo" }] }, setTech("B")];
    for (const e of edits) {
      const c = (await agent.post(`/api/projects/${pid}/changes`).send(e)).body.change;
      assert.equal((await agent.post(`/api/projects/${pid}/changes/${c.id}/accept`)).status, 200);
    }
    assert.equal((await agent.post(`/api/projects/${pid}/revisions/1/restore`)).status, 201);
    const revs = [];
    for (let v = 1; v <= 5; v += 1) revs.push((await agent.get(`/api/projects/${pid}/revisions/${v}`)).body.revision);
    for (let i = 1; i < 5; i += 1) {
      const d = diffBlueprints(revs[i - 1].blueprint, revs[i].blueprint).summary;
      assert.deepEqual([revs[i].diff.added, revs[i].diff.modified, revs[i].diff.removed], [d.added, d.modified, d.removed], `v${i + 1}`);
      assert.equal(revs[i].parentVersion, i);
    }
    assert.equal(revs[4].contentHash, revs[0].contentHash, "restoring brings back exactly the same content");
  });
});

describe("requests sent twice", () => {
  const key = () => `test-${Math.random().toString(36).slice(2)}-key`;

  test("the same key gives the same answer and does the work once", async () => {
    const { agent, pid } = await template();
    const k = key();
    const send = () => agent.post(`/api/projects/${pid}/changes`).set("Idempotency-Key", k).send({ mode: "ai", prompt: "Add a wishlist so shoppers can save products." });
    const first = await send(), again = await send();
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.deepEqual(again.body, first.body);
    assert.equal(again.headers["idempotency-replayed"], "true");
    assert.equal(fakeAi.calls.length, 1, "the AI was asked once");
  });

  test("at the same moment, one works and the other is told to wait", async () => {
    const { agent, pid } = await draft();
    const k = key();
    const send = () => agent.post(`/api/projects/${pid}/generations`).set("Idempotency-Key", k).send({});
    const results = await Promise.all([send(), send(), send()]);
    const started = results.filter(r => r.status === 202);
    assert.ok(started.length >= 1);
    assert.equal(new Set(started.map(r => r.body.run.id)).size, 1);
    assert.ok(results.every(r => [202, 409].includes(r.status)));
    assert.equal(await models.GenerationRun.countDocuments({ project: pid }), 1);
    await waitForRun(agent, pid, started[0].body.run.id);
  });

  test("a key cannot be reused for something else, and failures can be retried with it", async () => {
    const { agent, pid } = await template();
    const k = key();
    const post = (body) => agent.post(`/api/projects/${pid}/changes`).set("Idempotency-Key", k).send(body);
    assert.equal((await post({ mode: "manual", ops: [{ op: "remove", collection: "components", id: "CMP-nope" }] })).status, 422);
    assert.equal((await post(setTech("A"))).status, 201, "the failed attempt did not use up the key");
    const other = await post(setTech("B"));
    assert.equal(other.status, 422);
    assert.match(other.body.error, /different request/);
  });

  test("without a key, two generations of one project still cannot run together", async () => {
    fakeAi.delayMs = 20;
    const { agent, pid } = await draft();
    const results = await Promise.all([1, 2, 3].map(() => agent.post(`/api/projects/${pid}/generations`).send({})));
    assert.deepEqual(results.map(r => r.status).sort(), [202, 409, 409]);
    const run = results.find(r => r.status === 202).body.run;
    assert.equal(results.find(r => r.status === 409).body.details.runId[0], run.id);
    assert.equal((await waitForRun(agent, pid, run.id)).status, "succeeded");
  });
});

describe("interrupted generations", () => {
  test("a restarted server continues after the last finished stage", async () => {
    fakeAi.delayMs = 40;
    const { agent, pid } = await draft();
    const { run } = (await agent.post(`/api/projects/${pid}/generations`).send({})).body;
    const load = async () => (await agent.get(`/api/projects/${pid}/generations/${run.id}`)).body.run;
    await until(async () => (await load()).stages[2].status === "active", "the third stage");
    await pipeline.releaseRuns();
    const paused = await until(async () => !pipeline.isActive(run.id) && load(), "the server to let go");
    assert.equal(paused.status, "running", "it is waiting, not failed");
    const watching = events(agent, pid, run.id);
    await new Promise(r => setTimeout(r, 30));
    await pipeline.recoverRuns();
    const done = await waitForRun(agent, pid, run.id);
    assert.equal(done.status, "succeeded", JSON.stringify(done.error));
    assert.equal(done.recoveries, 1);
    assert.equal(fakeAi.calls.filter(c => c.includes("Analyse this")).length, 1, "finished stages are not paid for twice");
    assert.ok(done.logs.some(l => /Continuing after Domain Identification/.test(l.message)));
    assert.equal((await watching).at(-1).data.status, "succeeded", "someone watching across the restart sees the end");
    assert.equal((await agent.get(`/api/projects/${pid}`)).body.project.headVersion, 1);
  });

  test("a server that lost its lease cannot write any more", async () => {
    fakeAi.delayMs = 40;
    const { agent, pid } = await draft();
    const { run } = (await agent.post(`/api/projects/${pid}/generations`).send({})).body;
    await until(async () => (await agent.get(`/api/projects/${pid}/generations/${run.id}`)).body.run.stages[1].status === "active", "stage two");
    await models.GenerationRun.updateOne({ _id: run.id }, { worker: "someone-else", leaseUntil: new Date(Date.now() + 60_000) });
    await until(() => !pipeline.isActive(run.id), "the old server to stop");
    const saved = await models.GenerationRun.findById(run.id).lean();
    assert.equal(saved.status, "running", "the new holder's run is untouched");
    assert.equal(await models.Revision.countDocuments({ project: pid }), 0);
    await agent.post(`/api/projects/${pid}/generations/${run.id}/cancel`);
  });

  test("a run that stopped after saving its version is not saved again", async () => {
    const { agent, pid } = await draft();
    const { run } = (await agent.post(`/api/projects/${pid}/generations`).send({})).body;
    await waitForRun(agent, pid, run.id);
    const { createRevision } = await import("../src/services/revisions.js");
    const v1 = await models.Revision.findOne({ project: pid }).lean();
    const again = await createRevision(v1.project, v1.owner, { blueprint: v1.blueprint, source: "generate", generationRun: v1.generationRun });
    assert.equal(again.version, 1);
    assert.equal(await models.Revision.countDocuments({ project: pid }), 1);
  });

  test("long-abandoned runs are closed and can be continued by hand", async () => {
    fakeAi.delayMs = 30;
    const { agent, pid } = await draft();
    const { run } = (await agent.post(`/api/projects/${pid}/generations`).send({})).body;
    await until(async () => (await agent.get(`/api/projects/${pid}/generations/${run.id}`)).body.run.stages[1].status === "active", "stage two");
    await pipeline.releaseRuns();
    await until(() => !pipeline.isActive(run.id), "the server to let go");
    await models.GenerationRun.updateOne({ _id: run.id }, { leaseUntil: new Date(Date.now() - 3600_000) });
    await pipeline.recoverRuns();
    const closed = await waitForRun(agent, pid, run.id);
    assert.equal(closed.status, "failed");
    assert.equal(closed.resumable, true);
    assert.equal((await agent.post(`/api/projects/${pid}/generations/${run.id}/resume`)).status, 202);
    assert.equal((await waitForRun(agent, pid, run.id)).status, "succeeded");
  });

  test("a failed run continues from the failed stage and keeps its token count", async () => {
    fakeAi.mode = "fail";
    const { agent, pid } = await draft();
    const { run } = (await agent.post(`/api/projects/${pid}/generations`).send({})).body;
    const failed = await waitForRun(agent, pid, run.id);
    assert.equal(failed.error.stage, "api");
    assert.equal(failed.resumable, true);
    const before = failed.usage.promptTokens;
    assert.equal(before, 400);
    fakeAi.mode = "ok";
    fakeAi.calls = [];
    // Editing the description meanwhile must not mix two specifications in one blueprint.
    await agent.patch(`/api/projects/${pid}`).send({ specification: { description: "Something else entirely, a chess club website." } });
    const results = await Promise.all([1, 2].map(() => agent.post(`/api/projects/${pid}/generations/${run.id}/resume`)));
    assert.deepEqual(results.map(r => r.status).sort(), [202, 409]);
    const done = await waitForRun(agent, pid, run.id);
    assert.equal(done.status, "succeeded", JSON.stringify(done.error));
    assert.deepEqual(fakeAi.calls.length, 2, "only the two missing answers were asked for");
    assert.ok(!fakeAi.prompts.at(-1).includes("chess"));
    assert.equal(done.usage.promptTokens, before + 200);
    assert.equal((await agent.post(`/api/projects/${pid}/generations/${run.id}/resume`)).status, 409, "nothing left to continue");
  });

  test("stopping a run frees the project straight away", async () => {
    fakeAi.delayMs = 60;
    const { agent, pid } = await draft();
    const { run } = (await agent.post(`/api/projects/${pid}/generations`).send({})).body;
    const watching = events(agent, pid, run.id);
    await until(() => fakeAi.calls.length > 0, "the first question");
    assert.equal((await agent.post(`/api/projects/${pid}/generations/${run.id}/cancel`)).body.cancelled, true);
    assert.equal((await watching).at(-1).data.status, "cancelled");
    const next = await agent.post(`/api/projects/${pid}/generations`).send({});
    assert.equal(next.status, 202);
    assert.equal((await waitForRun(agent, pid, next.body.run.id)).status, "succeeded");
    assert.equal((await agent.get(`/api/projects/${pid}/generations/${run.id}`)).body.run.status, "cancelled");
  });
});

describe("unreliable AI answers", () => {
  const generate = async (body = {}) => {
    const { agent, pid } = await draft();
    const { run } = (await agent.post(`/api/projects/${pid}/generations`).send(body)).body;
    return { agent, pid, run: await waitForRun(agent, pid, run.id) };
  };

  test("a busy provider is asked again, and the wait is logged", async () => {
    fakeAi.failures = 2;
    fakeAi.headers = { "retry-after": "0.01" };
    const { run } = await generate();
    assert.equal(run.status, "succeeded");
    assert.equal(run.logs.filter(l => /Too many requests.*Trying again/.test(l.message)).length, 2);
  });

  test("it gives up after the configured number of tries", async () => {
    fakeAi.failures = 100;
    const { run } = await generate();
    assert.equal(run.status, "failed");
    assert.equal(fakeAi.calls.length, 4, "one try and three retries");
  });

  test("an answer with the wrong shape is corrected a limited number of times and nothing is made up", async () => {
    fakeAi.mode = "wrong-shape";
    const { agent, pid, run } = await generate();
    assert.equal(run.status, "failed");
    assert.match(run.error.message, /expected structure/);
    assert.equal(fakeAi.calls.length, 3, "one answer and two corrections");
    assert.equal(run.resumable, false);
    assert.equal((await agent.get(`/api/projects/${pid}`)).body.revision, null);
  });

  test("tokens, calls and cost are counted for every stage", async () => {
    const { run } = await generate();
    const asked = run.stages.slice(0, 6);
    assert.ok(asked.every(s => s.calls === 1 && s.promptTokens === 100 && s.completionTokens === 200 && s.cost === 0.001));
    assert.ok(run.stages.slice(6).every(s => s.calls === 0));
    assert.deepEqual([run.usage.promptTokens, run.usage.completionTokens], [600, 1200]);
    assert.ok(Math.abs(run.usage.cost - 0.006) < 1e-9);
  });

  test("people can pick one of the offered models and see what it may cost", async () => {
    const { agent, run } = await generate({ model: "test/large" });
    assert.equal(run.model, "test/large");
    assert.ok(fakeAi.models.every(m => m === "test/large"));
    const { body } = await agent.get("/api/ai/estimate?characters=500");
    assert.equal(body.basis, "history");
    assert.deepEqual(body.models.map(m => [m.id, Number(m.cost.toFixed(4))]), [["test/small", 0.003], ["test/large", 0.03]]);
    const other = await draft();
    assert.equal((await other.agent.post(`/api/projects/${other.pid}/generations`).send({ model: "someone/expensive" })).status, 400);
    assert.equal((await other.agent.get("/api/ai/estimate")).body.basis, "rough");
  });
});
