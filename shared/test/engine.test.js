import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  parseBlueprint, emptyBlueprint, compile, summarize, buildGraph, neighbourhood, applyPatch, PatchError, nextId,
  diffBlueprints, describeDiff, analyzeImpact, blastRadius, runScenario, analyzeWorkflow, createSimulation, dispatch,
  toOpenApi, toMongooseModel, toScaffold, toMermaidTopology, toMermaidER, toMermaidState, mockRequest, matchEndpoint,
  normalizePath, contentHash, blueprintStats, SUITES, RULES
} from "../src/index.js";
import { DEMOS, getDemo } from "../src/demos/index.js";

const commerce = () => structuredClone(getDemo("commerceflow").blueprint);

describe("demos", () => {
  test("all four demos parse and compile with zero errors", () => {
    assert.equal(DEMOS.length, 4);
    for (const d of DEMOS) {
      const r = compile(d.blueprint);
      assert.equal(r.counts.errors, 0, `${d.slug}: ${r.findings.filter(f => f.severity === "error").map(f => f.message).join("; ")}`);
      assert.ok(r.counts.evaluated >= 25, `${d.slug} evaluates most rules`);
      assert.ok(blueprintStats(d.blueprint).components >= 8);
    }
  });
});

describe("compiler", () => {
  test("empty blueprint is not_evaluated, never a fabricated pass", () => {
    const r = compile(emptyBlueprint());
    assert.equal(r.status, "not_evaluated");
    assert.equal(r.counts.passed, 0);
    assert.ok(r.suites.every(s => s.verification === "not_evaluated"));
  });

  test("every rule belongs to a known suite and has a unique id", () => {
    const suites = new Set(SUITES.map(s => s.id));
    const ids = new Set();
    for (const r of RULES) { assert.ok(suites.has(r.suite), r.id); assert.ok(!ids.has(r.id), r.id); ids.add(r.id); }
    assert.equal(SUITES.length, 6);
  });

  test("detects issues in all six suites", () => {
    const bp = commerce();
    bp.connections.push({ id: "CON-99", from: "CMP-web", to: "CMP-ghost", kind: "http", label: "" });   // graph
    bp.connections.push({ id: "CON-98", from: "CMP-web", to: "CMP-db", kind: "database", label: "" });  // sec-007
    bp.endpoints.push({ ...bp.endpoints[2], id: "EP-99", path: "/api/products/" });                    // api dup + malformed
    bp.endpoints.push({ ...bp.endpoints[4], id: "EP-98", path: "/api/seller/bulk", auth: "public" });  // sec-001
    bp.collections[2].fields.push({ name: "brandId", type: "ObjectId", ref: "COL-brands", required: false, unique: false, index: false, primary: false, description: "" }); // data
    bp.workflows[0].states.push({ id: "limbo", name: "Limbo", terminal: false, failure: false });           // flow: unreachable + dead end
    bp.requirements.push({ id: "REQ-50", kind: "functional", title: "Gift cards", description: "", priority: "must" }); // trace
    const r = compile(parseBlueprint(bp));
    const rules = new Set(r.findings.map(f => f.ruleId));
    for (const id of ["GRAPH-002", "SEC-007", "API-001", "API-002", "SEC-001", "DATA-001", "FLOW-002", "FLOW-003", "TRACE-001"]) assert.ok(rules.has(id), `expected ${id}`);
    assert.equal(r.status, "failed");
    for (const s of ["graph", "api", "data", "flow", "sec"]) assert.equal(r.suites.find(x => x.id === s).verification, "unverified", s);
  });

  test("is deterministic", () => {
    assert.deepEqual(compile(commerce()), compile(commerce()));
  });

  test("normalizePath treats :id and {id} the same", () => {
    assert.equal(normalizePath("/api/Orders/:id/"), normalizePath("/api/orders/{orderId}"));
  });

  test("proposed repairs apply cleanly and resolve their finding", () => {
    const bp = commerce();
    const r = compile(bp);
    assert.ok(r.repairs.length > 0);
    for (const rep of r.repairs) {
      const next = applyPatch(bp, rep.ops);
      assert.ok(!compile(next).findings.some(f => f.id === rep.findingId), `repair ${rep.id} resolves its finding`);
    }
  });

  test("summarize produces a compact record", () => {
    const s = summarize(compile(commerce()));
    assert.deepEqual(Object.keys(s).sort(), ["compilerVersion", "coverage", "errors", "evaluated", "health", "passed", "rules", "status", "warnings"]);
  });
});

