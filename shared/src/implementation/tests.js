/** Sample data and tests. Each test knows which design element and which files it covers. */
import { fieldJsonType, parseBody } from "../contracts.js";
import { allowedValues, failuresOf, paramsOf, successOf } from "../design/reading.js";
import { camel, norm, pascal, singularOf } from "../naming.js";
import { MONEY, durationField, elementKeys, isDate, isList, isMap, nestedLists, windowField } from "./facts.js";
import { flowFile, isWebhook, movesName, schemaNeeds } from "./service.js";
import { Source, indent, literal, objectLines, quote, spaced } from "./text.js";

const is = (a, b) => norm(a) === norm(b);
const SUPPORT = "server/test/support.js", SAMPLE = "server/src/sampleData.js", TIME = "server/src/platform/time.js";
const HOUR = "hoursFromNow";

export function buildTests(facts, server, client, { add }) {
  const tests = [];
  const { bp } = facts;
  let n = 0;
  const covers = new Map();
  /** Remember a test together with everything it runs through. */
  const track = (file, name, kind, refs, files) => { n += 1; const id = `T-${n}`; tests.push({ id, name, kind, file, covers: [...new Set(refs.filter(Boolean))], files: [...new Set(files.filter(Boolean))] }); refs.forEach(r => covers.set(r, [...(covers.get(r) || []), id])); return id; };

  add(SAMPLE, sampleData(facts), { kind: "seed", about: "One believable record of every kind. The seed script and the tests both use it.", refs: [...facts.cols.keys()], functions: [{ name: "sampleRecords" }, { name: "save" }] });
  add("server/src/seed.js", [`import "dotenv/config";`, `import mongoose from "mongoose";`, `import { config } from "./config.js";`, `import { PASSWORD, sampleRecords, save } from "./sampleData.js";`, "",
    `if (config.production) throw new Error("The seed script empties the database, so it does not run in production.");`, `await mongoose.connect(config.mongodbUri);`, `const records = await sampleRecords();`,
    `await Promise.all(Object.values(mongoose.models).map(model => model.deleteMany({})));`, `await save(records);`,
    ...(facts.accounts ? [`console.log(\`Saved sample data. Sign in as \${records.user.data.email} or \${records.admin.data.email}${facts.accounts.fields.some(f => /password/i.test(f.name)) ? " with the password ${PASSWORD}" : ""}.\`);`] : [`void PASSWORD;`, `console.log("Saved sample data.");`]), `await mongoose.disconnect();`, ""].join("\n"),
  { kind: "seed", about: "Fills a development database with the sample data.", refs: [], functions: [] });

  // ── Requests ──────────────────────────────────────────────────────────────
  const groups = new Map();
  for (const r of server.requests.values()) { const name = camel(r.module.name.replace(/Service$/, "")); groups.set(name, [...(groups.get(name) || []), r]); }
  for (const [name, list] of groups) {
    const src = new Source(`server/test/${name}.api.test.js`);
    src.use("node:assert/strict", "assert", "default");
    for (const x of ["test", "before", "after"]) src.use("node:test", x);
    for (const x of ["start", "stop"]) src.use(SUPPORT, x);
    src.add(`before(start);`, `after(stop);`, "");
    for (const r of list) requestTests(r, src);
    add(src.path, src.text(), { kind: "test", about: `Requests about ${spaced(name)}, sent to the running server.`, refs: list.map(r => r.ep.id), functions: [] });
  }

  function requestTests(r, src) {
    const { ep, meta } = r;
    const chain = [r.module.file, r.controller?.module.file, r.schemaFile, ...r.module.dependsOn.map(id => facts.files.get(id)), ...(ep.auth !== "public" ? ["server/src/middleware/auth.js"] : []), ...(ep.idempotent ? ["server/src/middleware/idempotency.js"] : []), ...[...facts.cols.values()].filter(c => (ep.collections || []).includes(c.id)).map(c => c.file), ...meta.calls.map(c => facts.files.get(c.module))];
    const flows = (bp.workflows || []).filter(w => w.transitions.some(t => t.endpoint === ep.id)).map(w => w.id);
    const refs = [ep.id, ...(ep.requirements || []), ...(ep.collections || []), ...flows];
    const as = ep.auth === "admin" ? "admin" : ["user"].includes(ep.auth) ? "user" : null;
    const status = successOf(ep)?.status || 200;
    const example = parseBody(successOf(ep)?.body);
    const names = example && typeof example === "object" && !Array.isArray(example) ? Object.keys(example) : [];
    const setup = situation(r);
    const u = (name, kind) => track(src.path, name, kind, refs, chain);
    const T = (name, kind, lines) => { u(`${ep.id} ${name}`, kind); src.add(`test(${quote(`${ep.id} ${name}`)}, async () => {`, ...indent(lines), `});`, ""); };
    const S = (x) => src.use(SUPPORT, x);
    const givenCall = (extra = {}, without = setup.without) => {
      const changes = merge(setup.changes, extra);
      const args = [Object.keys(changes).length || without.length ? sourceOf(changes, src) : null, without.length ? literal(without) : null].filter(Boolean);
      return `const data = await ${S("given")}(${args.join(", ")});`;
    };
    const send = (o = {}) => {
      const opts = [...(o.as === null ? [] : [as && ["as", `data.${o.as || as}`]]), o.noBody ? null : r.keys.length || meta.webhook ? ["body", o.body || "body"] : null, ep.idempotent && !isWebhook(ep) ? ["key", o.key || `${S("newKey")}()`] : null, ep.auth === "service" && !meta.secret ? ["headers", `{ authorization: "Bearer test-service-key" }`] : null].filter(Boolean);
      return `${S("call")}(${quote(ep.method)}, ${o.path || pathOf(r)}${opts.length ? `, ${objectLines(opts)[0].length < 400 && objectLines(opts).length === 1 ? objectLines(opts)[0] : `{ ${opts.map(([k, v]) => (k === v ? k : `${k}: ${v}`)).join(", ")} }`}` : ""})`;
    };
    const bodyLine = (extra = {}) => (r.keys.length || meta.webhook ? objectLines(Object.entries({ ...bodyOf(r, src), ...extra }), "const body = ", ";") : []);

    // It does what the contract says.
    const checks = [`assert.equal(answer.status, ${status}, JSON.stringify(answer.body));`, ...(names.length ? [`assert.deepEqual(${S("missing")}(answer.body, ${literal(names)}), []);`] : [])];
    if (meta.auth === "login" || meta.auth === "signup") checks.push(`assert.match(answer.headers.get("set-cookie") || "", /access_token=.*HttpOnly/);`);
    const after = stored(r, src);
    T(ep.summary ? `answers: ${ep.summary}` : `answers ${ep.method} ${ep.path}`, "integration", [givenCall(), ...bodyLine(), `const answer = await ${send()};`, ...checks, ...after]);
    for (const alt of meta.alternatives) {
      const c = facts.col(alt.when.c);
      T(`answers ${alt.status} when ${spaced(alt.when.field)} is not zero`, "integration", [givenCall({ [c.v]: { [alt.when.field]: "1500" } }), ...bodyLine(), `const answer = await ${send()};`, `assert.equal(answer.status, ${alt.status}, JSON.stringify(answer.body));`]);
    }
    // It refuses what it has to refuse.
    if (as) T("refuses people who are not signed in", "contract", [givenCall(), ...bodyLine(), `const answer = await ${send({ as: null })};`, `assert.equal(answer.status, 401);`]);
    if (ep.auth === "admin") T("refuses people who are not administrators", "contract", [givenCall(), ...bodyLine(), `const answer = await ${send({ as: "user" })};`, `assert.equal(answer.status, 403);`]);
    const guarded = r.lines.some(l => /\bassertOwner\(|\bassertMember\(|\bmine\(/.test(l));
    if (as === "user" && guarded) T("refuses someone else", "contract", [givenCall(), ...bodyLine(), `const answer = await ${send({ as: "other" })};`, `assert.ok([403, 404${r.lines.some(l => /Not found|400,/.test(l)) ? ", 400" : ""}].includes(answer.status), \`answered \${answer.status}\`);`]);
    if (r.bodySchema && needsInput(facts, r)) T("refuses an empty request", "contract", [givenCall(), `const answer = await ${send({ body: "{}" })};`, `assert.equal(answer.status, ${schemaNeeds(ep)});`, `assert.ok(answer.body.fields);`]);
    const lastParam = r.params.filter(p => p.c).at(-1);
    if (lastParam && !meta.webhook) T(`answers 404 when the ${spaced(lastParam.c.record)} does not exist`, "contract", [givenCall(), ...bodyLine(), `const answer = await ${send({ path: (S("newId"), pathOf(r, lastParam)) })};`, `assert.equal(answer.status, 404);`]);
    if (meta.from?.wrong) { const c = facts.col(meta.from.c); T(`refuses ${article(c.record)} ${spaced(c.record)} that is ${spaced(meta.from.wrong)}`, "failure", [givenCall({ [c.v]: { [meta.from.field]: quote(meta.from.wrong) } }), ...bodyLine(), `const answer = await ${send()};`, `assert.equal(answer.status, 409);`]); }
    if (meta.expiry) { const c = facts.col(meta.expiry.c); src.use(TIME, "minutesAgo"); T(`answers 410 once the ${spaced(c.record)} has expired`, "failure", [givenCall({ [c.v]: { [meta.expiry.field]: "minutesAgo(1)" } }), ...bodyLine(), `const answer = await ${send()};`, `assert.equal(answer.status, 410);`]); }
    if (meta.window) { const c = facts.col(meta.window.c); src.use(TIME, "minutesFromNow"); T(`answers ${meta.window.status} when it is too late`, "failure", [givenCall({ [c.v]: { [meta.window.field]: "minutesFromNow(30)" } }), ...bodyLine(), `const answer = await ${send()};`, `assert.equal(answer.status, ${meta.window.status});`]); }
    if (meta.stock) { const { c, field } = meta.stock; T(`answers 409 when there is not enough ${spaced(field)}`, "failure", [givenCall({ [c.v]: { [field]: "0" } }), ...bodyLine(), `const answer = await ${send()};`, `assert.equal(answer.status, 409);`]); }
    if (meta.clash && ep.method === "POST" && !meta.auth) T("lets one of ten requests at the same moment win", "concurrency", [givenCall(), ...bodyLine(), `const answers = await Promise.all(Array.from({ length: 10 }, () => ${send()}));`, `const count = (code) => answers.filter(answer => answer.status === code).length;`, `assert.equal(count(${status}), 1, answers.map(a => a.status).join());`, `assert.equal(count(409), 9);`]);
    if (ep.idempotent && !isWebhook(ep) && names.length) T("gives a repeated request the first answer", "integration", [givenCall(), ...bodyLine(), `const key = ${S("newKey")}();`, `const first = await ${send({ key: "key" })};`, `const second = await ${send({ key: "key" })};`, `assert.equal(second.status, first.status);`, `assert.deepEqual(second.body, first.body);`]);
  }

  /** The records a request needs around it. */
  function situation(r) {
    const changes = {}, without = [];
    if (r.meta.from) changes[facts.col(r.meta.from.c).v] = { [r.meta.from.field]: quote(r.meta.from.value) };
    const live = r.ep.auth === "public" && r.ep.method === "GET";
    if (live) for (const c of facts.cols.values()) { const s = c.status?.values.find(x => /^(published|active|live|public)$/i.test(x)); if (s && (r.ep.collections || []).includes(c.id)) changes[c.v] = { [c.status.name]: quote(s) }; }
    for (const id of r.meta.inserted) { const c = facts.col(id); if (c !== facts.accounts) without.push(c.v); }
    for (const alt of r.meta.alternatives) { const c = facts.col(alt.when.c); changes[c.v] = { ...(changes[c.v] || {}), [alt.when.field]: String(alt.when.value) }; }
    return { changes, without };
  }
  /** What has to be in the database afterwards. */
  function stored(r, src) {
    const { meta, main } = r;
    const move = main?.moves.filter(m => m.endpoint === r.ep.id && m.to && m.from) || [];
    if (move.length && meta.from && !meta.choices && new Set(move.map(m => m.to)).size === 1 && !meta.webhook) {
      return [`const saved = await ${src.use(main.file, main.model, "default")}.findById(data.${main.v}._id);`, `assert.equal(saved.${main.status.name}, ${quote(move[0].to)});`];
    }
    if (meta.webhook?.body) {
      const paid = [...facts.cols.values()].flatMap(c => c.moves.map(m => ({ ...m, c }))).find(m => m.endpoint === r.ep.id && m.to);
      if (paid) { const next = paid.c.moves.filter(m => m.from === paid.to && !m.endpoint).map(m => m.to); return [`const saved = await ${src.use(paid.c.file, paid.c.model, "default")}.findById(data.${paid.c.v}._id);`, `assert.ok(${literal([paid.to, ...next])}.includes(saved.${paid.c.status.name}), saved.${paid.c.status.name});`]; }
    }
    if (meta.inserted.size && main && main !== facts.accounts && !meta.auth && !meta.ingest) return [`assert.equal(await ${src.use(main.file, main.model, "default")}.countDocuments(), 1);`];
    return [];
  }

  // ── Flows ─────────────────────────────────────────────────────────────────
  if ((bp.workflows || []).length) {
    const src = new Source("server/test/workflows.test.js");
    src.use("node:assert/strict", "assert", "default"); src.use("node:test", "test"); src.use("server/src/platform/states.js", "runEvents");
    for (const flow of bp.workflows) {
      const name = `${camel(flow.name)}Flow`;
      src.use(flowFile(flow), name);
      for (const s of flow.scenarios || []) {
        // Two steps can share an event and a state. The expected end tells which one is meant.
        const { chosen, end } = walk(flow, s);
        track(src.path, `${flow.name}: ${s.name}`, "workflow", [flow.id, ...(flow.requirements || [])], [flowFile(flow)]);
        src.add(`test(${quote(`${flow.name}: ${s.name}`)}, () => {`, `  assert.equal(runEvents(${name}, ${literal(s.events)}${Object.keys(chosen).length ? `, ${literal(chosen)}` : ""}), ${quote(end)});`, `});`, "");
      }
      track(src.path, `${flow.name}: every state can be reached and left`, "workflow", [flow.id], [flowFile(flow)]);
      const stuck = flow.states.filter(s => !s.terminal && !s.failure && !flow.transitions.some(t => t.from === s.id)).map(s => s.id);
      const lost = flow.states.filter(s => s.id !== flow.initial && !flow.transitions.some(t => t.to === s.id)).map(s => s.id);
      src.add(`test(${quote(`${flow.name}: every state can be reached and left`)}, () => {`, `  const { initial, states, steps } = ${name};`, `  const ids = Object.keys(states);`, `  assert.deepEqual(ids.filter(id => id !== initial && !steps.some(step => step.to === id)), ${literal(lost)});`, `  assert.deepEqual(ids.filter(id => !states[id].ends && !states[id].failure && !steps.some(step => step.from === id)), ${literal(stuck)});`, `});`, "");
    }
    add(src.path, src.text(), { kind: "test", about: "Runs the scenarios of every flow.", refs: bp.workflows.map(w => w.id), functions: [] });
  }

  // ── Background work ───────────────────────────────────────────────────────
  if (server.work.handlers.length || server.work.timers.length) {
    const src = new Source("server/test/jobs.test.js");
    src.use("node:assert/strict", "assert", "default");
    for (const x of ["test", "before", "after"]) src.use("node:test", x);
    for (const x of ["start", "stop", "given"]) src.use(SUPPORT, x);
    src.add(`before(start);`, `after(stop);`, "");
    if (server.work.handlers.length) { src.use("server/src/platform/queue.js", "publish"); src.use("server/src/platform/queue.js", "workOnce"); src.imports.set("../src/worker.js", { named: new Set(["upkeep"]), star: null, fallback: null }); }
    const seen = new Set();
    for (const h of server.work.handlers) {
      if (seen.has(h.topic)) continue;
      seen.add(h.topic);
      const flow = h.mod.methods.find(m => m.workflow)?.workflow;
      const ingest = [...server.requests.values()].find(r => r.meta.ingest);
      const message = [...facts.cols.values()].filter(c => c !== facts.accounts).map(c => `${c.v}Id: String(data.${c.v}._id)`).slice(0, 12);
      const live = [...facts.cols.values()].filter(c => c.moves.some(m => m.to)).map(c => { const m = c.moves.find(x => /confirm|paid|active/i.test(x.to || "")); return m ? [c.v, { [c.status.name]: quote(m.to) }] : null; }).filter(Boolean);
      track(src.path, `“${h.topic}” is worked on`, "integration", [h.q.method.connection, h.mod.component, flow], [h.mod.file, "server/src/worker.js", "server/src/platform/queue.js", ...h.mod.dependsOn.map(id => facts.files.get(id))]);
      src.add(`test(${quote(`“${h.topic}” is worked on`)}, async () => {`, `  ${ingest ? "" : "const data = "}await given(${live.length ? sourceOf(Object.fromEntries(live), src) : ""});`,
        ingest ? `  await publish(${quote(h.topic)}, { ${camel(ingest.meta.ingest.c.col.name)}: [${sampleObject(facts, ingest.meta.ingest.c)}] });` : `  await publish(${quote(h.topic)}, { ${message.join(", ")} });`,
        `  const job = await workOnce();`, `  assert.equal(job.status, "done", job.error);`, `});`, "");
    }
    if (server.work.handlers.length) {
      track(src.path, "a job that fails is tried again later", "failure", [...new Set(server.work.handlers.map(h => h.mod.component))], ["server/src/platform/queue.js"]);
      src.use("server/src/platform/queue.js", "handle");
      src.add(`test("a job that fails is tried again later", async () => {`, `  await given();`, `  handle("always-fails", async () => { throw new Error("no"); }, { attempts: 2, backoffMinutes: 5 });`, `  await publish("always-fails", {});`, `  const first = await workOnce();`, `  assert.equal(first.status, "waiting");`, `  assert.ok(first.runAt > new Date());`, `  const second = await workOnce(first.runAt);`, `  assert.equal(second.status, "failed");`, `});`, "");
    }
    for (const t of server.work.timers) {
      const info = timerOf(facts, t);
      if (!info) continue;
      const { c, m, byDate } = info;
      const M = src.use(c.file, c.model, "default");
      src.use("server/src/jobs/expiry.job.js", t); src.use(TIME, "minutesAgo");
      track(src.path, `${spaced(c.record)}: “${m.event}” happens by itself`, "workflow", [m.flow.id, c.id], ["server/src/jobs/expiry.job.js", c.file]);
      src.add(`test(${quote(`${spaced(c.record)}: “${m.event}” happens by itself`)}, async () => {`, `  const data = await given({ ${c.v}: { ${c.status.name}: ${quote(m.from)}${byDate ? `, ${c.expires.name}: minutesAgo(1)` : ""} } });`,
        ...(byDate ? [] : [`  await ${M}.collection.updateOne({ _id: data.${c.v}._id }, { $set: { updatedAt: minutesAgo(10000) } });`]), `  await ${t}();`, `  const saved = await ${M}.findById(data.${c.v}._id);`,
        m.to ? `  assert.equal(saved.${c.status.name}, ${quote(m.to)});` : `  assert.equal(saved, null);`, `});`, "");
    }
    add(src.path, src.text(), { kind: "test", about: "Runs the background work once, with a real queue.", refs: [...new Set(server.work.handlers.map(h => h.mod.component))], functions: [] });
  }

  // ── Tests the blueprint asks for ──────────────────────────────────────────
  if ((bp.tests || []).length) {
    const src = new Source("server/test/planned.test.js");
    src.use("node:test", "test");
    src.add(`/**`, ` * Tests the blueprint asks for by name. They need a scenario only you can`, ` * describe, so they are listed as still to do. Related checks that already run`, ` * are named next to each one.`, ` */`);
    for (const t of bp.tests) {
      const near = [...new Set((t.covers || []).filter(x => /^(EP|WF)-/.test(x)).flatMap(x => covers.get(x) || []))];
      tests.push({ id: t.id, name: t.name, kind: t.kind || "integration", file: src.path, covers: t.covers || [], files: [], planned: true, near });
      src.add(`test(${quote(`${t.id} ${t.name}`)}, { todo: ${quote((t.steps || []).join("; ") || "Write the steps")} });`);
    }
    add(src.path, src.text(), { kind: "test", about: "Tests the blueprint names that still have to be written.", refs: bp.tests.map(t => t.id), functions: [] });
  }
  if (client?.pages?.length) {
    const path = "client/test/api.test.js";
    track(path, "every API function uses an address the contract has", "contract", bp.endpoints.map(e => e.id), client.apiFiles);
    add(path, clientTest(facts, client), { kind: "test", about: "Calls every API function of the client and compares the address with the contract.", refs: [], functions: [] });
  }
  return tests;

  function pathOf(r, broken = null) {
    let path = r.ep.path.replace(/\{([^}]+)\}/g, ":$1");
    let live = false;
    for (const name of paramsOf(r.ep)) {
      const p = r.params.find(x => x.name === name);
      const value = p && p === broken ? (p.key === "_id" ? "${newId()}" : "nobody-has-this") : p?.c ? `\${data.${p.c.v}.${p.key}}` : sampleParam(facts, name);
      if (value.includes("${")) live = true;
      path = path.replace(`:${name}`, value);
    }
    const q = [];
    for (const x of r.ep.query || []) if (x.required) {
      const c = [...facts.cols.values()].find(k => is(x.name, `${k.record}Id`));
      const v = c ? `\${data.${c.v}._id}` : /^(from|since|start)$/i.test(x.name) ? "2020-01-01" : /^(to|until|end)$/i.test(x.name) ? "2100-01-01" : /date|day/i.test(x.name) ? "${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}" : "1";
      if (v.includes("${")) live = true;
      q.push(`${x.name}=${v}`);
    }
    if (q.length) path += `?${q.join("&")}`;
    return live ? `\`${path}\`` : quote(path);
  }
  function bodyOf(r, src) {
    if (r.meta.webhook?.body) { const { type, data } = r.meta.webhook.body; const id = data.object.id; return { id: quote("evt_1"), type: quote(type), data: `{ object: { id: data.${facts.col(id.of).v}.${id.field} } }` }; }
    const body = parseBody(r.ep.requestBody) || {};
    const out = {};
    for (const [k, v] of Object.entries(body)) out[k] = inputValue(k, v, r, src);
    if (r.meta.auth === "login" || r.meta.link) for (const k of Object.keys(out)) if (/email/i.test(k)) out[k] = "data.user.email";
    if (r.meta.auth) for (const k of Object.keys(out)) if (/password/i.test(k)) { out[k] = src.use(SAMPLE, "PASSWORD"); }
    if (r.meta.secret) out[r.meta.secret.key] = quote("test-write-key");
    if (r.meta.choices) for (const [k, list] of Object.entries(r.meta.choices)) if (!list.includes(body[k])) out[k] = quote(list[0]);
    return out;
  }
  function inputValue(k, v, r, src) {
    const c = [...facts.cols.values()].find(x => is(k, `${x.record}Id`));
    if (c) return `data.${c.v}._id`;
    const f = r.main?.fields.find(x => is(x.name, k));
    if (f?.ref) return `data.${facts.col(f.ref)?.v || "user"}._id`;
    if (f && r.main.start === f) return `${src.use(SAMPLE, HOUR)}(240)`;
    if (f && r.main.end === f) return `${src.use(SAMPLE, HOUR)}(241)`;
    const values = f && allowedValues(f);
    if (values) return quote(values.includes(v) ? v : values[0]);
    if (f && /^(number|int)/i.test(f.type) && typeof v !== "number") return "1";
    if (/url$/i.test(k) && /[^\x20-\x7e]/.test(String(v))) return quote("https://hooks.slack.com/services/T0/B0/test");
    if (/password/i.test(k)) return quote("correct horse battery");
    if (/id$/i.test(k) && typeof v === "string") return quote(`${v}`);
    return literal(v);
  }
}
const article = (s) => (/^[aeiou]/i.test(s) ? "an" : "a");
const sampleParam = (facts, name) => (/lesson/i.test(name) ? "lesson-1" : /slug/i.test(name) ? "sample" : "1");
const merge = (a, b) => { const out = { ...a }; for (const [k, v] of Object.entries(b)) out[k] = { ...(out[k] || {}), ...v }; return out; };
const sourceOf = (changes) => `{ ${Object.entries(changes).map(([k, v]) => `${k}: { ${Object.entries(v).map(([a, b]) => `${a}: ${b}`).join(", ")} }`).join(", ")} }`.replace(/^\{ {2}\}$/, "{}");
function needsInput(facts, r) {
  const body = parseBody(r.ep.requestBody);
  if (r.ep.method === "PATCH") return true;
  return Object.keys(body || {}).some(k => { const f = r.main?.fields.find(x => is(x.name, k)); return !r.unused.includes(k) && !/^(note|reason|comment|message)$/i.test(k) && (!f || f.required) && body[k] !== ""; });
}
/** Follow the events of a scenario and note where a step had to be chosen. */
function walk(flow, s) {
  const go = (at, i, chosen) => {
    if (i === s.events.length) return !s.expect || at === s.expect ? { chosen, end: at } : null;
    const options = flow.transitions.filter(t => t.from === at && t.event === s.events[i]);
    for (const t of options) { const found = go(t.to, i + 1, options.length > 1 ? { ...chosen, [`${at}:${t.event}`]: t.to } : chosen); if (found) return found; }
    return null;
  };
  return go(flow.initial, 0, {}) || { chosen: {}, end: s.expect || flow.initial };
}
export function timerOf(facts, name) {
  for (const c of facts.cols.values()) for (const m of c.moves) if (m.from && !m.endpoint && name === `end${pascal(m.from)}${pascal(c.col.name)}` && /time ?out|expire|lapse|abandon/i.test(`${m.event} ${m.guard} ${m.action}`)) return { c, m, byDate: Boolean(c.expires) };
  return null;
}

// ── Sample data ─────────────────────────────────────────────────────────────
const WORDS = { firstname: "Ada", lastname: "Berg", timezone: "Europe/London", currency: "usd", country: "GB", city: "London", phone: "+15550100", address: "1 Sample Street", category: "kitchen", plan: "free", carrier: "usps" };
function seen(bp, name) {
  for (const ep of bp.endpoints || []) for (const body of [ep.requestBody, ...(ep.responses || []).map(r => r.body)]) {
    const found = dig(parseBody(body), name);
    if (found !== undefined) return found;
  }
  return undefined;
}
function dig(v, name, depth = 0) {
  if (!v || typeof v !== "object" || depth > 5) return undefined;
  for (const [k, x] of Object.entries(v)) if (is(k, name) && !Array.isArray(v) && typeof x !== "object") return x;
  for (const x of Object.values(v)) { const f = dig(x, name, depth + 1); if (f !== undefined) return f; }
  return undefined;
}
function sampleField(facts, c, f, who = null) {
  const { bp } = facts;
  if (c.status?.name === f.name) return quote(c.status.values.find(s => /^(active|published|confirmed|open|live|ok)$/i.test(s)) || c.status.values[0]);
  if (f.ref) { const t = facts.col(f.ref); return t === facts.accounts ? "ids.user" : t ? (who === "other" ? "new Types.ObjectId()" : `ids.${t.v}`) : "new Types.ObjectId()"; }
  if (/^roles?$/i.test(f.name) && c === facts.accounts) { const plain = facts.roles.find(r => r !== facts.adminRole) || facts.roles[0] || "user"; const role = quote(who === "admin" ? facts.adminRole : plain); return isList(f) ? `[${role}]` : role; }
  if (f.name === "email") return quote(`${who || c.v}@example.com`);
  if (/password.*hash|hash.*password/i.test(f.name)) return "await hashPassword(PASSWORD)";
  if (/hash(es)?$/i.test(f.name)) return isList(f) ? `[hashOf("test-write-key")]` : `hashOf("test-write-key")`;
  const values = allowedValues(f);
  if (values) return quote(values[0]);
  if (isMap(f)) return "{}";
  if (isDate(f)) return f === c.start ? "hoursFromNow(72)" : f === c.end ? `hoursFromNow(${72 + 1})` : /expir|until|due/i.test(f.name) ? "hoursFromNow(24)" : "new Date()";
  if (isList(f)) return listSample(facts, f);
  if (/^\{|object|mixed|json/i.test(f.type)) { const keys = elementKeys(f); return keys.length ? `{ ${keys.map(k => `${k}: ${elementSample(facts, k)}`).join(", ")} }` : "{ sample: true }"; }
  const type = fieldJsonType(f);
  if (type === "boolean") return "true";
  if (type === "number") {
    if (windowField(c) === f) return "24";
    if (durationField(c) === f) return String(seen(bp, f.name) || 45);
    if (/bps|percent|rate/i.test(f.name)) return "500";
    if (/score/i.test(f.name)) return "60";
    if (/total|amount/i.test(f.name) && c.lines) return "3600";
    const v = seen(bp, f.name);
    return String(typeof v === "number" && v > 0 ? v : MONEY.test(f.name) ? 1800 : /stock|quantity|capacity|seats/i.test(f.name) ? 20 : 10);
  }
  if (f.name === "slug") return quote(`sample-${c.v.toLowerCase()}`);
  if (/(intent|payment|provider|external|charge|transaction|account).*id$/i.test(f.name)) return quote(`${/intent/i.test(f.name) ? "pi" : "ext"}_sample_1`);
  if (/^idempotency/i.test(f.name)) return quote("sample-key-1");
  if (/url$/i.test(f.name)) return quote("https://hooks.slack.com/services/T0/B0/sample");
  if (f === c.label || /name|title/i.test(f.name)) { const v = seen(bp, f.name); return quote(who === "admin" ? "Admin" : who === "other" ? "Someone else" : typeof v === "string" && !/^:|\u2022/.test(v) ? v : `Sample ${spaced(c.record)}`); }
  const v = seen(bp, f.name);
  return quote(WORDS[norm(f.name)] || (typeof v === "string" && !/^:|[\u2022\u2026]/.test(v) ? v : `sample ${spaced(f.name)}`));
}
function elementSample(facts, k, nested = false) {
  const c = [...facts.cols.values()].find(x => is(k, `${x.record}Id`));
  if (c) return c === facts.accounts ? "ids.user" : `ids.${c.v}`;
  if (nested) return `[{ id: "lesson-1", title: "First" }]`;
  if (/^(qty|quantity)$/i.test(k)) return "2";
  if (MONEY.test(k)) return "1800";
  if (/^(at|date|time|changedAt)$/i.test(k)) return "new Date()";
  if (/index$/i.test(k)) return "1";
  if (/^status$/i.test(k)) return quote("created");
  if (/options|choices/i.test(k)) return `["A", "B", "C"]`;
  if (/count|sec$|min$|number/i.test(k)) return "1";
  return quote(`sample ${spaced(k)}`);
}
function listSample(facts, f) {
  const keys = elementKeys(f), lists = nestedLists(f);
  if (["day", "start", "end"].every(k => keys.includes(k))) return `[0, 1, 2, 3, 4, 5, 6].map(day => ({ day, start: "09:00", end: "17:00" }))`;
  if (["from", "to"].every(k => keys.includes(k))) return "[]";
  if (keys.length) return `[{ ${keys.map(k => `${k}: ${elementSample(facts, k, lists.includes(k))}`).join(", ")} }]`;
  return "[]";
}
const sampleObject = (facts, c) => `{ ${c.fields.map(f => `${f.name}: ${sampleField(facts, c, f)}`).join(", ").replace(/\bids\.\w+/g, `"665f1c2ab7e4c2d4f0a1b2c3"`).replace(/hoursFromNow\(\d+\)/g, "new Date()")} }`;

function sampleData(facts) {
  const src = new Source(SAMPLE);
  src.use("mongoose", "Types");
  const cols = [...facts.cols.values()].filter(c => c !== facts.accounts);
  const rows = [];
  const row = (name, c, who = null, id = `ids.${name}`) => rows.push([`    ${name}: {`, `      Model: ${src.use(c.file, c.model, "default")},`, `      data: {`, `        _id: ${id},`, ...c.fields.filter(f => f.required || !/^(expiresAt|holdExpiresAt)$/.test(f.name) || true).map((f, i, all) => `        ${f.name}: ${sampleField(facts, c, f, who)}${i < all.length - 1 ? "," : ""}`), `      }`, `    }`]);
  const A = facts.accounts;
  if (A) { row("user", A, "user"); row("admin", A, "admin"); row("other", A, "other"); }
  for (const c of cols) row(c.v, c);
  // People who act as administrators of a group have to be members of it.
  for (const m of facts.memberships.filter(x => x.through !== A)) {
    const c = m.through;
    rows.push([`    ${c.v}ForAdmin: {`, `      Model: ${c.model},`, `      data: {`, `        _id: new Types.ObjectId(),`, ...c.fields.map((f, i, all) => `        ${f.name}: ${f.name === m.by.field ? (m.by.from === "id" ? "ids.admin" : quote("admin@example.com")) : /^roles?$/.test(f.name) && allowedValues(f) ? quote(allowedValues(f).find(v => /admin|owner/i.test(v)) || allowedValues(f)[0]) : sampleField(facts, c, f)}${i < all.length - 1 ? "," : ""}`), `      }`, `    }`]);
  }
  const text = rows.flat().join("\n");
  if (/hashPassword\(/.test(text)) src.use("server/src/platform/passwords.js", "hashPassword");
  if (/hashOf\(/.test(text)) src.use("server/src/platform/tokens.js", "hashOf");
  const names = [...(A ? ["user", "admin", "other"] : []), ...cols.map(c => c.v)];
  src.add(`/** The password of every sample account. */`, `export const PASSWORD = "correct horse battery";`, `export const hoursFromNow = (hours) => new Date(Math.ceil(Date.now() / 3600000 + hours) * 3600000);`, "",
    `/** One record of each kind, connected to each other. Nothing is saved yet. */`, `export async function sampleRecords() {`, `  const ids = Object.fromEntries(${literal(names)}.map(name => [name, new Types.ObjectId()]));`, `  return {`, rows.map(r => r.join("\n")).join(",\n"), `  };`, `}`, "",
    `/** Saves the records, except the ones named in \`without\`. */`, `export async function save(records, without = []) {`, `  for (const [name, { Model, data }] of Object.entries(records)) if (!without.includes(name)) await Model.create(data);`, `}`);
  return src.text();
}

function clientTest(facts, client) {
  const src = new Source("client/test/api.test.js");
  src.use("node:assert/strict", "assert", "default"); src.use("node:test", "test"); src.use("node:fs", "readFileSync");
  const names = client.apiFiles.map((f, i) => { const n = `${camel(f.split("/").at(-1).replace(/\.js$/, ""))}Api${i || ""}`; src.use(f, n, "star"); return n; });
  src.add(`const contract = JSON.parse(readFileSync(new URL("../../openapi.json", import.meta.url), "utf8"));`, `const routes = Object.entries(contract.paths).flatMap(([path, methods]) => Object.keys(methods).map(method => ({`, `  method: method.toUpperCase(), pattern: new RegExp(\`^\${path.replace(/\\{[^}]+\\}/g, "[^/]+")}$\`)`, `})));`, "",
    `test("every API function uses an address the contract has", async () => {`, `  const original = globalThis.fetch;`, `  const calls = [];`, `  globalThis.fetch = async (url, options = {}) => { calls.push({ url: String(url).split("?")[0], method: options.method || "GET" }); return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); };`, `  try {`,
    `    for (const api of [${names.join(", ")}]) for (const run of Object.values(api)) {`, `      calls.length = 0;`, `      await run("1", "2", "3", "4");`, `      assert.equal(calls.length, 1);`, `      const [{ url, method }] = calls;`, `      assert.ok(routes.some(route => route.method === method && route.pattern.test(url)), \`\${method} \${url} is not in the contract\`);`, `    }`, `  } finally {`, `    globalThis.fetch = original;`, `  }`, `});`);
  return src.text();
}
export { singularOf, failuresOf };
