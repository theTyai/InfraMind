/**
 * Reads what the blueprint says about one API request: which record it is
 * about, what it does to the data, who calls it and which other parts it needs.
 * Everything here is a fixed rule over names, links and descriptions. When a
 * rule draws a conclusion the blueprint does not state, the result says why.
 */
import { parseBody, reachableFrom } from "../contracts.js";
import { pathParams } from "../exporters.js";
import { camel, norm, pascal, pluralOf, sharedWords, singularOf, subjectWords } from "../naming.js";

export const SERVING = new Set(["backend", "gateway", "auth", "worker", "external"]);
export const STORES = new Set(["database", "cache", "storage"]);
const isParam = (s) => /^[:{]/.test(s);
const byId = (list, id) => (list || []).find(x => x.id === id) || null;
const segments = (path) => String(path || "").split("/").filter(Boolean).filter((s, i) => !(i < 2 && /^(api|v\d+)$/i.test(s)));
const sameThing = (a, b) => singularOf(norm(a)) === singularOf(norm(b));

export const componentOf = (bp, id) => byId(bp.components, id);
export const collectionOf = (bp, id) => byId(bp.collections, id);
export const endpointOf = (bp, id) => byId(bp.endpoints, id);
export const isMongo = (bp, col) => /mongo/i.test(componentOf(bp, col?.component)?.technology || bp.project?.stack?.database || "MongoDB");
export const recordName = (col) => pascal(singularOf(col.name));
export const bodyKeys = (ep) => {
  const body = parseBody(ep.requestBody);
  return body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
};
export const successOf = (ep) => (ep.responses || []).find(r => r.status >= 200 && r.status < 300) || null;
export const failuresOf = (ep) => (ep.responses || []).filter(r => r.status >= 400).sort((a, b) => a.status - b.status);

/** What the request is about. Requests about the same thing share a controller and a service. */
export function resourceOf(bp, ep) {
  const statics = segments(ep.path).filter(s => !isParam(s));
  const hit = [...statics].reverse().map(s => (bp.collections || []).find(c => sameThing(c.name, s))).find(Boolean);
  const name = pascal(singularOf(hit ? hit.name : statics[0] || "root"));
  return { key: camel(name), name, collection: hit?.id || null };
}

const ACTIONS = /^(confirm|cancel|approve|reject|publish|archive|restore|activate|deactivate|enable|disable|complete|close|reopen|open|start|stop|pause|resume|submit|ship|refund|pay|charge|capture|checkout|enrol|enroll|join|leave|invite|accept|decline|assign|unassign|login|logout|signin|signout|signup|register|refresh|verify|reset|forgot|resend|send|retry|sync|import|export|upload|download|follow|unfollow|like|unlike|rate|review|search|track|ingest|preview|duplicate|move|merge|lock|unlock|test|run|mute|acknowledge|resolve|snooze|evaluate|query|reorder|checkin|checkout|checkins|renew|redeem|apply|validate|rotate)$/i;

/** A function name for the request, such as `createBooking` or `confirmBooking`. */
export function methodNameFor(bp, ep) {
  const { name } = resourceOf(bp, ep);
  const segs = segments(ep.path);
  const last = segs.at(-1) || "";
  const lastStatic = segs.filter(s => !isParam(s)).at(-1) || name;
  const endsOnRecord = isParam(last);
  const named = (bp.collections || []).some(c => sameThing(c.name, lastStatic));
  if (/webhook|callback/i.test(segs[0] || "")) return camel(`handle ${segs.length > 1 ? lastStatic : ""} webhook`);
  if (!named && ep.method !== "GET" && !endsOnRecord && ACTIONS.test(norm(lastStatic))) {
    const before = segs.slice(0, -1).filter(s => !isParam(s)).at(-1);
    return camel(`${lastStatic} ${before && !sameThing(before, "auth") ? singularOf(before) : ""}`);
  }
  const aboutRecord = sameThing(lastStatic, name) || segs.length <= 1;
  const inAuth = sameThing(segs[0] || "", "auth");
  const word = pascal(lastStatic);
  const thing = aboutRecord ? name : `${segs.length > 1 && !inAuth ? name : ""}${sameThing(name, segs[0]) || segs.length > 1 ? word : name}`;
  if (ep.method === "GET") {
    if (endsOnRecord) return `get${aboutRecord ? name : pascal(singularOf(thing))}`;
    return aboutRecord && /s$/i.test(lastStatic) ? `list${pluralOf(name)}` : `get${thing}`;
  }
  if (ep.method === "DELETE") return `delete${endsOnRecord ? pascal(singularOf(thing)) : thing}`;
  if (ep.method === "POST") return aboutRecord ? `create${name}` : `${segs.some(isParam) ? "add" : "create"}${pascal(singularOf(thing))}`;
  return aboutRecord ? `update${name}` : `set${endsOnRecord ? pascal(singularOf(thing)) : thing}`;
}

/** A longer name for a request whose usual one is taken, from the first word of its address: listSellerOrders. */
export function longNameFor(bp, ep) {
  const [first] = segments(ep.path), name = methodNameFor(bp, ep);
  if (!first || isParam(first) || norm(name).includes(norm(singularOf(first)))) return null;
  return name.replace(/^[a-z]+/, verb => verb + pascal(singularOf(first)));
}

/** The text around a request: its own words, plus the actions of the flow steps that use it. */
export function wordsAbout(bp, ep) {
  const steps = (bp.workflows || []).flatMap(w => (w.transitions || []).filter(t => t.endpoint === ep.id));
  return [ep.summary, ep.description, ...steps.map(t => t.action), ...(ep.responses || []).map(r => r.description)].filter(Boolean).join(". ");
}

const VERBS = [
  [/^(creat|insert|plac|add|start|open|regist|sav|ingest)/, "insert"],
  [/^(updat|mark|set|chang|record|decrement|increment|reserv|refund|cancel|releas)/, "update"],
  [/^(delet|remov|clear|empt)/, "delete"]
];
/** What a sentence says is done to a record: "create order and payment intent" creates both. */
function saidAbout(text, col) {
  const record = singularOf(norm(col.name));
  for (const clause of String(text).toLowerCase().split(/[.,;]| then /)) {
    let op = null;
    for (const word of clause.split(/[^a-z]+/).filter(Boolean)) {
      const verb = VERBS.find(([re]) => re.test(word));
      if (verb && !sameThing(word, record)) op = verb[1];
      else if (op && singularOf(norm(word)) === record) return op;
    }
  }
  return null;
}

/**
 * What one request does to each collection it is linked to.
 * The blueprint links requests to collections without saying which are written,
 * so the operation is inferred and `why` names the rule.
 */
export function dataOps(bp, ep) {
  const cols = (ep.collections || []).map(id => collectionOf(bp, id)).filter(Boolean);
  if (ep.method === "GET") return cols.map(col => ({ collection: col.id, op: "read", why: "A GET request only reads." }));
  const segs = segments(ep.path);
  const lastStatic = segs.filter(s => !isParam(s)).at(-1) || "";
  const text = wordsAbout(bp, ep);
  const named = cols.find(c => norm(c.name).startsWith(singularOf(norm(lastStatic))) && lastStatic.length > 3);
  const main = named || cols[0];
  const onRecord = segs.some(isParam);
  const looksUp = /^(login|signin|magiclink|logout|signout|refresh|verify|forgot|forgotpassword|search|query|preview|validate|test)$/.test(norm(lastStatic));
  const ops = cols.map(col => {
    const said = saidAbout(text, col);
    if (col !== main) return said ? { collection: col.id, op: said, why: "The description says so." } : { collection: col.id, op: "read", why: "Linked, but not the record this request is about." };
    if (ep.method === "DELETE") return { collection: col.id, op: "delete", why: "A DELETE request removes the record in its address." };
    if (ep.method === "PUT" || ep.method === "PATCH") return { collection: col.id, op: "update", why: `A ${ep.method} request changes the record in its address.` };
    if (looksUp) return { collection: col.id, op: "read", why: "The request looks a record up without changing it." };
    if (/webhook|callback/i.test(ep.path)) return { collection: col.id, op: said || "update", why: "An outside service reports on an existing record." };
    if (said) return { collection: col.id, op: said, why: "The description says so." };
    if (/^(signup|register)$/.test(norm(lastStatic))) return { collection: col.id, op: "insert", why: "Signing up adds a record." };
    if (!onRecord && !named && resourceOf(bp, ep).collection !== col.id) return { collection: col.id, op: "update", why: "The request changes data, and its address names no record of its own." };
    if (onRecord && !named) return { collection: col.id, op: "update", why: "A POST on an existing record changes it." };
    return { collection: col.id, op: "insert", why: "A POST request adds a record." };
  });
  return ops.flatMap(o => (["update", "delete"].includes(o.op) && keyFor(ep, collectionOf(bp, o.collection)) ? [{ collection: o.collection, op: "read", why: "The record is looked up before it changes." }, o] : [o]));
}
export const writesOf = (ops) => ops.filter(o => o.op !== "read");

const CALLABLE = new Set(["external", "queue", "worker", "storage", "cache", "backend"]);
/**
 * Other parts this request needs. A connection between two parts does not say
 * which requests travel along it, so a link counts only when both talk about
 * the same subject.
 */
export function outsideCalls(bp, ep) {
  if (!ep.component) return [];
  const about = `${ep.path} ${wordsAbout(bp, ep)}`;
  // The record itself is mentioned everywhere, so sharing only its name proves nothing.
  const everywhere = subjectWords(resourceOf(bp, ep).name);
  const sender = callerOf(bp, ep)?.component.id;
  return (bp.connections || []).filter(c => c.from === ep.component && c.to !== sender).map(c => {
    const target = componentOf(bp, c.to);
    if (!target || !CALLABLE.has(target.kind)) return null;
    if (target.kind === "cache" ? ep.method !== "GET" : ep.method === "GET") return null;
    const theirs = `${c.label} ${["external", "backend"].includes(target.kind) ? `${target.name} ${target.kind === "external" ? target.description : ""}` : ""}`;
    const shared = sharedWords(about, theirs).filter(w => target.kind === "cache" || !everywhere.has(w));
    if (!shared.length) return null;
    return { connection: c.id, component: target.id, name: target.name, label: c.label, kind: target.kind, async: c.kind === "event", why: `Both mention “${shared[0]}”.` };
  }).filter(Boolean);
}

/** Every way to get from one part to another along connections, shortest first. */
export function routeBetween(bp, from, to) {
  const seen = new Map([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const at = queue.shift();
    if (at === to) {
      const route = [];
      for (let link = seen.get(at); link; link = seen.get(link.from)) route.unshift(link);
      return route;
    }
    for (const c of bp.connections || []) {
      const through = componentOf(bp, c.to);
      if (c.from !== at || seen.has(c.to) || (c.to !== to && !["gateway", "loadbalancer", "auth"].includes(through?.kind))) continue;
      seen.set(c.to, c);
      queue.push(c.to);
    }
  }
  return null;
}

/** Requests a screen can make: the parts it reaches, narrowed to the requirements they share. */
export function consumedBy(bp, screen) {
  const reach = reachableFrom(bp, screen.id);
  const open = (bp.endpoints || []).filter(e => e.component && reach.has(e.component) && routeBetween(bp, screen.id, e.component) && !/webhook|callback/i.test(e.path));
  const wanted = new Set(screen.requirements || []);
  if (!wanted.size) return open;
  return open.filter(e => !(e.requirements || []).length || e.requirements.some(r => wanted.has(r)));
}

/** The screen most likely to make this request, or the outside service behind a webhook. */
export function callerOf(bp, ep) {
  if (!ep.component) return null;
  if (/webhook|callback/i.test(ep.path)) {
    const sender = (bp.connections || []).filter(c => c.to === ep.component).map(c => componentOf(bp, c.from)).find(c => c?.kind === "external");
    if (sender) return { component: sender, route: [], why: "Webhooks come from the outside service that connects to this part." };
  }
  const screens = (bp.components || []).filter(c => c.kind === "frontend" && routeBetween(bp, c.id, ep.component));
  const best = screens.map((c, order) => ({
    c, order,
    score: (ep.requirements || []).filter(r => (c.requirements || []).includes(r)).length * 2
      + sharedWords(`${ep.path} ${ep.summary}`, `${c.name} ${c.description}`).length
      + (ep.auth === "admin" && /admin|dashboard|console|studio|business/i.test(c.name) ? 3 : 0)
  })).sort((a, b) => b.score - a.score || a.order - b.order)[0];
  return best ? { component: best.c, route: routeBetween(bp, best.c.id, ep.component), why: "This screen can reach the part that answers, and shares the most with the request." } : null;
}

/** The person or system that starts this request, when a flow says so. */
export function actorOf(bp, ep) {
  const flow = (bp.workflows || []).find(w => w.actor && (w.transitions || []).some(t => t.endpoint === ep.id));
  return flow ? byId(bp.actors, flow.actor) : null;
}

export const stepsUsing = (bp, ep) => (bp.workflows || []).flatMap(w => (w.transitions || []).filter(t => t.endpoint === ep.id).map(t => ({ flow: w, step: t })));
export const testsFor = (bp, ids) => (bp.tests || []).filter(t => (t.covers || []).some(c => ids.includes(c)));

/** Unique rules a write to this collection has to respect, beyond the primary key. */
export const uniqueKeys = (col) => [
  ...(col.fields || []).filter(f => f.unique && !f.primary).map(f => [f.name]),
  ...(col.indexes || []).filter(ix => ix.unique).map(ix => ix.fields)
];
export const paramsOf = (ep) => pathParams(ep.path);
/** The parameter that names a record of this collection: `/bookings/:id/confirm` has one for bookings. */
export function keyFor(ep, col) {
  const segs = segments(ep.path);
  const i = segs.findLastIndex((s, n) => isParam(s) && n > 0 && sameThing(segs[n - 1], col.name));
  return i < 0 ? null : paramsOf({ path: `/${segs[i]}` })[0];
}
/** The allowed values of a field like "held|confirmed|cancelled", or null. */
export function allowedValues(field) {
  const t = String(field.type || "");
  const inner = /^enum\s*[(<[]([^)>\]]+)/i.exec(t)?.[1] || (/^[\w\s"'-]+(\|[\w\s"'-]+)+$/.test(t) ? t : null);
  return inner ? inner.split(/[|,]/).map(v => v.trim().replace(/["']/g, "")).filter(Boolean) : null;
}
