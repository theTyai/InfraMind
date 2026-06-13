// Type declarations for @inframind/engine (implementation is plain ESM JavaScript).

export type ComponentKind = "frontend" | "backend" | "gateway" | "auth" | "database" | "cache" | "queue" | "worker" | "storage" | "external" | "loadbalancer";
export type ConnectionKind = "http" | "database" | "event" | "auth" | "dataflow";
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type AuthLevel = "public" | "user" | "admin" | "service";
export type ArtifactCollectionKey = "requirements" | "actors" | "components" | "connections" | "collections" | "endpoints" | "workflows" | "tests" | "decisions" | "assumptions" | "risks" | "roadmap";

export interface Requirement { id: string; kind: "functional" | "non_functional"; title: string; description: string; priority: "must" | "should" | "could"; }
export interface Actor { id: string; name: string; description: string; kind: "human" | "system"; permissions: string[]; }
export interface Component { id: string; name: string; kind: ComponentKind; description: string; technology: string; requirements: string[]; responsibilities: string[]; }
export interface Connection { id: string; from: string; to: string; kind: ConnectionKind; label: string; }
export interface Field { name: string; type: string; required: boolean; unique: boolean; index: boolean; primary: boolean; ref: string | null; description: string; }
export interface Collection { id: string; name: string; description: string; component: string | null; fields: Field[]; indexes: { fields: string[]; unique: boolean }[]; }
export interface Param { name: string; type: string; required: boolean; description: string; }
export interface ResponseSpec { status: number; description: string; body: unknown; }
export interface Endpoint { id: string; method: HttpMethod; path: string; summary: string; description: string; component: string | null; auth: AuthLevel; collections: string[]; requirements: string[]; idempotent: boolean; rateLimited: boolean; query: Param[]; requestBody: unknown; responses: ResponseSpec[]; }
export interface WorkflowState { id: string; name: string; terminal: boolean; failure: boolean; }
export interface Transition { from: string; to: string; event: string; guard: string; action: string; endpoint: string | null; }
export interface Scenario { name: string; events: string[]; expect: string | null; guards: Record<string, boolean>; }
export interface Workflow { id: string; name: string; description: string; actor: string | null; initial: string; states: WorkflowState[]; transitions: Transition[]; scenarios: Scenario[]; requirements: string[]; }
export interface TestCase { id: string; name: string; kind: string; covers: string[]; steps: string[]; }
export interface Decision { id: string; title: string; decision: string; reasoning: string; alternatives: string[]; tradeoffs: string[]; }
export interface Assumption { id: string; text: string; }
export interface Risk { id: string; title: string; impact: string; mitigation: string; }
export interface Milestone { id: string; name: string; goals: string[]; deliverables: string[]; }
export interface ProjectBrief { name: string; summary: string; problem: string; audience: string[]; valueProposition: string; scale: string; stack: Record<string, string>; integrations: string[]; }

export interface Blueprint {
  schemaVersion: "3.0";
  project: ProjectBrief;
  requirements: Requirement[]; actors: Actor[]; components: Component[]; connections: Connection[];
  collections: Collection[]; endpoints: Endpoint[]; workflows: Workflow[]; tests: TestCase[];
  decisions: Decision[]; assumptions: Assumption[]; risks: Risk[]; roadmap: Milestone[];
  [extra: string]: unknown;
}

export const SCHEMA_VERSION: "3.0";
export const COMPONENT_KINDS: ComponentKind[];
export const CONNECTION_KINDS: ConnectionKind[];
export const HTTP_METHODS: HttpMethod[];
export const AUTH_LEVELS: AuthLevel[];
export const ARTIFACT_COLLECTIONS: { key: ArtifactCollectionKey; prefix: string; label: string; singular: string }[];
export function parseBlueprint(input: unknown): Blueprint;
export function safeParseBlueprint(input: unknown): { success: true; data: Blueprint } | { success: false; error: { issues: { path: (string | number)[]; message: string }[] } };
export function emptyBlueprint(name?: string): Blueprint;

