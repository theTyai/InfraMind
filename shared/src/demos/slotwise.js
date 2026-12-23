import { field, id, ts, ep, q, res, st, tr } from "./helpers.js";

/** SlotWise — appointment booking for clinics, salons and studios. */
export default {
  schemaVersion: "3.0",
  project: {
    name: "SlotWise",
    summary: "Online booking for service businesses: clients pick a service, staff member and time slot; businesses manage availability, deposits, reminders and no-shows.",
    problem: "Small service businesses lose revenue to phone tag, double bookings and no-shows.",
    audience: ["Clients booking appointments", "Business owners and staff managing calendars"],
    valueProposition: "Conflict-free scheduling with deposits and reminders that cut no-shows.",
    scale: "5k businesses, 200k bookings/month, booking bursts at 9am local time",
    stack: { frontend: "React", backend: "Node.js + Express", database: "MongoDB", queue: "Agenda (MongoDB-backed)", payments: "Stripe" },
    integrations: ["Stripe", "Twilio SMS", "Google Calendar"]
  },
  requirements: [
    { id: "REQ-1", kind: "functional", title: "Find available slots", description: "Clients see real-time availability per service and staff member.", priority: "must" },
    { id: "REQ-2", kind: "functional", title: "Book without double booking", description: "Two clients can never hold the same staff slot.", priority: "must" },
    { id: "REQ-3", kind: "functional", title: "Deposits for bookings", description: "Businesses can require a card deposit to confirm.", priority: "should" },
    { id: "REQ-4", kind: "functional", title: "Reminders", description: "SMS reminder 24 hours before the appointment.", priority: "should" },
    { id: "REQ-5", kind: "functional", title: "Staff availability management", description: "Owners define working hours, breaks and time off.", priority: "must" },
    { id: "REQ-6", kind: "functional", title: "Cancel and reschedule", description: "Clients cancel or reschedule within the business policy window.", priority: "must" },
    { id: "REQ-7", kind: "non_functional", title: "Timezone correctness", description: "All slots are stored in UTC and rendered in the business timezone.", priority: "must" }
  ],
  actors: [
    { id: "ACT-1", name: "Client", kind: "human", description: "Books and manages appointments.", permissions: ["Read public availability", "Manage own bookings"] },
    { id: "ACT-2", name: "Business owner", kind: "human", description: "Configures services, staff and policies.", permissions: ["Manage own business", "Read all business bookings"] },
    { id: "ACT-3", name: "Scheduler", kind: "system", description: "Background jobs for reminders and expiries.", permissions: ["Send reminders"] }
  ],
  components: [
    { id: "CMP-web", name: "Booking Widget", kind: "frontend", technology: "React (embeddable)", description: "Public booking flow embeddable on business websites.", requirements: ["REQ-1", "REQ-6"] },
    { id: "CMP-admin", name: "Business Dashboard", kind: "frontend", technology: "React", description: "Calendar, staff, services and policy settings.", requirements: ["REQ-5"] },
    { id: "CMP-api", name: "Booking API", kind: "backend", technology: "Node.js + Express", description: "Availability calculation, bookings, policies and payments orchestration.", requirements: ["REQ-1", "REQ-2", "REQ-3", "REQ-5", "REQ-6", "REQ-7"] },
    { id: "CMP-auth", name: "Auth", kind: "auth", technology: "Passwordless magic links + JWT cookies", description: "Client magic-link sign-in and staff password sign-in." },
    { id: "CMP-jobs", name: "Scheduler Worker", kind: "worker", technology: "Agenda", description: "Reminder sends, hold expiry and calendar sync.", requirements: ["REQ-4"] },
    { id: "CMP-db", name: "MongoDB", kind: "database", technology: "MongoDB Atlas", description: "Businesses, staff, services, bookings and jobs." },
    { id: "CMP-stripe", name: "Stripe", kind: "external", technology: "Stripe API", description: "Deposits and refunds." },
    { id: "CMP-twilio", name: "Twilio", kind: "external", technology: "Twilio SMS", description: "SMS reminders." },
    { id: "CMP-gcal", name: "Google Calendar", kind: "external", technology: "Calendar API", description: "Two-way sync of staff calendars." }
  ],
  connections: [
    { id: "CON-1", from: "CMP-web", to: "CMP-api", kind: "http", label: "Availability & booking" },
    { id: "CON-2", from: "CMP-admin", to: "CMP-api", kind: "http", label: "Management API" },
    { id: "CON-3", from: "CMP-api", to: "CMP-auth", kind: "auth", label: "Verify session" },
    { id: "CON-4", from: "CMP-api", to: "CMP-db", kind: "database", label: "bookings, availability" },
    { id: "CON-5", from: "CMP-auth", to: "CMP-db", kind: "database", label: "users" },
    { id: "CON-6", from: "CMP-api", to: "CMP-stripe", kind: "http", label: "Deposit intents" },
    { id: "CON-7", from: "CMP-jobs", to: "CMP-db", kind: "database", label: "Agenda jobs" },
    { id: "CON-8", from: "CMP-jobs", to: "CMP-twilio", kind: "http", label: "Send SMS" },
    { id: "CON-9", from: "CMP-jobs", to: "CMP-gcal", kind: "http", label: "Sync events" },
    { id: "CON-10", from: "CMP-api", to: "CMP-jobs", kind: "event", label: "Schedule reminder" }
  ],
  collections: [
    { id: "COL-users", name: "users", component: "CMP-db", description: "Clients and staff accounts.", fields: [id(), field("email", "String", { required: true, unique: true }), field("phone", "String"), field("role", "client|staff|owner", { required: true }), ...ts()] },
    { id: "COL-businesses", name: "businesses", component: "CMP-db", description: "Tenant: a business with timezone and policies.", fields: [id(), field("ownerId", "ObjectId", { required: true, index: true, ref: "COL-users" }), field("name", "String", { required: true }), field("slug", "String", { required: true, unique: true }), field("timezone", "String", { required: true, description: "IANA zone, e.g. Europe/London" }), field("cancellationWindowHours", "Number", { required: true }), field("depositCents", "Number"), ...ts()] },
    { id: "COL-staff", name: "staff", component: "CMP-db", description: "Staff members with weekly hours and time off.", fields: [id(), field("businessId", "ObjectId", { required: true, index: true, ref: "COL-businesses" }), field("userId", "ObjectId", { ref: "COL-users", index: true }), field("weeklyHours", "Array<{day, start, end}>", { required: true }), field("timeOff", "Array<{from, to}>"), ...ts()] },
    { id: "COL-services", name: "services", component: "CMP-db", description: "Bookable services with duration and price.", fields: [id(), field("businessId", "ObjectId", { required: true, index: true, ref: "COL-businesses" }), field("name", "String", { required: true }), field("durationMin", "Number", { required: true }), field("priceCents", "Number", { required: true }), ...ts()] },
    { id: "COL-bookings", name: "bookings", component: "CMP-db", description: "Appointments. A unique index on staff + start prevents double booking.", fields: [id(), field("businessId", "ObjectId", { required: true, index: true, ref: "COL-businesses" }), field("staffId", "ObjectId", { required: true, ref: "COL-staff" }), field("serviceId", "ObjectId", { required: true, ref: "COL-services", index: true }), field("clientId", "ObjectId", { required: true, ref: "COL-users", index: true }), field("startUtc", "Date", { required: true }), field("endUtc", "Date", { required: true }), field("status", "held|confirmed|cancelled|completed|no_show", { required: true }), field("holdExpiresAt", "Date"), ...ts()], indexes: [{ fields: ["staffId", "startUtc"], unique: true }] }
  ],
  endpoints: [
    ep("EP-1", "POST", "/api/auth/magic-link", { summary: "Email a sign-in link", component: "CMP-auth", auth: "public", rateLimited: true, collections: ["COL-users"], body: { email: "sam@example.com" }, responses: [res(202, "Link sent if the address exists", { ok: true })] }),
    ep("EP-2", "GET", "/api/businesses/:slug", { summary: "Public business profile and services", component: "CMP-api", auth: "public", collections: ["COL-businesses", "COL-services"], requirements: ["REQ-1"], response: { name: "Glow Studio", timezone: "Europe/London", services: [{ id: "svc_1", name: "Haircut", durationMin: 45 }] } }),
    ep("EP-3", "GET", "/api/businesses/:slug/availability", { summary: "Open slots for a service", component: "CMP-api", auth: "public", collections: ["COL-staff", "COL-bookings", "COL-services"], requirements: ["REQ-1", "REQ-7"], query: [q("serviceId", "string", "", true), q("date", "string", "YYYY-MM-DD in business timezone", true), q("staffId")], response: { slots: [{ startUtc: "2026-03-02T09:00:00Z", staffId: "st_1" }] } }),
    ep("EP-4", "POST", "/api/bookings", { summary: "Hold a slot (10-minute hold)", component: "CMP-api", idempotent: true, collections: ["COL-bookings"], requirements: ["REQ-2"], body: { businessId: "b_1", serviceId: "svc_1", staffId: "st_1", startUtc: "2026-03-02T09:00:00Z" }, responses: [res(201, "Held", { id: "bk_1", status: "held", holdExpiresAt: "2026-03-01T10:10:00Z" }), res(409, "Slot taken", { error: "Slot no longer available" })] }),
    ep("EP-5", "POST", "/api/bookings/:id/confirm", { summary: "Confirm hold, charging deposit if required", component: "CMP-api", idempotent: true, collections: ["COL-bookings", "COL-businesses"], requirements: ["REQ-3"], body: { paymentMethodId: "pm_123" }, responses: [res(200, "Confirmed", { id: ":id", status: "confirmed" }), res(402, "Deposit failed"), res(410, "Hold expired")] }),
    ep("EP-6", "POST", "/api/bookings/:id/cancel", { summary: "Cancel within policy", component: "CMP-api", collections: ["COL-bookings", "COL-businesses"], requirements: ["REQ-6"], body: { reason: "Can't make it" }, responses: [res(200, "Cancelled", { id: ":id", status: "cancelled", depositRefunded: true }), res(422, "Outside cancellation window")] }),
    ep("EP-7", "PATCH", "/api/bookings/:id", { summary: "Reschedule", component: "CMP-api", collections: ["COL-bookings"], requirements: ["REQ-6", "REQ-2"], body: { startUtc: "2026-03-03T11:00:00Z" }, responses: [res(200, "Rescheduled", { id: ":id", startUtc: "2026-03-03T11:00:00Z" }), res(409, "Slot taken")] }),
    ep("EP-8", "GET", "/api/me/bookings", { summary: "My upcoming bookings", component: "CMP-api", collections: ["COL-bookings"], requirements: ["REQ-6"], response: { items: [{ id: "bk_1", status: "confirmed", startUtc: "2026-03-02T09:00:00Z" }] } }),
    ep("EP-9", "PUT", "/api/business/staff/:id/hours", { summary: "Set weekly hours", component: "CMP-api", collections: ["COL-staff"], requirements: ["REQ-5"], body: { weeklyHours: [{ day: 1, start: "09:00", end: "17:00" }] }, response: { id: ":id", weeklyHours: [{ day: 1, start: "09:00", end: "17:00" }] } }),
    ep("EP-10", "POST", "/api/business/staff/:id/time-off", { summary: "Add time off", component: "CMP-api", collections: ["COL-staff"], requirements: ["REQ-5"], body: { from: "2026-04-01", to: "2026-04-05" }, response: { id: ":id", timeOff: [{ from: "2026-04-01", to: "2026-04-05" }] } }),
    ep("EP-11", "GET", "/api/business/calendar", { summary: "Bookings calendar for a date range", component: "CMP-api", collections: ["COL-bookings"], requirements: ["REQ-5"], query: [q("from", "string", "", true), q("to", "string", "", true)], response: { bookings: [{ id: "bk_1", staffId: "st_1", startUtc: "2026-03-02T09:00:00Z" }] } })
  ],
  workflows: [
    {
      id: "WF-1", name: "Booking lifecycle", actor: "ACT-1", initial: "browsing",
      description: "A client holds a slot, confirms with an optional deposit, and attends, cancels or no-shows.",
      states: [st("browsing", "Browsing availability"), st("held", "Slot held"), st("confirmed", "Confirmed"), st("expired", "Hold expired", { failure: true }), st("cancelled", "Cancelled", { terminal: true }), st("completed", "Completed", { terminal: true }), st("no_show", "No-show", { terminal: true })],
      transitions: [
        tr("browsing", "held", "hold_slot", { guard: "slot still free", endpoint: "EP-4", action: "Insert booking with unique staff+start" }),
        tr("held", "confirmed", "confirm", { guard: "deposit captured or not required", endpoint: "EP-5" }),
        tr("held", "expired", "hold_timeout", { action: "Worker deletes hold after 10 min" }),
        tr("confirmed", "cancelled", "cancel", { guard: "inside cancellation window", endpoint: "EP-6", action: "Refund deposit" }),
        tr("confirmed", "confirmed", "reschedule", { guard: "new slot free", endpoint: "EP-7" }),
        tr("confirmed", "completed", "check_in"),
        tr("confirmed", "no_show", "mark_no_show", { action: "Keep deposit" })
      ],
      scenarios: [
        { name: "Book and attend", events: ["hold_slot", "confirm", "check_in"], expect: "completed" },
        { name: "Hold expires", events: ["hold_slot", "hold_timeout"], expect: "expired" }
      ],
      requirements: ["REQ-2", "REQ-3", "REQ-6"]
    },
    {
      id: "WF-2", name: "Reminder delivery", actor: "ACT-3", initial: "scheduled",
      description: "SMS reminder 24h before; retried on provider failure.",
      states: [st("scheduled", "Scheduled"), st("sending", "Sending"), st("sent", "Sent", { terminal: true }), st("failed", "Failed", { failure: true }), st("skipped", "Skipped", { terminal: true })],
      transitions: [
        tr("scheduled", "sending", "due"),
        tr("scheduled", "skipped", "booking_cancelled"),
        tr("sending", "sent", "provider_ok"),
        tr("sending", "scheduled", "provider_error", { guard: "attempts < 3", action: "Back off 5 minutes" }),
        tr("sending", "failed", "provider_error_final", { guard: "attempts >= 3" })
      ],
      scenarios: [{ name: "Delivered", events: ["due", "provider_ok"], expect: "sent" }],
      requirements: ["REQ-4"]
    }
  ],
  modules: [
    {
      id: "MOD-api-booking-service", name: "BookingService", layer: "service", component: "CMP-api", source: "specified",
      responsibility: "Holds, confirms, moves and cancels appointments. It is the only code that changes a booking's status.",
      rules: [
        "A slot belongs to one booking at a time, and a hold counts as a booking.",
        "A hold ends after 10 minutes unless it is confirmed.",
        "All times are stored in UTC and shown in the time zone of the business."
      ],
      patterns: [{ name: "Reserve, then confirm", why: "The slot is taken before the client pays, so nobody pays for a slot that is already gone." }],
      methods: [
        {
          name: "createBooking", endpoint: "EP-4",
          steps: ["Work out endUtc from the length of the service", "Set holdExpiresAt to 10 minutes from now", "Insert the booking with status held", "Turn a duplicate key error into a 409", "Schedule the job that ends the hold"],
          concurrency: "The unique index on staffId and startUtc decides. Both requests may insert, one succeeds, and the other gets a duplicate key error. There is no lock to release.",
          transaction: "None. The hold is one document, so MongoDB saves it completely or not at all.",
          rollback: "If the job cannot be scheduled, the hold still ends: confirming checks holdExpiresAt itself."
        },
        {
          name: "confirmBooking", endpoint: "EP-5",
          steps: ["Load the booking and check that the hold has not ended", "Create the deposit intent if the business asks for one", "Set the status to confirmed, but only where it is still held", "Schedule the reminder for 24 hours before the start"],
          edgeCases: ["The hold ends while the payment is running. The update finds no held booking, so the deposit is refunded."],
          concurrency: "The update asks for status held, so confirming twice changes the booking once.",
          rollback: "Refund the deposit if the booking could not be confirmed."
        }
      ]
    }
  ],
  tests: [
    { id: "TST-1", name: "Concurrent holds on one slot: exactly one wins", kind: "integration", covers: ["EP-4", "REQ-2"], steps: ["Fire 20 parallel POST /api/bookings for the same slot", "Expect 1×201 and 19×409"] },
    { id: "TST-2", name: "Availability respects DST change", kind: "unit", covers: ["EP-3", "REQ-7", "REQ-1"], steps: ["Business in Europe/London", "Query the Sunday DST switches", "Expect no missing or duplicate 09:00 slot"] },
    { id: "TST-3", name: "Cancellation outside window is refused", kind: "integration", covers: ["EP-6", "REQ-6"], steps: ["Booking in 2h with 24h window", "POST cancel", "Expect 422"] },
    { id: "TST-4", name: "Deposit captured on confirm", kind: "integration", covers: ["EP-5", "REQ-3"], steps: ["Hold", "Confirm with test card", "Expect status confirmed and Stripe charge"] },
    { id: "TST-5", name: "Reminder retries then fails", kind: "unit", covers: ["WF-2", "REQ-4"], steps: ["Mock Twilio 500 x3", "Expect failed state"] }
  ],
  decisions: [
    { id: "ADR-1", title: "Unique index for double-booking protection", decision: "Enforce a unique index on { staffId, startUtc } and treat duplicate-key errors as 409.", reasoning: "The database guarantees exclusivity even under concurrent requests without distributed locks.", alternatives: ["Redis locks", "Optimistic version checks on a staff calendar document"], tradeoffs: ["Slots must align to a fixed grid", "Variable-length overlaps need an extra overlap check"] },
    { id: "ADR-2", title: "Agenda on MongoDB for jobs", decision: "Use Agenda, which stores jobs in MongoDB.", reasoning: "Avoids running Redis just for a few thousand jobs per hour.", alternatives: ["BullMQ + Redis", "Cloud scheduler"], tradeoffs: ["Lower throughput than Redis queues"] }
  ],
  assumptions: [
    { id: "ASM-1", text: "Slots align to 15-minute boundaries." },
    { id: "ASM-2", text: "One business per owner account at launch." }
  ],
  risks: [
    { id: "RSK-1", title: "Timezone bugs around DST", impact: "Clients arrive at the wrong time.", mitigation: "Store UTC, compute in business zone with a tz library, test DST boundaries." }
  ],
  roadmap: [
    { id: "MS-1", name: "Core booking", goals: ["Availability, holds and confirmation"], deliverables: ["Booking widget", "Availability engine"] },
    { id: "MS-2", name: "Business tools", goals: ["Staff hours, calendar, policies"], deliverables: ["Dashboard calendar", "Policy settings"] },
    { id: "MS-3", name: "Revenue protection", goals: ["Deposits and reminders"], deliverables: ["Stripe deposits", "SMS reminders"] }
  ]
};
