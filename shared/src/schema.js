/**
 * Canonical Blueprint Model (schema version 3).
 *
 * This is the single source of truth for everything Systemwright knows about a
 * system design. The AI pipeline produces it, the compiler validates it, the
 * change engine patches it, revisions store it verbatim in MongoDB and every
 * UI workspace renders it. Nothing in here knows about React or Mongoose.
 *
 * Design notes
 * - Every artifact has a stable, human-readable ID with a type prefix
 *   (REQ-, ACT-, CMP-, CON-, COL-, EP-, WF-, MOD-, TST-, ADR-, ASM-, RSK-, MS-).
 *   IDs are what traceability, diffs and patches hang off.
 * - Cross references are always by ID (component.requirements, endpoint.collections…).
 * - Unknown extra keys are kept (`passthrough`) because generated designs vary
 *   by domain; the compiler only relies on the fields declared here.
 */
import { z } from "zod";

export const SCHEMA_VERSION = "3.0";

export const COMPONENT_KINDS = [
  "frontend", "backend", "gateway", "auth", "database", "cache",
  "queue", "worker", "storage", "external", "loadbalancer"
];
export const CONNECTION_KINDS = ["http", "database", "event", "auth", "dataflow"];
export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
export const PRIORITIES = ["must", "should", "could"];
export const AUTH_LEVELS = ["public", "user", "admin", "service"];

/** Where a module sits inside its component, from the outside in. */
export const MODULE_LAYERS = ["client", "middleware", "controller", "service", "job", "repository", "integration", "model"];
/**
 * Where a statement about the design comes from. The first two can be relied on:
 * `specified` is written in the blueprint, `inferred` follows from it by a fixed
 * rule. `recommended` is advice, from AI or from the engine, that nobody has
 * confirmed yet. `undefined` marks a gap.
 */
export const PROVENANCE = {
  specified: { label: "Specified", about: "Written in the blueprint." },
  inferred: { label: "Inferred", about: "Worked out from the blueprint by a fixed rule." },
  recommended: { label: "Recommended", about: "A suggestion. Confirm it before you rely on it." },
  undefined: { label: "Not yet defined", about: "The blueprint does not say." }
};

/** Collections of the blueprint that hold ID-addressable artifacts, in explorer order. */
export const ARTIFACT_COLLECTIONS = [
  { key: "requirements", prefix: "REQ", label: "Requirements", singular: "Requirement" },
  { key: "actors", prefix: "ACT", label: "Actors", singular: "Actor" },
  { key: "components", prefix: "CMP", label: "Components", singular: "Component" },
  { key: "connections", prefix: "CON", label: "Connections", singular: "Connection" },
  { key: "collections", prefix: "COL", label: "Collections", singular: "Collection" },
  { key: "endpoints", prefix: "EP", label: "Endpoints", singular: "Endpoint" },
  { key: "workflows", prefix: "WF", label: "Workflows", singular: "Workflow" },
  { key: "modules", prefix: "MOD", label: "Modules", singular: "Module" },
  { key: "tests", prefix: "TST", label: "Tests", singular: "Test" },
  { key: "decisions", prefix: "ADR", label: "Decisions", singular: "Decision" },
  { key: "assumptions", prefix: "ASM", label: "Assumptions", singular: "Assumption" },
  { key: "risks", prefix: "RSK", label: "Risks", singular: "Risk" },
  { key: "roadmap", prefix: "MS", label: "Roadmap", singular: "Milestone" }
];

const id = z.string().trim().min(1).max(80);
const text = (max = 2000) => z.string().max(max);
const ids = z.array(id).default([]);

export const RequirementSchema = z.object({
  id,
  kind: z.enum(["functional", "non_functional"]).default("functional"),
  title: text(200),
  description: text().default(""),
  priority: z.enum(PRIORITIES).default("must")
}).passthrough();

export const ActorSchema = z.object({
  id,
  name: text(120),
  description: text().default(""),
  kind: z.enum(["human", "system"]).default("human"),
  permissions: z.array(text(300)).default([])
}).passthrough();

export const ComponentSchema = z.object({
  id,
  name: text(120),
  kind: z.enum(COMPONENT_KINDS),
  description: text().default(""),
  technology: text(120).default(""),
  requirements: ids,
  responsibilities: z.array(text(300)).default([])
}).passthrough();

export const ConnectionSchema = z.object({
  id,
  from: id,
  to: id,
  kind: z.enum(CONNECTION_KINDS).default("http"),
  label: text(200).default("")
}).passthrough();

export const FieldSchema = z.object({
  name: text(80),
  type: text(200),
  required: z.boolean().default(false),
  unique: z.boolean().default(false),
  index: z.boolean().default(false),
  primary: z.boolean().default(false),
  ref: id.nullable().default(null),
  description: text(400).default("")
}).passthrough();

export const CollectionSchema = z.object({
  id,
  name: text(80),
  description: text().default(""),
  component: id.nullable().default(null),
  fields: z.array(FieldSchema).default([]),
  indexes: z.array(z.object({
    fields: z.array(text(80)).min(1),
    unique: z.boolean().default(false)
  }).passthrough()).default([])
}).passthrough();

export const ParamSchema = z.object({
  name: text(80),
  type: text(60).default("string"),
  required: z.boolean().default(false),
  description: text(300).default("")
}).passthrough();

