/**
 * The same system at five levels of detail. Each view is a plain graph,
 * `{ level, title, nodes, edges, groups }`, that a canvas can draw and
 * `toMermaidView` can write out as text. Node and edge `ref` point back at the
 * blueprint.
 */
import { mermaidId, mermaidText } from "../exporters.js";
import { norm, sentenceList, sharedWords } from "../naming.js";
import { STORES, callerOf, collectionOf, componentOf, dataOps, endpointOf } from "./reading.js";

export const VIEW_LEVELS = [
  { id: "context", label: "Context", about: "The system as one box, with the people and outside services around it." },
  { id: "container", label: "Containers", about: "Every part that runs on its own, and how they talk." },
  { id: "component", label: "Components", about: "The modules inside one part." },
  { id: "deployment", label: "Deployment", about: "Where each part runs, and which networks a request crosses." },
  { id: "dataflow", label: "Data flow", about: "Which part reads and writes which collection." }
];

const node = (id, name, kind, extra = {}) => ({ id, name, kind, tech: "", group: null, ref: id, ...extra });
const edge = (from, to, label = "", extra = {}) => ({ id: `${from}>${to}`, from, to, label, kind: "http", source: "specified", refs: [], ...extra });

/** Actors that are really one of the parts or outside services, such as “Stripe” or “Scheduler”. */
function twinOf(bp, actor) {
  if (actor.kind !== "system") return null;
  return (bp.components || []).find(c => norm(c.name).includes(norm(actor.name)) || norm(actor.name).includes(norm(c.name))) || null;
}
/** The screens a person uses: the ones that send the requests of their flows. */
export function screensOf(bp, actor) {
  const from = (bp.workflows || []).filter(w => w.actor === actor.id).flatMap(w => (w.transitions || []).map(t => endpointOf(bp, t.endpoint)).filter(Boolean)).map(e => callerOf(bp, e)?.component).filter(c => c?.kind === "frontend");
  const seen = [...new Set(from)];
  if (seen.length) return seen.map(c => ({ component: c, source: "inferred" }));
  const guess = (bp.components || []).filter(c => c.kind === "frontend").map(c => ({ c, n: sharedWords(`${actor.name} ${actor.description}`, `${c.name} ${c.description}`).length })).sort((a, b) => b.n - a.n)[0];
  return guess?.n ? [{ component: guess.c, source: "inferred" }] : [];
}

export function contextView(bp) {
  const system = node("system", bp.project.name, "system", { tech: "This system", ref: null, about: bp.project.summary });
  const nodes = [system], edges = [];
  for (const a of bp.actors || []) {
    if (twinOf(bp, a)) continue;
    nodes.push(node(a.id, a.name, "actor", { about: a.description }));
    const flows = (bp.workflows || []).filter(w => w.actor === a.id).map(w => w.name);
    edges.push(edge(a.id, "system", flows.length ? sentenceList(flows.slice(0, 2)) : "Uses", { source: flows.length ? "specified" : "inferred", refs: (bp.workflows || []).filter(w => w.actor === a.id).map(w => w.id) }));
  }
  for (const c of (bp.components || []).filter(x => x.kind === "external")) {
    nodes.push(node(c.id, c.name, "external", { tech: c.technology, about: c.description }));
    const out = (bp.connections || []).filter(x => x.to === c.id), back = (bp.connections || []).filter(x => x.from === c.id);
    if (out.length) edges.push(edge("system", c.id, sentenceList([...new Set(out.map(x => x.label).filter(Boolean))].slice(0, 2)), { kind: out[0].kind, refs: out.map(x => x.id) }));
    if (back.length) edges.push(edge(c.id, "system", sentenceList([...new Set(back.map(x => x.label).filter(Boolean))].slice(0, 2)), { kind: back[0].kind, refs: back.map(x => x.id) }));
  }
  return { level: "context", title: `${bp.project.name} and what surrounds it`, nodes, edges, groups: [] };
}

