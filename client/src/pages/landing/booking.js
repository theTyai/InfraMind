/**
 * The booking app the landing page is about. It is a small, complete blueprint:
 * every module, file, function and effect shown on the page is worked out from
 * it by the engine, in the visitor's browser.
 */
import { applyPatch, parseBlueprint } from "@systemwright/engine";

const f = (name, type, more = {}) => ({ name, type, ...more });
const answer = (status, description, body) => ({ status, description, ...(body ? { body } : {}) });

export const BOOKING = parseBlueprint({
  schemaVersion: "3.0",
  project: {
    name: "Booking app",
    summary: "People find a free time, hold it, pay and get a reminder.",
    problem: "Phone calls and double bookings cost small studios their evenings.",
    audience: ["Clients", "Studio owners"],
    scale: "Up to 2,000 bookings a day",
    stack: { frontend: "React", backend: "Node.js + Express", database: "MongoDB" },
    integrations: ["Stripe"]
  },
  requirements: [
    { id: "REQ-1", kind: "functional", title: "Find a free time", description: "Clients see open times for a service.", priority: "must" },
    { id: "REQ-2", kind: "functional", title: "Never book a time twice", description: "Two people can not hold the same time.", priority: "must" },
    { id: "REQ-3", kind: "functional", title: "Pay to confirm", description: "A card payment confirms the booking.", priority: "must" },
    { id: "REQ-4", kind: "functional", title: "Reminders", description: "A text message the day before.", priority: "should" },
    { id: "REQ-5", kind: "functional", title: "Cancel in time", description: "Clients can cancel until a day before.", priority: "should" }
  ],
  actors: [{ id: "ACT-1", name: "Client", kind: "human", description: "Books times.", permissions: ["Manage own bookings"] }],
  components: [
    { id: "CMP-web", name: "Frontend", kind: "frontend", technology: "React", description: "Search, booking and payment screens.", requirements: ["REQ-1", "REQ-3", "REQ-5"] },
    { id: "CMP-gateway", name: "API gateway", kind: "gateway", technology: "Express", description: "One address for every request. Limits how often people can ask." },
    { id: "CMP-auth", name: "Authentication", kind: "auth", technology: "JWT cookies", description: "Accounts and sessions." },
    { id: "CMP-booking", name: "Booking service", kind: "backend", technology: "Node.js + Express", description: "Free times, holds, confirmations and cancellations.", requirements: ["REQ-1", "REQ-2", "REQ-3", "REQ-5"] },
    { id: "CMP-db", name: "MongoDB", kind: "database", technology: "MongoDB", description: "Accounts, services and bookings." },
    { id: "CMP-payment", name: "Payments", kind: "external", technology: "Stripe API", description: "Card payments and refunds." },
    { id: "CMP-notify", name: "Notifications", kind: "worker", technology: "Node.js worker", description: "Sends reminders in the background.", requirements: ["REQ-4"] }
  ],
  connections: [
    { id: "CON-1", from: "CMP-web", to: "CMP-gateway", kind: "http", label: "Every request" },
    { id: "CON-2", from: "CMP-gateway", to: "CMP-auth", kind: "auth", label: "Sign-in" },
    { id: "CON-3", from: "CMP-gateway", to: "CMP-booking", kind: "http", label: "Bookings" },
    { id: "CON-4", from: "CMP-booking", to: "CMP-db", kind: "database", label: "Bookings and services" },
    { id: "CON-5", from: "CMP-booking", to: "CMP-payment", kind: "http", label: "Charge the card" },
    { id: "CON-6", from: "CMP-booking", to: "CMP-notify", kind: "event", label: "Booking confirmed" },
    { id: "CON-7", from: "CMP-auth", to: "CMP-db", kind: "database", label: "Accounts" },
    { id: "CON-8", from: "CMP-notify", to: "CMP-db", kind: "database", label: "Due reminders" }
  ],
  collections: [
    { id: "COL-users", name: "users", component: "CMP-db", description: "Accounts.", fields: [f("_id", "ObjectId", { required: true }), f("email", "String", { required: true, unique: true }), f("passwordHash", "String", { required: true }), f("phone", "String"), f("role", "client|admin", { required: true }), f("createdAt", "Date", { required: true })], indexes: [] },
    { id: "COL-services", name: "services", component: "CMP-db", description: "What can be booked.", fields: [f("_id", "ObjectId", { required: true }), f("name", "String", { required: true }), f("durationMin", "Number", { required: true }), f("priceCents", "Number", { required: true })], indexes: [] },
    { id: "COL-bookings", name: "bookings", component: "CMP-db", description: "One time, held or confirmed.", fields: [f("_id", "ObjectId", { required: true }), f("userId", "ObjectId", { required: true, ref: "COL-users", index: true }), f("serviceId", "ObjectId", { required: true, ref: "COL-services", index: true }), f("startUtc", "Date", { required: true }), f("status", "held|confirmed|cancelled|expired", { required: true }), f("holdExpiresAt", "Date"), f("paymentIntentId", "String"), f("createdAt", "Date", { required: true })], indexes: [{ fields: ["serviceId", "startUtc"], unique: true }] }
  ],
  endpoints: [
    { id: "EP-1", method: "POST", path: "/api/auth/signin", summary: "Sign in", component: "CMP-auth", auth: "public", rateLimited: true, collections: ["COL-users"], requestBody: { email: "sam@example.com", password: "correct horse battery" }, responses: [answer(200, "Signed in", { user: { id: "u_1" } }), answer(401, "Wrong email or password")] },
    { id: "EP-2", method: "GET", path: "/api/services", summary: "Services to book", component: "CMP-booking", auth: "public", collections: ["COL-services"], requirements: ["REQ-1"], responses: [answer(200, "The services", { items: [{ id: "s_1", name: "Haircut", durationMin: 45, priceCents: 3500 }] })] },
    { id: "EP-3", method: "GET", path: "/api/me/bookings", summary: "My bookings", component: "CMP-booking", auth: "user", collections: ["COL-bookings"], requirements: ["REQ-5"], responses: [answer(200, "Your bookings", { items: [{ id: "b_1", status: "confirmed", startUtc: "2026-03-02T09:00:00Z" }] })] },
    { id: "EP-4", method: "POST", path: "/api/bookings", summary: "Hold a time", component: "CMP-booking", auth: "user", idempotent: true, collections: ["COL-bookings"], requirements: ["REQ-2"], requestBody: { serviceId: "s_1", startUtc: "2026-03-02T09:00:00Z" }, responses: [answer(201, "Held for 10 minutes", { id: "b_1", status: "held", holdExpiresAt: "2026-03-01T10:10:00Z" }), answer(409, "This time was just taken")] },
    { id: "EP-5", method: "POST", path: "/api/bookings/:id/confirm", summary: "Pay and confirm", component: "CMP-booking", auth: "user", idempotent: true, collections: ["COL-bookings", "COL-services"], requirements: ["REQ-3"], requestBody: { paymentMethodId: "pm_123" }, responses: [answer(200, "Confirmed", { id: "b_1", status: "confirmed" }), answer(402, "The card was declined"), answer(410, "The hold has ended")] },
    { id: "EP-6", method: "POST", path: "/api/bookings/:id/cancel", summary: "Cancel a booking", component: "CMP-booking", auth: "user", collections: ["COL-bookings"], requirements: ["REQ-5"], responses: [answer(200, "Cancelled", { id: "b_1", status: "cancelled" }), answer(409, "Too late to cancel")] }
  ],
  workflows: [
    {
      id: "WF-1", name: "Booking", actor: "ACT-1", initial: "searching", description: "From a free time to a paid booking.",
      states: [{ id: "searching", name: "Looking for a time" }, { id: "held", name: "Time held" }, { id: "confirmed", name: "Confirmed", terminal: true }, { id: "expired", name: "Hold ended", failure: true }, { id: "cancelled", name: "Cancelled", terminal: true }],
      transitions: [
        { from: "searching", to: "held", event: "hold", endpoint: "EP-4", guard: "the time is still free" },
        { from: "held", to: "confirmed", event: "confirm", endpoint: "EP-5", guard: "the card payment succeeds" },
        { from: "held", to: "expired", event: "hold_timeout", action: "End the hold after 10 minutes" },
        { from: "confirmed", to: "cancelled", event: "cancel", endpoint: "EP-6", action: "Refund the payment" }
      ],
      scenarios: [{ name: "Book and pay", events: ["hold", "confirm"], expect: "confirmed" }], requirements: ["REQ-2", "REQ-3", "REQ-5"]
    }
  ],
  tests: [
    { id: "TST-1", name: "Two people, one free time: exactly one gets it", kind: "integration", covers: ["EP-4", "REQ-2"], steps: ["Send the same time twice at once", "Expect one 201 and one 409"] },
    { id: "TST-2", name: "A declined card leaves the time held", kind: "integration", covers: ["EP-5", "REQ-3"], steps: ["Hold a time", "Confirm with a declined card", "Expect 402"] }
  ],
  decisions: [{ id: "ADR-1", title: "The database decides who gets a time", decision: "A unique index on service and start time.", reasoning: "Two requests at the same moment can not both succeed.", alternatives: ["A lock"], tradeoffs: ["Moving a booking needs care"] }],
  assumptions: [], risks: [], roadmap: []
});

