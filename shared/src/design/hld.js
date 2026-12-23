/**
 * High-level design: thirteen sections, all read from the blueprint. Nothing here is
 * stored, so a section can never disagree with the design it describes. Where
 * the blueprint is silent, the section says “not yet defined”.
 *
 * Blocks are plain data: `statements`, `table`, `records` and `diagram`.
 */
import { pluralOf, sentenceList } from "../naming.js";
import { SERVING, STORES, collectionOf, componentOf, dataOps, isMongo, resourceOf, uniqueKeys } from "./reading.js";
import { say } from "./logic.js";
import { ZONES, hostOf } from "./views.js";
import { collectionMap, statefulRecords } from "./lld.js";

const KIND_WORDS = { http: "HTTP request", event: "Message or event", database: "Database call", auth: "Session check", dataflow: "Data" };
const CONTAINER_WORDS = { frontend: "Web app", backend: "Service", auth: "Service", worker: "Background worker", gateway: "Gateway", loadbalancer: "Load balancer", database: "Database", cache: "Cache", queue: "Queue", storage: "File storage", external: "Outside service" };
const statements = (title, items, extra) => ({ type: "statements", title, items: items.filter(Boolean), ...extra });
const table = (title, columns, rows, extra) => ({ type: "table", title, columns, rows, ...extra });
const cell = (text, ref) => (ref ? { text: String(text), ref } : String(text ?? ""));
const row = (source, ref, ...cells) => ({ source, ref, cells });
const missing = (text) => say("undefined", text);
const list = (names, none = "None") => (names.length ? sentenceList(names) : none);
const camelWords = (s) => s.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const stop = (s) => (s && !/[.!?]$/.test(s) ? `${s}.` : s || "");

/** The one-page answer: what it is, how big it is, what it rests on and what is still open. */
function summary(bp) {
  const p = bp.project, n = (k) => (bp[k] || []).length;
  const covered = new Set((bp.tests || []).flatMap(t => t.covers || []));
  const met = metBy(bp);
  const must = (bp.requirements || []).filter(r => r.priority === "must");
  const unmet = must.filter(r => !met.get(r.id)?.length), untested = (bp.endpoints || []).filter(e => !covered.has(e.id));
  const tech = [...new Set((bp.components || []).filter(c => c.kind !== "external" && c.technology).map(c => c.technology))];
  const failing = (bp.workflows || []).filter(w => (w.states || []).some(x => x.failure));
  return [
    statements("In short", [p.summary ? say("specified", stop(p.summary)) : missing("The brief has no summary."), p.valueProposition && say("specified", stop(p.valueProposition))]),
    table("At a glance", ["What", "In this design"], [
      row("specified", null, "Parts", n("components") ? `${n("components")}, of which ${(bp.components || []).filter(c => c.kind === "external").length} are outside services` : "None yet"),
      row("specified", null, "Requests", n("endpoints") ? `${n("endpoints")}, ${(bp.endpoints || []).filter(e => e.auth === "public").length} of them open to anyone` : "None yet"),
      row("specified", null, "Collections", n("collections") ? `${n("collections")}: ${sentenceList(bp.collections.map(c => c.name))}` : "None yet"),
      row("specified", null, "Workflows", n("workflows") ? sentenceList(bp.workflows.map(w => w.name)) : "None yet"),
      row("specified", null, "Built with", list(tech, "Not yet defined"))
    ]),
    statements("What to know first", [
      ...((bp.decisions || []).length ? bp.decisions.slice(0, 3).map(d => say("specified", `${d.title}. ${stop(d.decision)}`.trim(), [d.id])) : [missing("No decisions are written down yet.")]),
      failing.length ? say("inferred", `${sentenceList(failing.map(w => w.name))} ${failing.length === 1 ? "has" : "have"} an ending where things go wrong, and the design says what happens then.`, failing.map(w => w.id)) : null
    ]),
    statements("Still open", [
      unmet.length ? say("inferred", `${unmet.length === 1 ? "One must-have requirement has" : `${unmet.length} must-have requirements have`} nothing in the design that meets ${unmet.length === 1 ? "it" : "them"} yet.`, unmet.map(r => r.id)) : must.length ? say("inferred", "Every must-have requirement has something in the design that meets it.") : null,
      untested.length ? say("inferred", `${untested.length} of ${n("endpoints")} requests have no planned test.`, untested.map(e => e.id)) : null,
      !p.scale ? missing("The brief does not say how much load to expect.") : null
    ])
  ];
}