describe("graph", () => {
  test("neighbourhood reports direct and transitive dependents", () => {
    const g = buildGraph(commerce());
    const n = neighbourhood(g, "CMP-db");
    assert.ok(n.directDependents.includes("CMP-catalog"));
    assert.ok(n.directDependents.includes("COL-orders"));
    assert.ok(n.transitiveDependents.includes("CMP-gw"));
  });
});

describe("patch", () => {
  test("add / update / remove with cascade", () => {
    const bp = commerce();
    const next = applyPatch(bp, [
      { op: "add", collection: "endpoints", value: { id: "EP-77", method: "GET", path: "/api/health", auth: "public", component: "CMP-gw" } },
      { op: "update", collection: "components", id: "CMP-cache", changes: { technology: "Valkey" } },
      { op: "remove", collection: "collections", id: "COL-carts" }
    ]);
    assert.ok(next.endpoints.find(e => e.id === "EP-77"));
    assert.equal(next.components.find(c => c.id === "CMP-cache").technology, "Valkey");
    assert.ok(!next.collections.find(c => c.id === "COL-carts"));
    assert.ok(next.endpoints.every(e => !e.collections.includes("COL-carts")), "references cascaded");
    assert.ok(bp.collections.find(c => c.id === "COL-carts"), "input not mutated");
  });

  test("removing a component drops its connections", () => {
    const next = applyPatch(commerce(), [{ op: "remove", collection: "components", id: "CMP-cache" }]);
    assert.ok(!next.connections.some(c => c.from === "CMP-cache" || c.to === "CMP-cache"));
  });

  test("rejects invalid ops", () => {
    assert.throws(() => applyPatch(commerce(), [{ op: "update", collection: "components", id: "nope", changes: {} }]), PatchError);
    assert.throws(() => applyPatch(commerce(), [{ op: "add", collection: "components", value: { id: "CMP-db" } }]), PatchError);
    assert.throws(() => applyPatch(commerce(), [{ op: "update", collection: "components", id: "CMP-db", changes: { kind: "spaceship" } }]), PatchError);
  });

  test("nextId allocates the next free number", () => {
    assert.equal(nextId(commerce(), "EP"), "EP-17");
  });
});

describe("diff and impact", () => {
  test("diff classifies changes", () => {
    const a = commerce();
    const b = applyPatch(a, [{ op: "remove", collection: "components", id: "CMP-shippo" }, { op: "update", collection: "endpoints", id: "EP-3", changes: { summary: "Search" } }]);
    const d = diffBlueprints(a, b);
    assert.ok(d.removed.some(x => x.id === "CMP-shippo"));
    assert.ok(d.removed.some(x => x.id === "CON-12"), "cascaded connection removal is visible");
    assert.ok(d.modified.some(x => x.id === "EP-3" && x.changes[0].field === "summary"));
    assert.match(describeDiff(d), /−1 component/);
  });

  test("replacing the database has direct, transitive and potential impact", () => {
    const r = analyzeImpact(commerce(), [{ op: "update", collection: "components", id: "CMP-db", changes: { technology: "PostgreSQL" } }]);
    assert.ok(r.impact.direct.some(x => x.id === "CMP-orders"));
    assert.ok(r.impact.transitive.length > 0);
    assert.ok(r.impact.potential.length > 0);
    assert.equal(r.diff.summary.modified, 1);
    assert.ok(r.compiler.before && r.compiler.after);
  });

  test("impact reports findings a change introduces", () => {
    const r = analyzeImpact(commerce(), [{ op: "update", collection: "endpoints", id: "EP-9", changes: { auth: "public", idempotent: false } }]);
    assert.ok(r.compiler.introduced.some(f => f.ruleId === "SEC-001"));
    assert.ok(r.compiler.introduced.some(f => f.ruleId === "SEC-003"));
    assert.equal(r.risk, "high");
  });

  test("blastRadius works without a patch", () => {
    const b = blastRadius(commerce(), ["COL-products"]);
    assert.ok(b.direct.some(x => x.id === "EP-3"));
  });
});

