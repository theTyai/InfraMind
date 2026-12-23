/** The server: configuration, models, repositories, services, controllers, routes and background work. */
import { fieldJsonType, parseBody, valueJsonType } from "../contracts.js";
import { allowedValues, bodyKeys, componentOf, endpointOf, outsideCalls, paramsOf, recordName, resourceOf, successOf } from "../design/reading.js";
import { modelFileFor, routeFileFor, toMongooseModel } from "../exporters.js";
import { camel, kebab, norm, pascal, sharedWords, singularOf } from "../naming.js";
import { MONEY, elementKeys, isDate, isList, minutesIn, nestedLists } from "./facts.js";
import { integrationSource } from "./integrations.js";
import { OWNERS, authKind, compileRequest, flowFile, inputStatusOf, isWebhook, movesName, ownersName, paramRecords, policyFile, queriesOf, sideName } from "./service.js";
import { Source, comment, indent, keyOf, literal, member, objectLines, quote, sentenceCase, spaced } from "./text.js";

const is = (a, b) => norm(a) === norm(b);
export const schemaFile = (name) => `server/src/validators/${camel(name)}.schema.js`;

export function buildServer(facts, { decide, add }) {
  const { bp } = facts;
  const eps = bp.endpoints || [];
  const requests = new Map();   // endpoint → everything the other generators need to know
  const policies = new Map();
  const policyFor = (resource) => {
    if (!policies.has(resource)) policies.set(resource, { path: policyFile(resource), fns: [], add(fn) { if (!this.fns.some(f => f.name === fn.name)) this.fns.push(fn); } });
    return policies.get(resource);
  };

  // ── Services ──────────────────────────────────────────────────────────────
  for (const mod of facts.modules.filter(m => m.layer === "service")) {
    const src = new Source(mod.file);
    const functions = [];
    const tops = [];
    for (const m of mod.methods) {
      const ep = endpointOf(bp, m.endpoint);
      if (!ep) {
        const policy = policyFor(mod.name.replace(/Service$/, ""));
        const d = decide({ title: `What ${spaced(m.name)} does`, text: m.summary || "The design names this function without a rule for it.", refs: [mod.id], file: policy.path, fn: m.name });
        policy.add({ name: m.name, about: m.summary || spaced(m.name), id: d.id, question: d.title, params: "_context", value: "null", refs: [mod.id], async: true });
        src.use(policy.path, `${m.name} as ${m.name}Rule`);
        src.add(`/** ${comment(m.summary || spaced(m.name))} */`, `export const ${m.name} = (${(m.params || []).filter(p => /^\w+$/.test(p)).join(", ")}) => ${m.name}Rule({ ${(m.params || []).filter(p => /^\w+$/.test(p)).join(", ")} });`, "");
        continue;
      }
      const policy = policyFor(resourceOf(bp, ep).name);
      const made = compileRequest(facts, ep, m, src, { decide, policy });
      const query = (ep.query || []).map(q => q.name);
      const args = [
        ...(ep.auth !== "public" && ep.auth !== "service" ? ["user"] : []),
        ...paramsOf(ep),
        ...(made.keys.some(k => !made.unused.includes(k)) ? [`{ ${made.keys.filter(k => !made.unused.includes(k)).join(", ")} }`] : []),
        ...(query.length ? [`{ ${query.join(", ")} }`] : []),
        ...(made.meta.needsKey ? ["{ idempotencyKey }"] : [])
      ];
      if (made.meta.top) tops.push(...made.meta.top);
      functions.push(`/** ${comment(m.summary || ep.summary || `${ep.method} ${ep.path}`)}. ${ep.id} */`);
      functions.push(`export async function ${m.name}(${args.join(", ")}) {`, ...indent(made.lines), `}`, "");
      requests.set(ep.id, { ep, module: mod, method: m, ...made, query, src });
    }
    src.add(...tops, ...functions);
    add(mod.file, src.text(), { kind: "service", about: mod.responsibility, module: mod.id, refs: [mod.component, ...mod.methods.map(m => m.endpoint)], functions: mod.methods.map(m => ({ name: m.name, endpoint: m.endpoint })) });
  }

  // ── Repositories ──────────────────────────────────────────────────────────
  for (const mod of facts.modules.filter(m => m.layer === "repository")) {
    const src = new Source(mod.file);
    const c = facts.col(mod.collections[0]);
    if (!c) continue;
    const M = src.use(c.file, c.model, "default");
    for (const m of mod.methods) src.add(...repositoryFunction(facts, c, M, m, src), "");
    add(mod.file, src.text(), { kind: "repository", about: mod.responsibility, module: mod.id, refs: [mod.component, c.id], functions: mod.methods.map(m => ({ name: m.name, endpoint: m.operations?.[0]?.endpoint || null })) });
  }

  // ── Integrations and background jobs ──────────────────────────────────────
  for (const i of facts.integrations) add(i.module.file, integrationSource(facts, i, decide).text(), {
    kind: "integration", about: i.module.responsibility, module: i.module.id, refs: [i.module.component, i.target?.id, ...i.module.methods.map(m => m.connection)], functions: i.module.methods.map(m => ({ name: m.name }))
  });
  const work = backgroundWork(facts, { decide, add, policyFor });

  // ── Models, flows and ownership ───────────────────────────────────────────
  for (const c of facts.cols.values()) add(modelFileFor(c.col), toMongooseModel(c.col, bp), { kind: "model", about: c.col.description || `The shape and rules of ${c.col.name}.`, module: facts.modules.find(m => m.layer === "model" && m.collections.includes(c.id))?.id, refs: [c.id], functions: [] });
  for (const flow of bp.workflows || []) {
    const stored = [...facts.cols.values()].flatMap(c => c.moves.filter(m => m.flow === flow && m.from && m.to).map(m => ({ ...m, c })));
    const unique = stored.filter((m, i) => stored.findIndex(x => x.event === m.event && x.from === m.from && x.to === m.to) === i);
    const src = new Source(flowFile(flow));
    src.add(`/** ${comment(flow.description || flow.name)} */`,
      `export const ${camel(flow.name)}Flow = {`, `  initial: ${quote(flow.initial)},`, `  states: {`,
      ...flow.states.map((s, i) => `    ${keyOf(s.id)}: ${literal({ name: s.name, ...(s.terminal ? { ends: true } : {}), ...(s.failure ? { failure: true } : {}) })}${i < flow.states.length - 1 ? "," : ""}`), `  },`, `  steps: [`,
      ...(flow.transitions || []).map((t, i, all) => `    ${literal({ from: t.from, event: t.event, to: t.to, ...(t.guard ? { onlyIf: t.guard } : {}), ...(t.action ? { does: t.action } : {}), ...(t.endpoint ? { request: t.endpoint } : {}) }).replace(/\n\s*/g, " ")}${i < all.length - 1 ? "," : ""}`), `  ]`, `};`, "",
      ...(unique.length ? [`/** The same steps in the values that ${stored[0].c.col.name}.${stored[0].c.status.name} stores. */`, `export const ${movesName(flow)} = [`, ...unique.map((m, i) => `  { event: ${quote(m.event)}, from: ${quote(m.from)}, to: ${quote(m.to)} }${i < unique.length - 1 ? "," : ""}`), `];`]
        : (facts.usesMoves = null, [])));
    add(flowFile(flow), src.text(), { kind: "workflow", about: `The states and steps of ${flow.name}.`, refs: [flow.id, ...new Set(stored.map(m => m.c.id))], functions: [] });
  }
  const owned = [...facts.cols.values()].filter(c => c.owners.length);
  if (owned.length) {
    const src = new Source(OWNERS);
    src.add(`/** Who a record belongs to: the fields that lead from it to a person. */`, "");
    for (const c of owned) src.add(...listLines(`export const ${ownersName(c)} = `, c.owners.map(o => literalPath(o, src))), ...(c.owners.length > 1 ? c.owners.filter(o => o.via).map(o => `export const ${sideName(c, o)} = [${literalPath(o, src)}];`) : []), "");
    add(OWNERS, src.text(), { kind: "policy", about: "Which fields lead from a record to the person it belongs to.", refs: owned.map(c => c.id), functions: [] });
  }
  if ([...requests.values()].some(r => r.meta.link)) {
    const mail = facts.integrations.find(i => i.does === "email" && !i.next);
    const src = new Source("server/src/policies/signIn.policy.js");
    if (mail) src.add(`/** Sends the link to the person. */`, `export const deliverSignInLink = ({ account, link }) => ${src.use(mail.module.file, mail.module.methods[0].name)}({ to: account.email, subject: ${quote(`Sign in to ${bp.project.name}`)}, text: \`Open this link to sign in: \${link}\` });`);
    else {
      const d = decide({ title: "How sign-in links reach people", text: "The blueprint sends sign-in links by email but has no email service. In development the link is printed in the terminal.", refs: [[...requests.values()].find(r => r.meta.link).ep.id], file: "server/src/policies/signIn.policy.js", fn: "deliverSignInLink" });
      src.use("server/src/config.js", "config"); src.use("server/src/platform/undecided.js", "undecided");
      src.add(`/** Sends the link to the person. ${d.id} */`, `export async function deliverSignInLink({ account, link }) {`, `  undecided(${quote(d.id)}, ${quote(d.title)});`, `  if (!config.test) console.info(\`[sign-in link] \${account.email}: \${link}\`);`, `}`);
    }
    add(src.path, src.text(), { kind: "policy", about: "How sign-in links reach people.", refs: [], functions: [{ name: "deliverSignInLink" }] });
  }

  // ── Checks on input, controllers and routes ───────────────────────────────
  const byResource = new Map();
  for (const r of requests.values()) { const n = resourceOf(bp, r.ep).name; byResource.set(n, [...(byResource.get(n) || []), r]); }
  for (const [name, list] of byResource) {
    const src = new Source(schemaFile(name));
    const functions = [];
    for (const r of list) {
      const { body, query } = inputSchemas(facts, r, src);
      if (body) { r.bodySchema = `${r.method.name}Body`; src.add(`/** ${r.ep.method} ${r.ep.path} */`, ...body.map((l, i) => (i ? l : `export const ${r.bodySchema} = ${l}`)), ""); functions.push({ name: r.bodySchema, endpoint: r.ep.id }); }
      if (query) { r.querySchema = `${r.method.name}Query`; src.add(`/** ${r.ep.method} ${r.ep.path} */`, ...query.map((l, i) => (i ? l : `export const ${r.querySchema} = ${l}`)), ""); functions.push({ name: r.querySchema, endpoint: r.ep.id }); }
      r.schemaFile = src.path;
    }
    if (functions.length) add(src.path, src.text(), { kind: "validator", about: `What requests about ${spaced(name)} may contain.`, refs: list.map(r => r.ep.id), functions });
  }
  for (const mod of facts.modules.filter(m => m.layer === "controller")) {
    const src = new Source(mod.file);
    for (const m of mod.methods) {
      const r = requests.get(m.endpoint);
      if (!r) continue;
      src.add(...controllerFunction(facts, r, m, src), "");
      r.controller = { module: mod, name: m.name };
    }
    add(mod.file, src.text(), { kind: "controller", about: mod.responsibility, module: mod.id, refs: [mod.component, ...mod.methods.map(m => m.endpoint)], functions: mod.methods.map(m => ({ name: m.name, endpoint: m.endpoint })) });
  }
  const routes = new Map();
  for (const r of requests.values()) { const f = routeFileFor(r.ep); routes.set(f, [...(routes.get(f) || []), r]); }
  for (const [file, list] of routes) {
    const src = new Source(file);
    src.use("express", "Router");
    // A fixed word has to be tried before a parameter in the same place.
    const sorted = [...list].sort((a, b) => a.ep.path.split("/").findIndex(isP) === -1 ? -1 : b.ep.path.split("/").findIndex(isP) === -1 ? 1 : 0);
    const lines = sorted.flatMap(r => {
      const c = r.controller;
      const ns = src.use(c.module.file, camel(c.module.name), "star");
      const steps = [];
      const { ep } = r;
      if (ep.rateLimited || r.meta.auth === "login") steps.push(src.use("server/src/middleware/rateLimit.js", "strictLimiter"));
      if (ep.auth === "service" && !r.meta.secret) steps.push(src.use("server/src/middleware/auth.js", "requireServiceKey"));
      else if (ep.auth !== "public" && ep.auth !== "service") steps.push(src.use("server/src/middleware/auth.js", "requireAuth"));
      if (ep.auth === "admin") steps.push(`${src.use("server/src/middleware/auth.js", "requireRole")}("admin")`);
      const status = inputStatusOf(ep);
      if (r.querySchema) steps.push(`${src.use("server/src/middleware/validate.js", "checkQuery")}(${src.use(r.schemaFile, r.querySchema)}${status === 400 ? "" : `, ${status}`})`);
      if (r.bodySchema) steps.push(`${src.use("server/src/middleware/validate.js", "checkBody")}(${src.use(r.schemaFile, r.bodySchema)}${status === 400 ? "" : `, ${status}`})`);
      if (ep.idempotent && !isWebhook(ep)) steps.push(src.use("server/src/middleware/idempotency.js", "requireIdempotencyKey"));
      const path = ep.path.replace(/\{([^}]+)\}/g, ":$1");
      const all = [quote(path), ...steps, `${ns}.${c.name}`];
      const one = `router.${ep.method.toLowerCase()}(${all.join(", ")});`;
      return [`/** ${comment(ep.summary || ep.path)}. ${ep.id} */`, ...(one.length < 130 ? [one] : [`router.${ep.method.toLowerCase()}(`, ...all.map((x, i) => `  ${x}${i < all.length - 1 ? "," : ""}`), `);`]), ""];
    });
    src.add(`const router = Router();`, "", ...lines, `export default router;`);
    add(file, src.text(), { kind: "route", about: `The addresses under ${list[0].ep.path.split("/").slice(0, 3).join("/")} and what is checked before each one.`, refs: list.map(r => r.ep.id), functions: list.map(r => ({ name: `${r.ep.method} ${r.ep.path}`, endpoint: r.ep.id, find: `. ${r.ep.id} */` })) });
  }

  // ── Open decisions ────────────────────────────────────────────────────────
  for (const p of policies.values()) if (p.fns.length) {
    const src = new Source(p.path);
    src.use("server/src/platform/undecided.js", "undecided");
    src.add(`/**`, ` * Rules the blueprint leaves open. Each function returns a stand-in value in`, ` * development and refuses in production until you replace it with your own rule.`, ` */`, "");
    for (const f of p.fns) {
      const value = f.value.split("\n");
      src.add(`/** ${comment(f.about)} Decision needed: ${f.id}. */`, `export ${f.async ? "async " : ""}function ${f.name}(${f.params}) {`, ...indent([`return undecided(${quote(f.id)}, ${quote(f.question || f.about)}, ${value[0]}`, ...value.slice(1)].map((l, i, a) => (i === a.length - 1 ? `${l});` : l))), `}`, "");
    }
    add(p.path, src.text(), { kind: "policy", about: "Rules the blueprint leaves open, waiting for a decision.", refs: [...new Set(p.fns.flatMap(f => f.refs))], functions: p.fns.map(f => ({ name: f.name, decision: f.id })) });
  }

  // ── Entry points ──────────────────────────────────────────────────────────
  const passwordLogin = [...requests.values()].some(r => r.meta.auth === "login" && r.ep.auth === "public");
  const link = [...requests.values()].some(r => r.meta.link && r.ep.auth === "public");
  const needsAccount = eps.some(e => ["user", "admin"].includes(e.auth));
  const sessions = facts.accounts && (needsAccount || passwordLogin || link);
  const devSession = Boolean(facts.accounts && needsAccount && !passwordLogin && !link);
  if (needsAccount && !facts.accounts) decide({ title: "Who can sign in", text: "Requests need a signed-in person, but no collection stores accounts. Sessions have to come from another service that signs them with JWT_SECRET.", refs: eps.filter(e => e.auth !== "public").map(e => e.id).slice(0, 5), file: "server/src/platform/session.js", fn: "readSession" });
  if (devSession) decide({ title: "How people sign in", text: `Requests need a signed-in person, but no request in the blueprint creates a session.${/oauth|sso|google/i.test(JSON.stringify(bp.components)) ? " The design mentions an outside sign-in." : ""} In development you can sign in with an email address alone. In production that is switched off.`, refs: [facts.accounts.id], file: "server/src/routes/session.routes.js", fn: "POST /api/session" });
  if (sessions) add("server/src/routes/session.routes.js", sessionRoutes(facts, { link, devSession }), { kind: "route", about: "Who is signed in, and signing out. Added by the implementation, because the browser needs both.", refs: [facts.accounts.id], functions: [{ name: "GET /api/session", find: `router.get("/api/session"` }, { name: "DELETE /api/session", find: `router.delete("/api/session"` }] });

  const env = [...new Map(facts.integrations.filter(i => i.provider).flatMap(i => [...i.provider.env.map(n => [n, i.target.name]), ...(eps.some(e => isWebhook(e) && norm(e.path).includes(norm(i.target.name).slice(0, 6))) && i.provider.webhookEnv ? [[i.provider.webhookEnv, i.target.name]] : [])])).entries()];
  for (const r of requests.values()) if (r.meta.webhook?.sender) { const n = `${webhookSecret(r)}`; if (!env.some(([x]) => x === n)) env.push([n, r.meta.webhook.sender.name]); }
  add("server/src/config.js", configFile(facts, eps), { kind: "config", about: "Reads the settings from the environment and refuses to start in production without the required ones.", refs: [], functions: [] });
  add("server/src/app.js", appFile([...routes.keys()], sessions, bp), { kind: "config", about: "Puts the server together: body parsing, routes and error answers.", refs: [], functions: [{ name: "createApp" }] });
  add("server/src/index.js", indexFile(work), { kind: "config", about: "Connects to MongoDB and starts listening.", refs: [], functions: [] });
  add("server/.env.example", envFile(bp, env, work), { kind: "config", about: "Every setting the server reads, with safe values for development.", refs: [], functions: [] });
  return { requests, policies, env, work, sessions, devSession, link, passwordLogin };
}
const isP = (s) => /^[:{]/.test(s);
const webhookSecret = (r) => `${kebab(r.meta.webhook.sender.name.split(" ")[0]).replace(/-/g, "_").toUpperCase()}_WEBHOOK_SECRET`;

function listLines(head, items) {
  const flat = `${head}[${items.join(", ")}];`;
  return flat.length < 118 ? [flat] : [`${head}[`, ...items.map((x, i) => `  ${x}${i < items.length - 1 ? "," : ""}`), `];`];
}
function literalPath(o, src) {
  const parts = [["field", quote(o.within ? o.key : o.path[0])], ...(o.within ? [["within", quote(o.within)]] : []), ...(o.via ? [["Model", src.use(o.via.file, o.via.model, "default")], ["person", quote(o.owner)]] : [])];
  return objectLines(parts)[0];
}

/** One function that reads or writes a collection. */
function repositoryFunction(facts, c, M, m, src) {
  const REC = "server/src/platform/records.js";
  const eps = (m.operations || []).map(o => endpointOf(facts.bp, o.endpoint)).filter(Boolean);
  const about = eps.length ? ` ${[...new Set(eps.map(e => e.id))].join(", ")}` : "";
  const find = /^find(.+)By([A-Z]\w*)$/.exec(m.name);
  const known = (n) => c.fields.find(f => f.name === n);
  if (/^insert/.test(m.name)) return [`/** Adds one record.${about} */`, `export const ${m.name} = (data) => ${M}.create(data);`];
  const key = (m.params[0] || "id").match(/^\w+$/)?.[0] || "id";
  const by = known(key) && !known(key).ref ? key : "_id";
  if (/^update/.test(m.name)) return [`/** Changes one record, but only while it still matches \`where\`. Returns null when it does not.${about} */`, `export const ${m.name} = (${by === "_id" ? "id" : by}, changes, where = {}) => ${M}.findOneAndUpdate({ ${by === "_id" ? "_id: id" : by}, ...where }, changes, { returnDocument: "after", runValidators: true });`];
  if (/^delete/.test(m.name)) return [`/** Removes one record.${about} */`, `export const ${m.name} = async (id) => (await ${M}.deleteOne({ _id: id })).deletedCount === 1;`];
  if (find) {
    if (find[2] === "Id") return [`/** One record by its ID, or null.${about} */`, `export const ${m.name} = (id) => (${src.use(REC, "isId")}(id) ? ${M}.findById(id) : Promise.resolve(null));`];
    const field = c.fields.find(f => is(f.name, find[2]))?.name || camel(find[2]);
    return [`/** One record by its ${spaced(field)}, or null.${about} */`, `export const ${m.name} = (${field}) => ${M}.findOne({ ${field} });`];
  }
  const query = queriesOf(facts, m);
  if (!query.length) return [`/** Records that match a filter${c.start ? `, by ${spaced(c.start.name)}` : ", newest first"}.${about} */`, `export const ${m.name} = (filter = {}) => ${M}.find(filter).sort({ ${c.start ? `${c.start.name}: 1` : "createdAt: -1"} });`];
  const text = c.fields.filter(f => /^(title|name|displayName|storeName|description|summary|sku|email)$/i.test(f.name) && fieldJsonType(f) === "string").map(f => f.name);
  const conditions = [], ranges = new Map();
  for (const q of query) {
    if (/^(page|limit|size|cursor|offset)$/i.test(q)) continue;
    const exact = c.fields.find(f => is(f.name, q));
    const range = /^(min|max|from|to|after|before|since|until)(?=[A-Z]|$)(.*)$/.exec(q);
    if (exact) conditions.push(`${exact.name === q ? q : `${exact.name}: ${q}`}`);
    else if (/^(q|query|search|term|text)$/i.test(q) && text.length) conditions.push(`$or: ${q} ? [${text.slice(0, 3).map(t => `{ ${t}: ${src.use(REC, "contains")}(${q}) }`).join(", ")}] : undefined`);
    else if (range) {
      const f = range[2] ? c.fields.find(x => norm(x.name).startsWith(norm(range[2]))) : c.start || c.fields.find(isDate);
      if (f) ranges.set(f, { ...(ranges.get(f) || {}), [/^(min|from|after|since)$/.test(range[1]) ? "from" : "to"]: q });
    }
  }
  for (const [f, r] of ranges) conditions.push(`${f.name}: ${src.use(REC, "between")}(${r.from || "undefined"}, ${r.to || "undefined"}${isDate(f) ? ", value => new Date(value)" : ""})`);
  const page = query.find(q => /^page$/i.test(q));
  const sort = c.start ? `{ ${c.start.name}: 1 }` : null;
  const names = query.filter(q => conditions.some(x => new RegExp(`\\b${q}\\b`).test(x)) || q === page);
  return [
    `/** A page of records. \`scope\` limits it to what the caller may see.${about} */`,
    `export function ${m.name}({ ${names.join(", ")} } = {}, scope = {}) {`,
    ...indent(objectLines([["...scope"], ...conditions.map(x => { const at = x.indexOf(": "); return at < 0 ? [x] : [x.slice(0, at), x.slice(at + 2)]; })].map(([k, v]) => (v === undefined ? [k] : [k, v])), `const filter = ${src.use(REC, "only")}(`, ");").map(l => l.replace('"$or"', "$or"))),
    `  return ${src.use(REC, "pageOf")}(${M}, filter${page || sort ? `, { ${[page || "size: 500", sort && `sort: ${sort}`].filter(Boolean).join(", ")} }` : ""});`,
    `}`
  ];
}

/** The Zod schema of a value in a contract, helped by the field it is stored in. */
function schemaFor(value, field, key, facts, src, depth = 0) {
  const text = `z.string().trim().min(1)`;
  if (field) {
    const values = allowedValues(field);
    if (values) return `z.enum(${literal(values)})`;
    if (field.ref) return "id";
    if (isDate(field)) return "z.coerce.date()";
    if (/^bool/i.test(field.type)) return "z.boolean()";
    if (/^(int|number|decimal|float|double)/i.test(field.type)) return MONEY.test(key) || /stock|qty|quantity|count/i.test(key) ? "z.number().int().min(0)" : "z.number()";
  } else if (typeof value === "string" && /Id$/.test(key) && [...facts.cols.values()].some(c => is(key, `${c.record}Id`))) return "id";
  if (Array.isArray(value)) {
    const names = elementKeys(field);
    const sample = value[0];
    const item = sample && typeof sample === "object" ? schemaFor(sample, null, key, facts, src, depth + 1) : sample === undefined ? (names.length ? "z.record(z.string(), z.unknown())" : "z.unknown()") : typeof sample === "number" ? "z.number()" : typeof sample === "boolean" ? "z.boolean()" : text;
    return `z.array(${item}).max(500)`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    if (!entries.length || depth > 3) return "z.record(z.string(), z.unknown())";
    return `z.object({ ${entries.map(([k, v]) => `${keyOf(k)}: ${schemaFor(v, null, k, facts, src, depth + 1)}`).join(", ")} })`;
  }
  if (typeof value === "number") return /cents|qty|quantity|count|minutes|seconds|sec$/i.test(key) ? "z.number().int().min(0)" : "z.number()";
  if (typeof value === "boolean") return "z.boolean()";
  if (/email/i.test(key)) return "z.string().trim().toLowerCase().email()";
  if (/password/i.test(key)) return "z.string().min(8).max(200)";
  if (/url$/i.test(key)) return "z.string().url()";
  if (/^\d{4}-\d\d-\d\d$/.test(String(value))) return "day";
  if (/^\d{4}-\d\d-\d\dT/.test(String(value))) return "z.coerce.date()";
  if (value === "") return "z.string().trim().max(2000).optional()";
  if (valueJsonType(value) === "number") return "z.number()";
  if (valueJsonType(value) === "boolean") return "z.boolean()";
  return `${text}.max(2000)`;
}
function inputSchemas(facts, r, src) {
  const { ep } = r;
  const body = parseBody(ep.requestBody);
  const cols = (ep.collections || []).map(id => facts.col(id)).filter(Boolean).sort((a, b) => Number(b === r.main) - Number(a === r.main));
  const fieldOf = (key) => cols.flatMap(c => c.fields).find(f => is(f.name, key)) || null;
  let bodyLines = null, queryLines = null;
  if (body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length) {
    const partial = ep.method === "PATCH";
    const parts = Object.entries(body).map(([k, v]) => {
      const f = fieldOf(k);
      const choices = r.meta.choices?.[k];
      const one = choices ? `z.enum(${literal(choices)})` : schemaFor(v, f, k, facts, src);
      const optional = !(partial && Object.keys(body).length === 1) && !/\.optional\(\)$/.test(one) && (partial || (f && !f.required && f.name !== "status") || r.unused.includes(k) || /^(note|reason|comment|message)$/i.test(k));
      return [k, `${one}${optional ? ".optional()" : ""}`];
    });
    bodyLines = objectLines(parts, "z.object(", partial && Object.keys(body).length > 1 ? `).refine(input => Object.values(input).some(value => value !== undefined), { message: "Send at least one change." });` : ");");
    if (keysHave(parts, "from") && keysHave(parts, "to")) bodyLines[bodyLines.length - 1] = bodyLines.at(-1).replace(/\);$/, `).refine(input => input.from <= input.to, { message: "The end is before the start.", path: ["to"] });`);
  }
  if (ep.query?.length) {
    queryLines = objectLines(ep.query.map(q => {
      const f = fieldOf(q.name);
      const values = f && allowedValues(f);
      const base = values ? `z.enum(${literal(values)})` : /^(number|int)/i.test(q.type) || /^(page|limit|min|max)/i.test(q.name) ? "z.coerce.number().min(0)" : f?.ref || [...facts.cols.values()].some(c => is(q.name, `${c.record}Id`)) ? "id" : /YYYY-MM-DD/.test(q.description) || /^(date|day|from|to|since|until)$/i.test(q.name) ? "day" : /^bool/i.test(q.type) ? `z.enum(["true", "false"])` : "z.string().trim().max(200)";
      return [q.name, `${base}${q.required ? "" : ".optional()"}`];
    }), "z.object(", ");");
  }
  const text = [...(bodyLines || []), ...(queryLines || [])].join("\n");
  if (text) src.use("zod", "z");
  src.shared ||= new Set();
  const share = (name, line) => { if (new RegExp(`(: |\\()${name}\\b`).test(text) && !src.shared.has(name)) { src.shared.add(name); src.body.unshift(line, ""); } };
  share("id", `const id = z.string().regex(/^[a-f0-9]{24}$/i, "This is not a valid ID.");`);
  share("day", `const day = z.string().regex(/^\\d{4}-\\d{2}-\\d{2}/, "Use a date such as 2026-03-02.");`);
  return { body: bodyLines, query: queryLines };
}
const keysHave = (parts, k) => parts.some(([x]) => x === k);

