import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { applyPatch, compile, parseBlueprint, analyzeImpact, standings, findSecrets, redactSecrets, toScaffold } from "../src/index.js";
import { getDemo } from "../src/demos/index.js";

const commerce = () => structuredClone(getDemo("commerceflow").blueprint);
const update = (collection, id, changes) => ({ op: "update", collection, id, changes });
const rulesOf = (bp) => new Set(compile(parseBlueprint(bp)).findings.map(f => f.ruleId));
const col = (bp, name) => bp.collections.find(c => c.name === name);

describe("contracts against the data model", () => {
  test("a type that contradicts the stored field is reported", () => {
    const bp = commerce();
    bp.endpoints.find(e => e.id === "EP-5").requestBody = { title: "Mug", priceCents: "string" };
    const f = compile(bp).findings.find(x => x.ruleId === "API-006");
    assert.match(f.message, /priceCents.*string.*request.*products\.priceCents.*Number/);
  });

  test("type names, expanded references and matching values are accepted", () => {
    const bp = parseBlueprint({
      project: { name: "T" },
      collections: [{ id: "COL-a", name: "posts", fields: [{ name: "authorId", type: "ObjectId", ref: "COL-b" }, { name: "views", type: "Number" }, { name: "tags", type: "Array<String>" }] }, { id: "COL-b", name: "users", fields: [] }],
      endpoints: [{ id: "EP-1", method: "GET", path: "/posts", collections: ["COL-a"], responses: [{ status: 200, body: '{"items":[{"authorId":{"name":"Ada"},"views":"number","tags":["x"]}]}' }] }]
    });
    assert.ok(!rulesOf(bp).has("API-006"));
  });

  test("fields nobody stores are pointed out, but commands are left alone", () => {
    const bp = commerce();
    bp.endpoints.find(e => e.id === "EP-5").requestBody = { title: "Mug", glazeColour: "blue" };
    const messages = compile(bp).findings.filter(f => f.ruleId === "API-007").map(f => f.message);
    assert.ok(messages.some(m => m.includes("glazeColour")));
    assert.ok(!messages.some(m => m.includes("webhooks")));
  });

  test("a service that cannot reach its data gets a repair that connects it", () => {
    const bp = commerce();
    bp.connections = bp.connections.filter(c => c.from !== "CMP-catalog");
    const r = compile(bp);
    const f = r.findings.find(x => x.ruleId === "GRAPH-006");
    assert.equal(f.artifactId, "CMP-catalog");
    assert.ok(!compile(applyPatch(bp, f.repair.ops)).findings.some(x => x.id === f.id));
  });
});

describe("coverage", () => {
  test("drops when links are missing and never counts what is not there", () => {
    const bp = commerce();
    const before = compile(bp).coverage;
    bp.tests = [];
    const after = compile(bp).coverage;
    assert.ok(after.percent < before.percent);
    assert.equal(after.areas.find(a => a.id === "tested").covered, 0);
    assert.deepEqual(compile(parseBlueprint({ project: { name: "Empty" } })).coverage, { percent: 0, areas: [] });
  });

  test("advice is kept apart from items the rules can check", () => {
    const bp = commerce();
    const s = standings(bp, compile(bp));
    assert.equal(s.advice, bp.decisions.length + bp.assumptions.length + bp.risks.length + bp.roadmap.length);
    assert.ok(s.checked > 0 && s.review > 0);
  });
});

describe("breaking changes", () => {
  const withFields = (bp, name, change) => [update("collections", col(bp, name).id, { fields: change(col(bp, name).fields) })];

  test("removing a field finds the requests, screens and tests that use it", () => {
    const bp = commerce();
    const r = analyzeImpact(bp, withFields(bp, "products", fs => fs.filter(f => f.name !== "title")));
    assert.equal(r.risk, "high");
    assert.deepEqual(r.fields.map(f => [f.field, f.kind]), [["title", "removed"]]);
    assert.deepEqual(r.affected.endpoints, ["EP-3", "EP-4", "EP-5"]);
    assert.ok(r.affected.screens.includes("CMP-web"));
    assert.ok(r.affected.tests.length > 0);
    assert.ok(r.breaking.some(b => b.artifactId === "EP-3" && b.level === "breaking"));
  });

  test("a new optional field breaks nothing; a new required one needs care", () => {
    const bp = commerce();
    const add = (required) => analyzeImpact(bp, withFields(bp, "products", fs => [...fs, { name: "colour", type: "String", required }]));
    assert.deepEqual(add(false).breaking, []);
    assert.deepEqual(add(true).breaking.map(b => b.level), ["careful"]);
  });

  test("contract changes that callers notice are breaking", () => {
    const bp = commerce();
    const breaks = (id, changes) => analyzeImpact(bp, [update("endpoints", id, changes)]).breaking.filter(b => b.level === "breaking").map(b => b.message).join(" ");
    assert.match(breaks("EP-3", { path: "/api/catalogue" }), /moves to/);
    assert.match(breaks("EP-3", { auth: "admin" }), /admin access/);
    assert.match(breaks("EP-5", { requestBody: { title: "Mug", priceCents: 1, warranty: true } }), /warranty/);
    assert.match(breaks("EP-4", { responses: [{ status: 200, body: {} }] }), /no longer returns/);
    assert.equal(breaks("EP-4", { path: "/api/products/:productId" }), "", "renaming a parameter keeps the address");
    assert.equal(breaks("EP-3", { summary: "Search the catalogue" }), "");
  });

  test("removing steps from a flow or a whole part is breaking", () => {
    const bp = commerce();
    const wf = bp.workflows[0];
    const r = analyzeImpact(bp, [update("workflows", wf.id, { transitions: wf.transitions.filter(t => t.event !== wf.transitions[0].event) })]);
    assert.ok(r.breaking.some(b => b.collection === "workflows"));
    assert.ok(analyzeImpact(bp, [{ op: "remove", collection: "components", id: "CMP-db" }]).breaking.some(b => b.artifactId === "CMP-db"));
  });
});

describe("secrets", () => {
  const secrets = ["sk-or-v1-0123456789abcdef0123456789abcdef", "AKIAIOSFODNN7EXAMPLE", "mongodb+srv://ada:hunter22@cluster0.mongodb.net/shop", "ghp_0123456789abcdefghijABCDEFGHIJ012345"];

  test("are found, masked and kept out of generated files", () => {
    for (const s of secrets) {
      assert.equal(findSecrets(`key: ${s}`).length, 1, s);
      assert.ok(!redactSecrets({ a: [`key: ${s}`] }).a[0].includes(s), s);
    }
    const bp = commerce();
    bp.project.summary = `Uses ${secrets[0]}`;
    bp.components[0].description = secrets[2];
    const r = compile(bp);
    assert.equal(r.findings.filter(f => f.ruleId === "SEC-008").length, 2);
    assert.ok(!JSON.stringify(r.findings).includes("hunter22"), "the finding does not repeat the secret");
    const files = toScaffold(bp).map(f => f.content).join("\n");
    for (const s of secrets) assert.ok(!files.includes(s));
  });

  test("ordinary text and placeholders are left alone", () => {
    for (const s of ["mongodb://127.0.0.1:27017/shop", "https://example.com:8080/a@b", "mongodb+srv://<user>:<password>@host/db", "sk-short", "task-list-for-the-whole-warehouse-team"]) {
      assert.equal(redactSecrets(s), s);
    }
  });
});
