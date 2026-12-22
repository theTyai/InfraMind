/**
 * Compares API contracts with the data model.
 *
 * Contracts are written as example payloads, so a value can be a real example
 * (`"price": 12.5`) or the name of a type (`"price": "number"`). Both count.
 */
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const singular = (s) => (s.endsWith("ies") ? `${s.slice(0, -3)}y` : s.endsWith("s") ? s.slice(0, -1) : s);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Contract bodies may be stored as JSON text; anything else is returned as is. */
export function parseBody(value) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
}

/** The JSON type a stored field has when it is sent over the API, or "any". */
export function fieldJsonType(field) {
  const t = String(field.type || "").trim().toLowerCase();
  if (/\[\]$|^\[|^array|^list/.test(t)) return "array";
  if (t.includes("|") || /^enum/.test(t)) return "string";
  if (/objectid|^ref|string|text|uuid|email|url|date|time/.test(t)) return "string";
  if (/^(int|integer|number|decimal|float|double|money|price|long)/.test(t)) return "number";
  if (/^bool/.test(t)) return "boolean";
  return "any";
}

const TYPE_WORDS = [
  [/^(string|text|uuid|objectid|email|url|date|datetime|iso ?date|timestamp)$/, "string"],
  [/^(number|int|integer|float|decimal|double)$/, "number"],
  [/^bool(ean)?$/, "boolean"],
  [/^(object|mixed|any|json)$/, "any"],
  [/^(array|list)\b|\[\]$/, "array"]
];

/** The JSON type of a contract value, or "any" when it does not say. */
export function valueJsonType(value) {
  if (value == null) return "any";
  if (Array.isArray(value)) return "array";
  if (typeof value === "string") {
    const word = TYPE_WORDS.find(([re]) => re.test(value.trim().toLowerCase()));
    return word ? word[1] : "string";
  }
  return typeof value;
}

function compatible(field, value) {
  const want = fieldJsonType(field), got = valueJsonType(value);
  if (want === "any" || got === "any" || want === got) return true;
  // A reference may be returned expanded into the whole record.
  return Boolean(field.ref) && got === "object";
}

const sameName = (a, b) => norm(a) === norm(b);

/** Objects inside a body that describe a record of one of the endpoint's collections. */
function records(body, cols) {
  const out = [];
  const unwrap = (v) => (Array.isArray(v) ? v[0] : v);
  const top = unwrap(body);
  if (!isObject(top)) return out;
  if (cols.length === 1) out.push({ value: top, cols });
  for (const [key, v] of Object.entries(top)) {
    const inner = unwrap(v);
    if (!isObject(inner)) continue;
    const named = cols.filter(c => singular(norm(c.name)) === singular(norm(key)));
    if (named.length) out.push({ value: inner, cols: named });
    else if (cols.length === 1 && /^(items|data|results|records)$/i.test(key)) out.push({ value: inner, cols });
  }
  return out;
}

const linked = (bp, ep) => (bp.collections || []).filter(c => (ep.collections || []).includes(c.id));

/** Contract values whose type contradicts the stored field of the same name. */
export function typeMismatches(bp, ep) {
  const cols = linked(bp, ep);
  if (!cols.length) return [];
  const out = new Map();
  const check = (where, value, candidates) => {
    for (const [key, v] of Object.entries(value)) {
      const matches = candidates.flatMap(c => (c.fields || []).filter(f => sameName(f.name, key)).map(f => [c, f]));
      if (!matches.length || matches.some(([, f]) => compatible(f, v))) continue;
      const [col, field] = matches[0];
      out.set(`${where}.${key}`, { where, key, collection: col, field, expected: fieldJsonType(field), actual: valueJsonType(v) });
    }
  };
  const request = parseBody(ep.requestBody);
  if (isObject(request)) check("request", request, cols);
  for (const r of ep.responses || []) {
    if (r.status < 200 || r.status >= 300) continue;
    for (const rec of records(parseBody(r.body), cols)) check("response", rec.value, rec.cols);
  }
  return [...out.values()];
}

/** Request fields that no linked collection stores under that name. */
export function unmatchedRequestFields(bp, ep) {
  const cols = linked(bp, ep);
  const request = parseBody(ep.requestBody);
  if (!cols.length || !isObject(request)) return [];
  // Embedded records list their own fields in the type, e.g. Array<{productId, qty}>.
  const names = cols.flatMap(c => (c.fields || []).flatMap(f => [f.name, ...(/\{([^}]*)\}/.exec(f.type)?.[1] || "").split(/[,;]/).map(x => x.split(":")[0])])).map(norm).filter(Boolean);
  const about = cols.map(c => singular(norm(c.name)));
  const keys = Object.keys(request);
  // Commands such as "refund" carry instructions, not a record. Only judge requests that write one.
  if (!keys.some(key => names.includes(norm(key)))) return [];
  return keys.filter(key => {
    const k = norm(key);
    if (names.some(n => n === k || n === singular(k) || singular(n) === k)) return false;
    if (/password|token|code|otp|captcha|file/.test(k)) return false; // used, never stored as sent
    if (about.some(c => k === `${c}id` || singular(k) === c)) return false; // points at the record itself
    return !names.some(n => n.length > 3 && (k.includes(n) || n.includes(k)));
  });
}

/** Does this contract mention a stored field, in its bodies, query or path? */
export function mentionsField(ep, fieldName) {
  const n = norm(fieldName);
  const seen = (v, depth = 0) => {
    const value = parseBody(v);
    if (value == null || typeof value !== "object" || depth > 6) return false;
    if (Array.isArray(value)) return value.some(x => seen(x, depth + 1));
    return Object.entries(value).some(([k, x]) => norm(k) === n || seen(x, depth + 1));
  };
  return seen(ep.requestBody)
    || (ep.responses || []).some(r => seen(r.body))
    || (ep.query || []).some(q => norm(q.name) === n)
    || String(ep.path).split("/").some(s => /^[:{]/.test(s) && norm(s) === n);
}

/** Breadth-first: every component reachable from `start` by following connections. */
export function reachableFrom(bp, start) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const at = queue.shift();
    for (const c of bp.connections || []) if (c.from === at && !seen.has(c.to)) { seen.add(c.to); queue.push(c.to); }
  }
  return seen;
}
