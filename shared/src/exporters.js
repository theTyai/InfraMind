/**
 * Deterministic exporters: OpenAPI 3.1, Mongoose schemas, Mermaid diagrams,
 * workflow definitions and a MERN starter scaffold. No AI involved — the same
 * blueprint always produces byte-identical output.
 */

import { camel, pascal } from "./naming.js";

// ─── helpers ────────────────────────────────────────────────────────────────
export const mermaidId = (s) => String(s).replace(/[^A-Za-z0-9_]/g, "_");
export const mermaidText = (s) => String(s || "").replace(/["<>{}|]/g, "'").slice(0, 80);

export function toOpenApiPath(path) {
  return String(path || "/").replace(/:([A-Za-z_]\w*)/g, "{$1}");
}

export function pathParams(path) {
  const out = [];
  String(path || "").replace(/:([A-Za-z_]\w*)|\{([^}]+)\}/g, (_, a, b) => { out.push(a || b); return ""; });
  return out;
}

function jsonSchemaFor(value, depth = 0) {
  if (depth > 6) return {};
  if (value === null || value === undefined) return {};
  if (typeof value === "string") {
    if (/^\s*[{[]/.test(value)) { try { return jsonSchemaFor(JSON.parse(value), depth); } catch { /* fallthrough */ } }
    return { type: "string", example: value };
  }
  if (typeof value === "number") return { type: Number.isInteger(value) ? "integer" : "number", example: value };
  if (typeof value === "boolean") return { type: "boolean", example: value };
  if (Array.isArray(value)) return { type: "array", items: value.length ? jsonSchemaFor(value[0], depth + 1) : {} };
  return { type: "object", properties: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonSchemaFor(v, depth + 1)])) };
}