export function containerView(bp) {
  const groups = [{ id: "g-system", label: bp.project.name }, { id: "g-outside", label: "Outside services" }];
  const nodes = [], edges = [];
  for (const a of bp.actors || []) {
    if (a.kind === "system") continue;
    const screens = screensOf(bp, a);
    if (!screens.length) continue;
    nodes.push(node(a.id, a.name, "actor", { about: a.description }));
    for (const s of screens) edges.push(edge(a.id, s.component.id, "Uses", { source: s.source }));
  }
  for (const c of bp.components || []) nodes.push(node(c.id, c.name, c.kind, { tech: c.technology, about: c.description, group: c.kind === "external" ? "g-outside" : "g-system" }));
  const known = new Set(nodes.map(n => n.id));
  for (const c of bp.connections || []) if (known.has(c.from) && known.has(c.to)) edges.push(edge(c.from, c.to, c.label, { id: c.id, kind: c.kind, refs: [c.id] }));
  return { level: "container", title: `The parts of ${bp.project.name}`, nodes, edges, groups: groups.filter(g => nodes.some(n => n.group === g.id)) };
}

export function componentView(bp, componentId, modules) {
  const comp = componentOf(bp, componentId);
  if (!comp) return { level: "component", title: "", nodes: [], edges: [], groups: [] };
  const own = modules.filter(m => m.component === comp.id);
  const nodes = [], edges = [];
  const put = (n) => { if (!nodes.some(x => x.id === n.id)) nodes.push(n); };
  for (const m of own) if (m.layer !== "middleware") put(node(m.id, m.name, m.layer, { tech: `${m.methods.length || collectionOf(bp, m.collections[0])?.fields.length || 0} ${m.layer === "model" ? "fields" : m.methods.length === 1 ? "function" : "functions"}`, group: "g-part", about: m.responsibility }));
  const part = (id) => { const c = componentOf(bp, id); if (c && c.id !== comp.id) put(node(c.id, c.name, c.kind, { tech: c.technology, about: c.description })); return c; };
  const byId = new Map(modules.map(m => [m.id, m]));
  for (const m of own) {
    for (const d of m.dependsOn) {
      const other = byId.get(d);
      if (!other || other.layer === "middleware" || m.layer === "middleware") continue;
      if (other.component !== comp.id) put(node(other.id, other.name, other.layer, { tech: other.layer === "model" ? "Shared model" : "", about: other.responsibility }));
      edges.push(edge(m.id, d, "", { kind: "dataflow", source: m.source }));
    }
    if (m.target && part(m.target)) edges.push(edge(m.id, m.target, m.methods[0]?.summary || "", { kind: (bp.connections || []).find(c => c.id === m.methods[0]?.connection)?.kind || "http" }));
    if (m.layer === "client") for (const host of new Set(m.methods.map(x => endpointOf(bp, x.endpoint)?.component).filter(Boolean))) if (part(host)) edges.push(edge(m.id, host, `${m.methods.filter(x => endpointOf(bp, x.endpoint)?.component === host).length} requests`));
    if (m.layer === "model") for (const c of m.collections) {
      const store = collectionOf(bp, c)?.component;
      if (store && store !== comp.id && part(store)) edges.push(edge(m.id, store, collectionOf(bp, c).name, { kind: "database", refs: [c] }));
    }
  }
  // Models may live with the database. Repositories still lead to it.
  for (const m of own.filter(x => x.layer === "repository")) for (const c of m.collections) {
    const model = modules.find(x => x.layer === "model" && x.collections.includes(c));
    const store = collectionOf(bp, c)?.component;
    if (model && model.component !== comp.id && store && part(store)) edges.push(edge(model.id, store, collectionOf(bp, c).name, { kind: "database", refs: [c] }));
  }
  const entries = own.filter(m => ["controller", "job"].includes(m.layer));
  for (const c of (bp.connections || []).filter(x => x.to === comp.id)) if (entries.length && part(c.from)) for (const m of entries.filter(e => e.layer === "job" || !entries.some(x => x.layer === "controller") || e.layer === "controller")) edges.push(edge(c.from, m.id, entries.length === 1 ? c.label : "", { kind: c.kind, refs: [c.id] }));
  const unique = new Map(edges.filter(e => nodes.some(n => n.id === e.from) && nodes.some(n => n.id === e.to)).map(e => [e.id, e]));
  return { level: "component", title: `Inside ${comp.name}`, focus: comp.id, nodes, edges: [...unique.values()], groups: own.length ? [{ id: "g-part", label: comp.name }] : [] };
}