function controllerFunction(facts, r, m, src) {
  const { ep, meta } = r;
  const service = src.use(r.module.file, camel(r.module.name), "star");
  const send = src.use("server/src/platform/errors.js", "send");
  const params = paramsOf(ep).map(p => member("req.params", p));
  const args = [...(ep.auth !== "public" && ep.auth !== "service" ? ["req.user"] : []), ...params, ...(r.keys.some(k => !r.unused.includes(k)) ? ["req.input"] : []), ...(r.query.length ? ["req.search"] : []), ...(meta.needsKey ? [`{ idempotencyKey: req.get("Idempotency-Key") }`] : [])];
  const status = successOf(ep)?.status || 200;
  const head = `/** ${ep.method} ${ep.path}. ${ep.id} */`;
  const call = `${service}.${r.method.name}(${args.join(", ")})`;
  if (meta.webhook) {
    const secret = meta.webhook.sender ? webhookSecret(r) : "WEBHOOK_SECRET";
    const header = /mux/i.test(meta.webhook.sender?.name) ? "mux-signature" : /stripe/i.test(meta.webhook.sender?.name) ? "stripe-signature" : "x-webhook-signature";
    return [head, `export async function ${m.name}(req, res) {`, `  ${src.use("server/src/platform/webhooks.js", "verifyWebhook")}(req, { header: ${quote(header)}, secretName: ${quote(secret)} });`,
      `  const answer = await ${src.use("server/src/platform/seen.js", "once")}(req.body?.id, () => ${call});`, `  ${send}(res, ${status}, answer ?? { received: true });`, `}`];
  }
  if (meta.auth === "logout") return [head, `export async function ${m.name}(_req, res) {`, `  ${src.use("server/src/platform/session.js", "endSession")}(res);`, `  ${send}(res, ${status});`, `}`];
  if (meta.session) return [head, `export async function ${m.name}(req, res) {`, `  const { account, body } = await ${call};`, `  ${src.use("server/src/platform/session.js", "startSession")}(res, account);`, `  ${send}(res, ${status}, body);`, `}`];
  if (meta.cache) {
    const c = meta.cache;
    const key = r.query.length ? `JSON.stringify(req.search)` : quote("all");
    return [head, `export async function ${m.name}(req, res) {`, `  const result = await ${src.use(c.client.module.file, c.client.module.methods[0].name)}(${key}, () => ${call});`, `  ${send}(res, ${status}, result);`, `}`];
  }
  return [head, `export async function ${m.name}(req, res) {`, `  ${send}(res, ${status}, await ${call});`, `}`];
}

