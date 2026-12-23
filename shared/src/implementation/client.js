/** The client: one React app with a page for everything a person can look at or do. */
import { parseBody, fieldJsonType, valueJsonType } from "../contracts.js";
import { allowedValues, componentOf, endpointOf, paramsOf, resourceOf, successOf } from "../design/reading.js";
import { camel, kebab, norm, pascal, pluralOf, singularOf } from "../naming.js";
import { elementKeys, isDate } from "./facts.js";
import { authKind, isWebhook } from "./service.js";
import { Source, comment, indent, literal, quote, sentenceCase } from "./text.js";

const is = (a, b) => norm(a) === norm(b);
const LIB = "client/src/lib/", UI = "client/src/components/";
const cleanPath = (path) => path.replace(/^\/api(?=\/|$)/, "").replace(/\{([^}]+)\}/g, ":$1") || "/";
/** "Hold a slot (10-minute hold)" as a button. */
const short = (ep, fallback) => (ep.summary || sentenceCase(fallback)).replace(/\s*\([^)]*\)/g, "").replace(/[.:].*$/, "").trim();
const jsx = (s) => String(s).replace(/[{}<>]/g, "");

export function buildClient(facts, server, { add }) {
  const { bp } = facts;
  const screens = (bp.components || []).filter(c => c.kind === "frontend");
  const modules = facts.modules.filter(m => m.layer === "client");
  if (!screens.length || !modules.length) return { pages: [], apiFiles: [] };
  const many = screens.length > 1;
  const functions = new Map();   // endpoint → the API function that calls it

  for (const mod of modules) {
    const src = new Source(mod.file);
    src.use(`${LIB}http.js`, "request");
    for (const m of mod.methods) {
      const ep = endpointOf(bp, m.endpoint);
      if (!ep) continue;
      const params = paramsOf(ep);
      const has = Boolean(server.requests.get(ep.id)?.bodySchema), query = Boolean(ep.query?.length);
      if (ep.idempotent) src.use(`${LIB}http.js`, "newKey");
      const path = params.length ? `\`${ep.path.replace(/:(\w+)|\{([^}]+)\}/g, (_, a, b) => `\${encodeURIComponent(${a || b})}`)}\`` : quote(ep.path);
      const args = [...params, ...(has ? ["body"] : query ? ["query"] : []), ...(ep.idempotent ? ["{ key = newKey() } = {}"] : [])];
      const options = [has ? "body" : query ? "query" : null, ep.idempotent ? "key" : null].filter(Boolean);
      src.add(`/** ${comment(ep.summary || ep.path)}. ${ep.id} */`, `export const ${m.name} = (${args.join(", ")}) => request(${quote(ep.method)}, ${path}${options.length ? `, { ${options.join(", ")} }` : ""});`, "");
      if (!functions.has(ep.id)) functions.set(ep.id, { file: mod.file, name: m.name, has, query, screen: mod.component, module: mod });
    }
    add(mod.file, src.text(), { kind: "api", about: mod.responsibility, module: mod.id, refs: [mod.component, ...mod.methods.map(m => m.endpoint)], functions: mod.methods.map(m => ({ name: m.name, endpoint: m.endpoint })) });
  }

  // ── Which pages there are ─────────────────────────────────────────────────
  const eps = [...functions.keys()].map(id => endpointOf(bp, id)).filter(ep => !isWebhook(ep) && ep.auth !== "service");
  const auth = new Map(eps.map(ep => [authKind(facts, ep), ep]).filter(([k]) => k));
  const isAuth = (ep) => [...auth.values()].includes(ep);
  const folder = (ep) => `client/src/${many ? `${kebab(componentOf(bp, functions.get(ep.id).screen).name)}/` : ""}pages/`;
  const answerOf = (ep) => { const b = parseBody(successOf(ep)?.body); return b && typeof b === "object" && !Array.isArray(b) ? b : {}; };
  const pages = eps.filter(ep => ep.method === "GET").map(ep => {
    const answer = answerOf(ep), r = server.requests.get(ep.id);
    const lists = Object.entries(answer).filter(([, v]) => Array.isArray(v) && v[0] && typeof v[0] === "object");
    const name = pascal(functions.get(ep.id).name.replace(/^(get|list)/, ""));
    return { ep, answer, lists, name: `${name}Page`, file: `${folder(ep)}${name}Page.jsx`, path: cleanPath(ep.path), params: paramsOf(ep), needed: (ep.query || []).filter(q => q.required), main: r?.main, actions: [], creates: [], screen: functions.get(ep.id).screen, title: short(ep, name) };
  });
  const formPages = [];
  const recordOfList = (page, key) => { const c = [...facts.cols.values()].find(x => is(singularOf(x.col.name), singularOf(key))); return c || (/^(items|data|results)$/i.test(key) ? page.main : null); };
  for (const ep of eps.filter(e => e.method !== "GET" && !isAuth(e))) {
    const params = paramsOf(ep), path = cleanPath(ep.path);
    const last = params.at(-1);
    const target = server.requests.get(ep.id)?.params.at(-1);
    const detail = last && pages.find(p => p.params.at(-1) === last && path.startsWith(`${p.path}/`)) || pages.find(p => p.params.length && p.path === path);
    const list = last && target?.c && pages.find(p => p.params.every(x => params.slice(0, -1).includes(x)) && p.lists.some(([k, v]) => recordOfList(p, k) === target.c && "id" in v[0]) && (functions.get(ep.id).screen === p.screen || !detail));
    const siblings = !target?.c || detail ? null : pages.find(p => p.path === path || path.startsWith(`${p.path}/`));
    if (last && list && !(detail && detail.main === target?.c)) { list.actions.push({ ep, last, key: list.lists.find(([k]) => recordOfList(list, k) === target.c)[0] }); continue; }
    if (detail) { detail.creates.push(ep); continue; }
    const same = pages.find(p => p.path === path && p.params.every(x => params.includes(x)));
    if (same) { same.creates.push(ep); continue; }
    void siblings;
    const name = pascal(functions.get(ep.id).name);
    formPages.push({ ep, form: true, name: `${name}Page`, file: `${folder(ep)}${name}Page.jsx`, path: formPath(ep, path), params, screen: functions.get(ep.id).screen, title: short(ep, name) });
  }

  /** Forms take what their request needs from the search part of the address, not from the path. */
  function formPath(ep, path) {
    const flat = path.replace(/\/:\w+/g, "") || "/";
    const base = ep.method === "POST" && !path.includes(":") ? `${flat}/new` : flat;
    return [...pages, ...formPages].some(p => p.path === base) ? `${flat}/${kebab(functions.get(ep.id).name)}` : base;
  }

  // ── Writing them ──────────────────────────────────────────────────────────
  const fieldsOf = (ep) => {
    const body = parseBody(ep.requestBody);
    if (!functions.get(ep.id).has || !body) return [];
    const r = server.requests.get(ep.id);
    const cols = (ep.collections || []).map(id => facts.col(id)).filter(Boolean).sort((a, b) => Number(b === r.main) - Number(a === r.main));
    return Object.entries(body).map(([name, v]) => {
      const f = cols.flatMap(c => c.fields).find(x => is(x.name, name));
      const options = r.meta.choices?.[name] || (f && allowedValues(f)) || (f === undefined ? null : null);
      const t = f ? fieldJsonType(f) : valueJsonType(v);
      const type = options ? "choice" : /cents$/i.test(name) ? "money" : /email/i.test(name) ? "email" : /password/i.test(name) ? "password" : (f && isDate(f)) || /^\d{4}-\d\d-\d\dT/.test(String(v)) ? "moment" : /^\d{4}-\d\d-\d\d$/.test(String(v)) ? "day" : v && typeof v === "object" ? "json" : t === "number" ? "number" : t === "boolean" ? "check" : "text";
      const optional = (ep.method === "PATCH" && Object.keys(body).length > 1) || (f && !f.required) || r.unused.includes(name) || v === "" || /^(note|reason|comment|message)$/i.test(name);
      return { name, type, ...(options ? { options } : {}), ...(optional ? { optional: true } : {}), ...(type === "json" ? { start: JSON.stringify(v, null, 2) } : {}) };
    });
  };
  const fieldSource = (name, fields) => [`const ${name} = [`, ...fields.map((f, i) => `  ${literal(f).replace(/\n\s*/g, " ")}${i < fields.length - 1 ? "," : ""}`), `];`];
  /** Values a row can hand to another page: its own ID under the name others use for it, and its links. */
  const handsOn = (c, item) => [...(c && "id" in item ? [[`${c.v}Id`, "item.id"]] : []), ...Object.keys(item).filter(k => /(Id|Utc)$/.test(k)).map(k => [k, `item.${k}`])];
  const usable = (path, params) => paramsOf({ path }).every(p => params.includes(p));

  for (const p of pages) {
    const src = new Source(p.file);
    src.use(`${UI}Page.jsx`, "Page", "default");
    src.use(`${UI}States.jsx`, "Loaded");
    src.use(`${LIB}useRequest.js`, "useRequest");
    const fn = functions.get(p.ep.id);
    const api = src.use(fn.file, fn.name);
    const optional = (p.ep.query || []).filter(q => !q.required);
    const tops = [], body = [], parts = [];
    if (p.params.length) { src.use("react-router-dom", "useParams"); body.push(`const { ${p.params.join(", ")} } = useParams();`); }
    const links = new Map();
    const pageId = p.main && p.params.length ? `${p.main.v}Id` : null;
    // Rows lead on to the pages and forms that need them.
    for (const [key, sample] of p.lists) {
      const c = recordOfList(p, key), item = sample[0], given = handsOn(c, item), out = [];
      const detail = c && pages.find(x => x !== p && x.main === c && x.params.length && usable(x.path.replace(/\/:\w+$/, ""), p.params) && (x.params.at(-1) in item || (x.params.at(-1) === "id" && "id" in item)) && /\/:\w+$/.test(x.path) && !p.actions.some(() => false));
      if (detail) { const k = detail.params.at(-1); out.push({ to: detail.path, k, values: [], title: "Open" }); }
      const next = pages.filter(x => x !== p && usable(x.path, p.params) && (x.ep.query || []).some(q => given.some(([n]) => is(n, q.name)))).slice(0, 2);
      next.forEach(x => out.push({ to: x.path, values: given.filter(([n]) => (x.ep.query || []).some(q => is(q.name, n))), title: x.title }));
      if (!next.length) for (const x of formPages.filter(f => f.form)) {
        const names = [...x.params, ...fieldsOf(x.ep).map(f => f.name)];
        // A new record is not made from another one of the same kind.
        const twin = x.ep.method === "POST" && !x.params.length && server.requests.get(x.ep.id)?.main && server.requests.get(x.ep.id).main === server.requests.get(p.ep.id)?.main;
        const hit = twin ? [] : given.filter(([n]) => names.some(m => is(m, n)));
        if (hit.length && out.length < 3) out.push({ to: x.path, values: hit, title: x.title, params: x.params });
      }
      links.set(key, out);
    }
    const searching = p.needed.length || [...links.values()].some(l => l.some(x => x.values.length));
    if (searching) { src.use("react-router-dom", "useSearchParams"); body.push(`const [search${p.needed.length || optional.some(q => !/^page$/i.test(q.name)) ? ", setSearch" : ""}] = useSearchParams();`); }
    if (p.needed.length) {
      const names = (p.ep.query || []).map(q => q.name);
      const visible = names.filter(n => !/Id$/.test(n));
      body.push(`const query = Object.fromEntries(${literal(names)}.map(name => [name, search.get(name) || ""]));`, `const ready = ${p.needed.map(q => member("query", q.name)).join(" && ")};`,
        `const answer = useRequest(async () => (ready ? ${api}(${[...p.params, "query"].join(", ")}) : { ${Object.entries(p.answer).filter(([, v]) => Array.isArray(v)).map(([k]) => `${k}: []`).join(", ")} }), [${[...p.params, "search.toString()"].join(", ")}]);`);
      src.use(`${LIB}format.js`, "labelOf"); src.use(`${LIB}format.js`, "carry");
      parts.push(`<form className="form" onSubmit={event => { event.preventDefault(); setSearch(carry(search, Object.fromEntries(new FormData(event.currentTarget)))); }}>`,
        ...visible.map(n => `  <div className="field"><label htmlFor=${quote(n)}>{labelOf(${quote(n)})}</label><input id=${quote(n)} name=${quote(n)} ${/^(date|day|from|to|since|until)$/i.test(n) ? `type="date" ` : ""}defaultValue={query.${n}} ${p.needed.some(q => q.name === n) ? "required " : ""}/></div>`),
        ...p.needed.filter(q => /Id$/.test(q.name)).map(q => `  <div className="field"><label htmlFor=${quote(q.name)}>{labelOf(${quote(q.name)})}</label><input id=${quote(q.name)} name=${quote(q.name)} defaultValue={query.${q.name}} required /></div>`),
        `  <button type="submit">Show</button>`, `</form>`);
    } else if (optional.length) {
      src.use("react", "useState"); src.use(`${LIB}format.js`, "labelOf");
      const text = optional.filter(q => !/^(page|limit|size|cursor|offset)$/i.test(q.name)), page = optional.find(q => /^page$/i.test(q.name));
      body.push(`const [query, setQuery] = useState({${page ? " page: 1 " : ""}});`, `const answer = useRequest(() => ${api}(${[...p.params, "query"].join(", ")}), [${[...p.params, "query"].join(", ")}]);`);
      if (text.length) parts.push(`<form className="form" onSubmit={event => { event.preventDefault(); setQuery({ ...Object.fromEntries(new FormData(event.currentTarget))${page ? ", page: 1" : ""} }); }}>`, ...text.map(q => `  <div className="field"><label htmlFor=${quote(q.name)}>{labelOf(${quote(q.name === "q" ? "search" : q.name)})}</label><input id=${quote(q.name)} name=${quote(q.name)} /></div>`), `  <button type="submit">Search</button>`, `</form>`);
      p.paged = page;
    } else body.push(`const answer = useRequest(() => ${api}(${p.params.join(", ")}), [${p.params.join(", ")}]);`);

    // Hides a button from people who would be refused. The server checks it again.
    const gate = (ep) => {
      if (ep.auth !== "admin" || !server.sessions) return "";
      src.use(`${LIB}session.jsx`, "useSession");
      if (!body.includes("const { user } = useSession();")) body.unshift("const { user } = useSession();");
      return "user?.admin && ";
    };
    const inner = [];
    const plain = Object.entries(p.answer).filter(([k, v]) => !(Array.isArray(v) && v[0] && typeof v[0] === "object") && !["page", "total", "id"].includes(k)).map(([k]) => k);
    if (plain.length) { src.use(`${UI}Records.jsx`, "RecordFacts"); inner.push(`<RecordFacts record={data} fields={${literal(plain)}} />`); }
    for (const [key, sample] of p.lists) {
      const columns = Object.keys(sample[0]).filter(k => k !== "id" && !/Id$/.test(k));
      const acts = p.actions.filter(a => a.key === key), out = links.get(key);
      const rows = [];
      for (const l of out) {
        src.use("react-router-dom", "Link");
        let to = l.to, vals = l.values;
        if (l.k) to = to.replace(new RegExp(`:${l.k}$`), `\${item.${l.k}}`);
        if (l.params) to = l.to.replace(/\/:\w+/g, "") || "/";
        to = to.replace(/:(\w+)/g, (_, x) => `\${${x}}`);
        const extra = [...(pageId && !vals.some(([n]) => n === pageId) && l.values.length ? [[pageId, "data.id"]] : []), ...vals];
        if (extra.length) src.use(`${LIB}format.js`, "carry");
        rows.push(`<Link to={\`${to}${extra.length ? `?\${carry(search, { ${extra.map(([n, v]) => `${n}: ${v}`).join(", ")} })}` : ""}\`}>${jsx(l.title)}</Link>`);
      }
      for (const a of acts) {
        const f = functions.get(a.ep.id), fields = fieldsOf(a.ep);
        src.use(`${UI}RowAction.jsx`, "RowAction", "default");
        const call = src.use(f.file, f.name);
        const args = paramsOf(a.ep).map(x => (x === a.last ? "item.id" : x));
        const constant = `${camel(f.name)}Fields`;
        if (fields.length) tops.push(...fieldSource(constant, fields), "");
        const rest = f.has ? ["body"] : [];
        const key2 = a.ep.idempotent ? ["options"] : [];
        const from = server.requests.get(a.ep.id)?.meta.from, state = from?.field;
        const only = Array.isArray(from?.states) && state && columns.includes(state) ? `${literal(from.states)}.includes(item.${state}) && ` : "";
        const wrap = (text) => (only || gate(a.ep) ? `{${gate(a.ep)}${only}${text}}` : text);
        rows.push(wrap(`<RowAction label=${quote(jsx(short(a.ep, f.name)))}${fields.length ? ` fields={${constant}} given={item}` : " plain"} send={(${[...rest, ...key2].join(", ")}) => ${call}(${[...args, ...rest, ...key2].join(", ")})} onDone={answer.reload} />`));
      }
      src.use(`${UI}Records.jsx`, "RecordTable");
      const empty = p.needed.length ? "Nothing found. Fill in the form to search." : `There ${/s$/.test(key) ? "are" : "is"} no ${key === "items" ? pluralOf(sentenceCase(recordOfList(p, key)?.record || "entry").toLowerCase()) : sentenceCase(key).toLowerCase()} yet.`;
      if (p.lists.length > 1 || plain.length) inner.push(`<h2>${sentenceCase(key)}</h2>`);
      if (rows.length) inner.push(`<RecordTable`, `  items={data.${key}}`, `  columns={${literal(columns)}}`, `  empty=${quote(empty)}`, ...(rows.length === 1 && !rows[0].startsWith("{") ? [`  actions={item => ${rows[0]}}`] : [`  actions={item => (`, `    <>`, ...rows.map(r => `      ${r}`), `    </>`, `  )}`]), `/>`);
      else inner.push(`<RecordTable items={data.${key}} columns={${literal(columns)}} empty=${quote(empty)} />`);
    }
    if (p.paged) { const list = p.lists[0]?.[0]; inner.push(`<nav className="actions" aria-label="Pages">`, `  <button type="button" disabled={query.page <= 1} onClick={() => setQuery(q => ({ ...q, page: q.page - 1 }))}>Previous page</button>`, `  <button type="button" disabled={${list ? `data.${list}.length < 20` : "false"}} onClick={() => setQuery(q => ({ ...q, page: q.page + 1 }))}>Next page</button>`, `</nav>`); }
    if (!inner.length) inner.push(`<pre>{JSON.stringify(data, null, 2)}</pre>`);
    parts.push(`<Loaded request={answer}>`, `  {data => (`, ...(inner.filter(l => /^</.test(l) && !/^<\//.test(l)).length > 1 ? [`    <>`, ...indent(inner, 6), `    </>`] : indent(inner, 4)), `  )}`, `</Loaded>`);
    for (const ep of p.creates) {
      const f = functions.get(ep.id), fields = fieldsOf(ep);
      const call = src.use(f.file, f.name), a = `${camel(f.name)}Action`;
      src.use(`${LIB}useRequest.js`, "useAction");
      if (fields.length) {
        src.use(`${UI}ActionForm.jsx`, "ActionForm", "default");
        tops.push(...fieldSource(`${camel(f.name)}Fields`, fields), "");
        body.push(`const ${a} = useAction((body, options) => ${call}(${[...paramsOf(ep), "body", ...(ep.idempotent ? ["options"] : [])].join(", ")}), { onDone: answer.reload });`.replace("(body, options) =>", ep.idempotent ? "(body, options) =>" : "(body) =>"));
        parts.push(`<ActionForm title=${quote(jsx(short(ep, f.name)))} submit=${quote(jsx(short(ep, f.name)))} fields={${camel(f.name)}Fields} action={${a}} onSubmit={${a}.run} />`);
      } else {
        src.use(`${UI}RowAction.jsx`, "RowAction", "default");
        src.imports.get("../lib/useRequest.js")?.named.delete("useAction"); 
        const button = `<RowAction plain label=${quote(jsx(short(ep, f.name)))} send={(${ep.idempotent ? "options" : ""}) => ${call}(${[...paramsOf(ep), ...(ep.idempotent ? ["options"] : [])].join(", ")})} onDone={answer.reload} />`;
        parts.push(gate(ep) ? `{${gate(ep)}${button}}` : button);
      }
      if (body.some(l => l.includes("useAction("))) src.use(`${LIB}useRequest.js`, "useAction");
    }
    src.add(...tops, `/** ${comment(p.title)}. ${[p.ep, ...p.actions.map(a => a.ep), ...p.creates].map(e => e.id).join(", ")} */`, `export default function ${p.name}() {`, ...indent(body), `  return (`, `    <Page title=${quote(jsx(p.title))}>`, ...indent(parts, 6), `    </Page>`, `  );`, `}`);
    add(p.file, src.text(), { kind: "page", about: `${p.title}. The page at ${p.path}.`, refs: [p.screen, p.ep.id, ...p.actions.map(a => a.ep.id), ...p.creates.map(e => e.id)], functions: [{ name: p.name, endpoint: p.ep.id }] });
  }

  for (const p of formPages) {
    const src = new Source(p.file);
    const f = functions.get(p.ep.id), fields = [...p.params.map(name => ({ name, type: "text" })), ...fieldsOf(p.ep)];
    src.use(`${UI}Page.jsx`, "Page", "default"); src.use(`${UI}ActionForm.jsx`, "ActionForm", "default"); src.use(`${UI}Records.jsx`, "RecordFacts"); src.use(`${LIB}useRequest.js`, "useAction"); src.use("react-router-dom", "useSearchParams");
    const call = src.use(f.file, f.name);
    const shown = Object.keys(answerOf(p.ep));
    const opt = p.ep.idempotent;
    const args = [...p.params, ...(f.has ? ["body"] : []), ...(opt ? ["options"] : [])].join(", ");
    src.add(...fieldSource("fields", fields), "", `/** ${comment(p.title)}. ${p.ep.id} */`, `export default function ${p.name}() {`, `  const [search] = useSearchParams();`,
      `  const action = useAction((${f.has || p.params.length ? `{ ${[...p.params, ...(f.has ? ["...body"] : [])].join(", ")} }` : "_input"}${opt ? ", options" : ""}) => ${call}(${args}));`,
      `  return (`, `    <Page title=${quote(jsx(p.title))}>`, `      <ActionForm fields={fields} given={Object.fromEntries(search)} action={action} submit=${quote(jsx(p.title))} done="Done. The answer is below." onSubmit={action.run} />`,
      ...(shown.length ? [`      {action.answer && <RecordFacts record={action.answer} fields={${literal(shown)}} />}`] : []), `    </Page>`, `  );`, `}`);
    if (!shown.length) src.imports.delete("../components/Records.jsx");
    if (!shown.length) for (const k of src.imports.keys()) if (/Records\.jsx$/.test(k)) src.imports.delete(k);
    add(p.file, src.text(), { kind: "page", about: `${p.title}. The page at ${p.path}.`, refs: [p.screen, p.ep.id], functions: [{ name: p.name, endpoint: p.ep.id }] });
  }
  signInPages();
  app();
  return { pages: [...pages, ...formPages].map(p => ({ name: p.name, file: p.file, path: p.path, screen: p.screen, title: p.title, endpoint: p.ep.id })), apiFiles: modules.map(m => m.file) };

  function signInPages() {
    if (!server.sessions) return;
    const src = new Source("client/src/pages/SignInPage.jsx");
    src.use(`${UI}Page.jsx`, "Page", "default"); src.use(`${UI}ActionForm.jsx`, "ActionForm", "default"); src.use(`${LIB}useRequest.js`, "useAction"); src.use(`${LIB}session.jsx`, "useSession");
    const login = auth.get("login"), link = auth.get("link"), signup = auth.get("signup");
    const ep = login || link;
    const call = ep ? src.use(functions.get(ep.id).file, functions.get(ep.id).name) : null;
    if (!ep) src.use(`${LIB}http.js`, "request");
    if (signup) src.use("react-router-dom", "Link");
    const fields = ep ? fieldsOf(ep) : [{ name: "email", type: "email" }];
    const goes = Boolean(login || !ep);
    if (goes) { src.use("react-router-dom", "useNavigate"); src.use("react-router-dom", "useSearchParams"); }
    src.add(...fieldSource("fields", fields), "", ...(ep ? [] : [`// The blueprint does not say how people sign in. The server only allows this in development.`, `const signIn = (body) => request("POST", "/api/session", { body });`, ""]),
      `export default function SignInPage() {`, ...(goes ? [`  const { refresh } = useSession();`, `  const [search] = useSearchParams();`, `  const navigate = useNavigate();`,
        `  const action = useAction((body) => ${call || "signIn"}(body), { onDone: async () => {`, `    await refresh();`, `    const next = search.get("next") || "/";`, `    navigate(next.startsWith("/") && !next.startsWith("//") ? next : "/", { replace: true });`, `  } });`] : [`  const { user } = useSession();`, `  const action = useAction((body) => ${call}(body));`]),
      `  return (`, `    <Page title="Sign in">`, ...(goes ? [] : [`      {user && <p className="note">You are signed in as {user.email}.</p>}`]), `      <ActionForm fields={fields} action={action} submit=${quote(link && !login ? "Send me a link" : "Sign in")} done=${quote(link && !login ? "If this address has an account, a link is on its way." : "You are signed in.")} onSubmit={action.run} />`, ...(signup ? [`      <p>No account yet? <Link to="/sign-up">Create one</Link></p>`] : []), `    </Page>`, `  );`, `}`);
    add(src.path, src.text(), { kind: "page", about: "Signing in.", refs: [ep?.id, facts.accounts?.id], functions: [{ name: "SignInPage", endpoint: ep?.id || null }] });
    if (signup) {
      const s = new Source("client/src/pages/SignUpPage.jsx"), f = functions.get(signup.id);
      s.use(`${UI}Page.jsx`, "Page", "default"); s.use(`${UI}ActionForm.jsx`, "ActionForm", "default"); s.use(`${LIB}useRequest.js`, "useAction"); s.use(`${LIB}session.jsx`, "useSession"); s.use("react-router-dom", "useNavigate"); s.use(f.file, f.name);
      s.add(...fieldSource("fields", fieldsOf(signup)), "", `export default function SignUpPage() {`, `  const { refresh } = useSession();`, `  const navigate = useNavigate();`, `  const action = useAction((body) => ${f.name}(body), { onDone: async () => { await refresh(); navigate("/", { replace: true }); } });`, `  return (`, `    <Page title="Create an account">`, `      <ActionForm fields={fields} action={action} submit="Create account" done="Your account is ready." onSubmit={action.run} />`, `    </Page>`, `  );`, `}`);
      add(s.path, s.text(), { kind: "page", about: "Creating an account.", refs: [signup.id, facts.accounts?.id], functions: [{ name: "SignUpPage", endpoint: signup.id }] });
    }
    if (link) {
      const s = new Source("client/src/pages/SignInLinkPage.jsx");
      s.use("react", "useEffect"); s.use("react", "useRef"); s.use("react-router-dom", "useNavigate"); s.use("react-router-dom", "useParams"); s.use(`${UI}Page.jsx`, "Page", "default"); s.use(`${UI}States.jsx`, "ErrorNote"); s.use(`${UI}States.jsx`, "Loading"); s.use(`${LIB}useRequest.js`, "useAction"); s.use(`${LIB}session.jsx`, "useSession"); s.use(`${LIB}http.js`, "request");
      s.add(`/** Opens the link from the email. */`, `export default function SignInLinkPage() {`, `  const { token } = useParams();`, `  const { refresh } = useSession();`, `  const navigate = useNavigate();`, `  const started = useRef(false);`, `  const action = useAction(() => request("POST", "/api/session/from-link", { body: { token } }), { onDone: async () => { await refresh(); navigate("/", { replace: true }); } });`,
        `  // A link works once, so it must not be sent twice.`, `  useEffect(() => { if (!started.current) { started.current = true; action.run(); } });`, `  return <Page title="Signing you in">{action.error ? <ErrorNote error={action.error} /> : <Loading />}</Page>;`, `}`);
      add(s.path, s.text(), { kind: "page", about: "Turns a sign-in link into a session.", refs: [link.id], functions: [{ name: "SignInLinkPage", endpoint: link.id }] });
    }
  }
  function app() {
    const all = [...pages, ...formPages];
    const src = new Source("client/src/App.jsx");
    for (const x of ["Link", "Route", "Routes"]) src.use("react-router-dom", x);
    const S = server.sessions;
    if (S) src.use(`${LIB}session.jsx`, "useSession");
    const guarded = all.some(p => p.ep.auth !== "public") && S;
    if (guarded) src.use(`${LIB}session.jsx`, "RequireSession");
    src.use("client/src/pages/HomePage.jsx", "HomePage", "default"); src.use(`${UI}Page.jsx`, "Page", "default");
    const route = (path, el) => `        <Route path=${quote(path)} element={${el}} />`;
    const names = new Map();
    for (const p of all) { let n = p.name; if ([...names.values()].includes(n)) n = `${pascal(componentOf(bp, p.screen).name)}${n}`; names.set(p, n); src.use(p.file, n, "default"); }
    if (S) src.use("client/src/pages/SignInPage.jsx", "SignInPage", "default");
    if (S && auth.has("signup")) src.use("client/src/pages/SignUpPage.jsx", "SignUpPage", "default");
    if (S && auth.has("link")) src.use("client/src/pages/SignInLinkPage.jsx", "SignInLinkPage", "default");
    src.add(`export default function App() {`, ...(S ? [`  const { user, signOut } = useSession();`] : []), `  return (`, `    <>`, `      <nav className="bar" aria-label="Main">`, `        <strong><Link to="/">${jsx(bp.project?.name || "App")}</Link></strong>`,
      ...(S ? [`        {user ? <><span>{user.email}</span><button type="button" onClick={signOut}>Sign out</button></> : <Link to="/sign-in">Sign in</Link>}`] : []), `      </nav>`, `      <Routes>`, route("/", "<HomePage />"),
      ...(S ? [route("/sign-in", "<SignInPage />")] : []), ...(S && auth.has("signup") ? [route("/sign-up", "<SignUpPage />")] : []), ...(S && auth.has("link") ? [route("/sign-in/:token", "<SignInLinkPage />")] : []),
      ...all.map(p => route(p.path, p.ep.auth !== "public" && S ? `<RequireSession><${names.get(p)} /></RequireSession>` : `<${names.get(p)} />`)), route("*", `<Page title="Page not found"><Link to="/">Go to the start page</Link></Page>`), `      </Routes>`, `    </>`, `  );`, `}`);
    add(src.path, src.text(), { kind: "page", about: "The routes of the client and the bar on top.", refs: [], functions: [{ name: "App" }] });

    const home = new Source("client/src/pages/HomePage.jsx");
    home.use("react-router-dom", "Link"); home.use(`${UI}Page.jsx`, "Page", "default");
    const sections = screens.map(s => ({ s, open: all.filter(p => p.screen === s.id) })).filter(x => x.open.length);
    const lines = sections.flatMap(({ s, open }) => {
      const flat = open.filter(p => p.form || !p.params.length), deep = open.filter(p => !p.form && p.params.length && !pages.some(x => x.main === p.main && !x.params.length && x.lists.length && /\/:\w+$/.test(p.path)));
      return [`<section>`, `  <h2>${jsx(s.name)}</h2>`, ...(s.description ? [`  <p>${jsx(s.description)}</p>`] : []), ...(flat.length ? [`  <ul>`, ...flat.map(p => `    <li><Link to=${quote(p.path)}>${jsx(p.title)}</Link></li>`), `  </ul>`] : []), ...deep.map(p => { home.use(`${UI}OpenPage.jsx`, "OpenPage", "default"); return `  <OpenPage title=${quote(jsx(p.title))} path=${quote(p.path)} names={${literal(p.params)}} />`; }), `</section>`];
    });
    home.add(`export default function HomePage() {`, `  return (`, `    <Page title=${quote(jsx(bp.project?.name || "Start"))} about=${quote(jsx(bp.project?.summary || ""))}>`, ...indent(lines, 6), `    </Page>`, `  );`, `}`);
    add(home.path, home.text(), { kind: "page", about: "The start page, with a link to everything the app can do.", refs: screens.map(s => s.id), functions: [{ name: "HomePage" }] });
    add("client/src/main.jsx", [`import { StrictMode } from "react";`, `import { createRoot } from "react-dom/client";`, `import { BrowserRouter } from "react-router-dom";`, `import App from "./App.jsx";`, ...(S ? [`import { SessionProvider } from "./lib/session.jsx";`] : []), `import "./styles.css";`, "", `createRoot(document.getElementById("root")).render(`, `  <StrictMode>`, `    <BrowserRouter>`, ...(S ? [`      <SessionProvider>`, `        <App />`, `      </SessionProvider>`] : [`      <App />`]), `    </BrowserRouter>`, `  </StrictMode>`, `);`, ""].join("\n"), { kind: "config", about: "Starts the client.", refs: [], functions: [] });
  }
}
const member = (v, n) => `${v}.${n}`;
export { elementKeys };