/** Which parts, requests and workflows say they meet each requirement. */
function metBy(bp) {
  const out = new Map();
  for (const a of [...(bp.components || []), ...(bp.endpoints || []), ...(bp.workflows || [])]) for (const r of a.requirements || []) out.set(r, [...(out.get(r) || []), a]);
  return out;
}

function purpose(bp) {
  const p = bp.project;
  const outside = (bp.components || []).filter(c => c.kind === "external");
  // The brief may say “Twilio SMS” for the part called Twilio.
  const partOf = (name) => outside.find(c => [c.name, c.technology].some(x => x && x.toLowerCase() === name.toLowerCase()));
  const integrations = [...new Set([...(p.integrations || []).map(n => partOf(n)?.name || n), ...outside.map(c => c.name)])];
  const wants = (bp.requirements || []).filter(r => r.kind === "functional");
  return [
    statements("Problem", [p.problem ? say("specified", stop(p.problem)) : missing("The brief does not name the problem.")]),
    statements("People it is for", (p.audience || []).length ? p.audience.map(a => say("specified", stop(a))) : [missing("The brief does not name an audience.")]),
    statements("In scope", wants.length ? wants.map(r => say("specified", stop(r.title), [r.id])) : [missing("There are no functional requirements yet.")]),
    statements("Outside the system", integrations.length ? integrations.map(name => { const c = partOf(name); return say("specified", c ? `${name}. ${stop(c.description)}`.trim() : `${name}. It is named in the brief, but no part of the design uses it.`, [c?.id]); }) : [say("specified", "The design uses no outside service.")]),
    statements("Taken for granted", (bp.assumptions || []).length ? bp.assumptions.map(a => say("specified", stop(a.text), [a.id])) : [missing("No assumptions are written down.")])
  ];
}

const PRIORITY = { must: "Must have", should: "Should have", could: "Nice to have" };
function requirements(bp) {
  const met = metBy(bp), covered = new Set((bp.tests || []).flatMap(t => t.covers || []));
  const label = (a) => (a.path ? `${a.method} ${a.path}` : a.name);
  const rows = (kind) => (bp.requirements || []).filter(r => r.kind === kind).map(r => {
    const by = met.get(r.id) || [];
    return row("specified", r.id, cell(r.title, r.id), stop(r.description) || "Not yet defined", PRIORITY[r.priority] || r.priority || "Not yet defined", by.length > 3 ? `${by.slice(0, 2).map(label).join(", ")} and ${by.length - 2} more` : list(by.map(label), "Nothing yet"), covered.has(r.id) ? "Planned" : "None yet");
  });
  const columns = ["Requirement", "What it asks for", "Priority", "Met by", "Test"];
  return [
    table("What it has to do", columns, rows("functional"), { empty: "There are no functional requirements yet." }),
    table("How well it has to do it", columns, rows("non_functional"), { empty: "There are no quality requirements yet." })
  ];
}