/** Queue handlers, jobs that run on a clock, and the worker that starts them. */
function backgroundWork(facts, { decide, add, policyFor }) {
  const { bp } = facts;
  const handlers = [], timers = [];
  for (const mod of facts.modules.filter(m => m.layer === "job")) {
    const src = new Source(mod.file);
    const comp = componentOf(bp, mod.component);
    const mine = facts.integrations.filter(i => i.module.component === mod.component);
    const inbound = facts.queues.filter(q => q.workers.includes(mod.component));
    const flows = mod.methods.filter(m => m.workflow).map(m => ({ m, flow: bp.workflows.find(w => w.id === m.workflow) }));
    const policy = policyFor(comp?.name || "worker");
    const fns = [];
    const used = new Set();
    const bodyFor = (m, words, about) => {
      const lines = [];
      const topic = inbound.find(q => sharedWords(`${q.method.name} ${q.method.summary}`, words).length) || inbound[0];
      const subject = recordFrom(topic);
      // A batch that only has to be stored.
      const bulk = facts.cols.size && [...facts.cols.values()].find(c => mod.collections.includes(c.id) && new RegExp(`\\b${singularOf(c.col.name)}s?\\b`, "i").test(`${words} ${comp?.description}`) && /insert|ingest|consume|batch|write/i.test(`${words} ${comp?.name}`));
      if (bulk) { used.add("bulk"); lines.push(`const records = message.${camel(bulk.col.name)} || [];`, `if (records.length) await ${src.use(bulk.file, bulk.model, "default")}.insertMany(records, { ordered: false });`); return lines; }
      if (subject) {
        const v = subject.v;
        lines.push(`const ${v} = await ${src.use(subject.file, subject.model, "default")}.findById(message.${v}Id);`, `if (!${v}) return;`);
        const stopped = subject.status?.values.filter(s => /cancel|reject|refund|expired/i.test(s)) || [];
        if (subject.start && /remind/i.test(`${topic.topic}`)) lines.push(`// It was moved after this reminder was planned. The new time has its own reminder.`, `if (message.plannedFor && new Date(message.plannedFor).getTime() !== ${v}.${subject.start.name}.getTime()) return;`);
        if (stopped.length) lines.push(`// Things may have changed since this job was planned.`, `if (${literal(stopped)}.includes(${v}.${subject.status.name})) return;`);
      }
      const acts = mine.filter(i => !(i.inRequest && m.connection) && ["sms", "email", "shipping", "chat", "calendar"].includes(i.does) && sharedWords(`${words} ${about}`, `${i.module.methods.map(x => `${x.name} ${x.summary}`).join(" ")} ${i.target.name} ${{ sms: "remind reminder notify notification message text", email: "remind notify notification mail", shipping: "label shipping purchase ship order fulfilment", chat: "notify alert", calendar: "sync calendar" }[i.does]}`).length);
      for (const i of acts) lines.push(...act(i, subject));
      return lines;
    };
    function recordFrom(q) {
      if (!q) return null;
      const owner = facts.integrations.find(i => i === q.integration)?.module.component;
      const cols = [...facts.cols.values()].filter(c => c.status && bp.endpoints.some(e => e.component === owner && (e.collections || []).includes(c.id)));
      return cols.find(c => sharedWords(`${q.method.name} ${q.method.summary}`, c.col.name).length) || cols.find(c => c.start || c.lines) || cols[0] || null;
    }
    function act(i, subject) {
      const name = src.use(i.module.file, i.module.methods[0].name);
      const person = subject?.person;
      const account = facts.accounts;
      const out = [];
      const text = (kind) => {
        const fn = `${camel(subject?.record || "message")}${pascal(kind)}`;
        const d = decide({ title: `What the ${kind} says`, text: `${i.target.name} sends a ${kind} about ${subject ? spaced(subject.record) : "this job"}. The words are not part of the blueprint.`, refs: [i.target.id, mod.id], file: policy.path, fn });
        policy.add({ name: fn, about: `The words of the ${kind}.`, id: d.id, question: d.title, params: "_context", value: quote(`${bp.project.name}: ${subject ? `your ${spaced(subject.record)} is coming up` : "there is news"}.`), refs: [mod.id] });
        return `${src.use(policy.path, fn)}({ ${subject ? subject.v : ""} })`;
      };
      if (["sms", "email"].includes(i.does) && person && account) {
        const to = i.does === "sms" ? account.fields.find(f => /phone|mobile/i.test(f.name)) : account.fields.find(f => f.name === "email");
        out.push(`const person = await ${src.use(account.file, account.model, "default")}.findById(${subject.v}.${person.name});`);
        if (!to) decide({ title: `Which number ${i.target.name} uses`, text: `${account.col.name} has no field for a phone number.`, refs: [account.id], file: mod.file, fn: mod.name });
        out.push(i.does === "sms" ? `await ${name}({ to: person?.${to?.name || "phone"}, text: ${text("message")} });` : `await ${name}({ to: person?.email, subject: ${quote(bp.project.name)}, text: ${text("message")} });`);
      } else if (i.does === "shipping" && subject) out.push(`await ${name}({ carrier: message.carrier || "usps", reference: ${subject.v}.id });`);
      else if (i.does === "calendar" && subject?.start) out.push(`await ${name}({ title: ${quote(sentenceCase(subject.record))}, start: ${subject.v}.${subject.start.name}, end: ${subject.v}.${(subject.end || subject.start).name}, reference: ${subject.v}.id });`);
      else return [];
      used.add(i);
      return out;
    }
    const flowRuns = flows.length ? flows[0] : null;
    for (const m of mod.methods) {
      if (m.connection) {
        // The flow describes the whole job, so the message is handed to it.
        const lines = flowRuns ? [`await ${flowRuns.m.name}(message);`] : bodyFor(m, `${m.name} ${m.summary} ${mod.methods.filter(x => x.internal).map(x => x.summary).join(" ")}`, comp?.description || "");
        if (!lines.length) lines.push(...open(m));
        fns.push(m, [`/** ${comment(m.summary)} ${m.connection} */`, `export async function ${m.name}(message) {`, ...indent(lines), `}`, ""]);
      } else if (m.workflow) {
        const { flow } = flows.find(f => f.m === m);
        const lines = bodyFor(m, `${flow.name} ${flow.description}`, comp?.description || "");
        fns.push(m, [`/** ${comment(flow.name)}: ${comment(flow.description)} Retries are up to the queue. ${flow.id} */`, `export async function ${m.name}(message) {`, ...indent(lines.length ? lines : open(m)), `}`, ""]);
      } else {
        const lines = bodyFor(m, `${m.name} ${m.summary}`, "").filter(l => !/^const records/.test(l));
        const real = lines.some(l => /^await /.test(l));
        fns.push(m, [`/** ${comment(m.summary || spaced(m.name))} */`, `export async function ${m.name}(message = {}) {`, ...indent(real ? lines : open(m)), `}`, ""]);
      }
    }
    function open(m) {
      const d = decide({ title: `What the job “${m.summary || spaced(m.name)}” does`, text: `${comp?.name} is responsible for it, but the blueprint does not say which records it reads or changes.`, refs: [mod.id, mod.component], file: policy.path, fn: m.name });
      policy.add({ name: m.name, about: m.summary || spaced(m.name), id: d.id, question: d.title, params: "_message", value: "null", refs: [mod.id], async: true });
      src.use(policy.path, `${m.name} as ${m.name}Rule`);
      return [`await ${m.name}Rule(${m.connection || m.workflow || m.internal ? "message" : ""});`];
    }
    src.add(...fns.filter(Array.isArray).flat());
    add(mod.file, src.text(), { kind: "job", about: mod.responsibility || comp?.description, module: mod.id, refs: [mod.component, ...mod.methods.flatMap(m => [m.connection, m.workflow])], functions: mod.methods.map(m => ({ name: m.name, workflow: m.workflow || null })) });
    const limits = flowRuns ? retryRule(flowRuns.flow) : {};
    for (const q of inbound) {
      const direct = mod.methods.find(m => m.connection === q.method.connection) || mod.methods.find(m => m.connection);
      if (direct) handlers.push({ topic: q.topic, mod, fn: direct.name, limits, q });
    }
    for (const i of mine.filter(x => !used.has(x) && !["cache", "queue"].includes(x.does))) decide({ title: `When ${i.target.name} is used`, text: `${comp?.name} is connected to ${i.target.name} (${i.module.methods.map(m => m.summary || m.name).join(", ")}), but no step in the blueprint says when.`, refs: [i.target.id, ...i.module.methods.map(m => m.connection)], file: i.module.file, fn: i.module.methods[0]?.name });
  }
  for (const q of facts.queues) if (!handlers.some(h => h.topic === q.topic)) decide({ title: `Who works on “${q.topic}”`, text: `Messages are published, but no background part in the blueprint receives them.`, refs: [q.method.connection], file: q.integration.module.file, fn: q.method.name });
  for (const comp of (bp.components || []).filter(c => c.kind === "worker")) if (!facts.modules.some(m => m.layer === "job" && m.component === comp.id)) decide({ title: `When ${comp.name} runs`, text: `${comp.description || "It works in the background."} No connection, flow or schedule starts it, so nothing runs yet.`, refs: [comp.id], file: "server/src/worker.js", fn: "startWorker" });

  // Things that end by themselves: holds that expire, orders nobody paid.
  for (const c of facts.cols.values()) {
    const late = c.moves.filter(m => m.from && !m.endpoint && /time ?out|expire|lapse|abandon/i.test(`${m.event} ${m.guard} ${m.action}`));
    for (const m of late) {
      const minutes = minutesIn(`${m.guard} ${m.action}`);
      if (!c.expires && !minutes) continue;
      timers.push({ c, m, minutes, byDate: Boolean(c.expires) });
    }
  }
  if (timers.length) {
    const src = new Source("server/src/jobs/expiry.job.js");
    const names = [];
    for (const { c, m, minutes, byDate } of timers) {
      const name = `end${pascal(m.from)}${pascal(c.col.name)}`;
      if (names.includes(name)) continue;
      names.push(name);
      const M = src.use(c.file, c.model, "default");
      const when = byDate ? `${c.expires.name}: { $lte: new Date() }` : `updatedAt: { $lte: ${src.use("server/src/platform/time.js", "minutesAgo")}(${minutes}) }`;
      const stock = facts.integrations.find(i => i.does === "stock");
      const release = /stock|inventory/i.test(m.action) && c.lines && stock;
      const target = m.to ? { set: true } : { set: false };
      const history = c.history && m.to ? `, $push: { ${c.history.name}: { status: ${quote(m.to)}, ${elementKeys(c.history).find(k => k !== "status")}: new Date() } }` : "";
      src.add(`/** ${comment(`“${m.event}” in ${m.flow.name}${m.guard ? `: ${m.guard}` : ""}${m.action ? `. ${m.action}` : ""}`)}. ${m.flow.id} */`, `export async function ${name}() {`);
      if (release) src.add(`  for (;;) {`, `    const ${c.v} = await ${M}.findOneAndUpdate({ ${c.status.name}: ${quote(m.from)}, ${when} }, { $set: { ${c.status.name}: ${quote(m.to)} }${history} });`, `    if (!${c.v}) return;`, `    await ${src.use(stock.module.file, "releaseStock")}(${c.v}.${c.lines.name});`, `  }`);
      else if (target.set) src.add(`  await ${M}.updateMany({ ${c.status.name}: ${quote(m.from)}, ${when} }, { $set: { ${c.status.name}: ${quote(m.to)} }${history} });`);
      else src.add(`  await ${M}.deleteMany({ ${c.status.name}: ${quote(m.from)}, ${when} });`);
      src.add(`}`, "");
    }
    add(src.path, src.text(), { kind: "job", about: "Ends what was left unfinished for too long.", refs: [...new Set(timers.flatMap(t => [t.m.flow.id, t.c.id]))], functions: names.map(name => ({ name, workflow: timers[0].m.flow.id })) });
    timers.names = names;
  }
  if (handlers.length || timers.length) {
    const src = new Source("server/src/worker.js");
    src.use("server/src/platform/queue.js", "startWorking");
    const lines = handlers.map(h => {
      const limits = Object.keys(h.limits).length ? `, ${literal(h.limits)}` : "";
      const ns = src.use(h.mod.file, camel(h.mod.name), "star");
      return `${src.use("server/src/platform/queue.js", "handle")}(${quote(h.topic)}, ${ns}.${h.fn}${limits});`;
    });
    src.add(`/** Everything that happens in the background. It runs inside the server, or on its own with \`npm run worker\`. */`, ...lines, "",
      `export const upkeep = [${(timers.names || []).map(n => src.use("server/src/jobs/expiry.job.js", n)).join(", ")}];`, `export const startWorker = () => startWorking({ every: upkeep });`);
    add(src.path, src.text(), { kind: "job", about: "Connects queue topics to the functions that work on them.", refs: [...new Set(handlers.map(h => h.mod.component))], functions: [{ name: "startWorker" }] });
    const run = new Source("server/src/startWorker.js");
    run.imports.set("dotenv/config", { named: new Set(), star: null, fallback: null });
    run.use("mongoose", "mongoose", "default"); run.use("server/src/config.js", "config"); run.use("server/src/worker.js", "startWorker");
    run.add(`await mongoose.connect(config.mongodbUri);`, `startWorker();`, `console.log("The worker is running.");`);
    add(run.path, `import "dotenv/config";\n${run.text()}`, { kind: "config", about: "Runs the worker as its own process.", refs: [], functions: [] });
  }
  if (facts.queues.length && !/mongo|agenda/i.test(`${bp.project?.stack?.queue || ""} ${(bp.components || []).filter(c => ["queue", "worker"].includes(c.kind)).map(c => c.technology).join(" ")}`)) facts.adaptations.push({ title: "A queue in MongoDB", text: `The design names ${bp.project?.stack?.queue || (bp.components || []).find(c => c.kind === "queue")?.technology || "a message queue"}. This version keeps jobs in MongoDB, so it runs without another server. Only server/src/platform/queue.js has to change to use the planned one.`, refs: (bp.components || []).filter(c => c.kind === "queue").map(c => c.id) });
  if (facts.integrations.some(i => i.does === "cache")) facts.adaptations.push({ title: "A cache in the server's memory", text: "The design names a separate cache. This version keeps cached answers in memory, which is enough for one server. server/src/platform/cache.js is the only file to change.", refs: (bp.components || []).filter(c => c.kind === "cache").map(c => c.id) });
  const parts = (bp.components || []).filter(c => ["backend", "auth", "gateway"].includes(c.kind) && (bp.endpoints || []).some(e => e.component === c.id));
  if (parts.length > 1) facts.adaptations.push({ title: "One server instead of several", text: `${parts.map(c => c.name).join(", ")} run together in one Node.js server, each in its own folder. Calls between them are function calls. They can be split later without changing the services.`, refs: parts.map(c => c.id) });
  return { handlers, timers: timers.names || [] };
}
/** "attempts < 3" and "Back off 5 minutes" from a flow, as settings of the queue. */
function retryRule(flow) {
  const text = flow.transitions.map(t => `${t.guard} ${t.action}`).join(" ");
  const attempts = Number(/attempts?\s*(?:<|>=|≥|=|reach)\s*(\d+)/i.exec(text)?.[1] || /(\d+)\s*(?:retries|attempts)/i.exec(text)?.[1]) || null;
  const back = /back ?off|wait|retry/i.test(text) ? minutesIn(flow.transitions.map(t => t.action).find(a => /back ?off|wait|retry/i.test(a)) || "") : null;
  return { ...(attempts ? { attempts } : {}), ...(back ? { backoffMinutes: back } : {}) };
}

