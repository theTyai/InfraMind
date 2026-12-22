// @vitest-environment node
import { it, expect } from "vitest";
import { transformWithEsbuild } from "vite";
import { DEMOS } from "@inframind/engine/demos";
import { toMongooseModel, toScaffold } from "@inframind/engine";

it("every generated file is valid JavaScript or JSX", async () => {
  const files = DEMOS.flatMap(d => [
    ...toScaffold(d.blueprint),
    ...d.blueprint.collections.map(c => ({ path: `${c.name}.js`, content: toMongooseModel(c, d.blueprint) }))
  ]).filter(f => /\.(m?js|jsx)$/.test(f.path));
  expect(files.length).toBeGreaterThan(20);
  await Promise.all(files.map(f => transformWithEsbuild(f.content, f.path, { loader: "jsx" })));
});
