/**
 * Writes the business logic of one API request.
 *
 * Every line follows from something the blueprint says: a link between records,
 * a state in a flow, a unique rule, an expiry date, an answer in the contract.
 * What it leaves open is not guessed. It becomes a function in the policy file
 * of the resource, marked as a decision the developer has to make.
 */
import { fieldJsonType, parseBody } from "../contracts.js";
import { allowedValues, bodyKeys, dataOps, failuresOf, outsideCalls, paramsOf, resourceOf, stepsUsing, successOf } from "../design/reading.js";
import { conflictOf } from "../design/logic.js";
import { camel, norm, pascal, pluralOf, sharedWords, singularOf } from "../naming.js";
import { MONEY, durationField, durationMinutes, elementKeys, isDate, isList, isMap, nestedLists, personLike, windowField, windowMinutes } from "./facts.js";
import { OUTPUTS, callKind, refundName } from "./integrations.js";
import { article, indent, literal, member, objectLines, quote, spaced } from "./text.js";

const ERR = "server/src/platform/errors.js", REC = "server/src/platform/records.js", ACC = "server/src/platform/access.js";
const TIME = "server/src/platform/time.js", TOK = "server/src/platform/tokens.js", SESS = "server/src/platform/session.js";
const isParam = (s) => /^[:{]/.test(s);
const segs = (path) => String(path).split("/").filter(Boolean).filter((s, i) => !(i < 2 && /^(api|v\d+)$/i.test(s)));
const is = (a, b) => norm(a) === norm(b);
const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);
export const flowFile = (flow) => `server/src/workflows/${camel(flow.name)}.flow.js`;
export const movesName = (flow) => `${camel(flow.name)}Moves`;
export const policyFile = (name) => `server/src/policies/${camel(name)}.policy.js`;
export const ownersName = (c) => `${c.v}Owners`;
export const sideName = (c, o) => `${c.v}${o.via.record}Owners`;
export const OWNERS = "server/src/policies/ownership.js";

/** The record a path parameter names: `/workspaces/:ws` is a workspace, `/items/:productId` a product. */
export function paramRecords(facts, ep) {
  const parts = segs(ep.path);
  return parts.map((s, i) => {
    if (!isParam(s)) return null;
    const name = paramsOf({ path: `/${s}` })[0];
    const before = i > 0 && !isParam(parts[i - 1]) ? parts[i - 1] : "";
    const all = [...facts.cols.values()], linked = all.filter(x => (ep.collections || []).includes(x.id));
    // `/alerts/:id` with only alert_rules behind it is one of those.
    const c = all.find(x => is(singularOf(x.col.name), singularOf(before))) || all.find(x => is(`${x.record}Id`, name))
      || (/^id$/i.test(name) && before ? linked.find(x => norm(x.col.name).startsWith(norm(singularOf(before)))) : null) || null;
    const key = c?.fields.some(f => f.name === name) ? name : "_id";
    return { name, c, key };
  }).filter(Boolean);
}
export const isWebhook = (ep) => /webhook|callback/i.test(ep.path);
export const inputStatusOf = (ep) => (failuresOf(ep).some(r => r.status === 422 && /valid|input|field/i.test(r.description)) ? 422 : 400);
export const schemaNeeds = inputStatusOf;
const lastWord = (ep) => norm(segs(ep.path).filter(s => !isParam(s)).at(-1) || "");

/** Every search field the requests behind one repository function use. */
export const queriesOf = (facts, method) => [...new Set((method.operations || []).flatMap(o => (facts.bp.endpoints.find(e => e.id === o.endpoint)?.query || []).map(q => q.name)))];

/** What kind of sign-in request this is, if it is one. */
export function authKind(facts, ep) {
  const w = lastWord(ep);
  if (!facts.accounts || ep.method !== "POST") return null;
  if (/^(signup|register)$/.test(w)) return "signup";
  if (/^(login|signin|session|sessions)$/.test(w)) return "login";
  if (/^(magiclink|loginlink|passwordless)$/.test(w)) return "link";
  if (/^(logout|signout)$/.test(w)) return "logout";
  return null;
}

/** The flow steps a request takes, with the stored states they start from and lead to. */
export function movesOf(facts, ep) {
  const all = [...facts.cols.values()].flatMap(c => c.moves.map(m => ({ ...m, c }))).filter(m => m.endpoint === ep.id);
  return all;
}

