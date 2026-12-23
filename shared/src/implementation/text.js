/** Building source files as text: names, literals, imports and indentation. */

export const quote = (s) => JSON.stringify(String(s ?? ""));
export const isName = (s) => /^[A-Za-z_$][\w$]*$/.test(s);
export const keyOf = (s) => (isName(s) ? s : quote(s));
/** `booking.status`, or `event["meta.name"]` when the name cannot follow a dot. */
export const member = (v, name) => (isName(name) ? `${v}.${name}` : `${v}[${quote(name)}]`);
export const comment = (s) => String(s || "").replace(/\*\//g, "").replace(/\s+/g, " ").trim();
export const spaced = (s) => String(s || "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
export const sentenceCase = (s) => { const t = spaced(s).trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
export const article = (s) => (/^[aeiou]/i.test(s) ? "an" : "a");
export const indent = (lines, by = 2) => lines.map(l => (l ? " ".repeat(by) + l : l));

/** A value as readable source, with short objects on one line. */
export function literal(value, depth = 0) {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const pad = "  ".repeat(depth + 1), end = "  ".repeat(depth);
  const parts = Array.isArray(value) ? value.map(v => literal(v, depth + 1)) : Object.entries(value).map(([k, v]) => `${keyOf(k)}: ${literal(v, depth + 1)}`);
  if (!parts.length) return Array.isArray(value) ? "[]" : "{}";
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{ ", " }"];
  const flat = `${open}${parts.join(", ")}${close}`;
  if (flat.length + depth * 2 < 110 && !flat.includes("\n")) return flat;
  return `${open.trim()}\n${parts.map(p => pad + p).join(",\n")}\n${end}${close.trim()}`;
}

/** `{ a, b: other }`, over several lines once it gets long. */
export function objectLines(entries, before = "", after = "") {
  const parts = entries.map(([k, v]) => (v === undefined ? k : v === k && isName(k) ? k : k.startsWith("...") ? k : `${keyOf(k)}: ${v}`));
  const flat = `${before}{ ${parts.join(", ")} }${after}`;
  if (!parts.length) return [`${before}{}${after}`];
  if (flat.length < 118 && !flat.includes("\n")) return [flat];
  return [`${before}{`, ...parts.map((p, i) => `  ${p}${i < parts.length - 1 ? "," : ""}`), `}${after}`];
}

const dirOf = (path) => path.split("/").slice(0, -1);
/** How one file of the project names another in an import. */
export function relative(from, to) {
  const a = dirOf(from), b = to.split("/");
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  const up = "../".repeat(a.length - i);
  return `${up || "./"}${b.slice(i).join("/")}`;
}

/** One source file: collects its imports while the body is written. */
export class Source {
  constructor(path) { this.path = path; this.imports = new Map(); this.body = []; }
  /** Import a name from a file of this project (a path) or from a package. */
  use(from, name, kind = "named") {
    const key = /^(server|client)\//.test(from) ? relative(this.path, from) : from;
    const entry = this.imports.get(key) || { named: new Set(), star: null, fallback: null };
    if (kind === "named") entry.named.add(name);
    else if (kind === "star") {
      // Two modules can share a name. The second one gets a number.
      const taken = [...this.imports].filter(([k]) => k !== key).map(([, e]) => e.star);
      let free = name;
      for (let n = 2; taken.includes(free); n++) free = `${name}${n}`;
      name = entry.star ||= free;
    }
    else if (kind === "default") entry.fallback = name;
    this.imports.set(key, entry);
    return name;
  }
  add(...lines) { this.body.push(...lines.flat()); return this; }
  text() {
    const lines = [...this.imports].sort(([a], [b]) => Number(a.startsWith(".")) - Number(b.startsWith(".")) || a.localeCompare(b)).flatMap(([from, e]) => [
      ...(e.star ? [`import * as ${e.star} from ${quote(from)};`] : []),
      ...(e.fallback || e.named.size ? [`import ${[e.fallback, e.named.size ? `{ ${[...e.named].sort().join(", ")} }` : null].filter(Boolean).join(", ")} from ${quote(from)};`] : [])
    ]);
    const body = this.body.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return `${lines.length ? `${lines.join("\n")}\n\n` : ""}${body}\n`;
  }
}