function context(bp) {
  return [
    { type: "diagram", view: "context", title: "System context" },
    table("People and systems", ["Who", "Kind", "What they may do", "Flows"], (bp.actors || []).map(a => row("specified", a.id, cell(a.name, a.id), a.kind === "human" ? "Person" : "System", list(a.permissions || [], "Not yet defined"), list((bp.workflows || []).filter(w => w.actor === a.id).map(w => w.name)))), { empty: "No people or systems are defined." }),
    table("Outside services", ["Service", "Used for", "Called by"], (bp.components || []).filter(c => c.kind === "external").map(c => {
      const to = (bp.connections || []).filter(x => x.to === c.id);
      return row("specified", c.id, cell(c.name, c.id), list([...new Set(to.map(x => x.label).filter(Boolean))], c.description || "Not yet defined"), list([...new Set(to.map(x => componentOf(bp, x.from)?.name).filter(Boolean))], "Nothing yet"));
    }), { empty: "The design uses no outside service." })
  ];
}

function containers(bp) {
  return [
    { type: "diagram", view: "container", title: "Containers" },
    table("Every part", ["Part", "Kind", "Technology", "Purpose", "Talks to"], (bp.components || []).map(c => row("specified", c.id, cell(c.name, c.id), CONTAINER_WORDS[c.kind] || c.kind, c.technology || "Not yet defined", c.description || "Not yet defined", list([...new Set((bp.connections || []).filter(x => x.from === c.id).map(x => componentOf(bp, x.to)?.name).filter(Boolean))]))), { empty: "The design has no parts yet." })
  ];
}

/** What stops working when a part does. Only as much as the connections prove. */
function failuresOfPart(bp, c) {
  const users = (bp.connections || []).filter(x => x.to === c.id);
  const direct = users.filter(x => x.kind !== "event"), async = users.filter(x => x.kind === "event");
  const out = [];
  const names = (conns) => sentenceList([...new Set(conns.map(x => componentOf(bp, x.from)?.name).filter(Boolean))]);
  if (direct.length && c.kind !== "cache") out.push(say("inferred", `If it is down, ${names(direct)} cannot finish the work that needs it.`, direct.map(x => x.id)));
  if (c.kind === "cache") out.push(say("inferred", "If it is down, reads should fall back to the database and get slower.", direct.map(x => x.id)));
  if (async.length) out.push(say("inferred", `Messages from ${names(async)} wait or are sent again, so the same message can arrive twice.`, async.map(x => x.id)));
  const own = (bp.endpoints || []).filter(e => e.component === c.id).flatMap(e => (e.responses || []).filter(r => r.status >= 500).map(r => [e, r]));
  for (const [e, r] of own) out.push(say("specified", `${e.method} ${e.path} answers ${r.status}: ${stop(r.description) || "no description."}`, [e.id]));
  // A risk belongs to this part only if it names it: “Order Service”, or “Stripe” for “Stripe Connect”.
  const known = (c.kind === "external" ? c.name.split(" ")[0] : c.name).toLowerCase();
  for (const r of (bp.risks || []).filter(x => `${x.title} ${x.impact || ""} ${x.mitigation || ""}`.toLowerCase().includes(known))) out.push(say("specified", `${r.title}. ${stop(r.mitigation)}`, [r.id]));
  return out.length ? out : [missing("Nothing depends on this part, and no failure is described.")];
}