// graph
export interface IndexedArtifact { id: string; collection: ArtifactCollectionKey; type: string; name: string; artifact: any; }
export interface GraphEdge { id: string; from: string; to: string; kind: string; weak: boolean; dangling: boolean; sourceRef: string | null; }
export interface Graph { index: Map<string, IndexedArtifact>; duplicates: string[]; edges: GraphEdge[]; outgoing: Map<string, GraphEdge[]>; incoming: Map<string, GraphEdge[]>; }
export const EDGE_KINDS: Record<string, { label: string; weak: boolean }>;
export function indexArtifacts(bp: Blueprint): { index: Map<string, IndexedArtifact>; duplicates: string[] };
export function artifactName(a: any): string;
export function buildGraph(bp: Blueprint): Graph;
export function walk(graph: Graph, start: string | string[], opts?: { direction?: "dependents" | "dependencies"; includeWeak?: boolean; maxDepth?: number }): Map<string, { depth: number; via: GraphEdge; weak: boolean }>;
export function neighbourhood(graph: Graph, id: string): { incoming: { id: string; kind: string }[]; outgoing: { id: string; kind: string }[]; directDependents: string[]; transitiveDependents: string[]; directDependencies: string[]; transitiveDependencies: string[] };
export function topology(bp: Blueprint): { nodes: Component[]; edges: Connection[] };
export function findCycles(bp: Blueprint): string[][];

// patch
export type PatchOp =
  | { op: "add"; collection: ArtifactCollectionKey; value: { id: string; [k: string]: unknown } }
  | { op: "update"; collection: ArtifactCollectionKey; id: string; changes: Record<string, unknown> }
  | { op: "remove"; collection: ArtifactCollectionKey; id: string }
  | { op: "project"; changes: Partial<ProjectBrief> };
export class PatchError extends Error { opIndex?: number; }
export function applyPatch(bp: Blueprint, ops: PatchOp[], opts?: { cascade?: boolean }): Blueprint;
export function touchedIds(ops: PatchOp[]): { added: string[]; modified: string[]; removed: string[] };
export function nextId(bp: Blueprint, prefix: string): string;

// workflow
export interface SimStep { step: number; state: string; from?: string; event: string | null; guard?: string; action?: string; endpoint?: string | null; note: string; rejected?: boolean; }
export interface Simulation { workflowId: string; current: string; history: SimStep[]; status: "running" | "completed" | "failed" | "invalid"; }
export function transitionKey(t: Transition): string;
export function createSimulation(wf: Workflow): Simulation;
export function availableEvents(wf: Workflow, stateId: string): Transition[];
export function dispatch(wf: Workflow, sim: Simulation, event: string, guardValues?: Record<string, boolean>): Simulation;
export function runScenario(wf: Workflow, scenario: Scenario, guardValues?: Record<string, boolean>): { sim: Simulation; finalState: string; passed: boolean; rejected: SimStep[] };
export function analyzeWorkflow(wf: Workflow): { unknownStates: string[]; reachable: string[]; unreachable: string[]; deadEnds: string[]; terminalReachable: boolean; hasFailurePath: boolean; nondeterministic: { from: string; event: string; targets: string[] }[] };

// compiler
export type Severity = "error" | "warning" | "info";
export type RuleStatus = "pass" | "fail" | "warn" | "not_evaluated";
export type Verification = "verified" | "unverified" | "not_evaluated";
export interface Repair { id: string; title: string; ops: PatchOp[]; findingId: string; ruleId: string; artifactId: string | null; severity: Severity; }
export interface Finding { id: string; ruleId: string; suite: string; severity: Severity; title: string; message: string; artifactId: string | null; suggestion: string; repair: { id: string; title: string; ops: PatchOp[] } | null; }
export interface SuiteResult { id: string; name: string; description: string; checks: number; evaluated: number; passed: number; failed: number; warnings: number; notEvaluated: number; verification: Verification; }
export interface RuleResult { id: string; suite: string; title: string; severity: Severity; status: RuleStatus; findingCount: number; error: string | null; }
export interface CompilerReport { compilerVersion: string; status: "verified" | "warnings" | "failed" | "not_evaluated"; health: number; counts: { rules: number; evaluated: number; passed: number; errors: number; warnings: number; infos: number }; suites: SuiteResult[]; rules: RuleResult[]; findings: Finding[]; repairs: Repair[]; }
export interface CompilerSummary { status: CompilerReport["status"]; health: number; errors: number; warnings: number; passed: number; evaluated: number; rules: number; compilerVersion: string; }
export const COMPILER_VERSION: string;
export const SUITES: { id: string; name: string; description: string }[];
export const RULES: { id: string; suite: string; severity: Severity; title: string }[];
export function normalizePath(path: string): string;
export function compile(bp: Blueprint): CompilerReport;
export function summarize(report: CompilerReport): CompilerSummary;

