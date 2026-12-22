/**
 * Test harness: a real MongoDB (MONGODB_TEST_URI, default local) and a fake
 * OpenRouter server that answers each pipeline stage from the CommerceFlow demo.
 */
import http from "node:http";
import assert from "node:assert/strict";
import request from "supertest";
import { getDemo } from "@inframind/engine/demos";

export const fakeAi = { mode: "ok", calls: [], prompts: [], models: [], failures: 0, headers: {}, delayMs: 0 };

function stageAnswer(prompt) {
  const bp = getDemo("commerceflow").blueprint;
  const strip = ({ id, ...rest }) => rest;
  if (prompt.includes("Express the change as a minimal list")) {
    return { rationale: "Adds a wishlist collection and endpoint.", ops: [
      { op: "add", collection: "collections", value: { id: "COL-wishlists", name: "wishlists", component: "CMP-db", fields: [{ name: "userId", type: "ObjectId", ref: "COL-users", index: true, required: true }] } },
      { op: "add", collection: "endpoints", value: { id: "EP-17", method: "GET", path: "/api/wishlist", component: "CMP-orders", auth: "user", collections: ["COL-wishlists"], responses: [{ status: 200, body: { items: [] } }] } }
    ] };
  }
  if (prompt.includes("Analyse this application specification")) {
    return { project: bp.project, requirements: bp.requirements.map(strip), actors: bp.actors.map(strip), assumptions: bp.assumptions.map(a => a.text), risks: bp.risks.map(strip) };
  }
  if (prompt.includes("Identify the bounded contexts")) {
    return { domains: [{ name: "Catalog", description: "", entities: ["Product", "Seller"], events: ["product.updated"] }, { name: "Ordering", description: "", entities: ["Cart", "Order", "Payment"], events: ["order.paid"] }], roadmap: bp.roadmap.map(strip) };
  }
  if (prompt.includes("Design the system's runtime components")) {
    const key = (id) => id.replace(/^CMP-/, "");
    return {
      components: bp.components.map(c => ({ key: key(c.id), name: c.name, kind: c.kind, technology: c.technology, description: c.description, responsibilities: c.responsibilities, requirements: c.requirements })),
      // One connection deliberately uses the display name and one points nowhere, to exercise assembly.
      connections: [...bp.connections.map((c, i) => ({ from: i === 0 ? "Storefront Web" : key(c.from), to: key(c.to), kind: c.kind, label: c.label })), { from: "web", to: "ghost-service", kind: "http", label: "?" }],
      decisions: bp.decisions.map(strip)
    };
  }
  if (prompt.includes("Model the MongoDB collections")) {
    const colName = new Map(bp.collections.map(c => [c.id, c.name]));
    return { collections: bp.collections.map(c => ({ name: c.name, description: c.description, store: "CMP-db", fields: c.fields.map(f => ({ ...f, ref: f.ref ? colName.get(f.ref) : null })), indexes: c.indexes })) };
  }
  if (prompt.includes("Design the REST API")) {
    return { endpoints: bp.endpoints.map(e => ({ ...strip(e), component: e.component, collections: e.collections })) };
  }
  if (prompt.includes("Model 2-5 key business workflows")) {
    return { workflows: bp.workflows.map(strip), tests: bp.tests.map(strip) };
  }
  return { error: "unknown prompt" };
}

export function startFakeOpenRouter() {
  const server = http.createServer((req, res) => {
    if (req.url.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ data: [{ id: "test/small", name: "Small", pricing: { prompt: "0.000001", completion: "0.000002" } }, { id: "test/large", name: "Large", pricing: { prompt: "0.00001", completion: "0.00002" } }] }));
    }
    let raw = "";
    req.on("data", c => (raw += c));
    req.on("end", async () => {
      const body = JSON.parse(raw || "{}");
      const prompt = body.messages?.at(-1)?.content || "";
      const first = body.messages?.[1]?.content || "";
      fakeAi.calls.push(first.slice(0, 60));
      fakeAi.prompts.push(first);
      fakeAi.models.push(body.model);
      if (fakeAi.delayMs) await new Promise(r => setTimeout(r, fakeAi.delayMs));
      if (fakeAi.failures > 0) {
        fakeAi.failures -= 1;
        res.writeHead(429, { "content-type": "application/json", ...fakeAi.headers });
        return res.end(JSON.stringify({ error: { message: "Too many requests" } }));
      }
      if (fakeAi.mode === "wrong-shape") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ choices: [{ message: { content: '{"requirements":"none"}' } }], usage: { prompt_tokens: 5, completion_tokens: 5, cost: 0.001 } }));
      }
      if (fakeAi.mode === "fail" && first.includes("Design the REST API")) {
        res.writeHead(500, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "Upstream model overloaded" } }));
      }
      if (fakeAi.mode === "garbage-once" && !prompt.includes("rejected")) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ choices: [{ message: { content: "Sure! Here is your design: {not json" } }], usage: { prompt_tokens: 5, completion_tokens: 5 } }));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(stageAnswer(first)) }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 200, cost: 0.001 } }));
    });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

export async function setup() {
  const ai = await startFakeOpenRouter();
  process.env.NODE_ENV = "test";
  process.env.MONGODB_URI = process.env.MONGODB_TEST_URI || "mongodb://127.0.0.1:27017/inframind_test";
  process.env.JWT_SECRET = "test-secret-test-secret-test-secret-1234";
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "test/small";
  process.env.OPENROUTER_MODELS = "test/large";
  process.env.OPENROUTER_RETRY_BASE_MS = "2";
  process.env.REFRESH_REUSE_GRACE_SEC = "0";
  process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${ai.address().port}`;
  const { connectDB } = await import("../src/db.js");
  const mongoose = (await import("mongoose")).default;
  await connectDB();
  await mongoose.connection.db.dropDatabase();
  await connectDB();
  await Promise.all(Object.values(mongoose.models).map(m => m.syncIndexes()));
  const { createApp } = await import("../src/app.js");
  return { app: createApp(), ai, mongoose };
}

/** Collect SSE events from a supertest request until the stream ends. */
export function parseSse(text) {
  return text.split("\n\n").filter(Boolean).map(chunk => {
    const event = /event: (.*)/.exec(chunk)?.[1];
    const data = /data: (.*)/.exec(chunk)?.[1];
    return event ? { event, data: data ? JSON.parse(data) : null } : null;
  }).filter(Boolean);
}

export async function signUp(app, email = `u${Math.random().toString(36).slice(2)}@example.com`) {
  const agent = request.agent(app);
  const r = await agent.post("/api/auth/signup").send({ email, password: "correct-horse-1", displayName: "Test" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { agent, email, user: r.body.user };
}

export async function until(check, what = "condition") {
  for (let i = 0; i < 200; i++) {
    const value = await check();
    if (value) return value;
    await new Promise(res => setTimeout(res, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
}

export const waitForRun = (agent, pid, runId) => until(async () => {
  const { body } = await agent.get(`/api/projects/${pid}/generations/${runId}`);
  return ["succeeded", "failed", "cancelled"].includes(body.run.status) && body.run;
}, "the run to finish");