function components(bp) {
  const items = (bp.components || []).map(c => {
    const incoming = (bp.connections || []).filter(x => x.to === c.id), outgoing = (bp.connections || []).filter(x => x.from === c.id);
    const eps = (bp.endpoints || []).filter(e => e.component === c.id);
    const held = (bp.collections || []).filter(x => x.component === c.id);
    const link = (x, other) => say("specified", `${componentOf(bp, other)?.name || other}${x.label ? `: ${x.label}` : ""} (${KIND_WORDS[x.kind]?.toLowerCase()})`, [x.id, other]);
    return {
      ref: c.id, title: c.name, tag: CONTAINER_WORDS[c.kind], kind: c.kind, tech: c.technology,
      parts: [
        { label: "Purpose", items: [c.description ? say("specified", stop(c.description), [c.id]) : missing("No purpose is written down.")] },
        { label: "Responsibilities", items: (c.responsibilities || []).length ? c.responsibilities.map(r => say("specified", stop(r), [c.id])) : eps.length ? [say("inferred", `Answers ${eps.length === 1 ? "one request" : `${eps.length} requests`} about ${sentenceList([...new Set(eps.map(e => resourceOf(bp, e).key))].map(r => camelWords(pluralOf(r))))}.`, eps.map(e => e.id))] : held.length ? [say("inferred", `Keeps ${sentenceList(held.map(x => x.name))}.`, held.map(x => x.id))] : [missing("No responsibilities are written down.")] },
        { label: "Receives from", items: incoming.length ? incoming.map(x => link(x, x.from)) : [say("specified", "Nothing in the design calls this part.")] },
        { label: "Sends to", items: outgoing.length ? outgoing.map(x => link(x, x.to)) : [say("specified", "This part calls nothing else.")] },
        ...(eps.length ? [{ label: "Interface", items: eps.map(e => say("specified", `${e.method} ${e.path}${e.summary ? `: ${stop(e.summary)}` : ""}`, [e.id])) }] : []),
        ...(held.length ? [{ label: "Holds", items: held.map(x => say("specified", `${x.name}${x.description ? `: ${stop(x.description)}` : ""}`, [x.id])) }] : []),
        { label: "When it fails", items: failuresOfPart(bp, c) }
      ]
    };
  });
  return [{ type: "records", title: null, items, empty: "The design has no parts yet." }];
}

function communication(bp) {
  const name = (id) => componentOf(bp, id)?.name || id;
  const rows = (kinds) => (bp.connections || []).filter(c => kinds.includes(c.kind)).map(c => row("specified", c.id, cell(name(c.from), c.from), cell(name(c.to), c.to), c.label || "Not yet defined", KIND_WORDS[c.kind]));
  const waits = rows(["http", "auth", "database", "dataflow"]), later = rows(["event"]);
  const stripe = (bp.endpoints || []).filter(e => /webhook/i.test(e.path));
  const json = (bp.endpoints || []).some(e => e.requestBody || (e.responses || []).some(r => r.body));
  return [
    table("The caller waits for the answer", ["From", "To", "What for", "How"], waits, { empty: "Nothing calls another part directly." }),
    ...(later.length ? [table("The sender carries on", ["From", "To", "What for", "How"], later)] : [statements("Messages and events", [say("specified", "The design uses no messages or events. Every call waits for its answer.")])]),
    statements("Formats", [
      json ? say("inferred", "The API speaks JSON, going by the examples in its contracts.", (bp.endpoints || []).filter(e => e.requestBody).slice(0, 3).map(e => e.id)) : missing("No contract has an example body, so the format is open."),
      ...stripe.map(e => say("specified", `${e.method} ${e.path} is called from outside. ${stop(e.summary)}`, [e.id])),
      later.length ? missing("The shape of each message is not described yet.") : null
    ])
  ];
}

