/** Project files around the code: packages, documents, and the record of what was generated. */
import { designFiles } from "../design/markdown.js";
import { toMermaidER, toMermaidTopology, toOpenApi } from "../exporters.js";
import { designModules } from "../design/modules.js";
import { kebab } from "../naming.js";
import { PLATFORM } from "./platform.js";
import { quote } from "./text.js";

const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
const cell = (t) => String(t ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => " --- |").join("")}`, ...rows.map(r => `| ${r.map(cell).join(" | ")} |`), ""];

export function buildRoot(made, { add }) {
  const { bp } = made;
  const name = bp.project?.name || "App", slug = kebab(name);
  const hasClient = made.client.pages.length > 0;
  add("package.json", json({
    name: slug, version: "0.1.0", private: true, engines: { node: ">=20.11" },
    scripts: {
      setup: `npm install --prefix server${hasClient ? " && npm install --prefix client" : ""}`,
      "dev:server": "npm run dev --prefix server", ...(hasClient ? { "dev:client": "npm run dev --prefix client", build: "npm run build --prefix client" } : {}),
      seed: "npm run seed --prefix server", start: "npm start --prefix server", test: `npm test --prefix server${hasClient ? " && npm test --prefix client" : ""}`,
      verify: "node tools/verify.mjs", status: "node tools/files.mjs"
    }
  }), { kind: "config", about: "Commands for the whole project." });
  add("server/package.json", json({
    name: `${slug}-server`, version: "0.1.0", private: true, type: "module", engines: { node: ">=20.11" },
    scripts: { dev: "node --watch src/index.js", start: "node src/index.js", seed: "node src/seed.js", ...(made.files.some(f => f.path === "server/src/startWorker.js") ? { worker: "node src/startWorker.js" } : {}), test: "node --test --test-reporter=tap --test-concurrency=2" },
    dependencies: { "cookie-parser": "^1.4.7", dotenv: "^17.0.0", express: "^5.1.0", ...(made.files.some(f => f.path === "server/src/middleware/rateLimit.js") ? { "express-rate-limit": "^8.0.0" } : {}), jsonwebtoken: "^9.0.2", mongoose: "^9.0.0", zod: "^4.0.0" },
    devDependencies: { "mongodb-memory-server": "^12.0.0" }
  }), { kind: "config", about: "What the server needs." });
  if (hasClient) {
    add("client/package.json", json({
      name: `${slug}-client`, version: "0.1.0", private: true, type: "module",
      scripts: { dev: "vite", build: "vite build", preview: "vite preview", test: "node --test --test-reporter=tap" },
      dependencies: { react: "^18.3.1", "react-dom": "^18.3.1", "react-router-dom": "^7.1.0" }, devDependencies: { "@vitejs/plugin-react": "^4.3.4", vite: "^6.0.7" }
    }), { kind: "config", about: "What the client needs." });
    add("client/vite.config.js", `import react from "@vitejs/plugin-react";\nimport { defineConfig } from "vite";\n\n// During development the API runs on its own port. The proxy keeps the session cookie on one address.\nexport default defineConfig({ plugins: [react()], server: { proxy: { ${[...new Set((bp.endpoints || []).map(e => `/${e.path.split("/")[1]}`))].concat("/api").filter((x, i, a) => a.indexOf(x) === i && !/[:{]/.test(x)).map(x => `${quote(`^${x}/`)}: "http://localhost:5000"`).join(", ")} } } });\n`, { kind: "config", about: "Build settings, and the way to the API during development." });
    add("client/index.html", `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>${name.replace(/[<>&]/g, "")}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.jsx"></script>\n  </body>\n</html>\n`, { kind: "config", about: "The page the client starts in." });
  }
  add("tools/verify.mjs", PLATFORM["tools/verify.mjs"], { kind: "tool", about: "Builds, starts and tests everything, and saves the result." });
  add("tools/files.mjs", PLATFORM["tools/files.mjs"], { kind: "tool", about: "Lists the files you changed since they were generated." });
  add(".gitignore", "node_modules\ndist\n.env\n", { kind: "config", about: "Files that stay out of the repository." });
}