export const ZONES = [
  { id: "device", label: "On people's devices", kinds: ["frontend"], about: "Code here is public, so it must hold no secrets." },
  { id: "edge", label: "Open to the internet", kinds: ["gateway", "loadbalancer"], about: "The first thing a request meets." },
  { id: "app", label: "Application", kinds: ["backend", "auth", "worker"], about: "Runs the code of this project." },
  { id: "data", label: "Data", kinds: ["database", "cache", "storage", "queue"], about: "Only the application should reach it." },
  { id: "outside", label: "Run by others", kinds: ["external"], about: "Reached over the internet." }
];
const HOSTS = [
  [/atlas/i, "MongoDB Atlas, a managed service"], [/vercel/i, "Vercel"], [/netlify/i, "Netlify"], [/render\.com|\brender\b/i, "Render"], [/cloudflare/i, "Cloudflare"],
  [/kubernetes|\bk8s\b|\beks\b|\bgke\b/i, "Kubernetes"], [/lambda|serverless/i, "Serverless functions"], [/\bs3\b/i, "Amazon S3"], [/\baws\b|ecs|ec2|rds|elasticache/i, "AWS"], [/azure/i, "Azure"], [/\bgcp\b|google cloud|cloud run|firebase/i, "Google Cloud"],
  [/docker/i, "Docker"], [/heroku/i, "Heroku"], [/fly\.io/i, "Fly.io"], [/railway/i, "Railway"], [/supabase/i, "Supabase"], [/upstash/i, "Upstash"], [/confluent/i, "Confluent Cloud"], [/\br2\b/i, "Cloudflare R2"]
];
/** Where a part runs, but only if the blueprint names a place. */
export function hostOf(bp, component) {
  if (component.kind === "external") return { text: `Run by ${component.name}`, source: "specified" };
  const own = HOSTS.find(([re]) => re.test(component.technology || ""));
  if (own) return { text: own[1], source: "specified" };
  const slot = { frontend: "frontend", backend: "backend", auth: "backend", worker: "backend", gateway: "backend", database: "database", cache: "cache", queue: "queue", storage: "storage" }[component.kind];
  const wide = ["hosting", "deployment", "infrastructure", "infra", "cloud", slot].map(k => [k, bp.project?.stack?.[k]]).find(([, v]) => v && HOSTS.some(([re]) => re.test(v)));
  if (wide) return { text: HOSTS.find(([re]) => re.test(wide[1]))[1], source: "specified" };
  return { text: "Not yet defined", source: "undefined" };
}

export function deploymentView(bp) {
  const zoneOf = (c) => ZONES.find(z => z.kinds.includes(c.kind)) || ZONES[2];
  const nodes = (bp.components || []).map(c => { const host = hostOf(bp, c); return node(c.id, c.name, c.kind, { tech: host.source === "undefined" ? "Host not yet defined" : host.text, group: `z-${zoneOf(c).id}`, about: c.description, host }); });
  const known = new Set(nodes.map(n => n.id));
  const edges = (bp.connections || []).filter(c => known.has(c.from) && known.has(c.to)).map(c => edge(c.from, c.to, { http: "HTTPS", auth: "HTTPS", database: "Database connection", event: "Messages", dataflow: "Data" }[c.kind], { id: c.id, kind: c.kind, refs: [c.id], source: "inferred" }));
  return { level: "deployment", title: `Where ${bp.project.name} runs`, nodes, edges, groups: ZONES.map(z => ({ id: `z-${z.id}`, label: z.label, about: z.about })).filter(g => nodes.some(n => n.group === g.id)) };
}