function data(bp, modules) {
  const maps = (bp.collections || []).map(c => [c, collectionMap(bp, c, modules)]);
  const links = (bp.collections || []).flatMap(c => (c.fields || []).filter(f => f.ref && collectionOf(bp, f.ref)).map(f => row("specified", c.id, cell(c.name, c.id), cell(collectionOf(bp, f.ref).name, f.ref), f.name, /array|\[\]/i.test(f.type) ? "Many to many" : f.unique ? "One to one" : "Many to one")));
  const name = (ids) => list(ids.map(id => componentOf(bp, id)?.name).filter(Boolean), "No request writes to it");
  const shared = maps.filter(([, m]) => m.sharedWrites);
  const several = (bp.endpoints || []).filter(e => new Set(dataOps(bp, e).filter(o => o.op !== "read").map(o => o.collection)).size > 1);
  const queues = (bp.connections || []).filter(c => c.kind === "event" && ["queue", "worker"].includes(componentOf(bp, c.to)?.kind));
  const caches = (bp.connections || []).filter(c => componentOf(bp, c.to)?.kind === "cache");
  return [
    { type: "diagram", view: "er", title: "Records and how they relate" },
    table("Who owns each collection", ["Collection", "What it holds", "Written by", "Creates", "Reads", "Changes", "Removes"], maps.map(([c, m]) => row("inferred", c.id, cell(c.name, c.id), c.description || "Not yet defined", name(m.owners), m.create.length, m.read.length, m.update.length, m.remove.length)), { empty: "The design has no collections yet.", note: "Counts are requests. They are worked out from the method, the path and the summary of each request." }),
    table("Relationships", ["From", "To", "Through", "Kind"], links, { empty: "No collection refers to another." }),
    { type: "diagram", view: "dataflow", title: "How data moves" },
    statements("Consistency", [
      ...shared.map(([c, m]) => say("inferred", `${name(m.owners)} all write to ${c.name}. They have to agree on the rules for it.`.replace(" all write", m.owners.length === 2 ? " both write" : " all write"), [c.id, ...m.owners])),
      several.length ? say("recommended", `${several.length === 1 ? `${several[0].method} ${several[0].path} changes` : `${several.length} requests change`} more than one collection. Use a transaction, so that either all changes are saved or none.`, several.map(e => e.id)) : (bp.endpoints || []).length ? say("inferred", "Each request changes one collection at most, and a single record is always saved whole.") : null,
      ...maps.flatMap(([c]) => uniqueKeys(c).filter(k => k.length > 1).map(k => say("specified", `Only one ${c.name} record can have the same ${sentenceList(k)}.`, [c.id]))),
      queues.length ? say("inferred", "Work that goes through a queue is saved a moment later, so a screen can briefly show the old state.", queues.map(q => q.id)) : null,
      caches.length ? say("inferred", "Cached answers can be older than the database until they expire.", caches.map(q => q.id)) : null
    ])
  ];
}