function sessionRoutes(facts, { link, devSession }) {
  const c = facts.accounts;
  const src = new Source("server/src/routes/session.routes.js");
  src.use("express", "Router");
  src.use(c.file, c.model, "default");
  src.use("server/src/middleware/auth.js", "requireAuth");
  src.use("server/src/platform/session.js", "endSession");
  src.use("server/src/platform/session.js", "sessionFor");
  const shown = [c.label, c.fields.find(f => f.name === "email")].filter(Boolean).filter((f, i, a) => a.indexOf(f) === i);
  src.add(`const router = Router();`, "", `/** Who is signed in. */`, `router.get("/api/session", requireAuth, async (req, res) => {`, `  const account = await ${c.model}.findById(req.user.id);`,
    `  if (!account) return res.status(401).json({ error: "This account no longer exists." });`, `  res.json({ user: { ...sessionFor(account), ${shown.map(f => `${f.name}: account.${f.name}`).join(", ")} } });`, `});`, "",
    `/** Signs out. */`, `router.delete("/api/session", (_req, res) => {`, `  endSession(res);`, `  res.status(204).end();`, `});`, "");
  if (link) {
    src.use("server/src/platform/signInLinks.js", "redeemSignInLink"); src.use("server/src/platform/session.js", "startSession");
    src.add(`/** Turns the link from the email into a session. */`, `router.post("/api/session/from-link", async (req, res) => {`, `  const id = await redeemSignInLink(String(req.body?.token || ""));`, `  const account = id && (await ${c.model}.findById(id));`, `  if (!account) return res.status(401).json({ error: "This link has expired or was used before." });`, `  startSession(res, account);`, `  res.json({ user: sessionFor(account) });`, `});`, "");
  }
  if (devSession) {
    src.use("server/src/config.js", "config"); src.use("server/src/platform/session.js", "startSession");
    src.add(`/** Development only: sign in with an email address. The blueprint does not say how people sign in. */`, `router.post("/api/session", async (req, res) => {`, `  if (config.production) return res.status(501).json({ error: "Signing in is not set up yet." });`, `  const account = await ${c.model}.findOne({ email: String(req.body?.email || "").toLowerCase() });`, `  if (!account) return res.status(401).json({ error: "There is no account with this email address. Run npm run seed first." });`, `  startSession(res, account);`, `  res.json({ user: sessionFor(account) });`, `});`, "");
  }
  src.add(`export default router;`);
  return src.text();
}

