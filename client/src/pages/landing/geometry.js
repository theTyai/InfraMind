/**
 * Geometry of the opening drawing: one system on three sheets. The system lies
 * on top, its modules under it and its files at the bottom, each straight below
 * the part it belongs to. The view is a real orthographic projection, so it can
 * be turned without anything being redrawn.
 */
import { buildImplementation, designModules } from "@systemwright/engine";
import { BOOKING } from "./booking";

export const PART = { w: 176, h: 62 };

/** Where the parts stand, for wide and for narrow screens. Each line leaves and enters on a chosen side. */
const WIDE = {
  size: [868, 372],
  at: { web: [0, 142], gateway: [230, 142], auth: [230, 310], booking: [460, 142], payment: [692, 16], db: [692, 226], notify: [460, 310] },
  lines: { "CON-1": "rl", "CON-2": "bt", "CON-3": "rl", "CON-4": "rl", "CON-5": "rl", "CON-6": "bt", "CON-7": "rl", "CON-8": "rl" }
};
const NARROW = {
  size: [420, 560],
  at: { web: [122, 0], gateway: [122, 120], auth: [0, 250], booking: [244, 250], payment: [244, 370], db: [0, 400], notify: [122, 498] },
  lines: { "CON-1": "bt", "CON-2": "bt", "CON-3": "bt", "CON-4": "lr", "CON-5": "bt", "CON-6": "bt", "CON-7": "bt", "CON-8": "tb" }
};

const middle = ([x, y], side) => ({
  x: x + (side === "l" ? 0 : side === "r" ? PART.w : PART.w / 2),
  y: y + (side === "t" ? 0 : side === "b" ? PART.h : PART.h / 2)
});
const AWAY = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] };

export function between(a, b, [from, to] = "rl", bend = 0.5) {
  const p = middle(a, from), q = middle(b, to);
  const reach = Math.max(22, Math.hypot(q.x - p.x, q.y - p.y) * bend);
  const [ax, ay] = AWAY[from], [bx, by] = AWAY[to];
  return `M${p.x} ${p.y}C${p.x + ax * reach} ${p.y + ay * reach} ${q.x + bx * reach} ${q.y + by * reach} ${q.x} ${q.y}`;
}

const key = (id) => id.replace("CMP-", "");
/** Which modules and which file stand under a part. */
const UNDER = {
  web: [["BookingApi", "ServiceApi"], "client/src/pages/BookingsPage.jsx"],
  gateway: [["RateLimit"], "server/src/app.js"],
  auth: [["AuthController", "AuthService"], "server/src/authentication/services/auth.service.js"],
  booking: [["BookingController", "BookingService", "BookingRepository"], "server/src/booking-service/services/booking.service.js"],
  payment: [["PaymentsClient"], "server/src/booking-service/integrations/payments.client.js"],
  db: [["BookingModel", "UserModel"], "server/src/models/Bookings.js"],
  notify: [["NotificationsJobs"], "server/src/notifications/jobs/notifications.job.js"]
};

const drawn = new Map();
export function tower(narrow) {
  if (!drawn.has(narrow)) drawn.set(narrow, draw(narrow));
  return drawn.get(narrow);
}

function draw(narrow) {
  const plan = narrow ? NARROW : WIDE;
  const began = performance.now();
  const modules = designModules(BOOKING);
  const impl = buildImplementation(BOOKING);
  const took = performance.now() - began;
  const parts = BOOKING.components.map((c) => {
    const [names, path] = UNDER[key(c.id)];
    const file = impl.files.find((f) => f.path === path);
    const own = modules.filter((m) => m.component === c.id);
    const needs = BOOKING.connections.filter((l) => l.from === c.id).map((l) => l.to);
    const usedBy = BOOKING.connections.filter((l) => l.to === c.id).map((l) => l.from);
    return {
      ...c, at: plan.at[key(c.id)], needs, usedBy, own,
      modules: names.map((n) => modules.find((m) => m.name === n)).filter(Boolean),
      file: { path, name: path.split("/").at(-1), lines: file.lines, bars: bars(file.content) },
      files: impl.files.filter((f) => f.kind !== "doc" && (f.refs.includes(c.id) || own.some((m) => m.id === f.module))).length
    };
  });
  const lines = BOOKING.connections.map((c) => ({ ...c, d: between(plan.at[key(c.from)], plan.at[key(c.to)], plan.lines[c.id]) }));
  return { size: plan.size, parts, lines, facts: { parts: parts.length, modules: modules.length, files: impl.files.length, tests: impl.tests.filter((t) => !t.planned).length, took } };
}

/** The shape of real code: how far each line is indented and how long it is. */
const bars = (text) => text.split("\n").filter((l) => l.trim() && !/^import /.test(l)).slice(0, 7).map((l) => {
  const indent = /^ */.exec(l)[0].length;
  return { x: Math.min(indent, 8) * 4, w: Math.min(118 - Math.min(indent, 8) * 4, l.trim().length * 2.1), comment: /^\s*(\/\/|\/\*|\*)/.test(l) };
});

/** The projection for one camera. `turn` and `tilt` are in degrees; a tilt of 90 looks straight down. */
export function project({ turn, tilt }) {
  const a = (turn * Math.PI) / 180, b = (tilt * Math.PI) / 180;
  return { a: Math.cos(a), b: Math.sin(a) * Math.sin(b), c: -Math.sin(a), d: Math.cos(a) * Math.sin(b), z: Math.cos(b) };
}
export const spot = (m, x, y, z) => ({ x: m.a * x + m.c * y, y: m.b * x + m.d * y + m.z * z });

const EDGE = 26;
/** The part of the drawing that has to be in view, for a camera and the number of open sheets. */
export function frame(m, [w, h], depth) {
  const xs = [], ys = [];
  for (const x of [-EDGE, w + EDGE]) for (const y of [-EDGE, h + EDGE]) for (const z of [0, depth]) {
    const p = spot(m, x, y, z);
    xs.push(p.x);
    ys.push(p.y);
  }
  const box = { x: Math.min(...xs), y: Math.min(...ys) };
  return { ...box, w: Math.max(...xs) - box.x, h: Math.max(...ys) - box.y };
}