function security(bp) {
  const eps = bp.endpoints || [];
  const auth = (bp.components || []).find(c => c.kind === "auth");
  const checks = (bp.connections || []).filter(c => c.kind === "auth" || (auth && c.to === auth.id));
  const by = (level) => eps.filter(e => e.auth === level);
  const limited = eps.filter(e => e.rateLimited);
  const sensitive = (bp.collections || []).flatMap(c => (c.fields || []).filter(f => /pass|secret|token|hash|salt|card|ssn/i.test(f.name)).map(f => [c, f]));
  const adrs = (bp.decisions || []).filter(d => /auth|session|cookie|jwt|token|encrypt|secur/i.test(`${d.title} ${d.decision}`));
  const reqs = (bp.requirements || []).filter(r => /auth|secur|encrypt|privacy|gdpr|role|permission|sign[- ]?in|log ?in/i.test(`${r.title} ${r.description}`));
  const outside = (bp.components || []).filter(c => c.kind === "external" && (bp.connections || []).some(x => x.to === c.id)).map(c => c.id);
  const hooks = eps.filter(e => /webhook/i.test(e.path));
  return [
    statements("Signing in", [
      auth ? say("specified", `${auth.name} handles it${auth.technology ? `, using ${auth.technology}` : ""}. ${stop(auth.description)}`, [auth.id]) : by("user").length + by("admin").length ? missing("Some requests need a session, but no part of the design is responsible for it.") : say("specified", "No request needs a session."),
      ...checks.map(c => say("specified", `${componentOf(bp, c.from)?.name} asks ${componentOf(bp, c.to)?.name}${c.label ? `: ${c.label}` : ""}.`, [c.id]))
    ]),
    table("Who may call what", ["Access", "Requests", "Examples"], [["public", "Anyone"], ["user", "Signed-in people"], ["admin", "Administrators"]].map(([id, label]) => row("specified", null, label, by(id).length, list(by(id).slice(0, 4).map(e => `${e.method} ${e.path}`)))), {}),
    statements("Permissions", (bp.actors || []).some(a => (a.permissions || []).length) ? bp.actors.filter(a => (a.permissions || []).length).map(a => say("specified", `${a.name}: ${sentenceList(a.permissions)}.`, [a.id])) : [missing("No permissions are written down for any role.")]),
    statements("Protecting data", [
      ...sensitive.map(([c, f]) => say("specified", `${c.name}.${f.name} is sensitive${/hash/i.test(f.name) ? " and is stored as a hash" : ""}.`, [c.id])),
      ...reqs.map(r => say("specified", `${r.title}. ${stop(r.description)}`, [r.id])),
      ...adrs.map(d => say("specified", `${d.title}. ${stop(d.decision)}`, [d.id])),
      sensitive.length || reqs.length || adrs.length ? null : missing("Nothing is written about protecting data.")
    ]),
    statements("Checking input", [
      eps.some(e => e.requestBody) ? say("inferred", `${eps.filter(e => e.requestBody).length} requests take a body. Each field is checked against its contract and collection, as listed in the low-level design.`, []) : null,
      limited.length ? say("specified", `${limited.length} ${limited.length === 1 ? "request is" : "requests are"} limited in how often ${limited.length === 1 ? "it" : "they"} can be called.`, limited.map(e => e.id)) : missing("No request is rate limited.")
    ]),
    statements("Outside services", [
      ...outside.map(id => say("recommended", `Keep the key for ${componentOf(bp, id)?.name} on the server, in an environment variable.`, [id])),
      ...hooks.map(e => say(/signature|verif|signed/i.test(e.summary) ? "specified" : "recommended", /signature|verif|signed/i.test(e.summary) ? `${e.path}: ${stop(e.summary)}` : `Check the signature on ${e.path} before trusting what it says.`, [e.id])),
      outside.length || hooks.length ? null : say("specified", "No request calls an outside service.")
    ])
  ];
}

/** Settings each part needs, going by what it talks to. */
export function settingsOf(bp) {
  const out = [];
  const add = (name, why, refs) => { if (!out.some(x => x.name === name)) out.push({ name, why, refs }); };
  const upper = (s) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();
  const has = (kind) => (bp.components || []).filter(c => c.kind === kind);
  if ((bp.collections || []).some(c => isMongo(bp, c))) add("MONGODB_URI", "Where the database is", has("database").map(c => c.id));
  if (has("auth").length || (bp.endpoints || []).some(e => e.auth !== "public")) add("JWT_SECRET", "Signs sessions", has("auth").map(c => c.id));
  for (const c of [...has("cache"), ...has("queue")]) add(/redis|bull/i.test(`${c.name} ${c.technology}`) ? "REDIS_URL" : /kafka/i.test(`${c.name} ${c.technology}`) ? "KAFKA_BROKERS" : `${upper(c.name)}_URL`, `Where ${c.name} is`, [c.id]);
  for (const c of has("storage")) add(`${upper(c.name)}_BUCKET`, `Where ${c.name} keeps files`, [c.id]);
  for (const c of has("external")) add(`${upper(c.name.split(" ")[0])}_API_KEY`, `Lets the server call ${c.name}`, [c.id]);
  if (has("frontend").length && has("backend").length + has("gateway").length) add("CLIENT_ORIGIN", "Which site may call the API from a browser", has("frontend").map(c => c.id));
  return out;
}