function configFile(facts, eps) {
  const service = eps.some(e => e.auth === "service");
  return [
    `const production = process.env.NODE_ENV === "production";`, `const test = process.env.NODE_ENV === "test";`, "",
    `function required(name, standIn) {`, `  if (process.env[name]) return process.env[name];`, `  if (production) throw new Error(\`Set \${name} before starting the server.\`);`, `  return standIn;`, `}`, "",
    `export const config = {`, `  production,`, `  test,`, `  port: Number(process.env.PORT) || 5000,`, `  mongodbUri: required("MONGODB_URI", ${quote(`mongodb://127.0.0.1:27017/${kebab(facts.bp.project?.name || "app")}`)}),`, `  jwtSecret: required("JWT_SECRET", "development-only-secret"),`,
    `  appUrl: process.env.APP_URL || "http://localhost:5173",`, `  currency: process.env.CURRENCY || "usd"${service ? "," : ""}`, ...(service ? [`  serviceKey: required("SERVICE_KEY", "development-only-key")`] : []), `};`, "",
    `/** Roles that may do what the API contract reserves for administrators. */`, `export const ADMIN_ROLES = ${JSON.stringify([facts.adminRole])};`, ""
  ].join("\n");
}
function appFile(files, sessions, bp) {
  const src = new Source("server/src/app.js");
  src.use("express", "express", "default"); src.use("cookie-parser", "cookieParser", "default");
  src.use("server/src/middleware/errors.js", "handleErrors"); src.use("server/src/middleware/errors.js", "notFound");
  src.use("node:path", "path", "default"); src.use("node:fs", "existsSync"); src.use("node:url", "fileURLToPath"); src.use("mongoose", "mongoose", "default");
  const all = [...(sessions ? ["server/src/routes/session.routes.js"] : []), ...files];
  const names = all.map(f => src.use(f, `${camel(f.split("/").at(-1).replace(".routes.js", ""))}Routes`, "default"));
  src.add(`const built = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");`, "",
    `/** ${comment(bp.project?.name)}: every route of the API, and the built client when there is one. */`, `export function createApp() {`, `  const app = express();`, `  app.disable("x-powered-by");`, `  app.set("trust proxy", 1);`,
    `  // The exact bytes are kept, because webhook signatures are made over them.`, `  app.use(express.json({ limit: "1mb", verify: (req, _res, buffer) => { req.rawBody = buffer.toString("utf8"); } }));`, `  app.use(cookieParser());`, "",
    `  app.get("/api/health", (_req, res) => res.json({ ok: true, database: mongoose.connection.readyState === 1 }));`, ...names.map(n => `  app.use(${n});`), "",
    `  if (existsSync(built)) {`, `    app.use(express.static(built));`, `    app.get(/^\\/(?!api\\/).*/, (_req, res) => res.sendFile(path.join(built, "index.html")));`, `  }`, `  app.use(notFound);`, `  app.use(handleErrors);`, `  return app;`, `}`);
  return src.text();
}
function indexFile(work) {
  const busy = work.handlers.length || work.timers.length;
  return [`import "dotenv/config";`, `import mongoose from "mongoose";`, `import { createApp } from "./app.js";`, `import { config } from "./config.js";`, ...(busy ? [`import { startWorker } from "./worker.js";`] : []), "",
    `await mongoose.connect(config.mongodbUri);`, `// Unique rules only hold once their indexes exist.`, `await Promise.all(Object.values(mongoose.models).map(model => model.init()));`, "",
    `const server = createApp().listen(config.port, () => console.log(\`The API answers at http://localhost:\${config.port}\`));`, ...(busy ? [`const stopWorker = process.env.RUN_WORKER === "false" ? () => {} : startWorker();`] : []), "",
    `for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {`, ...(busy ? [`  stopWorker();`] : []), `  server.close(() => mongoose.disconnect());`, `});`, ""].join("\n");
}
function envFile(bp, env, work) {
  const groups = Map.groupBy ? Map.groupBy(env, ([, who]) => who) : env.reduce((m, e) => m.set(e[1], [...(m.get(e[1]) || []), e]), new Map());
  return [`# The server starts with these values as they are.`, `MONGODB_URI=mongodb://127.0.0.1:27017/${kebab(bp.project?.name || "app")}`, `JWT_SECRET=change-me-to-a-long-random-string`, `PORT=5000`, `APP_URL=http://localhost:5173`, `CURRENCY=usd`, ...((bp.endpoints || []).some(e => e.auth === "service") ? [`SERVICE_KEY=change-me-too`] : []), ...(work.handlers.length || work.timers.length ? [`# Set to false when you run "npm run worker" as its own process.`, `RUN_WORKER=true`] : []),
    ...[...groups].flatMap(([who, list]) => ["", `# ${who}. Without these, development uses made-up answers and production refuses.`, ...list.map(([n]) => `${n}=`)]), ""].join("\n");
}
export { outsideCalls, recordName, authKind, paramRecords, bodyKeys, singularOf, nestedLists, isList };
