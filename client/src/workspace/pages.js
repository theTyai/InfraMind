import {
  Binary, Boxes, Braces, Code2, Database, FileText, FlaskConical, GitCompare, History, Layers, ListChecks, Network, Package, Shapes, Waypoints, Workflow, ArrowRightLeft, CircleDot
} from "lucide-react";

/**
 * Every page of a project. `ws` and `sub` are its address, `about` says in one
 * sentence what it is for, and `path` is where it sits in the navigation.
 */
export const PAGES = {
  overview: { label: "Overview", icon: FileText, ws: "overview", group: "Project", about: "The whole blueprint on one page, and what to do next." },
  topology: { label: "System map", icon: Network, ws: "architecture", sub: "topology", group: "Project", about: "The system at five levels, from its surroundings down to the modules inside a part." },
  hld: { label: "High-level design", icon: Layers, ws: "hld", group: "Architecture", about: "One document that explains the system as a whole, read from the blueprint." },
  modules: { label: "Modules", icon: Boxes, ws: "lld", sub: "modules", group: "Implementation", about: "The files and functions behind each part, down to a single function." },
  classes: { label: "Class and interface design", icon: Shapes, ws: "lld", sub: "classes", group: "Implementation", about: "What each module offers and which modules it uses." },
  sequences: { label: "Sequence diagrams", icon: ArrowRightLeft, ws: "lld", sub: "sequences", group: "Implementation", about: "Who calls whom, in order, for every request and flow, including what goes wrong." },
  states: { label: "State diagrams", icon: CircleDot, ws: "lld", sub: "states", group: "Implementation", about: "The states a record can be in, and what moves it on." },
  database: { label: "Data", icon: Database, ws: "architecture", sub: "database", group: "Contracts", about: "What the system stores, and how the collections refer to each other." },
  api: { label: "API contracts", icon: Braces, ws: "architecture", sub: "api", group: "Contracts", about: "Every endpoint with its request and responses. Try any of them against a mock." },
  workflows: { label: "Workflows", icon: Workflow, ws: "architecture", sub: "workflows", group: "Contracts", about: "Step through how something moves from start to finish, including when it goes wrong." },
  tests: { label: "Testing", icon: FlaskConical, ws: "tests", group: "Quality", about: "What is tested, what is not, and which test covers what." },
  validate: { label: "Compiler", icon: ListChecks, ws: "validate", group: "Quality", about: "Problems found automatically in the design, with a suggested fix where there is one." },
  impact: { label: "Change impact", icon: GitCompare, ws: "impact", group: "Quality", about: "See what a change would affect before you make it. Nothing is saved until you accept." },
  code: { label: "Implementation", icon: Code2, ws: "code", group: "Delivery", about: "The code written from the blueprint, and which part of the design each file comes from." },
  files: { label: "Files", icon: Package, ws: "build", sub: "files", group: "Delivery", about: "Everything the blueprint gives you to take away: API spec, database models, documents and code." },
  versions: { label: "Versions", icon: History, ws: "build", sub: "versions", group: "Delivery", about: "Every saved version. Compare any two, or bring an old one back." }
};
export const ORDER = Object.keys(PAGES);
export const GROUPS = [...new Set(ORDER.map(id => PAGES[id].group))].map(label => ({ label, pages: ORDER.filter(id => PAGES[id].group === label) }));

const SUBS = { architecture: "topology", lld: "modules", build: "files" };
/** The page behind an address, however incomplete the address is. */
export function pageOf(ws, sub) {
  if (ws === "hld") return "hld";
  return ORDER.find(id => PAGES[id].ws === ws && PAGES[id].sub === sub) || ORDER.find(id => PAGES[id].ws === ws && PAGES[id].sub === SUBS[ws]) || "overview";
}

export const LEVEL_ICON = { context: CircleDot, container: Network, component: Boxes, deployment: Waypoints, dataflow: Binary };

/** What an open document is called, and the way to it. `at` is the item it shows, if it shows one. */
export function describeDoc({ page, at }, graph) {
  const P = PAGES[page];
  const crumbs = [P.group, P.label];
  if (page === "hld" || page === "code") return { title: P.label, icon: P.icon, crumbs };
  const node = at && graph.index.get(at);
  if (!node) return { title: P.label, icon: P.icon, crumbs };
  const name = node.name;
  const part = node.collection === "modules" && graph.index.get(node.artifact.component)?.name;
  return { title: name, icon: P.icon, crumbs: [...crumbs, ...(part ? [part] : []), name] };
}
