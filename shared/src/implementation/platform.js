/**
 * Files every implementation needs in the same form: sessions, errors, the job
 * queue, request state in the client. A file is only added when something
 * imports it.
 */
export const PLATFORM = {
  "client/src/components/ActionForm.jsx": `import { useId, useState } from "react";
import { labelOf } from "../lib/format.js";
import { Done, ErrorNote } from "./States.jsx";

/** What a person typed, as the API expects it. Empty optional fields are left out. */
function read(field, text) {
  if (field.type === "check") return Boolean(text);
  if (text === "" || text === undefined) return undefined;
  if (field.type === "money") return Math.round(Number(text) * 100);
  if (field.type === "number") return Number(text);
  if (field.type === "moment") return new Date(text).toISOString();
  if (field.type === "json") return JSON.parse(text);
  return text;
}
const pad = (n) => String(n).padStart(2, "0");
function start(field, given) {
  if (given === undefined || given === null) return field.type === "check" ? false : field.start ?? "";
  if (field.type === "money") return String(given / 100);
  if (field.type === "json") return JSON.stringify(given, null, 2);
  if (field.type === "moment") { const d = new Date(given); return \`\${d.getFullYear()}-\${pad(d.getMonth() + 1)}-\${pad(d.getDate())}T\${pad(d.getHours())}:\${pad(d.getMinutes())}\`; }
  return String(given);
}

function Input({ id, field, value, onChange, invalid }) {
  const common = { id, name: field.name, required: !field.optional, "aria-invalid": invalid || undefined, "aria-describedby": invalid ? \`\${id}-error\` : undefined };
  if (field.type === "check") return <input {...common} required={false} type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} />;
  const text = { ...common, value, onChange: e => onChange(e.target.value) };
  if (field.options) return <select {...text}><option value="">Choose one</option>{field.options.map(o => <option key={o} value={o}>{labelOf(o)}</option>)}</select>;
  if (field.type === "json") return <textarea {...text} rows={6} spellCheck="false" />;
  const type = { money: "number", number: "number", moment: "datetime-local", day: "date", email: "email", password: "password" }[field.type] || "text";
  return <input {...text} type={type} step={field.type === "money" ? "0.01" : field.type === "number" ? "any" : undefined} min={field.type === "money" ? "0" : undefined} autoComplete={field.type === "password" ? "current-password" : field.type === "email" ? "email" : "off"} />;
}

/** A form for one API request. Refused fields are marked where they are. */
export default function ActionForm({ title, fields, action, given = {}, submit = "Save", done = "Saved.", onSubmit }) {
  const base = useId();
  const [values, setValues] = useState(() => Object.fromEntries(fields.map(f => [f.name, start(f, given[f.name])])));
  const [problem, setProblem] = useState(null);
  const send = (event) => {
    event.preventDefault();
    try {
      setProblem(null);
      onSubmit(Object.fromEntries(fields.map(f => [f.name, read(f, values[f.name])]).filter(([, v]) => v !== undefined)));
    } catch {
      setProblem("One of the fields is not valid JSON.");
    }
  };
  const refused = action.error?.fields || {};
  return (
    <form className="form" onSubmit={send}>
      {title && <h2>{title}</h2>}
      {fields.map(f => (
        <div className="field" key={f.name}>
          <label htmlFor={\`\${base}-\${f.name}\`}>{labelOf(f.name)}{f.optional && <small> (optional)</small>}</label>
          <Input id={\`\${base}-\${f.name}\`} field={f} value={values[f.name]} invalid={Boolean(refused[f.name])} onChange={v => setValues(old => ({ ...old, [f.name]: v }))} />
          {refused[f.name] && <p className="field-error" id={\`\${base}-\${f.name}-error\`}>{refused[f.name]}</p>}
        </div>
      ))}
      <button type="submit" disabled={action.busy}>{action.busy ? "Working…" : submit}</button>
      {problem ? <ErrorNote error={{ message: problem }} /> : <ErrorNote error={action.error} />}
      <Done action={action}>{done}</Done>
    </form>
  );
}
`,

  "client/src/components/OpenPage.jsx": `import { useId } from "react";
import { useNavigate } from "react-router-dom";
import { labelOf } from "../lib/format.js";

/** Opens a page whose address needs a value, such as the short name of a business. */
export default function OpenPage({ title, path, names }) {
  const base = useId();
  const navigate = useNavigate();
  const open = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    navigate(names.reduce((address, name) => address.replace(\`:\${name}\`, encodeURIComponent(form.get(name))), path));
  };
  return (
    <form className="open-page" onSubmit={open}>
      <strong>{title}</strong>
      {names.map(name => <span key={name}><label htmlFor={\`\${base}-\${name}\`}>{labelOf(name)}</label><input id={\`\${base}-\${name}\`} name={name} required /></span>)}
      <button type="submit">Open</button>
    </form>
  );
}
`,

  "client/src/components/Page.jsx": `import { useEffect } from "react";

export default function Page({ title, about, children }) {
  useEffect(() => { document.title = title; }, [title]);
  return (
    <main className="page">
      <header>
        <h1>{title}</h1>
        {about && <p>{about}</p>}
      </header>
      {children}
    </main>
  );
}
`,

  "client/src/components/Records.jsx": `import { labelOf, show } from "../lib/format.js";
import { Empty } from "./States.jsx";

/** A list as a table. \`actions\` draws what can be done with one row. */
export function RecordTable({ items, columns, actions, empty }) {
  if (!items?.length) return <Empty>{empty}</Empty>;
  return (
    <div className="table">
      <table>
        <thead><tr>{columns.map(c => <th key={c} scope="col">{labelOf(c)}</th>)}{actions && <th scope="col">Actions</th>}</tr></thead>
        <tbody>
          {items.map((item, i) => (
            <tr key={item.id ?? i}>
              {columns.map(c => <td key={c}>{show(c, item[c])}</td>)}
              {actions && <td className="actions">{actions(item)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One record as names and values. */
export function RecordFacts({ record, fields }) {
  return <dl className="facts">{fields.map(f => <div key={f}><dt>{labelOf(f)}</dt><dd>{show(f, record[f])}</dd></div>)}</dl>;
}
`,

  "client/src/components/RowAction.jsx": `import { useState } from "react";
import { useAction } from "../lib/useRequest.js";
import ActionForm from "./ActionForm.jsx";
import { Done, ErrorNote } from "./States.jsx";

/** A button on one record. When the request needs input, it opens a small form first. */
export default function RowAction({ label, send, fields = [], given, onDone, plain = false }) {
  const action = useAction(send, { onDone });
  const [open, setOpen] = useState(false);
  if (!fields.length) return (
    <span className="row-action">
      <button type="button" disabled={action.busy} onClick={() => (plain ? action.run() : action.run({}))}>{action.busy ? "Working…" : label}</button>
      <ErrorNote error={action.error} />
      <Done action={action}>Done.</Done>
    </span>
  );
  return (
    <span className="row-action">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}>{label}</button>
      {open && <ActionForm fields={fields} given={given} action={action} submit={label} done="Done." onSubmit={body => action.run(body)} />}
    </span>
  );
}
`,

  "client/src/components/States.jsx": `export const Loading = () => <p className="note" role="status">Loading…</p>;
export const Empty = ({ children = "There is nothing here yet." }) => <p className="note">{children}</p>;
export function ErrorNote({ error, retry }) {
  if (!error) return null;
  return (
    <div className="note is-error" role="alert">
      <p>{error.message}</p>
      {retry && <button type="button" onClick={retry}>Try again</button>}
    </div>
  );
}

/** Waits for a request and then draws what came back. */
export function Loaded({ request, children }) {
  if (request.error) return <ErrorNote error={request.error} retry={request.reload} />;
  if (!request.data) return <Loading />;
  return children(request.data);
}

/** Says that an action worked, and shows what the server answered. */
export function Done({ action, children }) {
  if (!action.answer) return null;
  return <div className="note is-done" role="status">{children}</div>;
}
`,

  "client/src/lib/format.js": `/** Values as people read them, going by the name of the field. */
export const labelOf = (name) => {
  const words = name.replace(/(Cents|Utc)$/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });
const moment = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function show(name, value) {
  if (value === null || value === undefined || value === "") return "None";
  if (/Cents$/.test(name)) return money.format(value / 100);
  if (/(At|Utc|Until|Date)$|^(at|t|date)$/.test(name) && !Number.isNaN(Date.parse(value))) return moment.format(new Date(value));
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return \`\${value.length} \${value.length === 1 ? "entry" : "entries"}\`;
  if (typeof value === "object") return Object.entries(value).map(([k, v]) => \`\${labelOf(k)}: \${show(k, v)}\`).join(", ");
  return /^(status|state|role)$/.test(name) ? labelOf(String(value)) : String(value);
}

/** Adds values to the ones already in the address, so the next page knows them. */
export function carry(search, values) {
  const next = new URLSearchParams(search);
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== null) next.set(k, v);
  return next.toString();
}
`,

  "client/src/lib/http.js": `/** What went wrong, in words the page can show, with the fields it is about. */
export class ApiError extends Error {
  constructor(status, answer) {
    super(answer?.error || (status ? \`The server answered with \${status}.\` : "The server cannot be reached. Check your connection and try again."));
    this.status = status;
    this.fields = answer?.fields || {};
  }
}
export const newKey = () => crypto.randomUUID();

/** One request to the API. The session travels in a cookie the page cannot read. */
export async function request(method, path, { body, query, key } = {}) {
  const search = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();
  let response;
  try {
    response = await fetch(search ? \`\${path}?\${search}\` : path, {
      method, credentials: "same-origin",
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(key ? { "idempotency-key": key } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new ApiError(0, null);
  }
  const text = await response.text();
  let answer = null;
  try { answer = text ? JSON.parse(text) : null; } catch { /* A proxy answered with a page of its own. */ }
  if (!response.ok) throw new ApiError(response.status, answer);
  return answer;
}
`,

  "client/src/lib/session.jsx": `import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { request } from "./http.js";
import { Loading } from "../components/States.jsx";

const Session = createContext(null);
export const useSession = () => useContext(Session);

/** Knows who is signed in. The server decides; this only remembers its answer. */
export function SessionProvider({ children }) {
  const [user, setUser] = useState(undefined);
  const refresh = useCallback(async () => {
    try { setUser((await request("GET", "/api/session")).user); } catch { setUser(null); }
  }, []);
  const signOut = useCallback(async () => { await request("DELETE", "/api/session"); setUser(null); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const value = useMemo(() => ({ user, refresh, signOut }), [user, refresh, signOut]);
  return <Session.Provider value={value}>{children}</Session.Provider>;
}

/** Shows a page to signed-in people and sends everyone else to the sign-in page and back. */
export function RequireSession({ children }) {
  const { user } = useSession();
  const { pathname, search } = useLocation();
  if (user === undefined) return <Loading />;
  if (!user) return <Navigate to={\`/sign-in?next=\${encodeURIComponent(pathname + search)}\`} replace />;
  return children;
}
`,

  "client/src/lib/useRequest.js": `import { useCallback, useEffect, useRef, useState } from "react";
import { newKey } from "./http.js";

/** Loads something and keeps it. \`reload\` fetches it again without emptying the page. */
export function useRequest(load, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const latest = useRef(0);
  // The caller names what the request depends on, as with useEffect.
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    setState(s => ({ ...s, loading: true, error: null }));
    try {
      const data = await run();
      if (turn === latest.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (turn === latest.current) setState({ data: null, error, loading: false });
    }
  }, [run]);
  useEffect(() => { reload(); return () => { latest.current += 1; }; }, [reload]);
  return { ...state, reload };
}

/** Runs something when a person asks for it. A repeated try sends the same key, so it takes effect once. */
export function useAction(send, { onDone } = {}) {
  const [state, setState] = useState({ busy: false, error: null, answer: null });
  const key = useRef(null);
  const run = async (...args) => {
    key.current ||= newKey();
    setState({ busy: true, error: null, answer: null });
    try {
      const answer = await send(...args, { key: key.current });
      key.current = null;
      setState({ busy: false, error: null, answer: answer ?? {} });
      // Payment pages live at the payment service.
      if (answer?.checkoutUrl?.startsWith("https://")) window.location.assign(answer.checkoutUrl);
      onDone?.(answer);
      return answer;
    } catch (error) {
      // A refusal is final for this key. Only a lost connection is worth repeating with it.
      if (error.status) key.current = null;
      setState({ busy: false, error, answer: null });
      return undefined;
    }
  };
  return { ...state, run };
}
`,

  "client/src/styles.css": `:root { --ink: #1c2430; --soft: #586374; --line: #d9dee6; --page: #f6f7f9; --panel: #fff; --accent: #1d5fd1; --bad: #b3261e; --good: #1f7a4d; color-scheme: light dark; font: 16px/1.55 system-ui, sans-serif; }
@media (prefers-color-scheme: dark) { :root { --ink: #e8ebf0; --soft: #a4adbb; --line: #333b47; --page: #15191f; --panel: #1c2129; --accent: #7eb0ff; --bad: #ff9a92; --good: #7fd6a8; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); }
a { color: var(--accent); }
.bar { display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; padding: 14px 24px; background: var(--panel); border-bottom: 1px solid var(--line); }
.bar strong { margin-right: auto; }
.page { max-width: 960px; margin: 0 auto; padding: 32px 24px 80px; display: grid; gap: 28px; }
.page h1 { margin: 0; font-size: 1.7rem; line-height: 1.2; }
.page h2 { margin: 0; font-size: 1.1rem; }
.page header p, .note { color: var(--soft); margin: 4px 0 0; }
.note { padding: 12px 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); }
.note p { margin: 0 0 8px; } .note.is-error { color: var(--bad); border-color: currentcolor; } .note.is-done { color: var(--good); border-color: currentcolor; }
.table { overflow-x: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
table { width: 100%; border-collapse: collapse; } th, td { text-align: left; padding: 10px 14px; border-bottom: 1px solid var(--line); vertical-align: top; } th { color: var(--soft); font-weight: 600; font-size: .9rem; } tr:last-child td { border-bottom: 0; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.facts { margin: 0; display: grid; gap: 10px; } .facts div { display: grid; grid-template-columns: 180px 1fr; gap: 12px; } .facts dt { color: var(--soft); } .facts dd { margin: 0; overflow-wrap: anywhere; }
.form, .open-page { display: grid; gap: 14px; max-width: 460px; padding: 18px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
.field { display: grid; gap: 4px; } .field label { font-weight: 600; } .field small { font-weight: 400; color: var(--soft); } .field-error { margin: 0; color: var(--bad); }
input, select, textarea { font: inherit; color: inherit; background: var(--page); border: 1px solid var(--line); border-radius: 6px; padding: 9px 11px; width: 100%; } input[type="checkbox"] { width: auto; justify-self: start; }
[aria-invalid] { border-color: var(--bad); }
button { font: inherit; font-weight: 600; padding: 9px 16px; min-height: 40px; border-radius: 6px; border: 1px solid var(--line); background: var(--panel); color: var(--ink); cursor: pointer; } button[type="submit"] { background: var(--accent); border-color: var(--accent); color: var(--panel); justify-self: start; } button:disabled { opacity: .6; cursor: default; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 560px) { .facts div { grid-template-columns: 1fr; gap: 0; } .page { padding: 24px 16px 64px; } }
`,

  "server/src/middleware/auth.js": `import { timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import { isAdmin, readSession, rolesOf, tokenOf } from "../platform/session.js";

/** Refuses requests without a valid session. */
export function requireAuth(req, res, next) {
  try {
    req.user = readSession(tokenOf(req));
    next();
  } catch {
    res.status(401).json({ error: "Sign in to continue." });
  }
}

/** Refuses people without this role. */
export const requireRole = (role) => (req, res, next) => {
  const allowed = role === "admin" ? isAdmin(req.user) : rolesOf(req.user).includes(role);
  if (allowed) return next();
  res.status(403).json({ error: "You are not allowed to do this." });
};

/** For calls between systems: a shared key instead of a session. */
export function requireServiceKey(req, res, next) {
  const [given, known] = [Buffer.from(req.get("authorization") || ""), Buffer.from(\`Bearer \${config.serviceKey}\`)];
  if (config.serviceKey && given.length === known.length && timingSafeEqual(given, known)) return next();
  res.status(401).json({ error: "A valid service key is required." });
}
`,

  "server/src/middleware/errors.js": `import { config } from "../config.js";

export const notFound = (req, res) => res.status(404).json({ error: \`There is nothing at \${req.method} \${req.path}.\` });

/** Turns every failure into the same shape of answer. */
export function handleErrors(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.name === "ZodError") {
    return res.status(req.inputStatus || 400).json({ error: "Check the highlighted fields.", fields: Object.fromEntries(error.issues.map(i => [i.path.join(".") || "input", i.message])) });
  }
  if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ error: error.message });
  if (error.code === 11000) return res.status(409).json({ error: \`Another record already has the same \${Object.keys(error.keyPattern || {}).join(" and ") || "value"}.\` });
  const status = error.status || 500;
  if (status >= 500 && !config.test) console.error(error);
  res.status(status).json({ error: status === 500 ? "Something went wrong on the server." : error.message, ...(error.details && !config.production ? { details: error.details } : {}) });
}
`,

  "server/src/middleware/idempotency.js": `import { createHash } from "node:crypto";
import mongoose from "mongoose";

/** Answers that were given for an Idempotency-Key. They are kept for a day. */
const answerSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  body: String,
  status: Number,
  answer: mongoose.Schema.Types.Mixed,
  createdAt: { type: Date, default: Date.now, expires: "1d" }
});
const SavedAnswer = mongoose.models.SavedAnswer || mongoose.model("SavedAnswer", answerSchema);
const fingerprint = (value) => createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex");

/** Makes a repeated request get the first answer instead of running twice. */
export async function requireIdempotencyKey(req, res, next) {
  const sent = req.get("Idempotency-Key");
  if (!sent) return res.status(400).json({ error: "Send an Idempotency-Key header with this request." });
  const key = \`\${req.user?.id || "public"}:\${req.method}:\${req.originalUrl}:\${sent}\`;
  const body = fingerprint(req.body);
  try {
    await SavedAnswer.create({ key, body });
  } catch (error) {
    if (error.code !== 11000) return next(error);
    const saved = await SavedAnswer.findOne({ key });
    if (saved && saved.body !== body) return res.status(409).json({ error: "This key was used for a different request." });
    if (saved?.status) return res.status(saved.status).json(saved.answer);
    return res.status(409).json({ error: "The first request with this key is still running." });
  }
  const json = res.json.bind(res);
  res.json = (answer) => {
    // A failure is not kept, so the caller can try again with the same key.
    const done = res.statusCode < 500 ? SavedAnswer.updateOne({ key }, { status: res.statusCode, answer }) : SavedAnswer.deleteOne({ key });
    done.catch(() => {}).finally(() => json(answer));
    return res;
  };
  next();
}
`,

  "server/src/middleware/rateLimit.js": `import { rateLimit } from "express-rate-limit";
import { config } from "../config.js";

/** Refuses callers that try too often: 20 requests in 15 minutes from one address. */
export const strictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.test ? 10000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait a few minutes and try again." }
});
`,

  "server/src/middleware/validate.js": `/** Checks part of a request against a schema and keeps only the known fields. */
export const checkBody = (schema, status = 400) => (req, _res, next) => {
  req.inputStatus = status;
  req.input = schema.parse(req.body ?? {});
  next();
};
export const checkQuery = (schema, status = 400) => (req, _res, next) => {
  req.inputStatus = status;
  req.search = schema.parse(req.query ?? {});
  next();
};
`,

  "server/src/platform/access.js": `import { HttpError } from "./errors.js";
import { isAdmin } from "./session.js";

/** True when one of the paths leads from the record to this person. */
export async function owns(user, record, owners) {
  if (!user) return false;
  for (const { field, within, Model, person } of owners) {
    const values = within ? (record.get(within) || []).map(x => x?.[field]) : [record.get(field)];
    if (!Model) {
      if (values.some(v => v && String(v) === String(user.id))) return true;
    } else if (await Model.exists({ _id: { $in: values.filter(Boolean) }, [person]: user.id })) return true;
  }
  return false;
}

/** Refuses people the record does not belong to. Administrators may act on every record. */
export async function assertOwner(user, record, owners, { status = 404, message = "Not found." } = {}) {
  if (isAdmin(user) || (await owns(user, record, owners))) return;
  throw new HttpError(status, message);
}

/** The one record of a kind this person has, such as their shop or their business. */
export async function mine(Model, person, user, name) {
  const record = await Model.findOne({ [person]: user.id });
  if (!record) throw new HttpError(403, \`You need a \${name} account to do this.\`);
  return record;
}

/** Refuses people who are not in this group. */
export async function assertMember(Model, group, groupId, person, value) {
  const member = await Model.findOne({ [group]: groupId, [person]: value });
  if (!member) throw new HttpError(403, "You are not a member here.");
  return member;
}
`,

  "server/src/platform/cache.js": `/** A small cache in this process. Swap this file for a Redis client once several servers run side by side. */
const entries = new Map();
const LIMIT = 500;

export async function remember(key, seconds, load) {
  const hit = entries.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await load();
  if (entries.size >= LIMIT) entries.delete(entries.keys().next().value);
  entries.set(key, { value, until: Date.now() + seconds * 1000 });
  return value;
}
export const forget = (prefix) => { for (const key of entries.keys()) if (key.startsWith(prefix)) entries.delete(key); };
`,

  "server/src/platform/errors.js": `/** An answer that is not a success. The error middleware turns it into a response. */
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** A successful answer whose status differs from the usual one for the request. */
export class Answer {
  constructor(status, body) {
    this.status = status;
    this.body = body;
  }
}

export const send = (res, status, result) => {
  const [code, body] = result instanceof Answer ? [result.status, result.body] : [status, result];
  if (body === undefined || code === 204) return res.status(code).end();
  return res.status(code).json(body);
};
`,

  "server/src/platform/passwords.js": `import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(String(password), salt, 64);
  return \`\${salt.toString("base64url")}.\${key.toString("base64url")}\`;
}

export async function passwordMatches(password, stored) {
  const [salt, key] = String(stored || "").split(".");
  // The work is done even without an account, so the answer takes as long either way.
  const known = Buffer.from(key || "", "base64url");
  const given = await derive(String(password), Buffer.from(salt || "none", "base64url"), 64);
  return known.length === given.length && timingSafeEqual(known, given);
}
`,

  "server/src/platform/providers.js": `import mongoose from "mongoose";
import { config } from "../config.js";
import { HttpError } from "./errors.js";

/** What outside services answered, so a later refund or lookup can find it by our own reference. */
const callSchema = new mongoose.Schema({
  provider: { type: String, required: true },
  kind: { type: String, required: true },
  reference: { type: String, index: true },
  externalId: String,
  amountCents: Number
}, { timestamps: true });
export const ProviderCall = mongoose.models.ProviderCall || mongoose.model("ProviderCall", callSchema);

const told = new Set();
/**
 * True when the service has its keys. Without them, development gets a labelled
 * stand-in answer and production refuses, so nothing pretends to have worked.
 */
export function ready(provider, names) {
  const missing = names.filter(name => !process.env[name]);
  if (!missing.length && !config.test) return true;
  if (config.production) throw new HttpError(503, \`\${provider} is not set up: \${missing.join(", ")} missing.\`);
  if (!told.has(provider) && !config.test) console.warn(\`[simulated] \${provider} has no keys (\${missing.join(", ")}). Its answers are made up.\`);
  told.add(provider);
  return false;
}

/** One request to an outside service, with a time limit and a readable failure. */
export async function call(provider, url, { method = "POST", headers = {}, json, form, timeout = 10000 } = {}) {
  const body = json !== undefined ? JSON.stringify(json) : form ? new URLSearchParams(form).toString() : undefined;
  let response;
  try {
    response = await fetch(url, {
      method, body, signal: AbortSignal.timeout(timeout),
      headers: { ...(body ? { "content-type": json !== undefined ? "application/json" : "application/x-www-form-urlencoded" } : {}), ...headers }
    });
  } catch (error) {
    throw new HttpError(502, \`\${provider} did not answer.\`, error.message);
  }
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* Some services answer with plain text. */ }
  if (!response.ok) throw Object.assign(new HttpError(502, \`\${provider} refused the request.\`, data?.error?.message || data?.message || text.slice(0, 200)), { providerStatus: response.status });
  return data;
}

export const fakeId = (prefix) => \`\${prefix}_simulated_\${new mongoose.Types.ObjectId()}\`;
`,

  "server/src/platform/queue.js": `import mongoose from "mongoose";
import { config } from "../config.js";

/** Background jobs, kept in MongoDB so they survive a restart. */
const jobSchema = new mongoose.Schema({
  topic: { type: String, required: true, index: true },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: { type: String, enum: ["waiting", "running", "done", "failed"], default: "waiting", index: true },
  attempts: { type: Number, default: 0 },
  runAt: { type: Date, default: Date.now, index: true },
  lockedUntil: Date,
  error: String
}, { timestamps: true });
export const Job = mongoose.models.Job || mongoose.model("Job", jobSchema);

const handlers = new Map();
/** Register the function that works on a topic. */
export const handle = (topic, run, { attempts = 5, backoffMinutes = 1 } = {}) => handlers.set(topic, { run, attempts, backoffMinutes });
export const topics = () => [...handlers.keys()];

export const publish = (topic, payload, { runAt = new Date() } = {}) => Job.create({ topic, payload, runAt });

/** Take the next job that is due and run it. Returns the job, or null when there is nothing to do. */
export async function workOnce(now = new Date()) {
  const job = await Job.findOneAndUpdate(
    { topic: { $in: topics() }, runAt: { $lte: now }, $or: [{ status: "waiting" }, { status: "running", lockedUntil: { $lt: now } }] },
    { $set: { status: "running", lockedUntil: new Date(now.getTime() + 60000) }, $inc: { attempts: 1 } },
    { sort: { runAt: 1 }, returnDocument: "after" }
  );
  if (!job) return null;
  const { run, attempts, backoffMinutes } = handlers.get(job.topic);
  try {
    await run(job.payload, job);
    job.status = "done";
    job.error = undefined;
  } catch (error) {
    job.error = error.message;
    job.status = job.attempts >= attempts ? "failed" : "waiting";
    job.runAt = new Date(Date.now() + backoffMinutes * 60000);
    if (!config.test) console.error(\`[job] \${job.topic} attempt \${job.attempts} failed: \${error.message}\`);
  }
  await job.save();
  return job;
}

/** Keep working until stopped. \`every\` runs small upkeep tasks between jobs. */
export function startWorking({ every = [], pause = 1000 } = {}) {
  let stopped = false;
  const loop = async () => {
    while (!stopped) {
      try {
        for (const task of every) await task();
        while (!stopped && (await workOnce()));
      } catch (error) {
        console.error("[worker]", error.message);
      }
      await new Promise(resolve => { setTimeout(resolve, pause); });
    }
  };
  loop();
  return () => { stopped = true; };
}
`,

  "server/src/platform/records.js": `import mongoose from "mongoose";
import { HttpError } from "./errors.js";

export const isId = (value) => mongoose.isValidObjectId(value) && /^[a-f0-9]{24}$/i.test(String(value));

/** The record behind a reference, or the given answer when it does not exist. */
export async function findOrFail(Model, id, name, status = 404) {
  const record = isId(id) ? await Model.findById(id) : null;
  if (!record) throw new HttpError(status, \`There is no \${name} with this ID.\`);
  return record;
}

/** One field of many records by ID, read in a single query: names for a list. */
export async function valuesOf(Model, ids, field) {
  const records = await Model.find({ _id: { $in: [...new Set(ids.map(String))] } }).select(field);
  return new Map(records.map(r => [String(r._id), r.get(field)]));
}

export const isDuplicate = (error) => error?.code === 11000;

/** Page \`page\` of a query, newest first unless the caller sorts it. */
export async function pageOf(Model, filter, { page = 1, size = 20, sort = { createdAt: -1 } } = {}) {
  const at = Math.max(1, Number(page) || 1);
  const [items, total] = await Promise.all([
    Model.find(filter).sort(sort).skip((at - 1) * size).limit(size),
    Model.countDocuments(filter)
  ]);
  return { items, total, page: at };
}

/** Text a person typed, as a search that cannot be used to run a pattern of their own. */
export const contains = (text) => new RegExp(String(text).replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&"), "i");

/** A range on one field, leaving out the ends that were not given. */
export function between(from, to, read = (x) => x) {
  const range = {};
  if (from !== undefined && from !== "") range.$gte = read(from);
  if (to !== undefined && to !== "") range.$lte = read(to);
  return Object.keys(range).length ? range : undefined;
}

/** A filter without the conditions nobody asked for. */
export const only = (filter) => Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined && v !== ""));
`,

  "server/src/platform/scheduling.js": `/** Works out open slots in the time zone of the business, so clock changes do not move them. */

/** How far a zone is from UTC at one moment, in milliseconds. */
function offsetAt(date, zone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric"
  }).formatToParts(date).map(p => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(date.getTime() / 1000) * 1000;
}

/** The UTC moment of a wall-clock time such as "2026-03-29", "09:00" in a zone. */
export function zonedTime(day, time, zone = "UTC") {
  const wall = new Date(\`\${day}T\${time}:00Z\`);
  const first = new Date(wall.getTime() - offsetAt(wall, zone));
  return new Date(wall.getTime() - offsetAt(first, zone));
}

const clock = (minutes) => \`\${String(Math.floor(minutes / 60)).padStart(2, "0")}:\${String(minutes % 60).padStart(2, "0")}\`;
const minutesOf = (time) => { const [h, m] = String(time).split(":").map(Number); return h * 60 + (m || 0); };
const overlaps = (start, end, from, to) => start < to && end > from;

/**
 * Start times on \`date\` that fit \`durationMin\`, for everyone in \`people\`.
 * \`hours\` are weekly working hours { day, start, end } with Sunday as 0,
 * \`away\` is time off { from, to } in whole days, and \`busy\` holds appointments.
 */
export function openSlots({ date, zone, durationMin, stepMin = 15, people, busy, now = new Date() }) {
  const weekday = new Date(\`\${date}T12:00:00Z\`).getUTCDay();
  const slots = [];
  for (const person of people) {
    if ((person.away || []).some(a => String(a.from).slice(0, 10) <= date && date <= String(a.to).slice(0, 10))) continue;
    const taken = busy.filter(b => String(b.personId) === String(person.id));
    for (const shift of (person.hours || []).filter(h => Number(h.day) === weekday)) {
      for (let at = minutesOf(shift.start); at + durationMin <= minutesOf(shift.end); at += stepMin) {
        const start = zonedTime(date, clock(at), zone);
        const end = new Date(start.getTime() + durationMin * 60000);
        if (start <= now || taken.some(b => overlaps(start, end, new Date(b.start), new Date(b.end)))) continue;
        slots.push({ start, personId: String(person.id) });
      }
    }
  }
  return slots.sort((a, b) => a.start - b.start);
}
`,

  "server/src/platform/seen.js": `import mongoose from "mongoose";

/** Webhook events that were handled before. Services deliver the same event more than once. */
const seenSchema = new mongoose.Schema({ key: { type: String, unique: true, required: true }, at: { type: Date, default: Date.now, expires: "30d" } });
const Seen = mongoose.models.SeenEvent || mongoose.model("SeenEvent", seenSchema);

/** Runs \`work\` for the first delivery of an event. If it fails, the next delivery tries again. */
export async function once(key, work) {
  if (!key) return work();
  try {
    await Seen.create({ key });
  } catch (error) {
    if (error.code === 11000) return undefined;
    throw error;
  }
  try {
    return await work();
  } catch (error) {
    await Seen.deleteOne({ key });
    throw error;
  }
}
`,

  "server/src/platform/session.js": `import jwt from "jsonwebtoken";
import { ADMIN_ROLES, config } from "../config.js";

const COOKIE = "access_token";
const HOURS = 12;

export const rolesOf = (user) => (Array.isArray(user?.roles) ? user.roles : [user?.role]).filter(Boolean);
export const isAdmin = (user) => rolesOf(user).some(role => ADMIN_ROLES.includes(role));

/** What the session says about a person. Nothing secret goes in here. */
export const sessionFor = (account) => ({ id: String(account._id), email: account.email, roles: [].concat(account.roles ?? account.role ?? []), admin: isAdmin(account) });

export const signSession = (account) => jwt.sign(sessionFor(account), config.jwtSecret, { expiresIn: \`\${HOURS}h\` });
export const readSession = (token) => jwt.verify(token, config.jwtSecret);

export function startSession(res, account) {
  res.cookie(COOKIE, signSession(account), { httpOnly: true, sameSite: "lax", secure: config.production, maxAge: HOURS * 3600 * 1000 });
}
export const endSession = (res) => res.clearCookie(COOKIE, { httpOnly: true, sameSite: "lax", secure: config.production });
export const tokenOf = (req) => req.cookies?.[COOKIE];
`,

  "server/src/platform/signInLinks.js": `import mongoose from "mongoose";
import { config } from "../config.js";
import { createSecret, hashOf } from "./tokens.js";
import { minutesFromNow } from "./time.js";
import { deliverSignInLink } from "../policies/signIn.policy.js";

/** One-time links. Only a hash is stored, so a copy of the database signs nobody in. */
const linkSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true },
  expiresAt: { type: Date, required: true, expires: 0 }
});
const SignInLink = mongoose.models.SignInLink || mongoose.model("SignInLink", linkSchema);

export async function sendSignInLink(account) {
  const token = createSecret();
  await SignInLink.create({ tokenHash: hashOf(token), accountId: account._id, expiresAt: minutesFromNow(15) });
  await deliverSignInLink({ account, link: \`\${config.appUrl}/sign-in/\${token}\` });
}

/** The account a link belongs to. Each link works once. */
export async function redeemSignInLink(token) {
  const link = await SignInLink.findOneAndDelete({ tokenHash: hashOf(token), expiresAt: { $gt: new Date() } });
  return link?.accountId || null;
}
`,

  "server/src/platform/states.js": `import { HttpError } from "./errors.js";

/** The states a record may be in for this event to happen. */
export const statesBefore = (moves, event) => [...new Set(moves.filter(m => m.event === event).map(m => m.from))];

/** Refuses an event that does not fit the state a record is in. */
export function assertMove(moves, event, state, name) {
  if (moves.some(m => m.event === event && m.from === state)) return;
  throw new HttpError(409, \`This \${name} is \${String(state).replace(/_/g, " ")}, so it cannot be changed this way.\`);
}

/** Runs a list of events from the first state. \`choose\` settles steps that share a state and an event. */
export function runEvents(flow, events, choose = {}) {
  let state = flow.initial;
  for (const event of events) {
    const step = flow.steps.find(s => s.from === state && s.event === event && (!choose[\`\${state}:\${event}\`] || s.to === choose[\`\${state}:\${event}\`]));
    if (!step) throw new Error(\`"\${event}" does not follow from "\${state}".\`);
    state = step.to;
  }
  return state;
}
`,

  "server/src/platform/time.js": `const MINUTE = 60 * 1000;

export const minutesFromNow = (minutes) => new Date(Date.now() + minutes * MINUTE);
export const minutesAgo = (minutes) => new Date(Date.now() - minutes * MINUTE);
export const addMinutes = (date, minutes) => new Date(new Date(date).getTime() + minutes * MINUTE);
export const minutesUntil = (date) => (new Date(date).getTime() - Date.now()) / MINUTE;
export const isPast = (date) => Boolean(date) && new Date(date).getTime() <= Date.now();
`,

  "server/src/platform/tokens.js": `import { createHash, randomBytes, randomInt } from "node:crypto";

export const hashOf = (secret) => createHash("sha256").update(String(secret)).digest("hex");
export const createSecret = (prefix = "") => \`\${prefix}\${randomBytes(24).toString("base64url")}\`;

/** A code people can read out: no letters that look like digits. */
export function createCode(prefix = "", groups = 2) {
  const letters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const group = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("");
  return [prefix, ...Array.from({ length: groups }, group)].filter(Boolean).join("-");
}

export const slugify = (text) => String(text).normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "item";

/** An address for this text that no other record uses yet. */
export async function freeSlug(Model, text) {
  const slug = slugify(text);
  return (await Model.exists({ slug })) ? \`\${slug}-\${randomBytes(3).toString("hex")}\` : slug;
}
`,

  "server/src/platform/undecided.js": `import { config } from "../config.js";
import { HttpError } from "./errors.js";

const told = new Set();

/**
 * Marks a rule the blueprint does not define.
 *
 * In development the stand-in value is used and the open decision is printed
 * once, so the rest of the system can be tried. In production the request is
 * refused, because a guessed business rule must never go live unnoticed.
 */
export function undecided(id, question, standIn) {
  if (config.production) throw new HttpError(501, \`Decision needed (\${id}): \${question}\`);
  if (!told.has(id) && !config.test) console.warn(\`[decision needed] \${id}: \${question}\`);
  told.add(id);
  return standIn;
}
`,

  "server/src/platform/webhooks.js": `import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import { HttpError } from "./errors.js";

const same = (a, b) => { const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))]; return x.length === y.length && timingSafeEqual(x, y); };

/**
 * Checks that a webhook really comes from the service. Stripe and Mux sign
 * "<time>.<body>" and send \`t=…,v1=…\`; other services are expected to send a
 * plain HMAC of the body.
 */
export function verifyWebhook(req, { header, secretName }) {
  const secret = process.env[secretName];
  if (!secret) {
    if (config.production) throw new HttpError(503, \`\${secretName} is not set, so webhooks cannot be checked.\`);
    return;
  }
  const sent = String(req.get(header) || "");
  const parts = Object.fromEntries(sent.split(",").map(p => p.split("=")).filter(p => p.length === 2));
  const signed = parts.t ? \`\${parts.t}.\${req.rawBody}\` : String(req.rawBody);
  const expected = createHmac("sha256", secret).update(signed).digest("hex");
  const fresh = !parts.t || Math.abs(Date.now() / 1000 - Number(parts.t)) < 300;
  if (!fresh || !same(parts.v1 || sent, expected)) throw new HttpError(400, "The signature is not valid.");
}
`,

  "server/test/support.js": `/** Runs the real server against a real MongoDB, so the tests cover indexes and queries as well. */
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret";
process.env.SERVICE_KEY = "test-service-key";

import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { sampleRecords, save } from "../src/sampleData.js";

const { createApp } = await import("../src/app.js");
const { signSession } = await import("../src/platform/session.js");
let server, memory, base;

export async function start() {
  let uri = process.env.TEST_MONGODB_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    memory = await MongoMemoryServer.create();
    uri = memory.getUri();
  }
  await mongoose.connect(uri, { dbName: \`test_\${randomUUID().slice(0, 8)}\` });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  server = await new Promise(resolve => { const s = createApp().listen(0, "127.0.0.1", () => resolve(s)); });
  base = \`http://127.0.0.1:\${server.address().port}\`;
}
export async function stop() {
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await memory?.stop();
}

/** An empty database with one record of each kind. \`changes\` adjusts them, \`without\` leaves some out. */
export async function given(changes = {}, without = []) {
  await Promise.all(Object.values(mongoose.models).map(model => model.deleteMany({})));
  const records = await sampleRecords();
  for (const [name, values] of Object.entries(changes)) Object.assign(records[name].data, values);
  await save(records, without);
  return Object.fromEntries(Object.entries(records).map(([name, r]) => [name, r.data]));
}

/** One request to the running server, signed in as \`as\` when it is given. */
export async function call(method, path, { as, body, key, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(as ? { cookie: \`access_token=\${signSession(as)}\` } : {}),
      ...(key ? { "idempotency-key": key } : {}),
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}
/** Names the contract promises that are not in the answer. */
export const missing = (answer, names) => names.filter(name => answer === null || !(name in answer));
export const newId = () => String(new mongoose.Types.ObjectId());
export const newKey = () => randomUUID();
`,

  "tools/files.mjs": `/** Compares the files here with what was generated, so your own changes are never lost by accident. */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const manifest = JSON.parse(readFileSync(path.join(root, ".systemwright/manifest.json"), "utf8"));

/** The same fingerprint Systemwright uses. */
export function fingerprint(text) {
  const s = JSON.stringify(text);
  let a = 0x811c9dc5 | 0, b = 0xcbf29ce4 | 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193) ^ (a >>> 7);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}
export const hashFile = (file) => fingerprint(readFileSync(file, "utf8").replace(/\\r\\n/g, "\\n"));

export const states = () => Object.entries(manifest.files).map(([file, hash]) => {
  const full = path.join(root, file);
  return { file, state: !existsSync(full) ? "deleted" : hashFile(full) === hash ? "generated" : "edited" };
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const changed = states().filter(s => s.state !== "generated");
  console.log(\`Generated from version \${manifest.blueprintVersion} of the blueprint.\`);
  if (!changed.length) console.log("No file was changed since.");
  for (const { file, state } of changed) console.log(\`\${state.padEnd(8)} \${file}\`);
}
`,

  "tools/verify.mjs": `/**
 * Builds the client, starts the server code, runs the tests and writes what
 * really happened to .systemwright/verification.json. Systemwright can read that file
 * to show which parts are tested. Only files that are unchanged since count.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { manifest, hashFile, states } from "./files.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const run = (name, command, args, cwd) => {
  const began = Date.now();
  const result = spawnSync(command, args, { cwd: path.join(root, cwd), encoding: "utf8", shell: process.platform === "win32", env: { ...process.env, FORCE_COLOR: "0" } });
  const output = \`\${result.stdout || ""}\${result.stderr || ""}\`;
  console.log(\`\${result.status === 0 ? "ok    " : "FAILED"} \${name} (\${Math.round((Date.now() - began) / 100) / 10}s)\`);
  if (result.status !== 0) console.log(output.slice(-3000));
  return { name, ok: result.status === 0, output };
};

const steps = [];
const parts = ["server", "client"].filter(part => existsSync(path.join(root, part, "package.json")));
for (const part of parts) if (!existsSync(path.join(root, part, "node_modules"))) throw new Error(\`Run "npm run setup" first: \${part}/node_modules is missing.\`);
steps.push(run("The server code loads", "node", ["-e", \`"import('./src/app.js').then(m => m.createApp()).then(() => process.exit(0))"\`].map(a => (process.platform === "win32" ? a : a.replace(/^"|"$/g, ""))), "server"));
if (parts.includes("client")) steps.push(run("The client builds", "npm", ["run", "build"], "client"));

const tests = [];
for (const part of parts) {
  const result = run(\`The \${part} tests pass\`, "npm", ["test", "--silent"], part);
  steps.push(result);
  for (const [, no, name, note] of result.output.matchAll(/^(not )?ok \\d+ - (.*?)(?: # (TODO|SKIP).*)?$/gim)) tests.push({ part, name, result: note ? note.toLowerCase() : no ? "failed" : "passed" });
}
const files = Object.fromEntries(Object.keys(manifest.files).filter(p => existsSync(path.join(root, p))).map(p => [p, hashFile(path.join(root, p))]));
const report = {
  implementation: manifest.implementation, blueprintVersion: manifest.blueprintVersion, at: new Date().toISOString(), node: process.version,
  steps: steps.map(({ name, ok }) => ({ name, ok })), tests, files
};
mkdirSync(path.join(root, ".systemwright"), { recursive: true });
writeFileSync(path.join(root, ".systemwright/verification.json"), \`\${JSON.stringify(report, null, 2)}\\n\`);
const count = (r) => tests.filter(t => t.result === r).length;
console.log(\`\\n\${count("passed")} tests passed, \${count("failed")} failed, \${count("todo")} still to write. \${states().filter(s => s.state === "edited").length} files were edited since they were generated.\`);
console.log("Saved to .systemwright/verification.json");
process.exit(steps.every(s => s.ok) ? 0 : 1);
`
};
