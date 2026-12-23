/**
 * Generates the four demo projects, installs, builds and tests them, and saves
 * what happened to src/demos/verification.js. Run it after changing the
 * generator: results only show while they describe exactly the same code.
 *
 *   node shared/tools/verify-demos.mjs [folder]
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEMOS } from "../src/demos/index.js";
import { buildImplementation, projectFiles } from "../src/implementation/index.js";

const target = process.argv[2] || mkdtempSync(path.join(tmpdir(), "systemwright-"));
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/demos/verification.js");
const run = (command, args, cwd, quiet) => spawnSync(command, args, { cwd, stdio: quiet ? "ignore" : "inherit", shell: process.platform === "win32" }).status === 0;

const record = {};
for (const demo of DEMOS) {
  const impl = buildImplementation(demo.blueprint);
  const root = path.join(target, demo.slug);
  for (const part of ["server/src", "server/test", "client/src", "client/test", "docs"]) rmSync(path.join(root, part), { recursive: true, force: true });
  for (const f of projectFiles(impl)) {
    mkdirSync(path.dirname(path.join(root, f.path)), { recursive: true });
    writeFileSync(path.join(root, f.path), f.content);
  }
  console.log(`\n${demo.slug}`);
  if (!existsSync(path.join(root, "server/node_modules")) && !run("npm", ["run", "setup"], root, true)) throw new Error("The packages could not be installed.");
  run("node", ["tools/verify.mjs"], root);
  const { implementation, at, node, steps, tests } = JSON.parse(readFileSync(path.join(root, ".systemwright/verification.json"), "utf8"));
  record[demo.slug] = { implementation, at, node, steps, tests: tests.map(t => [t.part, t.name, t.result]) };
}
writeFileSync(out, `/** Recorded runs of the demo projects. Written by shared/tools/verify-demos.mjs, not by hand. */\nexport const RECORDED = ${JSON.stringify(record)};\n`);
console.log(`\nSaved to ${out}`);
