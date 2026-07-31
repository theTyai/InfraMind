import { describe, it, expect } from "vitest";
import { DEMOS } from "@inframind/engine/demos";
import { fuzzyScore, fuzzyFilter } from "../src/lib/fuzzy";
import { plural, cx, prettyJson, timeAgo, summariseDiff, plainMessage } from "../src/lib/format";
import { layoutCollections, layoutFlow } from "../src/lib/layout";
import { layoutDrawing } from "../src/lib/drawing";
import { requestJourney } from "../src/lib/journey";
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
    expect(summariseDiff({ added: 2, modified: 0, removed: 1, total: 3 })).toBe("This adds 2 and removes 1 items.");
    expect(plainMessage('REQ-6 "Seller payouts" has no test.')).toBe('"Seller payouts" has no test.');
  });
});

describe("layouts", () => {
  it.each(["LR", "TB", "clustered"])("positions every component (%s)", mode => {
    const d = layoutDrawing(bp, mode);
    expect(Object.keys(d.nodes).sort()).toEqual(bp.components.map(c => c.id).sort());
    for (const p of Object.values(d.nodes)) {
      expect(p.x + d.nodeW).toBeLessThanOrEqual(d.width + 1);
      expect(p.y + d.nodeH).toBeLessThanOrEqual(d.height + 1);
    }
  });
  it("positions collections and states", () => {
    expect(Object.keys(layoutCollections(bp))).toHaveLength(bp.collections.length);
    const wf = bp.workflows[0];
    const flow = layoutFlow(wf.states, wf.transitions);
    expect(Object.keys(flow.nodes)).toHaveLength(wf.states.length);
    expect(Object.keys(flow.edges)).toHaveLength(wf.transitions.length);
  });
});

describe("request journeys", () => {
  const links = new Map(DEMOS.flatMap(d => d.blueprint.connections.map(c => [`${d.slug}/${c.id}`, c])));
  it("only travels along connections the blueprint has, without gaps", () => {
    for (const d of DEMOS)
      for (const ep of d.blueprint.endpoints) {
        const steps = requestJourney(d.blueprint, ep);
        expect(steps.length, `${d.slug} ${ep.id}`).toBeGreaterThan(0);
        for (const s of steps) {
          let at = s.from;
          for (const leg of s.path) {
            const c = links.get(`${d.slug}/${leg.id}`);
            expect(leg.back ? c.to : c.from).toBe(at);
            at = leg.back ? c.from : c.to;
          }
          expect([s.to, s.from]).toContain(at);
        }
      }
  });
  it("checks sign-in for protected endpoints only", () => {
    const text = id => requestJourney(bp, bp.endpoints.find(e => e.id === id)).map(s => s.text);
    expect(text("EP-9")).toContain("API Gateway asks Auth Service who is making the request.");
    expect(text("EP-9")[0]).toBe("Storefront Web sends the request to API Gateway.");
    expect(text("EP-14")[0]).toBe("Seller Console sends the request to API Gateway.");
    expect(text("EP-10")[0]).toBe("Stripe Connect sends the request to Payment Service.");
    expect(text("EP-3").join(" ")).not.toContain("who is making");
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
      const openapi = JSON.parse(files.find(f => f.path === "openapi.json").content);
      expect(openapi.openapi).toMatch(/^3\.1/);
      expect(new Set(paths).size).toBe(paths.length);
    }
  });
});