export const EndpointSchema = z.object({
  id,
  method: z.enum(HTTP_METHODS),
  path: text(300),
  summary: text(300).default(""),
  description: text().default(""),
  component: id.nullable().default(null),
  auth: z.enum(AUTH_LEVELS).default("user"),
  collections: ids,
  requirements: ids,
  idempotent: z.boolean().default(false),
  rateLimited: z.boolean().default(false),
  query: z.array(ParamSchema).default([]),
  requestBody: z.any().nullable().default(null),
  responses: z.array(z.object({
    status: z.number().int().min(100).max(599),
    description: text(300).default(""),
    body: z.any().nullable().default(null)
  }).passthrough()).default([])
}).passthrough();

export const WorkflowSchema = z.object({
  id,
  name: text(160),
  description: text().default(""),
  actor: id.nullable().default(null),
  initial: id,
  states: z.array(z.object({
    id,
    name: text(120),
    terminal: z.boolean().default(false),
    failure: z.boolean().default(false)
  }).passthrough()).min(1),
  transitions: z.array(z.object({
    from: id,
    to: id,
    event: text(120),
    guard: text(300).default(""),
    action: text(300).default(""),
    endpoint: id.nullable().default(null)
  }).passthrough()).default([]),
  scenarios: z.array(z.object({
    name: text(160),
    events: z.array(text(120)).default([]),
    expect: id.nullable().default(null),
    guards: z.record(z.string(), z.boolean()).default({})
  }).passthrough()).default([]),
  requirements: ids
}).passthrough();

const notes = (max = 400) => z.array(text(max)).default([]);

/**
 * Implementation detail that cannot be worked out from the rest of the
 * blueprint: business rules, steps, concurrency. Optional. Modules that are not
 * written here are derived on demand (see design/modules.js), and a module with
 * the ID of a derived one adds to it instead of replacing it.
 *
 * `basis` maps the artifacts the text was written from to their fingerprints at
 * that moment, so the text can be recognised as outdated when one of them moves on.
 */
export const ModuleMethodSchema = z.object({
  name: text(120),
  summary: text(400).default(""),
  params: z.array(text(120)).default([]),
  returns: text(200).default(""),
  internal: z.boolean().default(false),
  endpoint: id.nullable().default(null),
  preconditions: notes(),
  steps: notes(),
  postconditions: notes(),
  errors: notes(),
  edgeCases: notes(),
  concurrency: text(600).default(""),
  transaction: text(600).default(""),
  rollback: text(600).default("")
}).passthrough();

export const ModuleSchema = z.object({
  id,
  name: text(120),
  layer: z.enum(MODULE_LAYERS).default("service"),
  component: id.nullable().default(null),
  file: text(240).default(""),
  responsibility: text(800).default(""),
  source: z.enum(["specified", "inferred", "recommended"]).default("recommended"),
  methods: z.array(ModuleMethodSchema).default([]),
  rules: notes(),
  dependsOn: ids,
  collections: ids,
  patterns: z.array(z.object({ name: text(120), why: text(400).default("") }).passthrough()).default([]),
  basis: z.record(z.string(), z.string()).default({})
}).passthrough();

export const TestSchema = z.object({
  id,
  name: text(200),
  kind: z.enum(["unit", "integration", "e2e", "contract", "load", "security"]).default("integration"),
  covers: ids,
  steps: z.array(text(400)).default([])
}).passthrough();

export const DecisionSchema = z.object({
  id,
  title: text(200),
  decision: text(),
  reasoning: text().default(""),
  alternatives: z.array(text(300)).default([]),
  tradeoffs: z.array(text(300)).default([])
}).passthrough();

export const AssumptionSchema = z.object({ id, text: text(600) }).passthrough();
export const RiskSchema = z.object({
  id, title: text(200), impact: text(600).default(""), mitigation: text(600).default("")
}).passthrough();
export const MilestoneSchema = z.object({
  id, name: text(160), goals: z.array(text(300)).default([]), deliverables: z.array(text(300)).default([])
}).passthrough();

export const ProjectBriefSchema = z.object({
  name: text(120),
  summary: text().default(""),
  problem: text().default(""),
  audience: z.array(text(200)).default([]),
  valueProposition: text().default(""),
  scale: text(200).default(""),
  stack: z.record(z.string(), z.string()).default({}),
  integrations: z.array(text(160)).default([])
}).passthrough();

export const BlueprintSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION).default(SCHEMA_VERSION),
  project: ProjectBriefSchema,
  requirements: z.array(RequirementSchema).default([]),
  actors: z.array(ActorSchema).default([]),
  components: z.array(ComponentSchema).default([]),
  connections: z.array(ConnectionSchema).default([]),
  collections: z.array(CollectionSchema).default([]),
  endpoints: z.array(EndpointSchema).default([]),
  workflows: z.array(WorkflowSchema).default([]),
  modules: z.array(ModuleSchema).default([]),
  tests: z.array(TestSchema).default([]),
  decisions: z.array(DecisionSchema).default([]),
  assumptions: z.array(AssumptionSchema).default([]),
  risks: z.array(RiskSchema).default([]),
  roadmap: z.array(MilestoneSchema).default([])
}).passthrough();

/** Parse + fill defaults. Throws a ZodError on structurally invalid input. */
export function parseBlueprint(input) {
  return BlueprintSchema.parse(input);
}

/** Non-throwing variant returning `{ success, data | error }`. */
export function safeParseBlueprint(input) {
  return BlueprintSchema.safeParse(input);
}

/** A minimal valid blueprint, useful for tests and empty states. */
export function emptyBlueprint(name = "Untitled system") {
  return parseBlueprint({ project: { name } });
}
