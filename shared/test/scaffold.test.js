/** Smoke test for the exported starter project: every file parses and every import leads somewhere. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { toMongooseModel, toOpenApi, toScaffold } from "../src/index.js";
import { DEMOS, getDemo } from "../src/demos/index.js";

const run = promisify(execFile);
const BUILT_IN = new Set(["react", "react-dom/client", "vite", "@vitejs/plugin-react", "dotenv/config"]);

describe("exported scaffold", () => {
  for (const d of DEMOS) {
    test(`${d.slug} parses, resolves its imports and mounts every route`, async () => {
      const files = toScaffold(d.blueprint);
      const byPath = new Map(files.map(f => [f.path, f.content]));
      assert.equal(byPath.size, files.length, "no file is written twice");
      for (const f of files.filter(x => x.path.endsWith(".json"))) JSON.parse(f.content);
      const deps = { server: JSON.parse(byPath.get("server/package.json")), client: JSON.parse(byPath.get("client/package.json")) };

      for (const f of files.filter(x => /\.jsx?$/.test(x.path))) {
        for (const [, name] of f.content.matchAll(/^import (?:.+ from )?"([^"]+)";/gm)) {
          if (name.startsWith(".")) assert.ok(byPath.has(path.posix.join(path.posix.dirname(f.path), name)), `${f.path} imports ${name}`);
          else {
            const pkg = deps[f.path.split("/")[0]];
            const base = name.startsWith("@") ? name.split("/").slice(0, 2).join("/") : name.split("/")[0];
            assert.ok({ ...pkg.dependencies, ...pkg.devDependencies }[base], `${f.path} needs ${base} in package.json`);
          }
        }
      }

      const entry = byPath.get("server/src/index.js");
      const routes = files.filter(f => f.path.startsWith("server/src/routes/"));
      for (const f of routes) assert.ok(entry.includes(`./routes/${path.posix.basename(f.path)}`), `${f.path} is mounted`);
      const handlers = routes.flatMap(f => [...f.content.matchAll(/endpoint: "([^"]+)"/g)].map(m => m[1]));
      assert.deepEqual(handlers.sort(), d.blueprint.endpoints.map(e => e.id).sort());

      const dir = await mkdtemp(path.join(tmpdir(), "inframind-"));
      try {
        await writeFile(path.join(dir, "package.json"), '{"type":"module"}');
        const scripts = files.filter(f => f.path.endsWith(".js"));
        for (const f of scripts) {
          await mkdir(path.join(dir, path.dirname(f.path)), { recursive: true });
          await writeFile(path.join(dir, f.path), f.content);
        }
        await Promise.all(scripts.map(f => run(process.execPath, ["--check", path.join(dir, f.path)])));
        assert.equal(await readFile(path.join(dir, "server/src/index.js"), "utf8"), entry);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }
});

test("the type of a field is never guessed from names inside it", () => {
  const bp = getDemo("commerceflow").blueprint;
  const orders = bp.collections.find(c => c.name === "orders");
  assert.match(toMongooseModel(orders, bp), /lines: \[\{ type: Schema\.Types\.Mixed/, "embedded records are not numbers because one field is a price");
  assert.deepEqual(toOpenApi(bp).components.schemas.Orders.properties.lines.items, { type: "object" });
});
