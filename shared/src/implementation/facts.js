/**
 * What the blueprint's collections, flows and connections say about how the
 * code has to behave: whose record something is, which states it may move
 * between, how long it lasts and which outside service does what.
 *
 * Nothing is stored. Every generator reads its facts from here, so the server,
 * the client, the tests and the documents agree with each other.
 */
import { parseBody } from "../contracts.js";
import { modelFileFor } from "../exporters.js";
import { allowedValues, callerOf, componentOf, longNameFor, methodNameFor, recordName, resourceOf, uniqueKeys, wordsAbout } from "../design/reading.js";
import { designModules } from "../design/modules.js";
import { camel, kebab, norm, pascal, singularOf } from "../naming.js";

const TIMES = /^(createdAt|updatedAt)$/;
export const ownFields = (col) => (col.fields || []).filter(f => f.name !== "_id" && !f.primary && !TIMES.test(f.name));
export const isDate = (f) => /^(iso ?)?(date|time)/i.test(String(f.type || ""));
export const isList = (f) => /\[\]$|^\[|^array|^list/i.test(String(f.type || "").trim());
export const isMap = (f) => /^map\b/i.test(String(f.type || "").trim());

/** The keys of the objects in a list field: `Array<{productId, qty}>` has productId and qty. */
export function elementKeys(field) {
  const inner = /\{([\s\S]*)\}/.exec(String(field?.type || ""))?.[1];
  if (!inner) return [];
  const out = [];
  let depth = 0, word = "";
  for (const c of `${inner},`) {
    if (/[[{(<]/.test(c)) depth++;
    if (/[\]})>]/.test(c)) depth--;
    if (c === "," && depth === 0) { out.push(word.split(":")[0].trim()); word = ""; } else word += c;
  }
  return out.filter(k => /^\w+$/.test(k));
}
/** Keys that hold a list themselves inside such an object, like `lessons:[{…}]`. */
export const nestedLists = (field) => [...String(field?.type || "").matchAll(/(\w+)\s*:\s*(\[|Array<)/g)].map(m => m[1]);

const PERSON = /^(user|owner|client|customer|author|creator|created ?by|instructor|member|account|patient|learner|student|buyer|guest|host|requester|assignee|reporter|driver|rider)/i;
export const MONEY = /(cents|amount|price|total|fee)/i;

const UNIT = { second: 1 / 60, sec: 1 / 60, minute: 1, min: 1, hour: 60, hr: 60, h: 60, day: 1440, d: 1440, week: 10080 };
/** "10-minute hold", "after 30 minutes", "24h before" as minutes. */
export function minutesIn(text) {
  const m = /(\d+)[\s-]*(seconds?|secs?|minutes?|mins?|hours?|hrs?|h|days?|d|weeks?)\b/i.exec(String(text || ""));
  return m ? Number(m[1]) * (UNIT[m[2].toLowerCase().replace(/s$/, "")] || UNIT[m[2].toLowerCase()] || 1) : null;
}

/** Outside services with a known interface, by the words that give them away. */
const PROVIDERS = [
  { id: "stripe", test: /stripe/i, does: "payments", env: ["STRIPE_SECRET_KEY"], webhookEnv: "STRIPE_WEBHOOK_SECRET" },
  { id: "twilio", test: /twilio/i, does: "sms", env: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"] },
  { id: "shippo", test: /shippo/i, does: "shipping", env: ["SHIPPO_API_KEY"] },
  { id: "mux", test: /\bmux\b/i, does: "video", env: ["MUX_TOKEN_ID", "MUX_TOKEN_SECRET"], webhookEnv: "MUX_WEBHOOK_SECRET" },
  { id: "slack", test: /slack/i, does: "chat", env: [] },
  { id: "s3", test: /\bs3\b|aws storage|object storage|\br2\b|minio/i, does: "storage", env: ["S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] },
  { id: "gcal", test: /google calendar|calendar api/i, does: "calendar", env: ["GOOGLE_CALENDAR_ID", "GOOGLE_CALENDAR_TOKEN"] },
  { id: "resend", test: /resend/i, does: "email", env: ["RESEND_API_KEY", "MAIL_FROM"] },
  { id: "sendgrid", test: /sendgrid|e-?mail|smtp|postmark|mailgun|\bses\b/i, does: "email", env: ["SENDGRID_API_KEY", "MAIL_FROM"] }
];
export const envPrefix = (name) => kebab(name).replace(/-/g, "_").toUpperCase();
export function providerOf(component) {
  if (!component) return null;
  const text = `${component.name} ${component.technology}`;
  if (component.kind === "cache") return { id: "cache", does: "cache", env: [] };
  const known = PROVIDERS.find(p => p.test.test(text));
  if (known) return known;
  const prefix = envPrefix(component.name);
  return { id: "http", does: "http", env: [`${prefix}_URL`, `${prefix}_API_KEY`], webhookEnv: `${prefix}_WEBHOOK_SECRET` };
}

const FOLDER = { controller: "controllers", service: "services", repository: "repositories", integration: "integrations", job: "jobs", middleware: "middleware", model: "models" };

/** Requests nobody was made responsible for still need a home, or they would be missing from the code. */
function withHomes(bp) {
  const serving = (c) => c && ["backend", "gateway", "auth", "worker"].includes(c.kind);
  const lost = (bp.endpoints || []).filter(e => !serving(componentOf(bp, e.component)));
  if (!lost.length) return { bp, lost };
  const home = (bp.components || []).find(c => c.kind === "backend") || (bp.components || []).find(serving) || { id: "CMP-app", name: "App", kind: "backend", technology: "Node.js + Express", description: "Answers the requests of the system.", requirements: [], responsibilities: [] };
  return { lost, home, bp: { ...bp, components: (bp.components || []).includes(home) ? bp.components : [...(bp.components || []), home], endpoints: bp.endpoints.map(e => (lost.includes(e) ? { ...e, component: home.id } : e)) } };
}

export function readFacts(given) {
  const { bp, lost, home } = withHomes(given);
  const modules = designModules(bp).map(m => ({ ...m, planned: m.file }));
  const adaptations = lost.length ? [{ title: "Requests without a component", text: `${lost.length} API requests are not assigned to a part of the system that can answer them. They were placed in ${home.name}.`, refs: lost.map(e => e.id) }] : [];
  // Designs for other languages still get a working JavaScript version, in the same places.
  const taken = new Set();
  for (const m of modules) {
    const ok = m.layer === "client" ? /^client\/src\/.+\.jsx?$/.test(m.file) : /^server\/src\/.+\.js$/.test(m.file);
    if (!ok) m.file = m.layer === "client" ? `client/src/api/${kebab(m.name)}.js`
      : m.layer === "model" ? modelFileFor((bp.collections || []).find(c => m.collections.includes(c.id)) || { name: m.name })
      : `server/src/${kebab(componentOf(bp, m.component)?.name || "app")}/${FOLDER[m.layer] || m.layer}/${kebab(m.name.replace(/(Controller|Service|Repository|Client|Jobs)$/, "") || m.name)}.${m.layer === "integration" ? "client" : m.layer}.js`;
    while (taken.has(m.file) && !["model", "middleware"].includes(m.layer)) m.file = m.file.replace(/(\.\w+)?\.js$/, (s) => `-2${s}`);
    taken.add(m.file);
  }
  const translated = modules.filter(m => m.planned !== m.file && !/^(server|client)\//.test(m.planned));
  if (translated.length) adaptations.push({ title: "JavaScript instead of the planned language", text: `The design places ${translated.length} modules in files such as ${translated[0].planned}. This implementation is a working JavaScript version with the same modules and functions.`, refs: [...new Set(translated.map(m => m.component))] });

  // Requests people make that no screen was planned for still need a place in the client.
  const screens = (bp.components || []).filter(c => c.kind === "frontend");
  const planned = new Set(modules.filter(m => m.layer === "client").flatMap(m => m.methods.map(x => x.endpoint)));
  const homeless = screens.length ? (bp.endpoints || []).filter(e => !planned.has(e.id) && e.auth !== "service" && !/webhook|callback/i.test(e.path)) : [];
  for (const ep of homeless) {
    const screen = callerOf(bp, ep)?.component?.kind === "frontend" ? callerOf(bp, ep).component : screens[0];
    const res = resourceOf(bp, ep);
    const file = `client/src/${screens.length > 1 ? `${kebab(screen.name)}/` : ""}api/${kebab(res.name)}.js`;
    let mod = modules.find(m => m.layer === "client" && m.file === file);
    if (!mod) modules.push(mod = { id: null, name: `${res.name}Api`, layer: "client", component: screen.id, file, planned: file, responsibility: `Calls the API about ${res.name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}.`, methods: [], dependsOn: [], collections: [] });
    else mod.methods = [...mod.methods];
    const name = methodNameFor(bp, ep);
    mod.methods.push({ name: mod.methods.some(m => m.name === name) ? longNameFor(bp, ep) || `${name}${ep.id.replace(/\W/g, "")}` : name, endpoint: ep.id, params: [], operations: [] });
  }
  if (homeless.length) adaptations.push({ title: "Requests no screen was planned for", text: `The requirements of the screens do not mention ${homeless.map(e => `${e.method} ${e.path}`).join(", ")}. People need ${homeless.length === 1 ? "it" : "them"}, so ${homeless.length === 1 ? "it was" : "they were"} given a place in the client.`, refs: homeless.map(e => e.id) });

  const cols = new Map((bp.collections || []).map(col => [col.id, { col, id: col.id, model: pascal(col.name), record: recordName(col), v: camel(recordName(col)), list: camel(col.name) === camel(recordName(col)) ? `${camel(col.name)}List` : camel(col.name), file: modelFileFor(col), fields: ownFields(col) }]));
  const accounts = [...cols.values()].find(c => /^(users?|accounts?|people|persons?)$/i.test(c.col.name))
    || [...cols.values()].find(c => c.fields.some(f => f.name === "email") && c.fields.some(f => /^(role|roles|passwordHash)$/.test(f.name))) || null;
  const roleField = accounts?.fields.find(f => /^roles?$/i.test(f.name)) || null;
  const roles = roleField ? allowedValues(roleField) || allowedValues({ type: /<([^>]+)>/.exec(roleField.type)?.[1] || "" }) || [] : [];
  const adminRole = roles.find(r => /admin/i.test(r)) || roles.find(r => /^(ops|owner|staff|manager|operator|moderator)/i.test(r)) || roles.at(-1) || "admin";

  const byField = (c, re) => c.fields.find(f => re.test(f.name));
  for (const c of cols.values()) {
    const field = c.fields.find(f => /^(status|state)$/i.test(f.name) && allowedValues(f));
    c.status = field ? { name: field.name, values: allowedValues(field) } : null;
    c.person = accounts && c !== accounts ? (c.fields.find(f => f.ref === accounts.id && PERSON.test(f.name)) || c.fields.find(f => f.ref === accounts.id)) || null : null;
    c.single = Boolean(c.person && uniqueKeys(c.col).some(k => k.length === 1 && k[0] === c.person.name));
    c.label = byField(c, /^(name|title|displayName|storeName|fullName|label)$/i) || byField(c, /(name|title)$/i) || byField(c, /^(email|slug|code)$/i) || null;
    c.expires = c.fields.find(f => isDate(f) && /(expir|validuntil)/i.test(f.name)) || null;
    c.start = c.fields.find(f => isDate(f) && /^(start|begin|from|scheduled|due|departure|checkin)/i.test(f.name)) || null;
    c.end = c.fields.find(f => isDate(f) && /^(end|until|to|finish|arrival|checkout)/i.test(f.name)) || null;
    c.history = c.fields.find(f => isList(f) && elementKeys(f).includes("status") && elementKeys(f).some(k => /^(at|date|time|changedAt)$/.test(k))) || null;
    c.lines = c.fields.find(f => isList(f) && elementKeys(f).some(k => /^(qty|quantity)$/i.test(k))) || null;
  }
  /** Fields that lead from a record to the person it belongs to. */
  for (const c of cols.values()) {
    c.owners = [];
    if (c === accounts) c.owners.push({ path: ["_id"] });
    if (c.person) c.owners.push({ path: [c.person.name] });
    for (const f of c.fields) {
      const via = f.ref && f.ref !== c.id && cols.get(f.ref);
      if (via && via !== accounts && via.person) c.owners.push({ path: [f.name], via, owner: via.person.name });
    }
    if (c.lines) for (const key of elementKeys(c.lines)) {
      const via = [...cols.values()].find(x => x.person && x !== c && norm(key) === norm(`${x.record}Id`));
      if (via) c.owners.push({ path: [`${c.lines.name}.${key}`], via, owner: via.person.name, within: c.lines.name, key });
    }
  }
  /** A collection that lists who belongs to a shared record, such as the members of a workspace. */
  const memberships = [...cols.values()].filter(c => c.fields.some(f => /^roles?$/.test(f.name)) && c.fields.some(f => f.ref && f.ref !== accounts?.id) && (c.person || c.fields.some(f => f.name === "email")))
    .map(c => ({ through: c, group: c.fields.find(f => f.ref && f.ref !== accounts?.id), by: c.person ? { field: c.person.name, from: "id" } : { field: "email", from: "email" } }));

  // The states a stored record may move between, from every flow that uses its states.
  const stored = (c, state) => c.status?.values.find(v => norm(v) === norm(state.id) || norm(v) === norm(state.name)) || null;
  for (const c of cols.values()) {
    c.moves = [];
    if (!c.status) continue;
    for (const flow of bp.workflows || []) {
      const value = new Map((flow.states || []).map(s => [s.id, stored(c, s)]));
      const hits = [...value.values()].filter(Boolean).length;
      if (hits < 2) continue;
      // A flow belongs to the collection that knows most of its states.
      const better = [...cols.values()].some(o => o !== c && o.status && (flow.states || []).filter(s => stored(o, s)).length > hits);
      if (better) continue;
      c.flows = [...(c.flows || []), flow];
      for (const t of flow.transitions || []) c.moves.push({ flow, step: t, event: t.event, from: value.get(t.from), to: value.get(t.to), fromState: t.from, toState: t.to, endpoint: t.endpoint || null, guard: t.guard, action: t.action });
    }
  }

  // A second flow often starts where the first one hands over: paid, then fulfilling, then shipped.
  for (const c of cols.values()) for (const flow of c.flows || []) {
    const start = c.moves.find(m => m.flow === flow && m.fromState === flow.initial && m.from)?.from;
    const handedOn = start && c.moves.filter(m => m.flow !== flow && m.from === start && m.to && !m.endpoint && (m.flow.states.find(s => s.id === m.toState)?.terminal || !m.flow.transitions.some(t => t.from === m.toState)));
    for (const h of handedOn || []) for (const m of c.moves.filter(x => x.flow === flow && x.from === start)) if (!c.moves.some(x => x.flow === flow && x.event === m.event && x.from === h.to)) c.moves.push({ ...m, from: h.to, handedOn: true });
  }

  // What each connection client can do. A client for another part of this system leads to that part's own services.
  const integrations = modules.filter(m => m.layer === "integration").map(m => ({ module: m, target: componentOf(bp, m.target) }));
  for (const i of integrations) {
    const text = `${i.module.methods.map(x => `${x.name} ${x.summary}`).join(" ")}`;
    i.kind = i.target?.kind;
    if (["queue", "worker"].includes(i.kind)) { i.does = "queue"; continue; }
    if (["external", "cache", "storage"].includes(i.kind)) { i.provider = providerOf(i.target); i.does = i.provider.does; continue; }
    const stock = [...cols.values()].map(c => ({ c, field: c.fields.find(f => /^(stock|quantity|inventory|available|remaining|seats?|capacity)/i.test(f.name) && /^(number|int)/i.test(f.type)) })).find(x => x.field);
    if (/stock|inventory|reserve/i.test(text) && stock) { i.does = "stock"; i.stock = stock; }
    else i.does = "internal";
  }
  for (const i of integrations.filter(x => x.does === "internal")) {
    const text = i.module.methods.map(x => `${x.name} ${x.summary}`).join(" ");
    i.next = integrations.find(x => x.module.component === i.target?.id && x.provider && !["cache"].includes(x.does) && (x.does !== "payments" || /pay|charge|refund|intent|deposit/i.test(text))) || null;
    if (i.next) i.does = i.next.does;
  }

  const queues = [];
  for (const i of integrations.filter(x => x.does === "queue")) for (const m of i.module.methods) {
    const workers = i.kind === "worker" ? [i.target.id] : (bp.connections || []).filter(c => c.from === i.target.id && componentOf(bp, c.to)?.kind === "worker").map(c => c.to);
    queues.push({ topic: kebab(m.name.replace(/^(publish|send|enqueue|produce|schedule)(?=[A-Z])/, "")), method: m, integration: i, workers });
  }
  const files = new Map(modules.map(m => [m.id, m.file]));
  const moduleOf = (ep, layer) => modules.find(m => m.layer === layer && m.component === ep.component && m.methods.some(x => x.endpoint === ep.id)) || null;
  return {
    bp, modules, cols, accounts, roleField, roles, adminRole, memberships, integrations, queues, files, adaptations, moduleOf,
    col: (id) => cols.get(id) || null,
    words: (ep) => wordsAbout(bp, ep),
    example: (value) => parseBody(value),
    minutes: (c, ep) => {
      const said = [ep && wordsAbout(bp, ep), c.col.description, ...(bp.workflows || []).flatMap(w => [w.description, ...(w.transitions || []).map(t => `${t.guard} ${t.action}`)])];
      return said.map(minutesIn).find(Boolean) || null;
    }
  };
}

/** `cancellationWindowHours` on a rule holder: how long before the start something is still allowed. */
export const windowField = (c) => c?.fields.find(f => /(window|cutoff|notice|deadline).*(hours?|minutes?|days?)$/i.test(f.name)) || null;
export const windowMinutes = (f) => UNIT[/(hour|minute|day)s?$/i.exec(f.name)?.[1].toLowerCase()] || 60;
export const durationField = (c) => c?.fields.find(f => /^(duration|length)/i.test(f.name) && /^(number|int)/i.test(f.type)) || null;
export const durationMinutes = (f) => (/hour/i.test(f.name) ? 60 : /sec/i.test(f.name) ? 1 / 60 : 1);
export const personLike = (key, facts) => /^(user|account|me)$/i.test(key) || facts.roles.some(r => norm(r) === norm(singularOf(key)));