export const CHANGE_WORDS = "Add email notifications when a booking is confirmed.";
/** What that sentence means for the blueprint, prepared for this page. The effects are worked out by the engine. */
export const CHANGE = [
  { op: "add", collection: "requirements", value: { id: "REQ-6", kind: "functional", title: "Confirmation email", description: "Clients get an email as soon as their booking is confirmed.", priority: "must" } },
  { op: "add", collection: "components", value: { id: "CMP-email", name: "Email service", kind: "external", technology: "Resend API", description: "Delivers emails.", requirements: ["REQ-6"] } },
  { op: "add", collection: "connections", value: { id: "CON-9", from: "CMP-notify", to: "CMP-email", kind: "http", label: "Confirmation email" } },
  { op: "update", collection: "endpoints", id: "EP-5", changes: { summary: "Pay, confirm and send the email", collections: ["COL-bookings", "COL-services", "COL-users"], requirements: ["REQ-3", "REQ-6"] } },
  { op: "update", collection: "workflows", id: "WF-1", changes: { transitions: BOOKING.workflows[0].transitions.map(t => (t.event === "confirm" ? { ...t, action: "Email the confirmation" } : t)), requirements: ["REQ-2", "REQ-3", "REQ-5", "REQ-6"] } }
];
export const changedBooking = () => applyPatch(BOOKING, CHANGE);