// diff / impact
export interface DiffEntry { id: string; collection: ArtifactCollectionKey; name: string; before?: any; after?: any; changes?: { field: string; before: unknown; after: unknown }[]; }
export interface BlueprintDiff { added: DiffEntry[]; modified: DiffEntry[]; removed: DiffEntry[]; project: { field: string; before: unknown; after: unknown }[]; summary: { added: number; modified: number; removed: number; projectFields: number; total: number }; }
export function fieldChanges(before: any, after: any): { field: string; before: unknown; after: unknown }[];
export function diffBlueprints(a: Blueprint, b: Blueprint): BlueprintDiff;
export function describeDiff(d: BlueprintDiff): string;
export interface ImpactEntry { id: string; collection: ArtifactCollectionKey; name: string; depth: number; via: { from: string; to: string; kind: string } | null; removedInProposal?: boolean; }
export interface ImpactAnalysis { proposed: Blueprint; diff: BlueprintDiff; description: string; changed: { added: string[]; modified: string[]; removed: string[] }; impact: { direct: ImpactEntry[]; transitive: ImpactEntry[]; potential: ImpactEntry[]; total: number }; compiler: { before: CompilerSummary; after: CompilerSummary; introduced: Finding[]; resolved: Finding[]; report: CompilerReport }; risk: "low" | "medium" | "high"; }
export function analyzeImpact(base: Blueprint, ops: PatchOp[]): ImpactAnalysis;
export function analyzeBlueprintChange(base: Blueprint, proposed: Blueprint, ops?: PatchOp[] | null): ImpactAnalysis;
export function blastRadius(bp: Blueprint, ids: string[]): { direct: ImpactEntry[]; transitive: ImpactEntry[]; potential: ImpactEntry[] };

// exporters / mock / stats / hash
export function toOpenApiPath(path: string): string;
export function pathParams(path: string): string[];
export function toOpenApi(bp: Blueprint): any;
export function toMongooseModel(col: Collection, bp: Blueprint): string;
export function toMermaidTopology(bp: Blueprint): string;
export function toMermaidER(bp: Blueprint): string;
export function toMermaidState(wf: Workflow): string;
export function toWorkflowDefinitions(bp: Blueprint): any[];
export function examplePayload(v: unknown): unknown;
export function curlFor(ep: Endpoint, baseUrl?: string): string;
export function toScaffold(bp: Blueprint): { path: string; content: string }[];
export interface MockResponse { status: number; body: unknown; endpointId: string | null; matched: boolean; latencyMs: number; headers: Record<string, string>; }
export function matchEndpoint(bp: Blueprint, method: string, path: string): { ep: Endpoint; params: Record<string, string> } | null;
export function mockRequest(bp: Blueprint, req: { method: string; path: string; headers?: Record<string, string>; body?: unknown; authenticated?: boolean; role?: string; forceStatus?: number }): MockResponse;
export interface BlueprintStats { requirements: number; functional: number; nonFunctional: number; actors: number; components: number; connections: number; collections: number; fields: number; endpoints: number; workflows: number; tests: number; decisions: number; integrations: number; traceability: number; testCoverage: number; }
export function blueprintStats(bp: Blueprint): BlueprintStats;
export function canonicalJson(v: unknown): string;
export function contentHash(v: unknown): string;