function deployment(bp) {
  const hosts = (bp.components || []).map(c => [c, hostOf(bp, c)]);
  const zones = ZONES.map(z => [z, (bp.components || []).filter(c => z.kinds.includes(c.kind))]).filter(([, cs]) => cs.length);
  return [
    { type: "diagram", view: "deployment", title: "Where each part runs" },
    table("Runtime", ["Part", "Technology", "Runs on"], hosts.map(([c, h]) => row(h.source, c.id, cell(c.name, c.id), c.technology || "Not yet defined", h.text)), { empty: "The design has no parts yet.", note: "A host is shown only when the blueprint names one." }),
    statements("Network boundaries", zones.map(([z, cs]) => say("recommended", `${z.label}: ${sentenceList(cs.map(c => c.name))}. ${z.about}`, cs.map(c => c.id)))),
    table("Settings each environment needs", ["Name", "What it is for"], settingsOf(bp).map(s => row("recommended", s.refs[0], s.name, s.why)), { empty: "No settings are needed yet." })
  ];
}

function decisions(bp) {
  const items = (bp.decisions || []).map(d => ({
    ref: d.id, title: d.title, tag: d.status || null,
    parts: [
      { label: "Decision", items: [d.decision ? say("specified", stop(d.decision), [d.id]) : missing("The decision itself is not written down.")] },
      { label: "Reason", items: [d.reasoning ? say("specified", stop(d.reasoning), [d.id]) : missing("No reason is written down.")] },
      { label: "Alternatives", items: (d.alternatives || []).length ? d.alternatives.map(a => say("specified", stop(a), [d.id])) : [missing("No alternatives are written down.")] },
      { label: "What it costs", items: (d.tradeoffs || []).length ? d.tradeoffs.map(a => say("specified", stop(a), [d.id])) : [missing("No trade-offs are written down.")] },
      { label: "Consequences", items: [d.consequences ? say("specified", stop(String(d.consequences)), [d.id]) : missing("No consequences are written down.")] }
    ]
  }));
  return [{ type: "records", title: null, items, empty: "No decisions are written down yet." }];
}

function scaling(bp) {
  const stores = (bp.components || []).filter(c => STORES.has(c.kind) || c.kind === "database");
  const servers = (bp.components || []).filter(c => SERVING.has(c.kind) && c.kind !== "external");
  const load = (bp.requirements || []).filter(r => (r.kind === "non_functional" ? /scale|perform|latenc|availab|uptime|reliab|concurren|throughput|p9\d|\bms\b|second/i : /latenc|uptime|throughput|p9\d|\d\s?ms\b/i).test(`${r.title} ${r.description}`));
  const unindexed = (bp.collections || []).flatMap(c => (c.fields || []).filter(f => f.ref && !f.index && !f.unique && !(c.indexes || []).some(i => i.fields[0] === f.name)).map(f => [c, f]));
  const calls = new Map();
  for (const c of bp.connections || []) if (c.kind !== "event") calls.set(c.to, (calls.get(c.to) || 0) + 1);
  const busiest = [...calls].filter(([id, n]) => n > 1 && componentOf(bp, id)).sort((a, b) => b[1] - a[1]).slice(0, 2);
  const retried = (bp.endpoints || []).filter(e => e.idempotent);
  const bus = (bp.connections || []).filter(c => c.kind === "event");
  return [
    statements("Expected load", [bp.project.scale ? say("specified", stop(bp.project.scale)) : missing("The brief does not say how much load to expect."), ...load.map(r => say("specified", `${r.title}. ${stop(r.description)}`, [r.id]))]),
    statements("Where it could get slow", [
      ...busiest.map(([id, n]) => say("inferred", `${componentOf(bp, id).name} is called by ${n} other parts, so it feels the load first.`, [id])),
      ...unindexed.slice(0, 6).map(([c, f]) => say("inferred", `${c.name}.${f.name} is a link without an index. Looking records up by it reads the whole collection.`, [c.id])),
      busiest.length || unindexed.length ? null : say("inferred", "Nothing in the design stands out.")
    ]),
    statements("Growing", [
      servers.length ? say("recommended", `${sentenceList(servers.slice(0, 4).map(c => c.name))} can run as several copies if they keep no state of their own in memory.`, servers.slice(0, 4).map(c => c.id)) : null,
      ...stores.filter(c => c.kind === "cache").map(c => say("specified", `${c.name} takes repeated reads off the database. ${stop(c.description)}`, [c.id])),
      ...stores.filter(c => c.kind === "queue").map(c => say("specified", `${c.name} holds work until a worker is free. ${stop(c.description)}`, [c.id])),
      say("undefined", "No limits have been measured. Load tests have to confirm any number.")
    ]),
    statements("When something fails", [
      retried.length ? say("specified", `${retried.length} ${retried.length === 1 ? "request is" : "requests are"} safe to send again after a timeout.`, retried.map(e => e.id)) : null,
      bus.length ? say("recommended", "Give up on a message after a few tries, and keep it somewhere a person can look at it.", bus.map(c => c.id)) : null,
      ...statefulRecords(bp).filter(s => s.flow).map(s => { const w = bp.workflows.find(x => x.id === s.flow); const timers = w.transitions.filter(t => /timeout|expire/i.test(t.event)); return timers.length ? say("specified", `${s.name} do not stay stuck: ${sentenceList(timers.map(t => `“${t.event}” moves them to ${w.states.find(x => x.id === t.to)?.name || t.to}`))}.`, [w.id]) : null; })
    ])
  ];
}