/** Splits "Array<ObjectId>" or "String[]" into its element type, so names inside a type never decide it. */
function typeParts(type) {
  const t = String(type || "String").trim();
  const inner = /^(?:array|list)\s*<([\s\S]*)>$/i.exec(t)?.[1] ?? /^([\s\S]*)\[\]$/.exec(t)?.[1] ?? /^\[([\s\S]*)\]$/.exec(t)?.[1];
  const isArray = inner !== undefined || /^(array|list)$/i.test(t);
  const element = (inner ?? (isArray ? "Mixed" : t)).trim();
  const lower = element.toLowerCase();
  const kind = /^\{|^(map|object|mixed|json|record)\b/.test(lower) ? "object"
    : element.includes("|") || /^enum/.test(lower) ? "string"
    : /^(objectid|ref)\b/.test(lower) ? "id"
    : /^(iso ?)?(date|time)/.test(lower) ? "date"
    : /^(int|integer|long)\b/.test(lower) ? "integer"
    : /^(number|decimal|float|double|money|price)/.test(lower) ? "number"
    : /^bool/.test(lower) ? "boolean"
    : /^(buffer|binary)/.test(lower) ? "buffer" : "string";
  return { isArray, element, kind };
}

function fieldToJsonSchema(field) {
  const { isArray, kind } = typeParts(field.type);
  const one = {
    id: { type: "string", pattern: "^[a-f0-9]{24}$" }, date: { type: "string", format: "date-time" }, integer: { type: "integer" },
    number: { type: "number" }, boolean: { type: "boolean" }, object: { type: "object" }
  }[kind] || { type: "string" };
  return { ...(isArray ? { type: "array", items: one } : one), description: field.description || undefined };
}

// ─── OpenAPI 3.1 ────────────────────────────────────────────────────────────
export function toOpenApi(bp) {
  const paths = {};
  for (const ep of bp.endpoints || []) {
    const p = toOpenApiPath(ep.path);
    paths[p] ||= {};
    const op = {
      operationId: camel(`${ep.method} ${ep.path.replace(/[:{}]/g, "by ")}`),
      summary: ep.summary || undefined,
      description: ep.description || undefined,
      tags: [((bp.components || []).find(c => c.id === ep.component)?.name) || "default"],
      "x-systemwright-id": ep.id,
      parameters: [
        ...pathParams(ep.path).map(name => ({ name, in: "path", required: true, schema: { type: "string" } })),
        ...(ep.query || []).map(q => ({ name: q.name, in: "query", required: !!q.required, description: q.description || undefined, schema: { type: q.type === "number" || q.type === "integer" ? q.type : q.type === "boolean" ? "boolean" : "string" } }))
      ],
      responses: {}
    };
    if (ep.idempotent) op.parameters.push({ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string" } });
    if (!op.parameters.length) delete op.parameters;
    if (ep.requestBody != null && ep.requestBody !== "") {
      op.requestBody = { required: true, content: { "application/json": { schema: jsonSchemaFor(ep.requestBody), example: typeof ep.requestBody === "string" ? undefined : ep.requestBody } } };
    }
    for (const r of ep.responses?.length ? ep.responses : [{ status: 200, description: "OK" }]) {
      op.responses[String(r.status)] = {
        description: r.description || "Response",
        ...(r.body != null ? { content: { "application/json": { schema: jsonSchemaFor(r.body) } } } : {})
      };
    }
    if (ep.auth !== "public") op.security = [{ cookieAuth: [] }];
    if (ep.auth === "admin") op["x-required-role"] = "admin";
    paths[p][ep.method.toLowerCase()] = op;
  }
  const schemas = {};
  for (const col of bp.collections || []) {
    const required = (col.fields || []).filter(f => f.required).map(f => f.name);
    schemas[pascal(col.name)] = {
      type: "object",
      description: col.description || undefined,
      properties: Object.fromEntries((col.fields || []).map(f => [f.name, fieldToJsonSchema(f)])),
      ...(required.length ? { required } : {})
    };
  }
  return JSON.parse(JSON.stringify({
    openapi: "3.1.0",
    info: { title: `${bp.project?.name || "API"} API`, version: "1.0.0", description: bp.project?.summary || undefined },
    servers: [{ url: "http://localhost:5000" }],
    paths,
    components: {
      schemas,
      securitySchemes: { cookieAuth: { type: "apiKey", in: "cookie", name: "access_token" } }
    }
  }));
}

// ─── Mongoose ───────────────────────────────────────────────────────────────
function mongooseType(field, bp) {
  const { isArray, element, kind } = typeParts(field.type);
  const base = field.ref ? "Schema.Types.ObjectId"
    : { id: "Schema.Types.ObjectId", date: "Date", integer: "Number", number: "Number", boolean: "Boolean", object: "Schema.Types.Mixed", buffer: "Buffer" }[kind] || "String";
  const opts = [`type: ${base}`];
  if (field.ref) {
    const target = (bp.collections || []).find(c => c.id === field.ref);
    if (target) opts.push(`ref: "${pascal(target.name)}"`);
  }
  if (field.required) opts.push("required: true");
  if (field.unique) opts.push("unique: true");
  if (field.index && !field.unique) opts.push("index: true");
  const enumMatch = /enum\(([^)]+)\)/i.exec(element) || /^([a-z0-9_ -]+(?:\|[a-z0-9_ -]+)+)$/i.exec(element);
  if (enumMatch) {
    const values = enumMatch[1].split(/[|,]/).map(v => v.trim().replace(/['"]/g, "")).filter(Boolean);
    opts[0] = "type: String";
    opts.push(`enum: [${values.map(v => JSON.stringify(v)).join(", ")}]`);
  }
  const def = `{ ${opts.join(", ")} }`;
  return isArray ? `[${def}]` : def;
}

export function toMongooseModel(col, bp) {
  const name = pascal(col.name);
  const fields = (col.fields || []).filter(f => f.name !== "_id" && f.name !== "createdAt" && f.name !== "updatedAt");
  const lines = [
    `import mongoose from "mongoose";`,
    ``,
    `const { Schema } = mongoose;`,
    ``,
    col.description ? `/** ${col.description.replace(/\*\//g, "")} */` : null,
    `const ${camel(col.name)}Schema = new Schema(`,
    `  {`,
    ...fields.map(f => `    ${/^[A-Za-z_$][\w$]*$/.test(f.name) ? f.name : JSON.stringify(f.name)}: ${mongooseType(f, bp)},${f.description ? ` // ${f.description.replace(/\n/g, " ").slice(0, 100)}` : ""}`),
    `  },`,
    `  { timestamps: true }`,
    `);`,
    ...(col.indexes || []).map(ix => `${camel(col.name)}Schema.index({ ${ix.fields.map(f => `${/^[A-Za-z_$][\w$]*$/.test(f) ? f : JSON.stringify(f)}: 1`).join(", ")} }${ix.unique ? ", { unique: true }" : ""});`),
    ``,
    `export default mongoose.models.${name} || mongoose.model("${name}", ${camel(col.name)}Schema);`,
    ``
  ];
  return lines.filter(l => l !== null).join("\n");
}

// ─── Mermaid ────────────────────────────────────────────────────────────────
export function toMermaidTopology(bp) {
  const shape = (c) => {
    const label = `${mermaidText(c.name)}`;
    if (["database", "cache", "storage"].includes(c.kind)) return `${mermaidId(c.id)}[("${label}")]`;
    if (c.kind === "queue") return `${mermaidId(c.id)}[["${label}"]]`;
    if (c.kind === "external") return `${mermaidId(c.id)}{{"${label}"}}`;
    if (c.kind === "frontend") return `${mermaidId(c.id)}(["${label}"])`;
    return `${mermaidId(c.id)}["${label}"]`;
  };
  const arrow = { http: "-->", database: "-->", event: "-.->", auth: "==>", dataflow: "-->" };
  return [
    "flowchart LR",
    ...(bp.components || []).map(c => `  ${shape(c)}`),
    ...(bp.connections || []).map(c => `  ${mermaidId(c.from)} ${arrow[c.kind] || "-->"}${c.label ? `|"${mermaidText(c.label)}"|` : ""} ${mermaidId(c.to)}`)
  ].join("\n");
}

export function toMermaidER(bp) {
  const cols = bp.collections || [];
  const byId = new Map(cols.map(c => [c.id, c]));
  const lines = ["erDiagram"];
  for (const c of cols) {
    lines.push(`  ${mermaidId(pascal(c.name))} {`);
    for (const f of c.fields || []) {
      const type = mermaidId(String(f.type || "String").split(/[\s(|]/)[0] || "String");
      const key = f.primary ? " PK" : f.ref ? " FK" : f.unique ? " UK" : "";
      lines.push(`    ${type} ${mermaidId(f.name)}${key}`);
    }
    lines.push("  }");
  }
  for (const c of cols) for (const f of c.fields || []) {
    const t = f.ref && byId.get(f.ref);
    if (t) lines.push(`  ${mermaidId(pascal(t.name))} ||--o{ ${mermaidId(pascal(c.name))} : "${mermaidText(f.name)}"`);
  }
  return lines.join("\n");
}

export function toMermaidState(wf) {
  const lines = ["stateDiagram-v2", `  [*] --> ${mermaidId(wf.initial)}`];
  for (const s of wf.states) lines.push(`  ${mermaidId(s.id)} : ${mermaidText(s.name)}`);
  for (const t of wf.transitions || []) lines.push(`  ${mermaidId(t.from)} --> ${mermaidId(t.to)} : ${mermaidText(t.event)}${t.guard ? ` [${mermaidText(t.guard)}]` : ""}`);
  for (const s of wf.states) if (s.terminal || s.failure) lines.push(`  ${mermaidId(s.id)} --> [*]`);
  return lines.join("\n");
}

/** Workflow definitions as portable JSON (XState-like). */
export function toWorkflowDefinitions(bp) {
  return (bp.workflows || []).map(wf => ({
    id: wf.id,
    name: wf.name,
    initial: wf.initial,
    states: Object.fromEntries(wf.states.map(s => [s.id, {
      name: s.name,
      ...(s.terminal || s.failure ? { type: "final" } : {}),
      ...(s.failure ? { tags: ["failure"] } : {}),
      on: (wf.transitions || []).filter(t => t.from === s.id).reduce((acc, t) => {
        (acc[t.event] ||= []).push({ target: t.to, ...(t.guard ? { guard: t.guard } : {}), ...(t.action ? { actions: [t.action] } : {}) });
        return acc;
      }, {})
    }]))
  }));
}

// ─── Example payloads ───────────────────────────────────────────────────────
export function examplePayload(value) {
  if (value == null) return null;
  if (typeof value === "string") { try { return JSON.parse(value); } catch { return value; } }
  return value;
}

export function curlFor(ep, baseUrl = "http://localhost:5000") {
  const url = `${baseUrl}${ep.path.replace(/:([A-Za-z_]\w*)/g, "<$1>").replace(/\{([^}]+)\}/g, "<$1>")}`;
  const parts = [`curl -X ${ep.method} "${url}"`];
  if (ep.auth !== "public") parts.push(`-H "Cookie: access_token=<token>"`);
  if (ep.idempotent) parts.push(`-H "Idempotency-Key: $(uuidgen)"`);
  if (ep.requestBody != null && ep.requestBody !== "") {
    parts.push(`-H "Content-Type: application/json"`);
    const body = typeof ep.requestBody === "string" ? ep.requestBody : JSON.stringify(ep.requestBody);
    parts.push(`-d '${body.replace(/'/g, "'\\''")}'`);
  }
  return parts.join(" \\\n  ");
}

// ─── MERN scaffold ──────────────────────────────────────────────────────────
/** The first part of an address after /api. The starter has one route file for each. */
const routeSegment = (ep) => (ep.path.replace(/^\/api\/?/, "").split("/")[0] || "root").replace(/[:{}]/g, "") || "root";
export const routeFileFor = (ep) => `server/src/routes/${camel(routeSegment(ep))}.routes.js`;
export const modelFileFor = (col) => `server/src/models/${pascal(col.name)}.js`;