export function dataflowView(bp) {
  const nodes = [], edges = new Map();
  const put = (n) => { if (!nodes.some(x => x.id === n.id)) nodes.push(n); };
  const flow = (from, to, kind, refs, label) => {
    const key = `${from}>${to}`;
    const e = edges.get(key) || edge(from, to, label, { kind, source: "inferred", refs: [], count: 0 });
    e.refs = [...new Set([...e.refs, ...refs])]; e.count += 1;
    edges.set(key, e);
  };
  for (const ep of bp.endpoints || []) {
    const comp = componentOf(bp, ep.component);
    if (!comp) continue;
    put(node(comp.id, comp.name, comp.kind, { tech: comp.technology, about: comp.description }));
    const from = callerOf(bp, ep)?.component;
    if (from) { put(node(from.id, from.name, from.kind, { tech: from.technology, about: from.description })); flow(from.id, comp.id, "http", [ep.id]); }
    for (const o of dataOps(bp, ep)) {
      const col = collectionOf(bp, o.collection);
      put(node(col.id, col.name, "collection", { tech: `${col.fields.length} fields`, group: col.component ? `s-${col.component}` : null, about: col.description }));
      if (o.op === "read") flow(col.id, comp.id, "dataflow", [ep.id], "read"); else flow(comp.id, col.id, "database", [ep.id], "write");
    }
  }
  for (const c of (bp.connections || []).filter(x => componentOf(bp, x.from)?.kind === "worker" && STORES.has(componentOf(bp, x.to)?.kind))) {
    const worker = componentOf(bp, c.from);
    for (const col of (bp.collections || []).filter(x => x.component === c.to && sharedWords(`${c.label} ${worker.description}`, `${x.name} ${x.description}`).length)) {
      put(node(worker.id, worker.name, worker.kind, { tech: worker.technology, about: worker.description }));
      put(node(col.id, col.name, "collection", { tech: `${col.fields.length} fields`, group: `s-${c.to}`, about: col.description }));
      flow(worker.id, col.id, "database", [c.id], c.label);
    }
  }
  const list = [...edges.values()].map(e => ({ ...e, label: e.kind === "http" ? `${e.count} ${e.count === 1 ? "request" : "requests"}` : e.label === "read" ? `read by ${e.count}` : e.label === "write" ? `written by ${e.count}` : e.label }));
  const groups = [...new Set(nodes.map(n => n.group).filter(Boolean))].map(g => ({ id: g, label: componentOf(bp, g.slice(2))?.name || "Data" }));
  return { level: "dataflow", title: "How data moves", nodes, edges: list, groups };
}

export function systemView(bp, level, { focus, modules } = {}) {
  if (level === "context") return contextView(bp);
  if (level === "component") return componentView(bp, focus, modules);
  if (level === "deployment") return deploymentView(bp);
  if (level === "dataflow") return dataflowView(bp);
  return containerView(bp);
}

export function toMermaidView(view) {
  const box = (n) => {
    const label = mermaidText(n.name) + (n.tech ? `<br/>${mermaidText(n.tech)}` : "");
    const [a, b] = n.kind === "actor" ? ["([", "])"] : ["database", "cache", "storage", "collection"].includes(n.kind) ? ["[(", ")]"] : n.kind === "queue" ? ["[[", "]]"] : n.kind === "external" ? ["{{", "}}"] : ["[", "]"];
    return `${mermaidId(n.id)}${a}"${label}"${b}`;
  };
  const lines = [`flowchart ${view.level === "context" ? "TB" : "LR"}`];
  for (const g of view.groups) lines.push(`  subgraph ${mermaidId(g.id)}["${mermaidText(g.label)}"]`, ...view.nodes.filter(n => n.group === g.id).map(n => `    ${box(n)}`), "  end");
  for (const n of view.nodes.filter(x => !view.groups.some(g => g.id === x.group))) lines.push(`  ${box(n)}`);
  for (const e of view.edges) lines.push(`  ${mermaidId(e.from)} ${e.kind === "event" ? "-.->" : "-->"}${e.label ? `|"${mermaidText(e.label)}"|` : ""} ${mermaidId(e.to)}`);
  return lines.join("\n");
}