function risks(bp) {
  const named = (r) => (bp.components || []).filter(c => { const known = (c.kind === "external" ? c.name.split(" ")[0] : c.name).toLowerCase(); return `${r.title} ${r.impact || ""} ${r.mitigation || ""}`.toLowerCase().includes(known); });
  const costs = (bp.decisions || []).flatMap(d => (d.tradeoffs || []).map(t => row("specified", d.id, cell(d.title, d.id), stop(t))));
  return [
    table("Risks", ["Risk", "What it would do", "What is done about it", "Where"], (bp.risks || []).map(r => row("specified", r.id, cell(r.title, r.id), stop(r.impact) || "Not yet defined", stop(r.mitigation) || "Nothing yet", list(named(r).map(c => c.name), "Not tied to one part"))), { empty: "No risks are written down yet." }),
    table("What each decision costs", ["Decision", "Trade-off"], costs, { empty: "No trade-offs are written down yet." })
  ];
}

export const HLD_SECTIONS = [
  { id: "summary", title: "Executive summary", about: "The whole system in one page.", build: summary },
  { id: "overview", title: "Purpose and scope", about: "What it is for, what it covers and what it leaves to others.", build: purpose },
  { id: "requirements", title: "Requirements", about: "What was asked for, and which parts of the design answer it.", build: requirements },
  { id: "context", title: "System context", about: "The system as one box, with the people and outside services around it.", build: context },
  { id: "containers", title: "Containers", about: "Every part that runs on its own, and how they talk.", build: containers },
  { id: "components", title: "Components", about: "What each part does, what it needs and what happens when it fails.", build: components },
  { id: "communication", title: "Communication", about: "Which calls wait for an answer, and which do not.", build: communication },
  { id: "data", title: "Data", about: "What is stored, who writes it and how records relate.", build: data },
  { id: "security", title: "Security", about: "Who may do what, and how data is protected.", build: security },
  { id: "deployment", title: "Deployment", about: "Where each part runs, and which settings it needs.", build: deployment },
  { id: "scaling", title: "Scale and reliability", about: "Expected load, likely bottlenecks and what happens when parts fail.", build: scaling },
  { id: "decisions", title: "Decisions", about: "What was chosen, why, and what was given up for it.", build: decisions },
  { id: "risks", title: "Risks and trade-offs", about: "What could go wrong, and what the chosen design costs.", build: risks }
];

export function buildHld(bp, modules) {
  return HLD_SECTIONS.map(({ build, ...s }, i) => ({ ...s, number: i + 1, blocks: build(bp, modules) }));
}
