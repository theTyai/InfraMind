/**
 * Deterministic exporters: OpenAPI 3.1, Mongoose schemas, Mermaid diagrams,
 * workflow definitions and a MERN starter scaffold. No AI involved — the same
 * blueprint always produces byte-identical output.
 */

import { redactSecrets } from "./secrets.js";

// ─── helpers ────────────────────────────────────────────────────────────────
const pascal = (s) => String(s || "").replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : "")).replace(/^./, c => c.toUpperCase()) || "Model";
const camel = (s) => pascal(s).replace(/^./, c => c.toLowerCase());
const kebab = (s) => String(s || "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "item";
const mermaidId = (s) => String(s).replace(/[^A-Za-z0-9_]/g, "_");
const mermaidText = (s) => String(s || "").replace(/["<>{}|]/g, "'").slice(0, 80);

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
      "x-inframind-id": ep.id,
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
/**
 * Generate a runnable MERN starter. Routes are grouped by first path segment
 * after /api; handlers return 501 with the contract so nothing pretends to be
 * implemented business logic.
 */
export function toScaffold(bp) {
  const name = bp.project?.name || "app";
  const slug = kebab(name);
  const files = [];
  const add = (path, content) => files.push({ path, content: redactSecrets(content) });
  const cols = bp.collections || [];

  add("README.md", [
    `# ${name}`, "", bp.project?.summary || "", "",
    "Generated by InfraMind from a compiled blueprint. Route handlers are stubs that return `501 Not Implemented` along with their contract, so you can see exactly what is left to build.", "",
    "## Run", "", "```bash", "cd server && npm install && cp .env.example .env && npm run dev", "cd client && npm install && npm run dev", "```", "",
    "## Contents", "",
    `- ${cols.length} Mongoose model(s) in \`server/src/models\``,
    `- ${(bp.endpoints || []).length} route stub(s) in \`server/src/routes\``,
    "- `openapi.json` — OpenAPI 3.1 contract",
    "- `docs/architecture.mmd`, `docs/data-model.mmd` — Mermaid diagrams", ""
  ].join("\n"));
  add("openapi.json", JSON.stringify(toOpenApi(bp), null, 2) + "\n");
  add("docs/architecture.mmd", toMermaidTopology(bp) + "\n");
  add("docs/data-model.mmd", toMermaidER(bp) + "\n");
  if ((bp.workflows || []).length) add("docs/workflows.json", JSON.stringify(toWorkflowDefinitions(bp), null, 2) + "\n");

  add("server/package.json", JSON.stringify({
    name: `${slug}-server`, version: "0.1.0", private: true, type: "module",
    scripts: { dev: "node --watch src/index.js", start: "node src/index.js" },
    dependencies: { express: "^4.21.2", mongoose: "^8.9.0", dotenv: "^16.4.7", "cookie-parser": "^1.4.7", "express-rate-limit": "^7.5.0", jsonwebtoken: "^9.0.2" }
  }, null, 2) + "\n");
  add("server/.env.example", `MONGODB_URI=mongodb://127.0.0.1:27017/${slug}\nJWT_SECRET=change-me-to-a-long-random-string\nPORT=5000\n`);
  for (const col of cols) add(`server/src/models/${pascal(col.name)}.js`, toMongooseModel(col, bp));

  const groups = new Map();
  for (const ep of bp.endpoints || []) {
    const seg = (ep.path.replace(/^\/api\/?/, "").split("/")[0] || "root").replace(/[:{}]/g, "") || "root";
    groups.set(seg, [...(groups.get(seg) || []), ep]);
  }
  const routeFiles = [];
  for (const [seg, eps] of [...groups.entries()].sort()) {
    const file = `${camel(seg)}.routes.js`;
    routeFiles.push({ seg, file, prefix: eps[0].path.startsWith("/api") ? `/api/${seg}` : `/${seg}` });
    const prefixLen = (eps[0].path.startsWith("/api") ? `/api/${seg}` : `/${seg}`).length;
    add(`server/src/routes/${file}`, [
      `import { Router } from "express";`,
      `import { requireAuth, requireRole } from "../middleware/auth.js";`,
      eps.some(e => e.rateLimited) ? `import { strictLimiter } from "../middleware/rateLimit.js";` : null,
      eps.some(e => e.idempotent) ? `import { requireIdempotencyKey } from "../middleware/idempotency.js";` : null,
      ``,
      `const router = Router();`,
      ``,
      ...eps.flatMap(ep => {
        const sub = ep.path.slice(prefixLen) || "/";
        const mw = [
          ep.rateLimited ? "strictLimiter" : null,
          ep.auth === "admin" ? `requireAuth, requireRole("admin")` : ep.auth === "public" ? null : "requireAuth",
          ep.idempotent ? "requireIdempotencyKey" : null
        ].filter(Boolean);
        return [
          `/** ${ep.id} — ${(ep.summary || ep.description || "").replace(/\*\//g, "").slice(0, 160)} */`,
          `router.${ep.method.toLowerCase()}(${JSON.stringify(sub)}, ${mw.length ? mw.join(", ") + ", " : ""}async (req, res) => {`,
          `  // TODO: implement. Contract: ${JSON.stringify((ep.responses || []).map(r => r.status))}`,
          `  res.status(501).json({ error: "Not implemented", endpoint: ${JSON.stringify(ep.id)} });`,
          `});`,
          ``
        ];
      }),
      `export default router;`,
      ``
    ].filter(l => l !== null).join("\n"));
  }
  add("server/src/middleware/auth.js", [
    `import jwt from "jsonwebtoken";`, ``,
    `export function requireAuth(req, res, next) {`,
    `  const token = req.cookies?.access_token;`,
    `  if (!token) return res.status(401).json({ error: "Authentication required" });`,
    `  try {`,
    `    req.user = jwt.verify(token, process.env.JWT_SECRET);`,
    `    next();`,
    `  } catch {`,
    `    res.status(401).json({ error: "Invalid or expired session" });`,
    `  }`,
    `}`, ``,
    `export const requireRole = (role) => (req, res, next) =>`,
    `  req.user?.role === role ? next() : res.status(403).json({ error: "Forbidden" });`, ``
  ].join("\n"));
  add("server/src/middleware/rateLimit.js", `import rateLimit from "express-rate-limit";\n\nexport const strictLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });\n`);
  add("server/src/middleware/idempotency.js", [
    `// In-memory for the starter; use a MongoDB collection with a TTL index in production.`,
    `const seen = new Map();`, ``,
    `export function requireIdempotencyKey(req, res, next) {`,
    `  const key = req.get("Idempotency-Key");`,
    `  if (!key) return res.status(400).json({ error: "Idempotency-Key header is required" });`,
    `  if (seen.has(key)) return res.status(409).json({ error: "Duplicate request" });`,
    `  seen.set(key, Date.now());`,
    `  next();`,
    `}`, ``
  ].join("\n"));
  add("server/src/index.js", [
    `import "dotenv/config";`,
    `import express from "express";`,
    `import mongoose from "mongoose";`,
    `import cookieParser from "cookie-parser";`,
    ...routeFiles.map(r => `import ${camel(r.seg)}Routes from "./routes/${r.file}";`),
    ``,
    `const app = express();`,
    `app.use(express.json({ limit: "1mb" }));`,
    `app.use(cookieParser());`,
    `app.get("/api/health", (_req, res) => res.json({ ok: true }));`,
    ...routeFiles.map(r => `app.use(${JSON.stringify(r.prefix)}, ${camel(r.seg)}Routes);`),
    `app.use((err, _req, res, _next) => {`,
    `  console.error(err);`,
    `  res.status(err.status || 500).json({ error: err.expose ? err.message : "Internal server error" });`,
    `});`,
    ``,
    `await mongoose.connect(process.env.MONGODB_URI);`,
    `app.listen(process.env.PORT || 5000, () => console.log("API listening"));`,
    ``
  ].join("\n"));

  add("client/package.json", JSON.stringify({
    name: `${slug}-client`, version: "0.1.0", private: true, type: "module",
    scripts: { dev: "vite", build: "vite build" },
    dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
    devDependencies: { vite: "^6.0.7", "@vitejs/plugin-react": "^4.3.4" }
  }, null, 2) + "\n");
  add("client/vite.config.js", `import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({ plugins: [react()], server: { proxy: { "/api": "http://localhost:5000" } } });\n`);
  add("client/index.html", `<!doctype html>\n<html lang="en">\n  <head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${name.replace(/[<>&]/g, "")}</title></head>\n  <body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>\n</html>\n`);
  add("client/src/main.jsx", `import React from "react";\nimport { createRoot } from "react-dom/client";\nimport App from "./App.jsx";\n\ncreateRoot(document.getElementById("root")).render(<App />);\n`);
  add("client/src/App.jsx", [
    `import { useEffect, useState } from "react";`, ``,
    `export default function App() {`,
    `  const [health, setHealth] = useState("checking…");`,
    `  useEffect(() => {`,
    `    fetch("/api/health").then(r => r.json()).then(() => setHealth("API online")).catch(() => setHealth("API offline"));`,
    `  }, []);`,
    `  return (`,
    `    <main style={{ fontFamily: "system-ui", padding: 32 }}>`,
    `      <h1>${name.replace(/[<>{}]/g, "")}</h1>`,
    `      <p>${(bp.project?.summary || "").replace(/[<>{}]/g, "").slice(0, 200)}</p>`,
    `      <p>{health}</p>`,
    `    </main>`,
    `  );`,
    `}`, ``
  ].join("\n"));
  return files.sort((a, b) => a.path.localeCompare(b.path));
}