export function compileRequest(facts, ep, method, src, { decide, policy }) {
  const { bp } = facts;
  const L = [];
  const put = (...lines) => L.push(...lines.flat());
  const gap = () => { if (L.length && L.at(-1) !== "") L.push(""); };
  const scope = [];            // records at hand: { v, c, list }
  const out = new Map();       // answers that were worked out: name → source
  const constants = new Map();
  const used = new Set();
  const body = parseBody(ep.requestBody);
  const keys = bodyKeys(ep);
  const ok = successOf(ep);
  const example = parseBody(ok?.body);
  const wants = isObject(example) ? Object.keys(example) : [];
  const failures = failuresOf(ep);
  const declared = (...codes) => failures.find(r => codes.includes(r.status));
  const words = facts.words(ep);
  const ops = dataOps(bp, ep).map(o => ({ ...o, c: facts.col(o.collection) }));
  const writes = ops.filter(o => o.op !== "read");
  const main = writes[0]?.c || ops[0]?.c || null;
  const mainOp = writes[0]?.op || null;
  const params = paramRecords(facts, ep);
  const authed = ep.auth !== "public" && ep.auth !== "service";
  const handledGuards = [];
  const meta = { from: null, body: null, notes: [], calls: [], inserted: new Set(writes.filter(w => w.op === "insert").map(w => w.c.id)), alternatives: [] };
  let needsKey = false;

  const E = (status, text) => `throw new ${src.use(ERR, "HttpError")}(${status}, ${quote(text)});`;
  const model = (c) => src.use(c.file, c.model, "default");
  const taken = (v) => scope.some(r => r.v === v) || keys.includes(v) || params.some(p => p.name === v) || v === "user";
  const varFor = (c) => (taken(c.v) ? `${c.v}Record` : c.v);
  const lookup = (c) => scope.find(r => r.c === c && !r.list) || null;
  const say = (status, fallback) => failures.find(r => r.status === status)?.description || fallback;

  /** A repository function of this part of the system, with its arguments. */
  function repo(c, op, name) {
    const repos = facts.modules.filter(m => m.layer === "repository" && m.component === ep.component && m.collections.includes(c.id));
    const found = repos.flatMap(m => m.methods.map(x => ({ m, x }))).find(({ x }) => (name ? x.name === name : x.operations?.some(o => o.endpoint === ep.id && o.op === op && o.collection === c.id)))
      || repos.flatMap(m => m.methods.map(x => ({ m, x }))).find(({ x }) => x.name === (name || { insert: `insert${c.record}`, update: `update${c.record}`, delete: `delete${c.record}` }[op]));
    if (!found) return null;
    const ns = src.use(found.m.file, camel(found.m.name), "star");
    return { call: `${ns}.${found.x.name}`, method: found.x };
  }
  const byId = (c, id) => { const r = repo(c, "read", `find${c.record}ById`); return r ? `${r.call}(${id})` : null; };
  function load(c, id, { v = varFor(c), status = 404, message = null } = {}) {
    const call = byId(c, id);
    if (call) put(`const ${v} = await ${call};`, `if (!${v}) ${E(status, message || say(404, `There is no ${spaced(c.record)} with this ID.`))}`);
    else put(`const ${v} = await ${src.use(REC, "findOrFail")}(${model(c)}, ${id}, ${quote(spaced(c.record))}${status === 404 ? "" : `, ${status}`});`);
    scope.push({ v, c });
    return v;
  }
  const insert = (c, v, entries) => {
    const r = repo(c, "insert");
    put(...objectLines(entries, `const ${v} = await ${r ? r.call : `${model(c)}.create`}(`, ");"));
    scope.unshift({ v, c });
  };
  const updateLines = (c, v, id, changes, where, target = `const ${v} = `) => {
    const r = repo(c, "update");
    const change = objectLines(changes);
    const tail = where ? `, ${where}` : "";
    const head = r ? `${target}await ${r.call}(${id}, ` : `${target}await ${model(c)}.findOneAndUpdate({ _id: ${id}${where ? `, ...${where}` : ""} }, `;
    const end = r ? `${tail});` : `, { returnDocument: "after", runValidators: true });`;
    change[0] = head + change[0]; change[change.length - 1] += end;
    return change;
  };
  const ownersUse = (c) => src.use(OWNERS, ownersName(c));
  function guardOwner(c, v) {
    if (!authed || ep.auth === "admin" || !c.owners.length) return;
    const forbidden = declared(403);
    // `/seller/orders/:id/ship` is for the seller of the order, not for its buyer.
    const first = segs(ep.path)[0] || "";
    const side = c.owners.length > 1 && c.owners.find(o => o.via && is(singularOf(o.via.record), singularOf(first)));
    put(`await ${src.use(ACC, "assertOwner")}(user, ${v}, ${side ? src.use(OWNERS, sideName(c, side)) : ownersUse(c)}${forbidden ? `, { status: 403, message: ${quote(forbidden.description || "This is not yours.")} }` : ""});`);
  }
  /** The group a request is about, such as a workspace, and whether this person is in it. */
  function guardMember(c, v) {
    const m = facts.memberships.find(x => x.group.ref === c.id);
    if (m && authed) {
      put(`await ${src.use(ACC, "assertMember")}(${model(m.through)}, ${quote(m.group.name)}, ${v}._id, ${quote(m.by.field)}, user.${m.by.from});`);
      return true;
    }
    return false;
  }
  /** The shop, business or studio a person runs, when the address speaks about it. */
  function ownRecord(c) {
    const have = lookup(c);
    if (have) return have.v;
    const v = varFor(c);
    put(`const ${v} = await ${src.use(ACC, "mine")}(${model(c)}, ${quote(c.person.name)}, user, ${quote(spaced(c.record))});`);
    scope.push({ v, c });
    return v;
  }
  /** How a list is limited to what this person may see. */
  function visibility(c) {
    if (!authed || ep.auth === "admin") return null;
    const first = segs(ep.path)[0] || "";
    const chain = c.owners.find(o => o.via && is(singularOf(o.via.record), singularOf(first)));
    if (chain) return [[chain.path.join("."), `${ownRecord(chain.via)}._id`]];
    const parent = params.find(p => p.c && c.fields.some(f => f.ref === p.c.id));
    if (parent) return [[c.fields.find(f => f.ref === parent.c.id).name, `${lookup(parent.c)?.v}._id`]];
    if (c.person) return [[c.person.name, "user.id"]];
    const any = c.owners.find(o => o.via);
    return any ? [[any.path.join("."), `${ownRecord(any.via)}._id`]] : null;
  }

  const integration = (does) => facts.integrations.find(i => i.module.component === ep.component && i.does === does) || null;
  const useCall = (i, name = i.module.methods[0].name) => { meta.calls.push({ module: i.module.id, name }); return src.use(i.module.file, name); };

  // ── Signing in ────────────────────────────────────────────────────────────
  const auth = authKind(facts, ep);
  if (auth) { signIn(auth); return done(); }
  if (isWebhook(ep)) { webhook(); return done(); }

  // ── The records in the address ────────────────────────────────────────────
  const target = [...params].reverse().find(p => p.c && (p.c === main || ops.some(o => o.c === p.c))) || null;
  for (const p of params) {
    if (!p.c) continue;
    const touched = p === target || ops.some(o => o.c === p.c) || authed || wants.length;
    if (!touched) continue;
    if (p.key === "_id") load(p.c, p.name);
    else {
      const v = varFor(p.c);
      const r = repo(p.c, "read", `find${p.c.record}By${pascal(p.key)}`);
      put(`const ${v} = await ${r ? `${r.call}(${p.name})` : `${model(p.c)}.findOne({ ${p.key} })`};`, `if (!${v}) ${E(404, say(404, `There is no ${spaced(p.c.record)} at this address.`))}`);
      scope.push({ v, c: p.c });
    }
    const { v } = scope.at(-1);
    const parent = scope.slice(0, -1).find(r => p.c.fields.some(f => f.ref === r.c.id) && params.some(q => q.c === r.c));
    if (parent) put(`if (!${member(v, p.c.fields.find(f => f.ref === parent.c.id).name)}?.equals(${parent.v}._id)) ${E(404, `This ${spaced(p.c.record)} belongs to another ${spaced(parent.c.record)}.`)}`);
    else if (!guardMember(p.c, v)) {
      // Joining, buying or using something never needs to own it. Changing it does, and so does adding to it.
      if (p.c === main || (mainOp === "insert" && p.c.person && !main?.person)) guardOwner(p.c, v);
    }
    // Visitors only see what is live.
    const live = !authed && ep.auth === "public" && ep.method === "GET" && p.c.status?.values.find(x => /^(published|active|live|public)$/i.test(x));
    if (live) put(`if (${v}.${p.c.status.name} !== ${quote(live)}) ${E(404, say(404, "Not found."))}`);
    used.add(p.name);
  }
  if (params.length) gap();

  // ── Records the input points at ───────────────────────────────────────────
  const bad = inputStatusOf(ep);
  for (const key of keys) {
    const c = [...facts.cols.values()].find(x => is(`${x.record}Id`, key));
    if (!c || lookup(c)) continue;
    const relevant = ops.some(o => o.c === c) || main?.fields.some(f => is(f.name, key));
    if (!relevant) continue;
    used.add(key);
    const v = load(c, key, { status: declared(404) ? 404 : bad, message: `There is no ${spaced(c.record)} with this ID.` });
    const parent = scope.slice(0, -1).find(r => c.fields.some(f => f.ref === r.c.id) && keys.some(k => is(k, `${r.c.record}Id`)));
    if (parent) put(`if (!${member(v, c.fields.find(f => f.ref === parent.c.id).name)}?.equals(${parent.v}._id)) ${E(bad, `This ${spaced(c.record)} does not belong to this ${spaced(parent.c.record)}.`)}`);
    if (c.person && mainOp === "insert" && c !== main && c.single) guardOwner(c, v);
    else if (c.person && !main?.fields.some(f => is(f.name, key)) && c === main) guardOwner(c, v);
  }
  gap();

  if (ep.method === "GET") reading();
  else if (!main) undecidedRequest();
  else if (recipe()) { /* A calculation with a known shape was written. */ }
  else if (mainOp === "insert") inserting();
  else if (mainOp === "delete") deleting();
  else if (mainOp === "update") updating();
  else reading();
  return done();

  // ── Reading ───────────────────────────────────────────────────────────────
  function reading() {
    const listKey = wants.find(k => Array.isArray(example[k]) && (/^(items|data|results|records|list)$/i.test(k) || ops.some(o => is(singularOf(o.c?.col.name || ""), singularOf(k)))));
    const primary = target?.c || null;
    if (slots() || series()) return;
    if (!main) { put(`// The blueprint links no collection to this request.`); return; }
    if (!primary || (listKey && !ops.some(o => o.c === primary && o.c === main))) {
      if (main.single && authed && !listKey?.match(/^never$/) && !params.length && !/s$/.test(lastWord(ep))) return ownSingle();
      return listing(listKey);
    }
    for (const o of ops) if (!lookup(o.c)) related(o.c);
  }
  /** Records that belong to the ones already read. */
  function related(c, always = false) {
    for (const r of scope.filter(x => !x.list)) {
      const down = c.fields.find(f => f.ref === r.c.id);
      if (down && !(authed && c.single)) {
        const v = c.list;
        const m = repo(c, "read");
        const paged = m && queriesOf(facts, m.method).length > 0;
        put(m && !/By[A-Z]/.test(m.method.name)
          ? `const ${paged ? `{ items: ${v} }` : v} = await ${m.call}(${paged ? "{}, " : ""}{ ${down.name}: ${r.v}._id });`
          : `const ${v} = await ${model(c)}.find({ ${down.name}: ${r.v}._id });`);
        scope.push({ v, c, list: true });
        return true;
      }
    }
    for (const r of scope.filter(x => !x.list)) {
      const up = r.c.fields.find(f => f.ref === c.id);
      if (up) {
        const v = varFor(c);
        put(`const ${v} = await ${byId(c, member(r.v, up.name)) || `${model(c)}.findById(${member(r.v, up.name)})`};`);
        scope.push({ v, c, maybe: true });
        return true;
      }
    }
    if (always) return false;
    if (authed && c.person && c.single) {
      const v = varFor(c);
      put(`const ${v} = await ${model(c)}.findOne({ ${c.person.name}: user.id });`);
      scope.push({ v, c, maybe: true });
      return true;
    }
    return false;
  }
  function ownSingle() {
    const c = main, v = varFor(c);
    const blank = c.fields.filter(f => isList(f)).map(f => [f.name, "[]"]);
    put(`const ${v} = (await ${model(c)}.findOne({ ${c.person.name}: user.id })) || ${literalObject([...blank])};`);
    scope.push({ v, c });
  }
  function listing(listKey) {
    const c = main;
    const m = repo(c, "read");
    const mine = visibility(c);
    const query = (ep.query || []).map(q => q.name);
    const shared = m ? queriesOf(facts, m.method) : query;
    // Visitors only see what is live: the state a flow leads to, or the first one that sounds public.
    const live = !authed && c.status ? c.status.values.find(s => /^(published|active|live|open|available|public)$/i.test(s)) : null;
    const filter = [...(mine || []), ...(live && !query.some(q => is(q, c.status.name)) ? [[c.status.name, quote(live)]] : [])];
    const upcoming = /upcoming|future|next/i.test(ep.summary) && c.start;
    if (upcoming) filter.push([c.start.name, "{ $gte: new Date() }"]);
    const paged = shared.length > 0;
    const args = [paged ? (query.length ? `{ ${query.join(", ")} }` : "{}") : null, filter.length ? literalObject(filter) : paged ? null : "{}"].filter(Boolean);
    const calls = m && !/ById$|By[A-Z]/.test(m.method.name);
    const v = c.list;
    const cached = integration("cache");
    const useCache = cached && !authed && cached.module.methods.length && facts.moduleOf(ep, "service")?.dependsOn.includes(cached.module.id);
    const fetch = calls ? `${m.call}(${args.join(", ")})` : `${model(c)}.find(${args.at(-1)})`;
    const sorted = !paged && c.start ? `.sort({ ${c.start.name}: 1 })` : "";
    if (paged) put(`const { items: ${v}${wants.some(k => /^(total|count)$/.test(k)) ? ", total" : ""}${wants.includes("page") ? ", page: at" : ""} } = await ${fetch};`);
    else put(`const ${v} = await ${fetch}${calls ? "" : sorted};`);
    query.forEach(q => used.add(q));
    scope.push({ v, c, list: true });
    if (paged) { out.set("total", "total"); out.set("count", "total"); out.set("page", "at"); }
    else { out.set("total", `${v}.length`); out.set("count", `${v}.length`); }
    if (listKey) out.set(listKey, null);
    meta.list = { key: listKey, c };
    if (useCache) meta.cache = { client: cached, key: query.length ? `JSON.stringify([${query.join(", ")}])` : quote("all") };
  }

  // ── Known calculations ────────────────────────────────────────────────────
  /** Open appointments: weekly hours, time off and bookings together with a length. */
  function slots() {
    const hours = ops.map(o => o.c).find(c => c?.fields.some(f => isList(f) && ["day", "start", "end"].every(k => elementKeys(f).includes(k))));
    const busy = ops.map(o => o.c).find(c => c?.start && c.end && c !== hours);
    const query = (ep.query || []).map(q => q.name);
    const day = query.find(q => /^(date|day)$/i.test(q));
    const list = wants.find(k => Array.isArray(example[k]));
    if (!hours || !busy || !day || !list) return false;
    const field = hours.fields.find(f => isList(f) && ["day", "start", "end"].every(k => elementKeys(f).includes(k)));
    const away = hours.fields.find(f => isList(f) && ["from", "to"].every(k => elementKeys(f).includes(k)));
    const link = busy.fields.find(f => f.ref === hours.id);
    const parent = scope.find(r => hours.fields.some(f => f.ref === r.c.id));
    const parentLink = parent && hours.fields.find(f => f.ref === parent.c.id);
    const item = query.map(q => [q, [...facts.cols.values()].find(c => is(q, `${c.record}Id`) && durationField(c))]).find(([, c]) => c);
    const zone = parent?.c.fields.find(f => /time ?zone|^tz$/i.test(f.name));
    let duration = "30";
    if (item) {
      const v = load(item[1], item[0], { status: 404, message: `There is no ${spaced(item[1].record)} with this ID.` });
      const f = durationField(item[1]);
      duration = `${v}.${f.name}${durationMinutes(f) === 1 ? "" : ` * ${durationMinutes(f)}`}`;
      used.add(item[0]);
    } else decideNote(`How long one slot lasts`, `No length is stored for this request, so slots last 30 minutes.`);
    const only = query.find(q => is(q, `${hours.record}Id`));
    const people = hours.list;
    const filter = [...(parentLink ? [[parentLink.name, `${parent.v}._id`]] : []), ...(only ? [[`...(${only} ? { _id: ${only} } : {})`]] : [])];
    put(`const ${people} = await ${model(hours)}.find(${literalObject(filter)});`);
    const active = busy.status?.values.filter(s => !/cancel|expired|no_?show|reject|declin/i.test(s));
    put(`const from = ${src.use("server/src/platform/scheduling.js", "zonedTime")}(${day}, "00:00", ${zone ? `${parent.v}.${zone.name}` : `"UTC"`});`,
      `const ${busy.list} = await ${model(busy)}.find({`,
      `  ${link ? `${link.name}: { $in: ${people}.map(p => p._id) },` : ""}`,
      ...(active?.length ? [`  ${busy.status.name}: { $in: ${literal(active)} },`] : []),
      `  ${busy.start.name}: { $lt: ${src.use(TIME, "addMinutes")}(from, 1500) }, ${busy.end.name}: { $gt: from }`,
      `});`,
      `const slots = ${src.use("server/src/platform/scheduling.js", "openSlots")}({`,
      `  ${day === "date" ? "date" : `date: ${day}`}, zone: ${zone ? `${parent.v}.${zone.name}` : `"UTC"`}, durationMin: ${duration},`,
      `  people: ${people}.map(p => ({ id: p._id, hours: p.${field.name}${away ? `, away: p.${away.name}` : ""} })),`,
      `  busy: ${busy.list}.map(b => ({ personId: b.${link?.name || "_id"}, start: b.${busy.start.name}, end: b.${busy.end.name} }))`,
      `});`);
    const entry = example[list][0] || {};
    const fields = Object.keys(entry).map(k => [k, isDateKey(k) ? "slot.start" : /id$/i.test(k) ? "slot.personId" : "null"]);
    out.set(list, `slots.map(slot => (${literalObject(fields)}))`);
    query.forEach(q => used.add(q));
    return true;
  }
  /** Events counted per hour, day or week. */
  function series() {
    const c = ops.map(o => o.c).find(x => x?.fields.some(f => isDate(f) && /^(ts|time|timestamp|at|occurredAt|date)$/i.test(f.name)));
    const list = wants.find(k => Array.isArray(example[k]) && isObject(example[k][0]) && Object.keys(example[k][0]).length === 2);
    const given = [...keys, ...(ep.query || []).map(q => q.name)];
    if (!c || !list || !given.includes("interval") || !given.includes("range")) return false;
    const at = c.fields.find(f => isDate(f) && /^(ts|time|timestamp|at|occurredAt|date)$/i.test(f.name)).name;
    const nested = (name) => { for (const f of c.fields) { if (is(f.name, name)) return f.name; if (elementKeys(f).some(k => is(k, name))) return `${f.name}.${elementKeys(f).find(k => is(k, name))}`; } return null; };
    const group = scope.find(r => nested(`${r.c.record}Id`));
    const name = given.includes("event") && (nested("name") || nested("event") || nested("type"));
    const [x, y] = Object.keys(example[list][0]);
    put(`const days = Number.parseInt(range, 10) || 30;`,
      `const rows = await ${model(c)}.aggregate([`,
      `  { $match: { ${[group ? `${quote(nested(`${group.c.record}Id`))}: ${group.v}._id` : null, name ? `${quote(name)}: event` : null, `${at}: { $gte: ${src.use(TIME, "minutesAgo")}(days * 1440) }`].filter(Boolean).join(", ")} } },`,
      `  { $group: { _id: { $dateTrunc: { date: "$${at}", unit: interval } }, count: { $sum: 1 } } },`,
      `  { $sort: { _id: 1 } }`,
      `]);`);
    given.forEach(k => used.add(k));
    if (given.includes("type")) {
      const kind = body?.type || "trend";
      L.unshift(`if (type !== ${quote(kind)}) ${E(bad, `Only the ${kind} query is worked out in the blueprint.`)}`, "");
      decideNote("The other kinds of query", `The contract shows a “${kind}” query. Funnels, retention or other kinds need their own calculation.`);
    }
    out.set(list, `rows.map(row => ({ ${x}: row._id, ${y}: row.count }))`);
    meta.choices = { interval: ["hour", "day", "week", "month"] };
    return true;
  }
  function recipe() { return series() || ingest() || lineItem() || grading() || rotation(); }

  /** A batch of records sent at once, checked with a write key. */
  function ingest() {
    const list = keys.find(k => Array.isArray(body[k]) && ops.some(o => o.c && is(singularOf(o.c.col.name), singularOf(k))));
    if (!list || mainOp !== "insert") return false;
    const c = ops.find(o => is(singularOf(o.c.col.name), singularOf(list))).c;
    const secret = keys.find(k => /key|token|secret/i.test(k));
    const holder = secret && [...facts.cols.values()].map(x => ({ c: x, f: x.fields.find(f => /hash/i.test(f.name) && sharedWords(f.name, secret).length + (norm(f.name).includes(norm(secret)) ? 1 : 0)) })).find(x => x.f);
    const limit = Number(/(?:≤|<=|up to|at most|max(?:imum)?(?: of)?)\s*(\d+)/i.exec([...stepsUsing(bp, ep).map(u => u.step.guard), words].join(" "))?.[1]) || 500;
    const large = declared(413);
    if (large) put(`if (${list}.length > ${limit}) ${E(413, `${large.description || "Too many records"}. Send at most ${limit} at once.`)}`);
    if (holder) {
      const v = varFor(holder.c);
      put(`const ${v} = await ${model(holder.c)}.findOne({ ${holder.f.name}: ${src.use(TOK, "hashOf")}(${secret}) });`, `if (!${v}) ${E(401, say(401, "The key is not valid."))}`);
      scope.push({ v, c: holder.c });
      used.add(secret);
      meta.secret = { key: secret, c: holder.c, field: holder.f.name, list: isList(holder.f) };
    }
    const sample = Object.keys(body[list][0] || {});
    const map = c.fields.map(f => {
      if (sample.some(k => is(k, f.name))) return [f.name, `entry.${sample.find(k => is(k, f.name))}`];
      const inner = elementKeys(f);
      if (inner.length) return [f.name, literalObject(inner.map(k => [k, sample.some(s => is(s, k)) ? `entry.${sample.find(s => is(s, k))}` : scope.find(r => is(`${r.c.record}Id`, k)) ? `${scope.find(r => is(`${r.c.record}Id`, k)).v}._id` : "undefined"]))];
      const owner = scope.find(r => f.ref === r.c.id);
      return owner ? [f.name, `${owner.v}._id`] : null;
    }).filter(Boolean);
    put(...objectLines(map, `const records = ${list}.map(entry => (`, "));"));
    const queue = integration("queue");
    const word = camel(c.col.name);
    if (queue) put(`await ${useCall(queue)}({ ${word}: records });`);
    else put(`await ${model(c)}.insertMany(records);`);
    used.add(list);
    for (const k of wants) if (typeof example[k] === "number") out.set(k, "records.length");
    handledGuards.push(...stepsUsing(bp, ep).map(u => u.step.guard));
    meta.ingest = { c, list, queued: Boolean(queue) };
    return true;
  }

  /** One line of a cart: the address names what it is about, the body how many. */
  function lineItem() {
    const lines = main.lines;
    const p = params.find(x => x.c && x.c !== main && lines && elementKeys(lines).some(k => is(k, `${x.c.record}Id`)));
    const qty = keys.find(k => /^(qty|quantity)$/i.test(k));
    if (!p || !qty || !main.single) return false;
    const { v: item } = lookup(p.c);
    const id = elementKeys(lines).find(k => is(k, `${p.c.record}Id`));
    const v = varFor(main);
    const element = elementKeys(lines).map(k => (k === id ? [k, `${item}._id`] : k === qty ? [k] : p.c.fields.some(f => f.name === k) ? [k, `${item}.${k}`] : null)).filter(Boolean);
    const stock = p.c.fields.find(f => /^(stock|quantity|inventory|available)/i.test(f.name));
    if (stock) put(`if (${qty} > ${item}.${stock.name}) ${E(409, `There are not that many left.`)}`);
    put(`const ${v} = (await ${model(main)}.findOne({ ${main.person.name}: user.id })) || new ${model(main)}({ ${main.person.name}: user.id, ${lines.name}: [] });`,
      `const others = ${v}.${lines.name}.filter(line => String(line.${id}) !== String(${item}._id));`,
      ...objectLines(element, `${v}.${lines.name} = ${qty} > 0 ? [...others, `, `] : others;`));
    if (main.expires) put(`${v}.${main.expires.name} = ${src.use(TIME, "minutesFromNow")}(7 * 1440);`);
    put(`await ${v}.save();`);
    scope.unshift({ v, c: main });
    used.add(qty);
    return true;
  }

  /** Answers compared with the right ones, as a score out of 100. */
  function grading() {
    const quiz = scope.find(r => r.c.fields.some(f => elementKeys(f).some(k => /answer|correct/i.test(k))));
    const given = keys.find(k => /^answers?$/i.test(k) && Array.isArray(body[k]));
    if (!quiz || !given) return false;
    const f = quiz.c.fields.find(x => elementKeys(x).some(k => /answer|correct/i.test(k)));
    const right = elementKeys(f).find(k => /answer|correct/i.test(k));
    const pass = quiz.c.fields.find(x => /pass/i.test(x.name));
    const store = main.fields.find(x => /score/i.test(x.name));
    const r = lookup(main);
    const p = params.find(x => x.c === quiz.c);
    const link = r && quiz.c.fields.find(x => x.ref && main.fields.some(y => y.ref === x.ref));
    if (link) put(`if (!${quiz.v}.${link.name}?.equals(${r.v}.${main.fields.find(y => y.ref === link.ref).name})) ${E(404, `This ${spaced(quiz.c.record)} belongs to something else.`)}`);
    put(`const right = ${quiz.v}.${f.name}.filter((question, i) => question.${right} === ${given}[i]).length;`, `const score = Math.round((right / Math.max(1, ${quiz.v}.${f.name}.length)) * 100);`);
    if (pass) put(`const passed = score >= ${quiz.v}.${pass.name};`);
    if (store && r) {
      const path = isMap(store) ? `[\`${store.name}.\${${p.name}}\`]` : store.name;
      put(...updateLines(main, "saved", `${r.v}._id`, [["$max", `{ ${path}: score }`]], null, ""));
    }
    out.set("score", "score"); out.set("passed", "passed"); out.set("correct", "right");
    used.add(given);
    handledGuards.push(...stepsUsing(bp, ep).map(u => u.step.guard).filter(g => /score|pass/i.test(g)));
    const flow = stepsUsing(bp, ep)[0]?.flow;
    if (flow && !main.moves.length) decideNote(`Where the state of “${flow.name}” is kept`, `The flow has states such as ${flow.states.slice(0, 3).map(s => `“${s.name}”`).join(", ")}, but ${main.col.name} has no field for them.`, [flow.id, main.id]);
    return true;
  }

  /** A new key for machines: shown once, kept as a hash. */
  function rotation() {
    if (!/rotate|regenerate/.test(lastWord(ep)) && !/rotate/i.test(ep.summary)) return false;
    const r = lookup(main), f = main.fields.find(x => /hash/i.test(x.name) && /key|token|secret/i.test(x.name));
    const shown = wants.find(k => /key|token|secret/i.test(k) && typeof example[k] === "string" && !isDateKey(k));
    if (!r || !f || !shown) return false;
    const prefix = /^([a-z]+_[a-z]+_)/i.exec(example[shown])?.[1] || "key_";
    put(`const ${shown} = ${src.use(TOK, "createSecret")}(${quote(prefix)});`,
      `// Only the newest key and the one before it stay valid.`,
      isList(f) ? `${r.v}.${f.name} = [${src.use(TOK, "hashOf")}(${shown}), ...(${r.v}.${f.name} || [])].slice(0, 2);` : `${r.v}.${f.name} = ${src.use(TOK, "hashOf")}(${shown});`,
      `await ${r.v}.save();`);
    out.set(shown, shown);
    const until = wants.find(k => isDateKey(k) || /until|expires/i.test(k));
    if (until) { out.set(until, `${src.use(TIME, "minutesFromNow")}(1440)`); decideNote(`When the previous key stops working`, `The contract promises ${until}. The old key is kept until the next rotation, and 24 hours is shown as its end.`); }
    return true;
  }

  // ── Adding ────────────────────────────────────────────────────────────────
  /** The value a new record needs for one of its fields. */
  function valueFor(c, f, extra = {}) {
    const key = keys.find(k => is(k, f.name));
    if (key && !(c === facts.accounts && /^roles?$/.test(f.name) && auth)) { used.add(key); return key === f.name ? [f.name] : [f.name, key]; }
    if (f.name in extra) return extra[f.name] === undefined ? null : [f.name, extra[f.name]];
    if (c.status?.name === f.name) {
      const move = movesOf(facts, ep).find(m => m.c === c && m.to) || c.moves.find(m => !m.from && m.to);
      const said = isObject(example) && c.status.values.includes(example[f.name]) ? example[f.name] : null;
      return [f.name, quote(said || move?.to || c.status.values[0])];
    }
    if (f.ref) {
      const near = scope.find(r => r.c.id === f.ref && !r.list);
      if (near) return [f.name, `${near.v}._id`];
      if (f.ref === facts.accounts?.id && authed && (f.required || f === c.person)) return [f.name, "user.id"];
      const via = facts.cols.get(f.ref);
      if (via?.person && authed && f.required) return [f.name, `${ownRecord(via)}._id`];
      for (const r of scope) { const inner = r.c.fields.find(x => x.ref === f.ref); if (inner) return [f.name, `${r.v}.${inner.name}`]; }
    }
    if (/^idempotency/i.test(f.name)) { needsKey = true; return [f.name, "idempotencyKey"]; }
    if (/password/i.test(f.name)) { const p = keys.find(k => /password/i.test(k)); if (p) { used.add(p); return [f.name, `await ${src.use("server/src/platform/passwords.js", "hashPassword")}(${p})`]; } }
    if (f === c.expires) {
      const minutes = facts.minutes(c, ep);
      if (!minutes && !f.required) return null;
      if (!minutes) decideNote(`How long ${article(spaced(c.record))} ${spaced(c.record)} lasts`, `The blueprint has ${f.name} but no length of time. One day is used.`, [c.id]);
      return [f.name, `${src.use(TIME, "minutesFromNow")}(${minutes || 1440})`];
    }
    if (f === c.end && c.start) {
      const start = keys.find(k => is(k, c.start.name));
      const holder = scope.find(r => durationField(r.c));
      if (start && holder) { const d = durationField(holder.c); return [f.name, `${src.use(TIME, "addMinutes")}(${start}, ${holder.v}.${d.name}${durationMinutes(d) === 1 ? "" : ` * ${durationMinutes(d)}`})`]; }
    }
    if (f.name === "slug") { const t = keys.find(k => /^(title|name|displayName|storeName)$/i.test(k)); if (t) return [f.name, `await ${src.use(TOK, "freeSlug")}(${model(c)}, ${t})`]; }
    if (/^(code|reference|number)$/i.test(f.name) && f.unique) {
      const prefix = /^([A-Z]{2,4})-/.exec(String(wants.length ? example[f.name] : ""))?.[1];
      return [f.name, `${src.use(TOK, "createCode")}(${prefix ? quote(prefix) : ""})`];
    }
    if (isDate(f) && f.required) return [f.name, "new Date()"];
    if (f === c.history) return [f.name, `[{ status: ${quote(movesOf(facts, ep).find(m => m.c === c && m.to)?.to || c.status?.values[0] || "created")}, ${elementKeys(f).find(k => k !== "status")}: new Date() }]`];
    if (isList(f)) return f.required ? [f.name, "[]"] : null;
    if (!f.required) return null;
    const values = allowedValues(f);
    if (values) {
      if (!/^roles?$/.test(f.name)) decideNote(`The first ${spaced(f.name)} of a new ${spaced(c.record)}`, `${f.name} is required, but the request does not send it. “${values[0]}” is used.`, [c.id]);
      return [f.name, quote(values[0])];
    }
    if (/^\[|^array/i.test(f.type)) return [f.name, "[]"];
    const type = fieldJsonType(f);
    return [f.name, missingInput(c, f, type)];
  }
  function missingInput(c, f, type) {
    const standIn = type === "number" ? 0 : type === "boolean" ? false : type === "string" ? "not set" : {};
    const d = decide({ title: `Where ${f.name} of ${article(spaced(c.record))} ${spaced(c.record)} comes from`, text: `${c.col.name}.${f.name} is required, but neither the request nor a linked record provides it.`, refs: [ep.id, c.id], file: policyFile(resourceOf(bp, ep).name), fn: `${camel(f.name)}For${c.record}` });
    const name = `${camel(f.name)}For${c.record}`;
    policy.add({ name, about: d.title, id: d.id, params: "_context", value: literal(standIn), refs: [ep.id, c.id] });
    return `${src.use(policy.path, name)}({ ${[authed ? "user" : null, ...scope.filter(r => !r.list).map(r => r.v)].filter(Boolean).join(", ")} })`;
  }

  function inserting() {
    const lines = copyLines();
    guards();
    const outside = outsideCalls(bp, ep).map(o => facts.integrations.find(i => i.module.component === ep.component && i.module.methods.some(m => m.connection === o.connection)) && { ...o, i: facts.integrations.find(i => i.module.component === ep.component && i.module.methods.some(m => m.connection === o.connection)) }).filter(Boolean);
    const stock = outside.find(o => o.i.does === "stock") || (lines && integration("stock") && { i: integration("stock") });
    if (stock && lines) { put(`await ${useCall(stock.i)}(${lines.name});`); handledGuards.push(/stock/i); }
    // A second good answer that leads to a payment page: free things are added at once, paid ones after paying.
    const other = (ep.responses || []).find(r => r !== ok && r.status > 200 && r.status < 300 && isObject(parseBody(r.body)) && Object.keys(parseBody(r.body)).some(k => OUTPUTS.checkout[k]));
    const pay = outside.find(o => o.i.does === "payments") || (integration("payments") && other ? { i: integration("payments") } : null);
    if (other && pay) {
      const priced = scope.find(r => !r.list && r.c.fields.some(f => MONEY.test(f.name) && fieldJsonType(f) === "number"));
      const price = priced?.c.fields.find(f => MONEY.test(f.name) && fieldJsonType(f) === "number");
      if (priced) {
        const back = keys.find(k => /return|redirect|success.*url/i.test(k));
        if (back) used.add(back);
        const shape = Object.keys(parseBody(other.body)).map(k => [k, OUTPUTS.checkout[k] ? `checkout.${OUTPUTS.checkout[k]}` : "null"]);
        put(`if (${priced.v}.${price.name} > 0) {`,
          ...indent(objectLines([["amountCents", `${priced.v}.${price.name}`], ["description", priced.c.label ? `${priced.v}.${priced.c.label.name}` : quote(priced.c.record)], ...(back ? [["returnUrl", back]] : []), ["reference", `\`${priced.c.v}:\${${priced.v}.id}:\${user.id}\``]], `const checkout = await ${useCall(pay.i)}(`, ");")),
          `  return new ${src.use(ERR, "Answer")}(${other.status}, ${literalObject(shape)});`, `}`);
        meta.alternatives.push({ status: other.status, when: { c: priced.c.id, field: price.name, value: 0 } });
        decideNote(`What happens after the payment page`, `Paying opens a page at ${pay.i.target.name}, but no webhook in the blueprint reports that the payment arrived. Until there is one, a paid ${spaced(main.record)} is not added.`, [ep.id, pay.i.target.id]);
      }
    }
    gap();
    const c = main;
    const extra = {};
    if (lines) {
      extra[c.lines.name] = lines.name;
      const total = c.fields.find(f => /total|amount/i.test(f.name) && fieldJsonType(f) === "number");
      if (total && lines.price) { put(`const ${total.name} = ${lines.name}.reduce((sum, line) => sum + line.${lines.qty} * line.${lines.price}, 0);`); extra[total.name] = total.name; out.set(total.name, total.name); }
    }
    const entries = c.fields.map(f => valueFor(c, f, extra)).filter(Boolean);
    const clash = conflictOf(bp, ep) || (() => { const u = [...(c.col.indexes || []).filter(ix => ix.unique).map(ix => ix.fields)].find(fs => fs.every(f => entries.some(([n]) => n === f))) || c.fields.filter(f => f.unique && f.ref).map(f => [f.name])[0]; return u ? { collection: c.col, fields: u } : null; })();
    const v = varFor(c);
    overlap(c, entries);
    const undo = stock && lines;
    if (clash?.collection.id === c.id) {
      const text = declared(409)?.description || `There is already ${article(spaced(c.record))} ${spaced(c.record)} with the same ${clash.fields.map(spaced).join(" and ")}.`;
      const r = repo(c, "insert");
      put(`let ${v};`, `try {`,
        ...indent(objectLines(entries, `${v} = await ${r ? r.call : `${model(c)}.create`}(`, ");")),
        `} catch (error) {`,
        ...(undo ? [`  await ${src.use(stock.i.module.file, "releaseStock")}(${lines.name});`] : []),
        `  if (${src.use(REC, "isDuplicate")}(error)) ${E(409, text)}`, `  throw error;`, `}`);
      scope.unshift({ v, c });
      handledGuards.push(/free|available|taken|unique|already/i);
      meta.clash = clash.fields;
    } else insert(c, v, entries);
    if (undo) meta.stock = { c: stock.i.stock.c, field: stock.i.stock.field.name };
    gap();
    // Payment for what was just added.
    const amount = c.fields.find(f => /total|amount|price/i.test(f.name) && fieldJsonType(f) === "number");
    if (pay && !other && amount) {
      const pm = keys.find(k => /payment ?method/i.test(k)); if (pm) used.add(pm);
      put(...objectLines([["amountCents", `${v}.${amount.name}`], ...(pm ? [["paymentMethodId", pm]] : []), ["reference", `${v}.id`]], `const payment = await ${useCall(pay.i)}(`, ");"));
      for (const [k, x] of Object.entries(OUTPUTS.payments)) if (wants.includes(k)) out.set(k, `payment.${x}`);
      meta.paid = "payment";
    }
    for (const w of writes.slice(1)) secondWrite(w, v, meta.paid);
    emptied(lines);
    after(v, c);
  }
  /**
   * A unique start time stops two bookings at the same minute. Two of different
   * lengths can still overlap, so the time between start and end is checked too.
   */
  function overlap(c, entries, self = null) {
    const rule = (c.col.indexes || []).find(ix => ix.unique && c.start && c.end && ix.fields.includes(c.start.name) && ix.fields.length > 1);
    const start = entries.find(([n]) => n === c.start?.name), end = entries.find(([n]) => n === c.end?.name);
    if (!rule || !start || !end?.[1]) return;
    const ended = (c.status?.values || []).filter(x => /cancel|expired|no_?show|reject|declin/i.test(x));
    const others = rule.fields.filter(f => f !== c.start.name).map(f => (self ? [f, `${self}.${f}`] : entries.find(([n]) => n === f))).filter(Boolean);
    put(`const ${c.end.name} = ${end[1]};`);
    end.length = 1;
    const filter = [...(self ? [["_id", `{ $ne: ${self}._id }`]] : []), ...others, ...(ended.length ? [[c.status.name, `{ $nin: ${literal(ended)} }`]] : []), [c.start.name, `{ $lt: ${c.end.name} }`], [c.end.name, `{ $gt: ${start[1] || start[0]} }`]];
    put(...objectLines(filter, `const overlapping = await ${model(c)}.exists(`, ");"), `if (overlapping) ${E(409, declared(409)?.description || "This time is taken.")}`, "");
    if (!self) {
      const hours = scope.find(r => r.c.fields.some(f => isList(f) && ["day", "start", "end"].every(k => elementKeys(f).includes(k))));
      if (hours) decideNote(`Whether ${article(spaced(c.record))} ${spaced(c.record)} must fall inside working hours`, `Open times are worked out from the hours of the ${spaced(hours.c.record)}, but the blueprint does not say that a request outside them is refused. It is accepted.`, [ep.id, hours.c.id]);
    }
  }
  /** An order takes its lines from the cart, with what else it stores about each product. */
  function copyLines() {
    if (!main.lines) return null;
    const from = scope.find(r => r.c !== main && r.c.lines);
    if (!from) return null;
    const have = elementKeys(from.c.lines), need = elementKeys(main.lines);
    const id = have.find(k => /id$/i.test(k));
    const product = [...facts.cols.values()].find(c => id && is(id, `${c.record}Id`));
    const missing = need.filter(k => !have.includes(k));
    const name = main.lines.name;
    put(`if (!${from.v}.${from.c.lines.name}.length) ${E(bad, `The ${spaced(from.c.record)} is empty.`)}`);
    if (missing.length && product && missing.every(k => product.fields.some(f => f.name === k))) {
      const field = missing[0];
      put(...missing.map(k => `const ${pluralOf(k)} = await ${src.use(REC, "valuesOf")}(${model(product)}, ${from.v}.${from.c.lines.name}.map(line => line.${id}), ${quote(k)});`));
      put(`const ${name} = ${from.v}.${from.c.lines.name}.map(line => ({ ...line, ${missing.map(k => `${k}: ${pluralOf(k)}.get(String(line.${id}))`).join(", ")} }));`);
      void field;
    } else put(`const ${name} = ${from.v}.${from.c.lines.name}.map(line => ({ ...line }));`);
    return { name, from, qty: need.find(k => /^(qty|quantity)$/i.test(k)), price: need.find(k => MONEY.test(k)) };
  }
  function emptied(lines) {
    if (!lines || !lines.from.c.single) return;
    put(`await ${model(lines.from.c)}.updateOne({ _id: ${lines.from.v}._id }, { $set: { ${lines.from.c.lines.name}: [] } });`);
  }
  /** Another collection the same request writes: the payment that belongs to the order. */
  function secondWrite(w, v, paid) {
    const c = w.c;
    if (c === main || (w.op === "update" && c.lines && scope.some(r => r.c === c))) return;
    const amount = c.fields.find(f => /amount|total/i.test(f.name) && fieldJsonType(f) === "number");
    const mainAmount = main.fields.find(f => /total|amount|price/i.test(f.name) && fieldJsonType(f) === "number");
    const provider = c.fields.find(f => /(intent|payment|provider|external|charge|transaction).*id$/i.test(f.name) && !f.ref);
    if (w.op === "insert") {
      const extra = { ...(amount && mainAmount ? { [amount.name]: `${v}.${mainAmount.name}` } : {}), ...(provider && paid ? { [provider.name]: `${paid}.id` } : {}) };
      const entries = c.fields.map(f => valueFor(c, f, extra)).filter(Boolean);
      const r = repo(c, "insert");
      put(...objectLines(entries, `await ${r ? r.call : `${model(c)}.create`}(`, ");"));
      return;
    }
    const link = c.fields.find(f => f.ref === main.id);
    if (w.op === "update" && link && c.status) {
      const said = c.status.values.find(s => (/refund/i.test(words) ? /refund/i : /cancel/i).test(s));
      if (said) put(`await ${model(c)}.updateMany({ ${link.name}: ${v}._id }, { $set: { ${c.status.name}: ${quote(said)} } });`);
    }
  }

  // ── Changing ──────────────────────────────────────────────────────────────
  function updating() {
    const c = main;
    const r = lookup(c);
    if (!r) {
      if (c.person && authed) { ownSingle(); L.pop(); scope.pop(); const v = varFor(c); put(`const ${v} = await ${src.use(ACC, "mine")}(${model(c)}, ${quote(c.person.name)}, user, ${quote(spaced(c.record))});`); scope.push({ v, c }); return change(v, c); }
      return undecidedRequest();
    }
    change(r.v, c);
  }
  function change(v, c) {
    const moves = movesOf(facts, ep).filter(m => m.c === c && m.to);
    const choice = keys.find(k => typeof body[k] === "string" && moves.length > 1 && moves.some(m => is(m.event, body[k])));
    const events = [...new Set(moves.filter(m => m.from).map(m => m.event))];
    const flow = moves[0]?.flow;
    let status = null, where = null;
    if (c.status && moves.length) {
      src.use(flowFile(flow), movesName(flow));
      const S = `${v}.${c.status.name}`;
      if (choice) {
        used.add(choice);
        put(`${src.use("server/src/platform/states.js", "assertMove")}(${movesName(flow)}, ${choice}, ${S}, ${quote(spaced(c.record))});`);
        status = `${movesName(flow)}.find(move => move.event === ${choice}).to`;
        where = `{ ${c.status.name}: { $in: ${src.use("server/src/platform/states.js", "statesBefore")}(${movesName(flow)}, ${choice}) } }`;
        meta.choices = { [choice]: events };
      } else if (events.length) {
        const own = moves.filter(m => m.from);
        const targets = [...new Set(own.map(m => m.to))];
        put(`${src.use("server/src/platform/states.js", "assertMove")}(${movesName(flow)}, ${quote(own[0].event)}, ${S}, ${quote(spaced(c.record))});`);
        if (targets.length === 1 && !own.every(m => m.from === m.to)) status = quote(targets[0]);
        where = `{ ${c.status.name}: { $in: ${src.use("server/src/platform/states.js", "statesBefore")}(${movesName(flow)}, ${quote(own[0].event)}) } }`;
      }
      const froms = moves.filter(m => m.from).map(m => m.from);
      meta.from = froms.length ? { c: c.id, field: c.status.name, value: froms[0], states: froms, wrong: c.status.values.find(s => !froms.includes(s)) || null } : null;
    } else if (c.status && isObject(example) && c.status.values.includes(example[c.status.name]) && !keys.some(k => is(k, c.status.name)) && ep.method === "POST") {
      status = quote(example[c.status.name]);
      decideNote(`From which states ${article(spaced(c.record))} ${spaced(c.record)} can become ${example[c.status.name]}`, `The answer shows ${c.status.name} “${example[c.status.name]}”, but no flow says which states come before it. Every state is accepted.`, [ep.id, c.id]);
    }
    if (c.expires && (declared(410) || moves.some(m => m.c === c && /expire|hold/i.test(`${m.fromState} ${m.guard}`)))) {
      put(`if (${src.use(TIME, "isPast")}(${v}.${c.expires.name})) ${E(410, say(410, `This ${spaced(c.record)} has expired.`))}`);
      meta.expiry = { c: c.id, field: c.expires.name };
    }
    // A cancellation window: a number of hours kept with the business.
    const rules = ops.map(o => o.c).find(x => windowField(x) && x !== c);
    const wantsWindow = declared(422, 409, 403) && /window|policy|deadline|notice|within/i.test(words);
    if (rules && c.start && wantsWindow) {
      if (!lookup(rules)) related(rules, true);
      const holder = lookup(rules);
      const f = windowField(rules);
      if (holder) {
        const answer = failures.find(x => /window|policy|deadline|late/i.test(x.description)) || declared(422, 409, 403);
        put(`if (${src.use(TIME, "minutesUntil")}(${v}.${c.start.name}) < ${holder.v}.${f.name}${windowMinutes(f) === 1 ? "" : ` * ${windowMinutes(f)}`}) ${E(answer.status, answer.description || "It is too late for this.")}`);
        handledGuards.push(/window|policy|deadline/i);
        meta.window = { c: c.id, field: c.start.name, status: answer.status };
      }
    }
    for (const o of ops) if (o.c && !lookup(o.c) && o.op === "read" && o.c !== c && !scope.some(r => r.c === o.c)) related(o.c, true);
    // Input that may point at someone else's record was checked above. Now the values that are stored.
    const set = [], push = [], addTo = [];
    const embedded = c.fields.find(f => isList(f) && keys.length && keys.every(k => elementKeys(f).includes(k)) && !keys.some(k => is(k, f.name)));
    if (embedded) { push.push([embedded.name, literalObject(keys.map(k => [k]))]); keys.forEach(k => used.add(k)); }
    else for (const key of keys) {
      const f = c.fields.find(x => is(x.name, key));
      if (f && !(c.status?.name === f.name && status)) { set.push(key === f.name ? [f.name] : [f.name, key]); used.add(key); }
    }
    const movedStart = c.start && c.end && keys.some(k => is(k, c.start.name)) && !keys.some(k => is(k, c.end.name));
    if (movedStart) set.push([c.end.name, `${src.use(TIME, "addMinutes")}(${keys.find(k => is(k, c.start.name))}, (${v}.${c.end.name} - ${v}.${c.start.name}) / 60000)`]);
    // `/enrolments/:id/lessons/:lessonId/complete` adds the lesson to the finished ones.
    for (const p of params.filter(x => !x.c && !used.has(x.name))) {
      const f = c.fields.find(x => isList(x) && norm(x.name).includes(norm(p.name.replace(/id$/i, ""))));
      if (f && ep.method !== "DELETE") { addTo.push([f.name, p.name]); used.add(p.name); }
    }
    const timer = !status || /mute|snooze|pause/i.test(ep.path) ? keys.find(k => /^(minutes|hours|days|duration)$/i.test(k)) : null;
    if (timer && !used.has(timer)) decideNote(`When “${methodName()}” ends`, `The request sends ${timer}, but ${c.col.name} has no field to keep the end time.`, [ep.id, c.id]);
    if (timer) used.add(timer);

    guards({ v, c });
    // Money: a payment before the change, or a refund with it.
    const refunding = /refund/i.test(words);
    const pays = integration("payments") || (refunding ? facts.integrations.find(i => i.does === "payments") : null);
    let undo = null, paidLater = null;
    if (pays && refunding) paidLater = { refund: true };
    else if (pays && outsideCalls(bp, ep).some(o => pays.module.methods.some(m => m.connection === o.connection))) {
      const all = scope.filter(r => !r.list).flatMap(r => r.c.fields.filter(f => MONEY.test(f.name) && fieldJsonType(f) === "number").map(f => ({ r, f })));
      const best = all.sort((a, b) => sharedWords(b.f.name, words).length - sharedWords(a.f.name, words).length)[0];
      const pm = keys.find(k => /payment ?method/i.test(k)); if (pm) used.add(pm);
      if (best) {
        const A = `${best.r.v}.${best.f.name}`;
        put("", `let payment = null;`, `if (${A} > 0) {`,
          ...indent(objectLines([["amountCents", A], ...(pm ? [["paymentMethodId", pm]] : []), ["reference", `${v}.id`]], `payment = await ${useCall(pays)}(`, ");")),
          `  if (payment.status === "failed") ${E(declared(402) ? 402 : 502, say(402, "The payment did not go through."))}`, `}`);
        for (const [k, x] of Object.entries(OUTPUTS.payments)) if (wants.includes(k)) out.set(k, `payment?.${x} ?? null`);
        undo = `if (payment) await ${useCall(pays, refundName)}({ reference: ${v}.id });`;
        handledGuards.push(/deposit|payment|paid|captured|charge/i);
      }
    }
    outputsFrom(v);
    gap();
    if (status) set.unshift([c.status.name, status]);
    if (status && !choice && c.expires && /hold/i.test(c.expires.name) && /hold|held/i.test(String(meta.from?.value))) meta.unset = c.expires.name;
    if (status && c.history) push.push([c.history.name, `{ status: ${status}, ${elementKeys(c.history).find(k => k !== "status")}: new Date() }`]);
    if (movedStart && !(ep.method === "PATCH" && keys.length > 1)) overlap(c, set, v);
    // Fields that were not sent stay as they are.
    const partial = ep.method === "PATCH" && keys.length > 1 && set.length > 1;
    if (partial && movedStart) { const i = set.findIndex(([n]) => n === c.end.name); const start = keys.find(k => is(k, c.start.name)); set[i][1] = `${start} && ${set[i][1]}`; }
    const changes = [set.length ? ["$set", partial ? `${src.use(REC, "only")}(${literalObject(set)})` : literalObject(set)] : null, push.length ? ["$push", literalObject(push)] : null, addTo.length ? ["$addToSet", literalObject(addTo)] : null, meta.unset ? ["$unset", `{ ${meta.unset}: 1 }`] : null].filter(Boolean);
    if (!changes.length) {
      decidedElsewhere(v, c);
      return;
    }
    const clash = conflictOf(bp, ep);
    const saved = "updated";
    const lines = updateLines(c, saved, `${v}._id`, changes, where);
    if (clash?.collection.id === c.id) {
      const text = declared(409)?.description || `There is already ${article(spaced(c.record))} ${spaced(c.record)} with the same ${clash.fields.map(spaced).join(" and ")}.`;
      lines[0] = lines[0].replace(`const ${saved} = `, `${saved} = `);
      put(`let ${saved};`, `try {`, ...indent(lines), `} catch (error) {`, `  if (${src.use(REC, "isDuplicate")}(error)) ${E(409, text)}`, `  throw error;`, `}`);
      handledGuards.push(/free|available|taken/i);
      meta.clash = clash.fields;
    } else put(...lines);
    if (where) put(...(undo
      ? [`if (!${saved}) {`, `  ${undo}`, `  ${E(409, `The ${spaced(c.record)} changed in the meantime. Load it again.`)}`, `}`]
      : [`if (!${saved}) ${E(409, `The ${spaced(c.record)} changed in the meantime. Load it again.`)}`]));
    scope.unshift({ v: saved, c });
    if (paidLater) {
      const amount = keys.find(k => MONEY.test(k)); if (amount) used.add(amount);
      const flag = wants.find(k => /refund/i.test(k) && typeof example[k] === "boolean");
      const pay = `${flag ? "const { refunded } = " : ""}await ${useCall(pays, refundName)}({ reference: ${v}.id${amount ? (amount === "amountCents" ? ", amountCents" : `, amountCents: ${amount}`) : ""} })`;
      if (status) put(`${pay}.catch(async (error) => {`, `  // The money stayed where it was, so the ${spaced(c.record)} goes back to its old state.`, `  await ${model(c)}.updateOne({ _id: ${v}._id }, { $set: { ${c.status.name}: ${v}.${c.status.name} } });`, `  throw error;`, `});`);
      else put(`${pay};`);
      for (const o of ops) { const back = o.c !== c && o.c?.status?.values.find(x => /refund/i.test(x)); const link = back && o.c.fields.find(f => f.ref === c.id); if (link && !writes.some(w => w.c === o.c)) put(`await ${model(o.c)}.updateMany({ ${link.name}: ${v}._id }, { $set: { ${o.c.status.name}: ${quote(back)} } });`); }
      if (flag) out.set(flag, "refunded");
    }
    for (const w of writes.slice(1)) secondWrite(w, saved);
    after(saved, c);
  }
  function deleting() {
    const r = lookup(main);
    if (!r) return undecidedRequest();
    const m = repo(main, "delete");
    put(`await ${m ? `${m.call}(${r.v}._id)` : `${model(main)}.deleteOne({ _id: ${r.v}._id })`};`);
    meta.deleted = true;
    after(r.v, main);
  }

  /** Services whose answer the contract promises, even when another part of the system holds the connection. */
  function outputsFrom(v) {
    for (const [kind, map] of Object.entries(OUTPUTS)) {
      const promised = wants.filter(k => map[k] && !out.has(k) && !main?.fields.some(f => is(f.name, k)));
      if (!promised.length) continue;
      const i = facts.integrations.find(x => x.does === (kind === "checkout" ? "payments" : kind) && callKind(x) === kind && x.module.component === ep.component) || facts.integrations.find(x => callKind(x) === kind && !x.next);
      if (!i) continue;
      const args = kind === "shipping" ? [["carrier", keys.includes("carrier") ? "carrier" : `"default"`], ["reference", `${v}.id`]]
        : kind === "video" ? [["reference", keys.filter(k => /id$/i.test(k)).length ? `[${keys.filter(k => /id$/i.test(k)).join(", ")}].join(":")` : `${v}.id`]]
        : kind === "storage" ? [["key", `\`${main?.col.name || "files"}/\${${v}.id}\``]]
        : [["amountCents", "0"], ["reference", `${v}.id`]];
      if (keys.includes("carrier") && kind === "shipping") used.add("carrier");
      if (kind === "video") keys.filter(k => /id$/i.test(k)).forEach(k => used.add(k));
      put(...objectLines(args, `const ${kind} = await ${useCall(i)}(`, ");"));
      promised.forEach(k => out.set(k, `${kind}.${map[k]}`));
      if (i.module.component !== ep.component) i.inRequest = true;
      if (i.module.component !== ep.component) decideNote(`${i.target.name} is called while the caller waits`, `The answer has to contain ${promised.join(" and ")}, which only ${i.target.name} knows. The design hands this work to ${facts.bp.components.find(c => c.id === i.module.component)?.name}, so the call was moved into the request.`, [ep.id, i.target.id], "adaptation");
      if (kind === "shipping") decideNote("The addresses and weight of a parcel", `${i.target.name} needs a shipment with both addresses and a weight. The blueprint stores neither.`, [ep.id, main?.id]);
      const unsaved = promised.filter(k => main && !main.fields.some(f => is(f.name, k)) && !/secret|url/i.test(k));
      if (unsaved.length && kind !== "video") decideNote(`Whether ${unsaved.join(" and ")} is kept`, `It is part of the answer, but ${main.col.name} has no field for it, so it cannot be looked up later.`, [ep.id, main.id]);
    }
  }

  /** Rules a flow or the contract mentions that nothing in the blueprint can check. */
  function guards(subject = null) {
    const moves = stepsUsing(bp, ep).map(u => u.step).filter(t => t.guard);
    const stockHere = integration("stock") && (main?.lines || /stock/i.test(words));
    const covered = (g) => handledGuards.some(h => (h instanceof RegExp ? h.test(g) : h === g))
      || (stockHere && /stock/i.test(g)) || (conflictOf(bp, ep) && /free|available|taken|unique/i.test(g))
      || (/deposit|payment|captured/i.test(g) && outsideCalls(bp, ep).length > 0) || (/window|policy/i.test(g) && meta.window);
    const open = moves.filter(t => !covered(t.guard));
    // On an administrator's request the guard describes their own judgement.
    if (ep.auth === "admin") return;
    const answer = failures.find(r => [422, 403, 409].includes(r.status) && !/valid|input|not your|taken|stock|already|exist|window|policy/i.test(r.description) && r.status !== 403);
    if (!open.length && !answer) return;
    const text = open.length ? open.map(t => t.guard).join(", or ") : answer.description;
    const name = `may${pascal(methodName())}`;
    const status = answer?.status || 409;
    const d = decide({ title: `When ${spaced(methodName())} is allowed`, text: `The blueprint says “${text}”, but not how to check it with the stored data.`, refs: [ep.id, ...new Set(stepsUsing(bp, ep).map(u => u.flow.id))], file: policy.path, fn: name });
    policy.add({ name, about: `${text.charAt(0).toUpperCase()}${text.slice(1)}?`, id: d.id, question: d.title, params: "_context", value: "true", refs: [ep.id] });
    put(`if (!${src.use(policy.path, name)}({ ${contextNames()} })) ${E(status, answer?.description || `This is not possible yet. Condition: ${text}.`)}`);
    void subject;
  }
  function contextNames() { return [authed ? "user" : null, ...scope.filter((r, i, a) => a.findIndex(x => x.v === r.v) === i).map(r => r.v), ...keys.filter(k => !scope.some(r => r.v === k))].filter(Boolean).join(", "); }
  function methodName() { return method.name; }

  /** Work that follows a change: jobs for the background worker, and steps a flow takes on its own. */
  function after(v, c) {
    for (const o of outsideCalls(bp, ep)) {
      const i = facts.integrations.find(x => x.module.component === ep.component && x.module.methods.some(m => m.connection === o.connection));
      if (!i || i.does !== "queue") continue;
      const m = i.module.methods.find(x => x.connection === o.connection);
      const text = `${m.name} ${m.summary}`;
      if (c.start && /remind/i.test(text)) continue;
      // Some messages belong to a later step of the flow, such as order.paid. They are sent when it is reached.
      const q = facts.queues.find(x => x.integration === i && x.method === m);
      if ([...facts.cols.values()].some(x => x.moves.some(y => !y.endpoint && /publish|enqueue|queue|hand/i.test(`${y.event} ${y.action}`) && (sharedWords(`${y.action} ${y.event}`, text).length || norm(y.action).includes(norm(q?.topic)))))) continue;
      put(`await ${useCall(i, m.name)}({ ${c.v}Id: ${v}.id });`);
    }
    // A reminder is planned once the appointment is certain, and again when it moves.
    const remind = c.start && facts.integrations.find(i => i.does === "queue" && i.module.component === ep.component && i.module.methods.some(m => /remind/i.test(`${m.name} ${m.summary}`)));
    const certain = c.moves.length ? /confirm|book|accept|approv|schedul/i.test(status(c) || "") : mainOp === "insert";
    const moved = keys.some(k => c.start && is(k, c.start.name)) && mainOp === "update";
    if (remind && (certain || moved)) put(`await ${useCall(remind, remind.module.methods.find(m => /remind/i.test(`${m.name} ${m.summary}`)).name)}({ ${c.v}Id: ${v}.id, plannedFor: ${v}.${c.start.name} }, { runAt: ${src.use(TIME, "addMinutes")}(${v}.${c.start.name}, -${reminderLead()}) });`);
    const next = nextStep(c);
    if (next) publishNext(next, v, c);
    // Stored copies of public pages are out of date now.
    const cached = facts.integrations.find(i => i.does === "cache" && i.module.component === ep.component);
    if (cached && facts.bp.endpoints.some(e => e.method === "GET" && e.auth === "public" && e.component === ep.component && (e.collections || []).includes(c.id))) put(`${src.use("server/src/platform/cache.js", "forget")}(${quote(`${kebabOf(cached.module.methods[0].name)}:`)});`);
  }
  function status(c) { return movesOf(facts, ep).find(m => m.c === c && m.to)?.to; }
  function reminderLead() {
    const said = [...bp.requirements || [], ...bp.workflows || []].map(x => `${x.title || x.name} ${x.description}`).find(t => /remind/i.test(t) && /(\d+)\s*(h|hour|min|day)/i.test(t));
    const m = said && /(\d+)\s*(hours?|h|minutes?|min|days?)\b/i.exec(said);
    return m ? Number(m[1]) * (/^h/i.test(m[2]) ? 60 : /^d/i.test(m[2]) ? 1440 : 1) : 1440;
  }
  function nextStep(c, state = status(c)) {
    return state ? c.moves.find(m => m.from === state && m.to && m.to !== state && !m.endpoint && !m.guard && /publish|enqueue|queue|hand/i.test(`${m.event} ${m.action}`)) || null : null;
  }
  function publishNext(next, v, c, pad = "") {
    const q = facts.queues.find(x => sharedWords(`${next.action} ${next.event}`, `${x.method.name} ${x.method.summary}`).length || norm(next.action).includes(norm(x.topic)));
    if (!q) return false;
    put(...[`await ${useCall(q.integration, q.method.name)}({ ${c.v}Id: ${v}.id });`,
      `await ${model(c)}.updateOne({ _id: ${v}._id, ${c.status.name}: ${quote(next.from)} }, { $set: { ${c.status.name}: ${quote(next.to)} }${c.history ? `, $push: { ${c.history.name}: { status: ${quote(next.to)}, ${elementKeys(c.history).find(k => k !== "status")}: new Date() } }` : ""} });`].map(l => pad + l));
    return true;
  }

  // ── Webhooks ──────────────────────────────────────────────────────────────
  function webhook() {
    const sender = facts.integrations.find(i => i.target && norm(ep.path).includes(norm(i.target.name).slice(0, 6)))?.target || bp.components.find(c => c.kind === "external" && norm(ep.path).includes(norm(c.name.split(" ")[0])));
    const pay = ops.map(o => o.c).find(c => c?.status && c.fields.some(f => /(intent|payment|provider|external|charge|transaction).*id$/i.test(f.name) && !f.ref));
    keys.forEach(k => used.add(k));
    const steps = [...facts.cols.values()].flatMap(c => c.moves.map(m => ({ ...m, c }))).filter(m => m.endpoint === ep.id);
    if (pay && steps.length && facts.col(pay.fields.find(f => steps.some(s => s.c.id === f.ref))?.ref) && keys.includes("type") && keys.includes("data")) {
      const id = pay.fields.find(f => /(intent|payment|provider|external|charge|transaction).*id$/i.test(f.name) && !f.ref);
      const link = pay.fields.find(f => steps.some(s => s.c.id === f.ref));
      const order = facts.col(link?.ref);
      const event = (e) => (/succe|paid|complete/i.test(e) ? "payment_intent.succeeded" : /fail|declin/i.test(e) ? "payment_intent.payment_failed" : /refund/i.test(e) ? "charge.refunded" : e);
      const own = (e) => pay.status.values.find(s => (/succe|paid/i.test(e) ? /succe|paid/i : /fail|declin/i.test(e) ? /fail/i : /refund/i).test(s));
      const table = [...new Map(steps.map(s => [event(s.event), s])).entries()];
      const flow = steps[0].flow;
      const top = [`/** What each event from ${sender?.name || "the service"} means for a payment and its ${spaced(order.record)}. */`, `const EVENTS = {`,
        ...table.map(([name, s], i) => `  ${quote(name)}: { ${pay.v}: ${quote(own(s.event))}, step: ${quote(s.event)}${s.to ? `, ${order.v}: ${quote(s.to)}` : ""} }${i < table.length - 1 ? "," : ""}`), `};`, ""];
      meta.top = top;
      const O = order.v;
      put(`const change = EVENTS[type];`, `if (!change) return ${literalObject(wants.map(k => [k, "true"]))};`, "",
        `const ${pay.v} = await ${model(pay)}.findOneAndUpdate({ ${id.name}: data?.object?.id }, { $set: { ${pay.status.name}: change.${pay.v} } }, { returnDocument: "after" });`,
        `if (${pay.v} && change.${O}) {`,
        `  const ${O} = await ${(repo(order, "update") || {}).call ? `${repo(order, "update").call}(${pay.v}.${link.name}, ` : `${model(order)}.findOneAndUpdate({ _id: ${pay.v}.${link.name}, `}${repo(order, "update") ? "" : `${order.status.name}: { $in: ${src.use("server/src/platform/states.js", "statesBefore")}(${src.use(flowFile(flow), movesName(flow))}, change.step) } }, `}{`,
        `    $set: { ${order.status.name}: change.${O} }${order.history ? `, $push: { ${order.history.name}: { status: change.${O}, ${elementKeys(order.history).find(k => k !== "status")}: new Date() } }` : ""}`,
        repo(order, "update") ? `  }, { ${order.status.name}: { $in: ${src.use("server/src/platform/states.js", "statesBefore")}(${src.use(flowFile(flow), movesName(flow))}, change.step) } });` : `  }, { returnDocument: "after" });`);
      const done = steps.find(s => s.to);
      const next = done && nextStep(order, done.to);
      if (next) {
        put(`  if (${O}?.${order.status.name} === ${quote(done.to)}) {`);
        const at = L.length;
        if (!publishNext(next, O, order, "    ")) L.splice(at - 1, 1); else put(`  }`);
      }
      put(`}`);
      meta.webhook = { sender, body: { type: table[0][0], data: { object: { id: { of: pay.id, field: id.name } } } } };
      wants.forEach(k => typeof example[k] === "boolean" && out.set(k, "true"));
      return;
    }
    const name = `apply${pascal(sender?.name || "Webhook")}Event`;
    const d = decide({ title: `What an event from ${sender?.name || "the outside service"} changes`, text: `The webhook is received, checked and answered. Which record it is about and what changes is not in the blueprint.${main ? ` It is linked to ${main.col.name}.` : ""}`, refs: [ep.id, main?.id], file: policy.path, fn: name });
    policy.add({ name, about: `Applies one event from ${sender?.name || "the outside service"}.`, id: d.id, question: d.title, params: "_event", value: "null", refs: [ep.id], async: true });
    put(`await ${src.use(policy.path, name)}({ ${keys.join(", ")} });`);
    meta.webhook = { sender };
    wants.forEach(k => typeof example[k] === "boolean" && out.set(k, "true"));
  }

  // ── Accounts ──────────────────────────────────────────────────────────────
  function signIn(kind) {
    const c = facts.accounts, v = "account";
    const email = keys.find(k => /email|username|phone/i.test(k));
    const password = keys.find(k => /password/i.test(k));
    const hash = c.fields.find(f => /password/i.test(f.name));
    meta.auth = kind;
    if (kind === "logout") return;
    if (kind === "signup") {
      const entries = c.fields.map(f => valueFor(c, f)).filter(Boolean);
      const r = repo(c, "insert");
      if (password && !hash) decideNote("Where passwords are kept", `The request sends a password, but ${c.col.name} has no field for it.`, [ep.id, c.id]);
      put(`let ${v};`, `try {`, ...indent(objectLines(entries, `${v} = await ${r ? r.call : `${model(c)}.create`}(`, ");")), `} catch (error) {`, `  if (${src.use(REC, "isDuplicate")}(error)) ${E(409, say(409, "This email address is already registered."))}`, `  throw error;`, `}`);
      keys.forEach(k => used.add(k));
      scope.push({ v, c });
      meta.session = v;
      return;
    }
    const f = c.fields.find(x => is(x.name, email || "")) || c.fields.find(x => x.name === "email");
    const r = email && repo(c, "read", `find${c.record}By${pascal(f?.name || "")}`);
    const at = f?.name === "email" ? `${email}.toLowerCase()` : email;
    put(`const ${v} = await ${r ? `${r.call}(${at})` : `${model(c)}.findOne({ ${f?.name || "email"}: ${at} })`};`);
    used.add(email);
    scope.push({ v, c });
    if (kind === "login") {
      if (hash) put(`if (!(await ${src.use("server/src/platform/passwords.js", "passwordMatches")}(${password || quote("")}, ${v}?.${hash.name})) || !${v}) ${E(401, say(401, "The email address or password is not right."))}`);
      else {
        const name = "passwordIsRight";
        const d = decide({ title: "How passwords are checked", text: `Signing in sends a password, but ${c.col.name} stores none. Add a field for a password hash, or sign in through another service.`, refs: [ep.id, c.id], file: policy.path, fn: name });
        policy.add({ name, about: "Is this the right password for the account?", id: d.id, question: d.title, params: "_context", value: "true", refs: [ep.id], async: true });
        put(`if (!${v} || !(await ${src.use(policy.path, name)}({ ${v}${password ? `, ${password}` : ""} }))) ${E(401, say(401, "The email address or password is not right."))}`);
      }
      if (password) used.add(password);
      meta.session = v;
      return;
    }
    put(`if (${v}) await ${src.use("server/src/platform/signInLinks.js", "sendSignInLink")}(${v});`, `// The answer is the same without an account, so nobody can find out who has one.`);
    meta.link = true;
  }

  function undecidedRequest() {
    const name = `run${pascal(methodName())}`;
    const d = decide({ title: `What “${ep.summary || `${ep.method} ${ep.path}`}” does`, text: `The contract is complete, but the blueprint does not say which record changes or how.`, refs: [ep.id], file: policy.path, fn: name });
    policy.add({ name, about: ep.summary || `${ep.method} ${ep.path}`, id: d.id, question: d.title, params: "_context", value: literal(standIn(example)), refs: [ep.id], async: true });
    keys.forEach(k => used.add(k));
    put(`return ${src.use(policy.path, name)}({ ${contextNames()} });`);
    meta.returned = true;
  }
  function decidedElsewhere(v, c) {
    decideNote(`What “${ep.summary || methodName()}” stores`, `Nothing in the request matches a field of ${c.col.name}.`, [ep.id, c.id]);
    scope.unshift({ v, c });
    after(v, c);
  }
  function decideNote(title, text, refs = [ep.id], kind = "decision") {
    decide({ title, text, refs, file: src.path, fn: method.name, kind });
  }
  function isDateKey(k) { return /(At|Utc|Date|Until|On|Time)$/.test(k) || /^\d{4}-\d\d-\d\dT/.test(String(isObject(example) ? example[k] : "")); }
  function kebabOf(s) { return s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase(); }
  function literalObject(entries) { return objectLines(entries).length === 1 ? objectLines(entries)[0] : `{ ${entries.map(([k, x]) => (x === undefined || x === k ? k : k.startsWith("...") ? k : `${/^[\w$]+$/.test(k) ? k : quote(k)}: ${x}`)).join(", ")} }`; }

  // ── The answer ────────────────────────────────────────────────────────────
  function done() {
    if (!meta.returned) answer();
    const unused = keys.filter(k => !used.has(k));
    if (unused.length && !meta.returned) decideNote(`What ${unused.join(" and ")} ${unused.length > 1 ? "are" : "is"} for`, `The request sends ${unused.length > 1 ? "them" : "it"}, but nothing in the blueprint stores or uses ${unused.length > 1 ? "them" : "it"}. ${unused.length > 1 ? "They are" : "It is"} checked and then ignored.`);
    if (needsKey) meta.needsKey = true;
    prune();
    while (L.at(-1) === "") L.pop();
    return { lines: L.filter((l, i) => !(l === "" && L[i - 1] === "")), meta, params, main, keys, unused };
  }
  /** Records that were read in case the answer needs them, and then were not used. */
  function prune() {
    for (let i = L.length - 1; i >= 0; i--) {
      const m = /^const (\w+) = await [\w.]+\.find\w*\(.*\);$/.exec(L[i]);
      if (m && !L.some((l, n) => n !== i && new RegExp(`\\b${m[1]}\\b`).test(l))) L.splice(i, 1);
    }
  }
  function standIn(v) { return JSON.parse(JSON.stringify(v ?? null, (_k, x) => (typeof x === "string" && /^:/.test(x) ? x.slice(1) : x))); }

  function answer() {
    if (!ok) { put(`return undefined;`); return; }
    if (meta.auth === "logout" || !wants.length) {
      if (Array.isArray(example)) { const l = scope.find(r => r.list); gap(); put(`return ${l ? l.v : "[]"};`); return; }
      gap();
      if (meta.session) put(`return { account: ${meta.session} };`);
      return;
    }
    gap();
    const single = scope.find(r => !r.list) || null;
    const missing = [];
    const entries = [];
    for (const k of wants) {
      const x = resolve(k, example[k], single, missing);
      if (x !== undefined) entries.push([k, x]);
    }
    // Later requests ask for this ID, so the page that shows the record has to know it.
    if (ep.method === "GET" && single && !wants.includes("id") && single.c === main && !meta.slots) entries.unshift(["id", `${single.v}.id`]);
    if (missing.length) {
      const name = `describe${pascal(methodName())}`;
      const d = decide({ title: `How ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} worked out`, text: `The answer to ${ep.method} ${ep.path} contains ${missing.join(", ")}, which no linked collection stores.`, refs: [ep.id], file: policy.path, fn: name });
      policy.add({ name, about: `The part of the answer the blueprint does not explain: ${missing.join(", ")}.`, id: d.id, question: d.title, params: "_context", value: literal(standIn(Object.fromEntries(missing.map(k => [k, example[k]])))), refs: [ep.id], async: true });
      entries.push([`...(await ${src.use(policy.path, name)}({ ${contextNames()} }))`]);
    }
    if (meta.session) put(...objectLines([["account", meta.session], ["body", `{ ${entries.map(([k, x]) => (x === undefined ? k : `${k}: ${x}`)).join(", ")} }`]], "return ", ";"));
    else put(...objectLines(entries, "return ", ";"));
  }

  /** The source of one answer field, or undefined when nothing explains it. */
  function resolve(k, sample, rec, missing) {
    if (out.has(k) && out.get(k) !== null) return out.get(k);
    if (rec && k === "id") return `${rec.v}.id`;
    if (rec) {
      const f = rec.c.fields.find(x => is(x.name, k));
      if (f) return shapeField(rec, f, sample);
    }
    const byName = scope.find(r => !r.list && is(k, `${r.c.record}Id`));
    if (byName) return `${byName.v}.id`;
    if (isObject(sample)) {
      const r = scope.find(x => !x.list && (is(k, x.c.record) || (x.c === facts.accounts && personLike(k, facts))));
      if (r) return nested(sample, r, missing, k);
    }
    if (Array.isArray(sample)) {
      const l = scope.find(r => r.list && (is(singularOf(k), singularOf(r.c.col.name)) || meta.list?.key === k)) || (scope.filter(r => r.list).length === 1 && /^(items|data|results)$/i.test(k) ? scope.find(r => r.list) : null);
      if (l) return mapList(l, sample[0], missing);
      const lines = rec?.c.lines;
      if (lines && /^(items|lines)$/i.test(k)) return `${rec.v}.${lines.name}`;
    }
    if (typeof sample === "number") {
      const lines = rec?.c.lines;
      if (lines && /total|sum/i.test(k)) { const e = elementKeys(lines); const [q, p] = [e.find(x => /^(qty|quantity)$/i.test(x)), e.find(x => MONEY.test(x))]; if (q && p) return `${rec.v}.${lines.name}.reduce((sum, line) => sum + line.${q} * line.${p}, 0)`; }
      const count = /^(.*?)(Count|s)?$/.exec(k)[1];
      if (/Count$/.test(k) && rec) { const f = rec.c.fields.find(x => isList(x) && norm(x.name).includes(norm(singularOf(count)))); if (f) return `(${rec.v}.${f.name} || []).length`; }
      const whole = /^total([A-Z]\w+)$/.exec(k)?.[1];
      if (whole && rec) for (const f of rec.c.fields.filter(x => x.ref)) {
        const via = facts.cols.get(f.ref);
        const holder = via?.fields.find(x => nestedLists(x).some(n => is(singularOf(n), singularOf(whole))));
        if (holder) {
          if (!lookup(via)) related(via, true);
          const inner = nestedLists(holder).find(n => is(singularOf(n), singularOf(whole)));
          return `(${lookup(via).v}?.${holder.name} || []).reduce((sum, part) => sum + (part.${inner} || []).length, 0)`;
        }
      }
    }
    if (keys.includes(k)) { used.add(k); return k; }
    if (sample === true && /^(ok|success|received|valid|acknowledged|accepted|sent|done)$/i.test(k)) return "true";
    if (typeof sample === "string" && rec) {
      const joined = join(k, rec);
      if (joined) return joined;
    }
    for (const r of scope) if (!r.list && r !== rec) { const f = r.c.fields.find(x => is(x.name, k)); if (f && !/hash|password|secret/i.test(f.name)) return `${r.v}${r.maybe ? "?" : ""}.${f.name}`; }
    if (constants.has(k)) return constants.get(k);
    missing.push(k);
    return undefined;
  }
  function shapeField(rec, f, sample) {
    const v = `${rec.v}.${f.name}`;
    const first = Array.isArray(sample) && isObject(sample[0]) ? sample[0] : null;
    const counted = first ? nestedLists(f).filter(n => typeof first[n] === "number") : [];
    if (counted.length) return `${v}.map(item => ({ ${Object.keys(first).map(k => (counted.includes(k) ? `${k}: (item.${k} || []).length` : `${k}: item.${k}`)).join(", ")} }))`;
    return v;
  }
  function nested(sample, r, missing, k) {
    const inner = [];
    const parts = Object.entries(sample).map(([key, s]) => [key, resolve(key, s, r, inner)]).filter(([, x]) => x !== undefined);
    if (inner.length) { missing.push(k); return undefined; }
    const list = r.c === facts.accounts && facts.roleField;
    return `{ ${parts.map(([key, x]) => `${key}: ${x}`).join(", ")} }`.replace(/^\{ \}$/, list ? "{}" : "{}");
  }
  /** One entry of a list, with names of linked records read in one go. */
  function mapList(l, sample, missing) {
    if (!isObject(sample)) return l.v;
    const one = /^(item|entry)$/.test(l.c.v) ? "record" : l.c.v === l.v ? "one" : l.c.v;
    const inner = [];
    const parts = Object.entries(sample).map(([k, s]) => {
      const f = l.c.fields.find(x => is(x.name, k));
      if (k === "id") return [k, `${one}.id`];
      if (f) return [k, shapeField({ v: one, c: l.c }, f, s)];
      if (typeof s === "number") { const list = l.c.fields.find(x => isList(x) && /Count$/.test(k) && norm(x.name).includes(norm(singularOf(k.replace(/Count$/, ""))))); if (list) return [k, `(${one}.${list.name} || []).length`]; }
      const link = l.c.fields.find(x => x.ref && (is(facts.cols.get(x.ref)?.record, k) || is(x.name, `${k}Id`)));
      const via = link && facts.cols.get(link.ref);
      if (via?.label && typeof s === "string") {
        const names = `${via.v}Names`;
        if (!L.some(line => line.startsWith(`const ${names} =`))) put(`const ${names} = await ${src.use(REC, "valuesOf")}(${model(via)}, ${l.v}.map(${one} => ${one}.${link.name}), ${quote(via.label.name)});`);
        return [k, `${names}.get(String(${one}.${link.name}))`];
      }
      inner.push(k);
      return null;
    }).filter(Boolean);
    if (inner.length) decideNote(`What ${inner.join(" and ")} in the list ${inner.length > 1 ? "mean" : "means"}`, `The contract shows ${inner.join(", ")} for each entry, but ${l.c.col.name} does not store ${inner.length > 1 ? "them" : "it"}. ${inner.length > 1 ? "They are" : "It is"} left out.`, [ep.id, l.c.id]);
    void missing;
    return `${l.v}.map(${one} => (${literalObject(parts)}))`;
  }
  /** The name behind a reference: the learner of a certificate, over the enrolment. */
  function join(k, rec) {
    const goal = [...facts.cols.values()].find(c => is(c.record, k) && c.label) || (personLike(k, facts) ? facts.accounts : null);
    if (!goal?.label) return null;
    const have = lookup(goal);
    if (have) return `${have.v}?.${goal.label.name}`;
    const queue = [[rec, []]], seen = new Set([rec.c]);
    while (queue.length) {
      const [at, path] = queue.shift();
      for (const f of at.c.fields.filter(x => x.ref)) {
        const to = facts.cols.get(f.ref);
        if (!to || seen.has(to)) continue;
        seen.add(to);
        const next = [...path, { f, to }];
        if (to === goal) {
          let v = rec.v;
          for (const step of next) {
            const known = lookup(step.to);
            if (known) { v = known.v; continue; }
            const name = varFor(step.to);
            put(`const ${name} = await ${model(step.to)}.findById(${v}${v === rec.v ? "" : "?"}.${step.f.name});`);
            scope.push({ v: name, c: step.to, maybe: true });
            v = name;
          }
          return `${v}?.${goal.label.name}`;
        }
        if (next.length < 3) queue.push([{ c: to }, next]);
      }
    }
    return null;
  }
}