export function buildDocs(made, { add }) {
  const { bp, decisions, adaptations, tests, server, client, facts } = made;
  const p = bp.project || {};
  const written = tests.filter(t => !t.planned), planned = tests.filter(t => t.planned);
  add("openapi.json", json(toOpenApi(bp)), { kind: "doc", about: "The API contract, as OpenAPI 3.1.", refs: (bp.endpoints || []).map(e => e.id) });
  for (const f of designFiles(bp, designModules(bp))) {
    const name = f.path.split("/").at(-1);
    const path = name.endsWith(".md") ? `docs/${name.replace(/^(hld|lld)/, x => x.toUpperCase())}` : f.path.replace(/^docs\/design\//, "docs/diagrams/");
    add(path, f.content.endsWith("\n") ? f.content : `${f.content}\n`, { kind: "doc", about: /hld/i.test(f.path) ? "The high-level design." : /lld/i.test(f.path) ? "The low-level design." : "A diagram of the design, as Mermaid text." });
  }
  const keys = server.env.length > 0;
  add("README.md", [
    `# ${p.name}`, "", p.summary || "", "",
    "SystemWright generated this project from a blueprint. The blueprint is the design, and this repository is one implementation of it. Change the code as you like: SystemWright keeps your changes apart from its own.", "",
    "## Start it", "", "You need Node.js 20 or newer and MongoDB.", "",
    "```bash", "npm run setup", "cp server/.env.example server/.env", "npm run seed", "npm run dev:server", ...(client.pages.length ? ["npm run dev:client      # in a second terminal"] : []), "```", "",
    ...(client.pages.length ? ["The client opens at http://localhost:5173.", ""] : []),
    ...(facts.accounts ? [`The seed script creates \`user@example.com\` and \`admin@example.com\`${facts.accounts.fields.some(f => /password/i.test(f.name)) ? ", both with the password `correct horse battery`" : ""}.`, ""] : []),
    "## Check it", "", "```bash", "npm test             # needs no database: one is started for the tests", "npm run verify       # builds, tests and records the result", "npm run status       # lists the files you changed", "```", "",
    "Set `TEST_MONGODB_URI` to use your own MongoDB for the tests. Each run creates a database and removes it again.", "",
    "## Before it goes live", "",
    decisions.length ? `The blueprint leaves ${decisions.length} ${decisions.length === 1 ? "question" : "questions"} open. They are listed in [docs/OPEN_DECISIONS.md](docs/OPEN_DECISIONS.md). Functions that need an answer work with a stand-in during development and refuse in production.` : "The blueprint leaves no questions open.", "",
    ...(keys ? [`These services need keys in \`server/.env\`: ${[...new Set(server.env.map(([, who]) => who))].join(", ")}. Without them, development uses made-up answers and production refuses.`, ""] : []),
    "## Where things are", "",
    ...table(["Folder", "What is in it"], [
      ...[...new Set(made.files.filter(f => ["controller", "service", "repository", "integration", "job"].includes(f.kind)).map(f => f.path.split("/").slice(0, -1).join("/")))].sort().filter(d => d !== "server/src").map(d => [`\`${d}\``, { controllers: "Take a request apart and send the answer", services: "Business rules", repositories: "Database access", integrations: "Calls to other services", jobs: "Background work" }[d.split("/").at(-1)] || ""]),
      ["`server/src/routes`", "Addresses and the checks before each one"], ["`server/src/models`", "Collections and their indexes"], ["`server/src/validators`", "What a request may contain"], ["`server/src/workflows`", "States and the steps between them"], ["`server/src/policies`", "Ownership, and rules that wait for a decision"],
      ...(client.pages.length ? [["`client/src`", "The web client"]] : []), ["`docs`", "The design this was made from"]
    ])
  ].join("\n"), { kind: "doc", about: "How to start, check and find your way around the project." });

  add("docs/ARCHITECTURE.md", [`# ${p.name}: architecture`, "", "```mermaid", toMermaidTopology(bp), "```", "", "## Parts and their code", "",
    ...table(["Part", "Kind", "Planned technology", "Code"], (bp.components || []).map(c => [c.name, c.kind, c.technology, [...new Set(made.files.filter(f => f.refs.includes(c.id) && f.kind !== "test" && f.kind !== "doc").map(f => `\`${f.path.split("/").slice(0, 3).join("/")}\``))].slice(0, 4).join(", ") || "Runs outside this project"])),
    "## Data", "", "```mermaid", toMermaidER(bp), "```", "",
    ...(adaptations.length ? ["## Where this implementation differs from the design", "", ...adaptations.flatMap(a => [`### ${a.title}`, "", a.text, ""])] : [])].join("\n"), { kind: "doc", about: "The parts of the system, their code, and where this version differs from the plan.", refs: (bp.components || []).map(c => c.id) });

  add("docs/API.md", [`# ${p.name}: API`, "", "The full contract is in [openapi.json](../openapi.json).", "", ...(bp.endpoints || []).flatMap(ep => {
    const r = server.requests.get(ep.id);
    const t = written.filter(x => x.covers.includes(ep.id) && x.kind !== "workflow");
    return [`## ${ep.method} ${ep.path}`, "", ep.summary || "", "", `Access: ${{ public: "everyone", user: "signed-in people", admin: "administrators", service: "other systems, with a key" }[ep.auth]}.${ep.idempotent ? " Send an `Idempotency-Key` header." : ""}`, "",
      ...(ep.requestBody ? ["```json", JSON.stringify(ep.requestBody, null, 2), "```", ""] : []), ...table(["Status", "Meaning"], (ep.responses || []).map(x => [x.status, x.description])),
      ...(r ? [`Code: \`${r.controller?.name}\` in \`${r.controller?.module.file}\`, then \`${r.method.name}\` in \`${r.module.file}\`. ${t.length} ${t.length === 1 ? "test" : "tests"} in \`${t[0]?.file || ""}\`.`, ""] : [])];
  })].join("\n"), { kind: "doc", about: "Every request, with its answers and the code behind it.", refs: (bp.endpoints || []).map(e => e.id) });

  add("docs/TRACEABILITY.md", [`# From the blueprint to the code`, "", "## Requirements", "", ...table(["Requirement", "Files", "Tests"], (bp.requirements || []).map(r => {
    const eps = (bp.endpoints || []).filter(e => (e.requirements || []).includes(r.id)).map(e => e.id);
    return [`${r.id} ${r.title}`, [...new Set(made.files.filter(f => f.functions.some(x => eps.includes(x.endpoint)) && ["service", "job"].includes(f.kind)).map(f => `\`${f.path}\``))].join(", ") || "No code follows from it directly", written.filter(t => t.covers.includes(r.id)).length];
  })), "## Requests", "", ...table(["Request", "Controller", "Service", "Tests"], [...server.requests.values()].map(r => [`${r.ep.id} ${r.ep.method} ${r.ep.path}`, `\`${r.controller?.name}\``, `\`${r.method.name}\` in \`${r.module.file}\``, written.filter(t => t.covers.includes(r.ep.id)).length])),
  "## Collections", "", ...table(["Collection", "Model", "Repositories"], [...facts.cols.values()].map(c => [`${c.id} ${c.col.name}`, `\`${c.file}\``, made.files.filter(f => f.kind === "repository" && f.refs.includes(c.id)).map(f => `\`${f.path}\``).join(", ") || "None"])),
  "## Tests the blueprint asks for", "", planned.length ? "" : "None.", ...(planned.length ? table(["Test", "State", "Related tests that run"], planned.map(t => [`${t.id} ${t.name}`, "Still to write", t.near.length])) : [])].join("\n"), { kind: "doc", about: "Which file and which test belongs to each part of the design." });

  if (decisions.length) add("docs/OPEN_DECISIONS.md", ["# Decisions needed from the developer", "", "The blueprint does not define these points. Nothing here was guessed silently: the code either uses a marked stand-in or does the least surprising thing and says so.", "",
    ...decisions.flatMap(d => [`## ${d.id}: ${d.title}`, "", d.text, "", `Where: \`${d.fn}\` in \`${d.file}\`. From the design: ${d.refs.join(", ") || "none"}.`, ""])].join("\n"), { kind: "doc", about: "Questions the blueprint leaves open, and where the answer goes.", refs: [...new Set(decisions.flatMap(d => d.refs))] });
  for (const [i, d] of (bp.decisions || []).entries()) add(`docs/decisions/${String(i + 1).padStart(4, "0")}-${kebab(d.title).slice(0, 60)}.md`, [`# ${i + 1}. ${d.title}`, "", "## Decision", "", d.decision || "", "", "## Why", "", d.reasoning || "Not written down.", "", ...(d.alternatives?.length ? ["## What else was considered", "", ...d.alternatives.map(x => `- ${x}`), ""] : []), ...(d.tradeoffs?.length ? ["## What it costs", "", ...d.tradeoffs.map(x => `- ${x}`), ""] : [])].join("\n"), { kind: "doc", about: `Why: ${d.title}`, refs: [d.id] });
}

/** What was generated, from which version, so later changes can be told apart. */
export const manifestFor = (impl, version) => json({
  generator: "SystemWright", implementation: impl.hash, blueprint: impl.blueprint, blueprintVersion: version,
  files: Object.fromEntries(impl.files.map(f => [f.path, f.hash])), openDecisions: impl.decisions.map(d => d.id)
});
