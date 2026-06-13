import { field, id, ts, ep, q, res, st, tr } from "./helpers.js";

/** PulseBoard — product analytics and alerting for SaaS teams. */
export default {
  schemaVersion: "3.0",
  project: {
    name: "PulseBoard",
    summary: "Event analytics for SaaS products: an SDK ingests user events, dashboards chart funnels and retention, and alert rules notify Slack when metrics cross thresholds.",
    problem: "Early-stage SaaS teams need product metrics and alerts without operating a data warehouse.",
    audience: ["Product managers building dashboards", "Engineers instrumenting events", "Workspace admins managing members and keys"],
    valueProposition: "Drop-in SDK, instant dashboards and alerting with no warehouse to run.",
    scale: "20M events/day ingested, 2k workspaces, dashboard queries under 1s",
    stack: { frontend: "React + Vite", backend: "Node.js + Fastify", database: "MongoDB time-series collections", queue: "Kafka", cache: "Redis" },
    integrations: ["Slack", "Kafka"]
  },
  requirements: [
    { id: "REQ-1", kind: "functional", title: "Event ingestion API", description: "SDKs send batched events with a write key.", priority: "must" },
    { id: "REQ-2", kind: "functional", title: "Dashboards and charts", description: "Users build dashboards with trend, funnel and retention charts.", priority: "must" },
    { id: "REQ-3", kind: "functional", title: "Alert rules", description: "Threshold alerts on metrics notify Slack.", priority: "should" },
    { id: "REQ-4", kind: "functional", title: "Workspace and API keys", description: "Admins invite members and rotate write keys.", priority: "must" },
    { id: "REQ-5", kind: "non_functional", title: "Ingest 5k events/s sustained", description: "Ingestion never blocks on analytics queries.", priority: "must" },
    { id: "REQ-6", kind: "non_functional", title: "Tenant isolation", description: "No query can read another workspace's events.", priority: "must" }
  ],
  actors: [
    { id: "ACT-1", name: "Analyst", kind: "human", description: "Builds dashboards and alert rules.", permissions: ["Read workspace data", "Manage dashboards"] },
    { id: "ACT-2", name: "Workspace admin", kind: "human", description: "Manages members and keys.", permissions: ["Manage members", "Rotate keys"] },
    { id: "ACT-3", name: "Client SDK", kind: "system", description: "Sends events with a write key.", permissions: ["Write events"] }
  ],
  components: [
    { id: "CMP-app", name: "Dashboard App", kind: "frontend", technology: "React + ECharts", description: "Dashboards, query builder and alert settings.", requirements: ["REQ-2", "REQ-3", "REQ-4"] },
    { id: "CMP-ingest", name: "Ingestion Edge", kind: "gateway", technology: "Fastify", description: "Validates write keys and batches, publishes to Kafka, returns 202 fast.", requirements: ["REQ-1", "REQ-5"] },
    { id: "CMP-api", name: "Query API", kind: "backend", technology: "Node.js + Fastify", description: "Dashboards, aggregation queries, alert rules, workspaces.", requirements: ["REQ-2", "REQ-3", "REQ-4", "REQ-6"] },
    { id: "CMP-auth", name: "Auth", kind: "auth", technology: "Session cookies + SSO", description: "User sessions and workspace roles." },
    { id: "CMP-kafka", name: "Event Stream", kind: "queue", technology: "Kafka", description: "Durable buffer between ingestion and storage.", requirements: ["REQ-5"] },
    { id: "CMP-writer", name: "Event Writer", kind: "worker", technology: "Node.js consumer", description: "Consumes Kafka and bulk-inserts into time-series collections.", requirements: ["REQ-5"] },
    { id: "CMP-alerts", name: "Alert Evaluator", kind: "worker", technology: "Node.js cron", description: "Evaluates alert rules every minute.", requirements: ["REQ-3"] },
    { id: "CMP-db", name: "MongoDB", kind: "database", technology: "MongoDB time-series", description: "Events (time-series), dashboards, rules, workspaces." },
    { id: "CMP-cache", name: "Query Cache", kind: "cache", technology: "Redis", description: "Caches aggregation results for 60s.", requirements: ["REQ-2"] },
    { id: "CMP-slack", name: "Slack", kind: "external", technology: "Slack Webhooks", description: "Alert notifications." }
  ],
  connections: [
    { id: "CON-1", from: "CMP-app", to: "CMP-api", kind: "http", label: "REST" },
    { id: "CON-2", from: "CMP-api", to: "CMP-auth", kind: "auth", label: "Verify session" },
    { id: "CON-3", from: "CMP-ingest", to: "CMP-kafka", kind: "event", label: "Produce events" },
    { id: "CON-4", from: "CMP-kafka", to: "CMP-writer", kind: "event", label: "Consume" },
    { id: "CON-5", from: "CMP-writer", to: "CMP-db", kind: "database", label: "Bulk insert events" },
    { id: "CON-6", from: "CMP-api", to: "CMP-db", kind: "database", label: "Aggregations" },
    { id: "CON-7", from: "CMP-api", to: "CMP-cache", kind: "dataflow", label: "Cache results" },
    { id: "CON-8", from: "CMP-alerts", to: "CMP-db", kind: "database", label: "Evaluate rules" },
    { id: "CON-9", from: "CMP-alerts", to: "CMP-slack", kind: "http", label: "Notify" },
    { id: "CON-10", from: "CMP-ingest", to: "CMP-cache", kind: "dataflow", label: "Write-key lookup" },
    { id: "CON-11", from: "CMP-auth", to: "CMP-db", kind: "database", label: "users, members" }
  ],
  collections: [
    { id: "COL-workspaces", name: "workspaces", component: "CMP-db", description: "Tenant with plan and write keys (hashed).", fields: [id(), field("name", "String", { required: true }), field("slug", "String", { required: true, unique: true }), field("writeKeyHashes", "Array<String>", { index: true }), field("plan", "free|team|enterprise", { required: true }), ...ts()] },
    { id: "COL-members", name: "members", component: "CMP-db", description: "User membership and role per workspace.", fields: [id(), field("workspaceId", "ObjectId", { required: true, ref: "COL-workspaces" }), field("email", "String", { required: true }), field("role", "admin|analyst|viewer", { required: true }), ...ts()], indexes: [{ fields: ["workspaceId", "email"], unique: true }] },
    { id: "COL-events", name: "events", component: "CMP-db", description: "Time-series collection; metaField holds workspaceId + event name.", fields: [field("ts", "Date", { required: true, description: "timeField" }), field("meta", "Object<{workspaceId, name}>", { required: true, description: "metaField" }), field("userId", "String", { index: true }), field("props", "Mixed")], indexes: [{ fields: ["meta.workspaceId", "ts"], unique: false }] },
    { id: "COL-dashboards", name: "dashboards", component: "CMP-db", description: "Saved dashboards with embedded chart definitions.", fields: [id(), field("workspaceId", "ObjectId", { required: true, index: true, ref: "COL-workspaces" }), field("title", "String", { required: true }), field("charts", "Array<{type, query, layout}>"), ...ts()] },
    { id: "COL-alerts", name: "alert_rules", component: "CMP-db", description: "Threshold rules and their last state.", fields: [id(), field("workspaceId", "ObjectId", { required: true, index: true, ref: "COL-workspaces" }), field("metric", "Object", { required: true }), field("operator", "gt|lt", { required: true }), field("threshold", "Number", { required: true }), field("slackWebhookUrl", "String", { required: true, description: "Encrypted at rest" }), field("state", "ok|firing|muted", { required: true }), ...ts()] }
  ],
  endpoints: [
    ep("EP-1", "POST", "/v1/batch", { summary: "Ingest a batch of events", component: "CMP-ingest", auth: "service", rateLimited: true, collections: ["COL-events"], requirements: ["REQ-1", "REQ-5"], body: { writeKey: "wk_live_…", events: [{ name: "signup", userId: "u_1", ts: "2026-03-01T10:00:00Z", props: {} }] }, responses: [res(202, "Accepted for processing", { accepted: 1 }), res(401, "Invalid write key"), res(413, "Batch too large")] }),
    ep("EP-2", "POST", "/api/auth/login", { summary: "Sign in", component: "CMP-auth", auth: "public", rateLimited: true, collections: ["COL-members"], body: { email: "pm@example.com", password: "••••••••" }, responses: [res(200, "Signed in", { user: { email: "pm@example.com" }, workspaces: [{ slug: "acme", role: "admin" }] })] }),
    ep("EP-3", "POST", "/api/workspaces/:ws/query", { summary: "Run an aggregation query", component: "CMP-api", collections: ["COL-events"], requirements: ["REQ-2", "REQ-6"], body: { type: "trend", event: "signup", interval: "day", range: "30d" }, response: { series: [{ t: "2026-03-01", v: 42 }] } }),
    ep("EP-4", "GET", "/api/workspaces/:ws/dashboards", { summary: "List dashboards", component: "CMP-api", collections: ["COL-dashboards"], requirements: ["REQ-2"], response: { items: [{ id: "d_1", title: "Growth" }] } }),
    ep("EP-5", "POST", "/api/workspaces/:ws/dashboards", { summary: "Create dashboard", component: "CMP-api", collections: ["COL-dashboards"], requirements: ["REQ-2"], body: { title: "Growth" }, response: { id: "d_2", title: "Growth", charts: [] } }),
    ep("EP-6", "PUT", "/api/workspaces/:ws/dashboards/:id", { summary: "Save charts and layout", component: "CMP-api", collections: ["COL-dashboards"], requirements: ["REQ-2"], body: { charts: [{ type: "funnel", query: {}, layout: { x: 0, y: 0, w: 6, h: 4 } }] }, response: { id: ":id" } }),
    ep("EP-7", "GET", "/api/workspaces/:ws/alerts", { summary: "List alert rules", component: "CMP-api", collections: ["COL-alerts"], requirements: ["REQ-3"], response: { items: [{ id: "al_1", state: "ok" }] } }),
    ep("EP-8", "POST", "/api/workspaces/:ws/alerts", { summary: "Create alert rule", component: "CMP-api", collections: ["COL-alerts"], requirements: ["REQ-3"], body: { metric: { event: "error", agg: "count" }, operator: "gt", threshold: 100, slackWebhookUrl: "https://hooks.slack.com/…" }, response: { id: "al_2", state: "ok" } }),
    ep("EP-9", "POST", "/api/workspaces/:ws/alerts/:id/mute", { summary: "Mute an alert", component: "CMP-api", collections: ["COL-alerts"], requirements: ["REQ-3"], body: { minutes: 60 }, response: { id: ":id", state: "muted" } }),
    ep("EP-10", "POST", "/api/workspaces/:ws/members", { summary: "Invite member", component: "CMP-api", auth: "admin", collections: ["COL-members"], requirements: ["REQ-4"], body: { email: "new@example.com", role: "analyst" }, response: { id: "m_3", role: "analyst" } }),
    ep("EP-11", "POST", "/api/workspaces/:ws/keys/rotate", { summary: "Rotate write key", component: "CMP-api", auth: "admin", collections: ["COL-workspaces"], requirements: ["REQ-4"], body: {}, response: { writeKey: "wk_live_new…", previousKeyValidUntil: "2026-03-02T10:00:00Z" } })
  ],
  workflows: [
    {
      id: "WF-1", name: "Alert rule evaluation", actor: "ACT-1", initial: "ok",
      description: "Every minute the evaluator compares the metric to the threshold and notifies Slack on transitions.",
      states: [st("ok", "OK"), st("pending", "Pending (1 breach)"), st("firing", "Firing"), st("muted", "Muted"), st("deleted", "Deleted", { terminal: true }), st("delivery_failed", "Notification failed", { failure: true })],
      transitions: [
        tr("ok", "pending", "breach", { guard: "value crosses threshold" }),
        tr("pending", "ok", "recover", { guard: "value back within threshold" }),
        tr("pending", "firing", "breach", { guard: "second consecutive breach", action: "Post to Slack" }),
        tr("firing", "ok", "recover", { action: "Post resolved message" }),
        tr("firing", "delivery_failed", "slack_error", { guard: "3 failed deliveries" }),
        tr("firing", "muted", "mute", { endpoint: "EP-9" }),
        tr("muted", "ok", "unmute"),
        tr("ok", "deleted", "delete")
      ],
      scenarios: [{ name: "Fires after two breaches then recovers", events: ["breach", "breach", "recover"], expect: "ok" }],
      requirements: ["REQ-3"]
    },
    {
      id: "WF-2", name: "Event batch ingestion", actor: "ACT-3", initial: "received",
      description: "Edge validates and enqueues; writer persists; poison batches go to a dead-letter topic.",
      states: [st("received", "Received"), st("queued", "Queued in Kafka"), st("stored", "Stored", { terminal: true }), st("rejected", "Rejected", { failure: true }), st("dead_letter", "Dead-lettered", { failure: true })],
      transitions: [
        tr("received", "queued", "validate", { guard: "write key valid and batch ≤ 500 events", endpoint: "EP-1" }),
        tr("received", "rejected", "validate_fail", { guard: "invalid key or schema", endpoint: "EP-1" }),
        tr("queued", "stored", "write_ok", { action: "insertMany into events" }),
        tr("queued", "dead_letter", "write_failed", { guard: "5 retries exhausted" })
      ],
      scenarios: [{ name: "Stored", events: ["validate", "write_ok"], expect: "stored" }],
      requirements: ["REQ-1", "REQ-5"]
    }
  ],
  tests: [
    { id: "TST-1", name: "Ingestion sustains 5k events/s", kind: "load", covers: ["EP-1", "REQ-5", "REQ-1"], steps: ["k6: 50 VUs × 100-event batches", "Expect p99 < 50ms and zero 5xx"] },
    { id: "TST-2", name: "Query is scoped to workspace", kind: "security", covers: ["EP-3", "REQ-6"], steps: ["Member of A queries workspace B", "Expect 403"] },
    { id: "TST-3", name: "Alert fires on second breach only", kind: "unit", covers: ["WF-1", "REQ-3"], steps: ["Feed one breach", "Expect pending", "Feed second breach", "Expect Slack call"] },
    { id: "TST-4", name: "Dashboard save round-trip", kind: "integration", covers: ["EP-6", "REQ-2"], steps: ["Save layout", "Reload", "Expect same chart positions"] },
    { id: "TST-5", name: "Old write key works for 24h after rotation", kind: "integration", covers: ["EP-11", "REQ-4"], steps: ["Rotate key", "Ingest with old key", "Expect 202"] }
  ],
  decisions: [
    { id: "ADR-1", title: "MongoDB time-series collections for events", decision: "Store events in a time-series collection with workspaceId in the metaField.", reasoning: "Columnar compression and bucketed storage at this scale without a separate warehouse.", alternatives: ["ClickHouse", "BigQuery"], tradeoffs: ["Fewer analytical functions than ClickHouse", "Updates and deletes are limited"] },
    { id: "ADR-2", title: "Kafka between ingestion and storage", decision: "Ingestion edge only validates and produces to Kafka.", reasoning: "Ingest stays fast and available even when the database is under query load.", alternatives: ["Write directly to MongoDB", "Redis streams"], tradeoffs: ["Operational cost of Kafka", "Seconds of ingestion lag"] }
  ],
  assumptions: [{ id: "ASM-1", text: "Raw events are retained for 13 months, then rolled up." }, { id: "ASM-2", text: "SDKs batch up to 500 events per request." }],
  risks: [{ id: "RSK-1", title: "Noisy-neighbour queries", impact: "One workspace's heavy funnel slows others.", mitigation: "Per-workspace query timeouts and result caching." }],
  roadmap: [
    { id: "MS-1", name: "Ingest", goals: ["SDK, edge and storage"], deliverables: ["/v1/batch", "Kafka writer"] },
    { id: "MS-2", name: "Insight", goals: ["Dashboards and queries"], deliverables: ["Trend, funnel, retention charts"] },
    { id: "MS-3", name: "Alerting", goals: ["Alert rules and Slack"], deliverables: ["Evaluator worker", "Slack integration"] }
  ]
};