/** Class diagram for object-oriented stacks, module diagram for the rest. Same shape either way. */
export function classView(bp, modules, componentId, style) {
  const own = modules.filter(m => m.component === componentId);
  const ids = new Set(own.map(m => m.id));
  for (const m of own) for (const d of m.dependsOn) ids.add(d);
  const list = modules.filter(m => ids.has(m.id));
  const nodes = list.map(m => ({
    id: m.id, name: m.name, kind: m.layer, style, ref: m.id, source: m.source,
    fields: m.layer === "model" ? m.collections.flatMap(c => (collectionOf(bp, c)?.fields || []).map(f => ({ name: f.name, type: f.type, key: f.primary ? "key" : f.ref ? "link" : "" }))) : [],
    methods: m.methods.map(x => ({ name: x.name, params: x.params || [], returns: x.returns || "", internal: Boolean(x.internal), endpoint: x.endpoint || null }))
  }));
  const edges = list.flatMap(m => m.dependsOn.filter(d => ids.has(d)).map(d => edge(m.id, d, "", { kind: "dataflow" })));
  const refs = list.filter(m => m.layer === "model").flatMap(m => m.collections.flatMap(c => (collectionOf(bp, c)?.fields || []).filter(f => f.ref).map(f => [m, list.find(x => x.layer === "model" && x.collections.includes(f.ref)), f]))).filter(([a, b]) => b && a !== b);
  return { level: "class", style, title: componentOf(bp, componentId)?.name || "", nodes, edges: [...edges, ...refs.map(([a, b, f]) => edge(a.id, b.id, f.name, { id: `${a.id}.${f.name}`, kind: "database" }))], groups: [] };
}
export function toMermaidClass(view) {
  const lines = ["classDiagram", "  direction LR"];
  const clean = (s) => String(s || "").replace(/[{}<>~"`]/g, "").replace(/\s+/g, " ").trim().slice(0, 90);
  const typeOf = (t) => clean(/^(string|number|date|boolean|objectid|mixed|map|buffer|decimal|array|object)\b/i.exec(String(t).trim())?.[0] || (/^\[|\[\]/.test(t) ? "Array" : /\|/.test(t) ? "String" : /^\{/.test(t) ? "Object" : String(t).split(/\W/)[0] || "Any"));
  for (const n of view.nodes) {
    lines.push(`  class ${mermaidId(n.name)} {`);
    if (view.style === "module") lines.push(`    <<${n.kind === "model" ? "model" : "module"}>>`);
    for (const f of n.fields) lines.push(`    +${typeOf(f.type)} ${mermaidId(f.name)}`);
    for (const m of n.methods) lines.push(`    ${m.internal ? "-" : "+"}${mermaidId(m.name)}(${m.params.map(p => clean(p).split(",")[0] === clean(p) ? clean(p) : "input").join(", ")})${m.returns && !/[{]/.test(m.returns) ? ` ${clean(m.returns).replace(/\|/g, "or")}` : ""}`);
    lines.push("  }");
  }
  const name = new Map(view.nodes.map(n => [n.id, mermaidId(n.name)]));
  for (const e of view.edges) lines.push(`  ${name.get(e.from)} ${e.kind === "database" ? "-->" : "..>"} ${name.get(e.to)}${e.label ? ` : ${clean(e.label)}` : ""}`);
  return lines.join("\n");
}
