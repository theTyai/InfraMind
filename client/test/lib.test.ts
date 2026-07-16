import { describe, it, expect } from "vitest";
import { DEMOS } from "@inframind/engine/demos";
import { fuzzyScore, fuzzyFilter } from "../src/lib/fuzzy";
import { plural, cx, prettyJson, timeAgo } from "../src/lib/format";
import { layoutTopology, layoutCollections, layoutStates } from "../src/lib/layout";
import { topologySvg } from "../src/lib/exportDiagram";
import { buildFiles } from "../src/workspace/build/BuildWorkspace";

const bp = DEMOS[0].blueprint;

describe("fuzzy", () => {
  it("ranks direct matches above subsequences", () => {
    expect(fuzzyScore("ord", "Orders Service")).toBeGreaterThan(fuzzyScore("ord", "Product Recommendations Dashboard"));
    expect(fuzzyScore("xyz", "Orders")).toBe(0);
    expect(fuzzyFilter(["Payments", "Orders", "Catalog"], "pay", s => s)).toEqual(["Payments"]);
  });
});

describe("format", () => {
  it("formats helpers", () => {
    expect(plural(1, "endpoint")).toBe("1 endpoint");
    expect(plural(3, "endpoint")).toBe("3 endpoints");
    expect(cx("a", false, null, "b")).toBe("a b");
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(timeAgo(new Date())).toBe("just now");
  });
});

describe("layouts", () => {
  it.each(["LR", "TB", "clustered"] as const)("positions every component (%s)", mode => {
    const pos = layoutTopology(bp, mode);
    expect(Object.keys(pos).sort()).toEqual(bp.components.map(c => c.id).sort());
  });
  it("positions collections and states", () => {
    expect(Object.keys(layoutCollections(bp))).toHaveLength(bp.collections.length);
    const wf = bp.workflows[0];
    expect(Object.keys(layoutStates(wf.states, wf.transitions))).toHaveLength(wf.states.length);
  });
});

describe("exports", () => {
  it("renders a standalone SVG with every component", () => {
    const { svg, width, height } = topologySvg(bp, "LR");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    for (const c of bp.components) expect(svg).toContain(c.id);
    expect(svg).not.toContain("foreignObject");
  });
  it("builds OpenAPI, schemas, diagrams and a scaffold for every demo", () => {
    for (const d of DEMOS) {
      const files = buildFiles(d.blueprint);
      const paths = files.map(f => f.path);
      expect(paths).toContain("openapi.json");
      expect(paths).toContain("diagrams/er.mmd");
      expect(paths.filter(p => p.startsWith("schemas/"))).toHaveLength(d.blueprint.collections.length);
      expect(paths.some(p => p.startsWith("scaffold/"))).toBe(true);
      const openapi = JSON.parse(files.find(f => f.path === "openapi.json")!.content);
      expect(openapi.openapi).toMatch(/^3\.1/);
      expect(new Set(paths).size).toBe(paths.length);
    }
  });
});