describe("workflow simulator", () => {
  test("happy path and guards", () => {
    const wf = commerce().workflows[0];
    assert.equal(runScenario(wf, wf.scenarios[0]).finalState, "fulfilling");
    let sim = createSimulation(wf);
    sim = dispatch(wf, sim, "checkout", { "cart|checkout|pending": false });
    assert.equal(sim.current, "stock_conflict");
    sim = dispatch(wf, sim, "teleport");
    assert.equal(sim.history.at(-1).rejected, true);
  });

  test("static analysis finds dead ends", () => {
    const a = analyzeWorkflow({ id: "w", name: "w", initial: "a", states: [{ id: "a" }, { id: "b" }], transitions: [{ from: "a", to: "b", event: "go" }] });
    assert.deepEqual(a.deadEnds, ["b"]);
    assert.equal(a.terminalReachable, false);
  });
});

describe("mock API", () => {
  const bp = getDemo("commerceflow").blueprint;
  test("static routes win and params substitute", () => {
    const m = matchEndpoint(bp, "GET", "/api/products/abc");
    assert.equal(m.ep.id, "EP-4");
    assert.equal(mockRequest(bp, { method: "GET", path: "/api/products/abc" }).body.id, "abc");
  });
  test("auth, idempotency and validation are enforced", () => {
    assert.equal(mockRequest(bp, { method: "GET", path: "/api/cart" }).status, 401);
    assert.equal(mockRequest(bp, { method: "POST", path: "/api/checkout", authenticated: true, body: { cartId: "c" } }).status, 400);
    assert.equal(mockRequest(bp, { method: "POST", path: "/api/checkout", authenticated: true, headers: { "idempotency-key": "k" }, body: { cartId: "c" } }).status, 422);
    assert.equal(mockRequest(bp, { method: "POST", path: "/api/checkout", authenticated: true, headers: { "idempotency-key": "k" }, body: { cartId: "c", shippingAddressId: "a" } }).status, 201);
    assert.equal(mockRequest(bp, { method: "DELETE", path: "/nope" }).status, 404);
  });
});

describe("exporters", () => {
  const bp = getDemo("commerceflow").blueprint;
  test("OpenAPI 3.1 covers every endpoint", () => {
    const doc = toOpenApi(bp);
    assert.equal(doc.openapi, "3.1.0");
    const ops = Object.values(doc.paths).flatMap(p => Object.keys(p));
    assert.equal(ops.length, bp.endpoints.length);
    assert.ok(doc.paths["/api/products/{id}"].get.parameters.some(p => p.in === "path" && p.name === "id"));
    assert.ok(doc.paths["/api/checkout"].post.parameters.some(p => p.name === "Idempotency-Key"));
  });
  test("Mongoose model includes refs and indexes", () => {
    const code = toMongooseModel(bp.collections.find(c => c.id === "COL-products"), bp);
    assert.match(code, /ref: "Sellers"/);
    assert.match(code, /index\(\{ sellerId: 1, sku: 1 \}, \{ unique: true \}\)/);
    assert.match(code, /enum: \["active", "archived"\]/);
  });
  test("scaffold paths are safe, unique and deterministic", () => {
    const files = toScaffold(bp);
    const paths = files.map(f => f.path);
    assert.equal(new Set(paths).size, paths.length);
    assert.ok(paths.every(p => !p.startsWith("/") && !p.split("/").includes("..")));
    assert.ok(paths.includes("server/src/models/Products.js"));
    assert.deepEqual(toScaffold(bp), files);
  });
  test("mermaid outputs", () => {
    assert.match(toMermaidTopology(bp), /^flowchart LR/);
    assert.match(toMermaidER(bp), /^erDiagram/);
    assert.match(toMermaidState(bp.workflows[0]), /\[\*\] --> cart/);
  });
});

test("contentHash is key-order independent", () => {
  assert.equal(contentHash({ a: 1, b: [1, { c: 2, d: 3 }] }), contentHash({ b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.notEqual(contentHash({ a: 1 }), contentHash({ a: 2 }));
});
