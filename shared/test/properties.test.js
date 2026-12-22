/**
 * Property tests: throw many random edits at the engine and check what must
 * always hold. The generator is seeded, so a failure repeats exactly.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { applyPatch, analyzeImpact, buildGraph, compile, contentHash, diffBlueprints, mockRequest, parseBlueprint, parseBody, toOpenApi, toOpenApiPath, ARTIFACT_COLLECTIONS } from "../src/index.js";
import { DEMOS } from "../src/demos/index.js";

function seeded(seed) {
  let a = seed;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (list) => list[Math.floor(next() * list.length)];
  return { next, pick };
}

function randomOp(bp, r, n) {
  const { key, prefix } = r.pick(ARTIFACT_COLLECTIONS.filter(c => bp[c.key].length));
  const target = r.pick(bp[key]);
  const roll = r.next();
  if (roll < 0.4) return { op: "remove", collection: key, id: target.id };
  if (roll < 0.6) return { op: "add", collection: key, value: { ...structuredClone(target), id: `${prefix}-new-${n}` } };
  if (key === "collections") return { op: "update", collection: key, id: target.id, changes: { fields: target.fields.filter(() => r.next() > 0.3) } };
  if (key === "endpoints") return { op: "update", collection: key, id: target.id, changes: { auth: r.pick(["public", "user", "admin"]), idempotent: r.next() > 0.5 } };
  return { op: "update", collection: key, id: target.id, changes: { description: `Edited ${n}` } };
}

/** A blueprint and a patch of one to five edits that is valid for it. */
function randomChange(seed) {
  const r = seeded(seed);
  const base = structuredClone(DEMOS[seed % DEMOS.length].blueprint);
  const ops = [];
  let bp = base;
  for (let n = 0, count = 1 + Math.floor(r.next() * 5); n < count; n += 1) {
    const op = randomOp(bp, r, n);
    ops.push(op);
    bp = applyPatch(bp, [op]);
  }
  return { base, ops, result: bp };
}
const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const each = (fn) => { for (const seed of SEEDS) { try { fn(randomChange(seed)); } catch (err) { err.message = `seed ${seed}: ${err.message}`; throw err; } } };

describe("properties that hold for any change", () => {
  test("patches give a valid blueprint, leave the original alone and compose", () => {
    each(({ base, ops, result }) => {
      const before = JSON.stringify(base);
      const once = applyPatch(base, ops);
      assert.equal(JSON.stringify(base), before);
      assert.deepEqual(once, result);
      assert.deepEqual(parseBlueprint(once), once);
    });
  });

  test("removing things never leaves a broken link behind", () => {
    each(({ result }) => assert.deepEqual(buildGraph(result).edges.filter(e => e.dangling).map(e => e.id), []));
  });

  test("a diff is empty exactly when nothing changed, and reverses cleanly", () => {
    each(({ base, result }) => {
      assert.equal(diffBlueprints(result, result).summary.total, 0);
      const there = diffBlueprints(base, result).summary, back = diffBlueprints(result, base).summary;
      assert.deepEqual([there.added, there.modified, there.removed], [back.removed, back.modified, back.added]);
      assert.equal(there.total === 0, contentHash(base) === contentHash(result));
    });
  });

  test("checks give the same answer twice, never crash and offer fixes that apply", () => {
    each(({ result }) => {
      const report = compile(result);
      assert.deepEqual(report, compile(structuredClone(result)));
      assert.deepEqual(report.rules.filter(r => r.error), []);
      assert.equal(new Set(report.findings.map(f => f.id)).size, report.findings.length, "finding IDs are unique");
      for (const fix of report.repairs) assert.ok(!compile(applyPatch(result, fix.ops)).findings.some(f => f.id === fix.findingId), fix.id);
    });
  });

  test("impact only names items that exist in the blueprint", () => {
    each(({ base, ops }) => {
      const r = analyzeImpact(base, ops);
      const known = new Set([...buildGraph(base).index.keys(), ...buildGraph(r.proposed).index.keys()]);
      for (const id of [...Object.values(r.affected).flat(), ...r.breaking.map(b => b.artifactId)]) assert.ok(known.has(id), id);
    });
  });
});

describe("the mock API and the OpenAPI file honour every contract", () => {
  for (const d of DEMOS) {
    test(d.slug, () => {
      const bp = d.blueprint, api = toOpenApi(bp);
      for (const ep of bp.endpoints) {
        const op = api.paths[toOpenApiPath(ep.path)]?.[ep.method.toLowerCase()];
        assert.ok(op, `${ep.id} is in openapi.json`);
        const request = { method: ep.method, path: ep.path.replace(/:\w+/g, "x1"), authenticated: true, role: "admin", headers: { "idempotency-key": "k" }, body: parseBody(ep.requestBody) ?? undefined };
        const ok = mockRequest(bp, request);
        assert.equal(ok.endpointId, ep.id);
        assert.ok(ok.status >= 200 && ok.status < 300 && op.responses[ok.status], `${ep.id} answers ${ok.status}`);
        if (ep.auth !== "public") assert.equal(mockRequest(bp, { ...request, authenticated: false }).status, 401);
        if (request.body && Object.keys(request.body).length) assert.equal(mockRequest(bp, { ...request, body: {} }).status, 422);
      }
    });
  }
});
