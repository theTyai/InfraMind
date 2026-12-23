/**
 * Prebuilt demo blueprints. Exploring a demo never calls the AI: everything
 * (compiler, impact analysis, mock API, exports) runs on this static data.
 */
import { parseBlueprint } from "../schema.js";
import { stampModules } from "../design/modules.js";
import commerceflow from "./commerceflow.js";
import slotwise from "./slotwise.js";
import learnsphere from "./learnsphere.js";
import pulseboard from "./pulseboard.js";

/** The demos ship with some written module detail, reviewed against the design as it is here. */
const ready = (raw) => stampModules(parseBlueprint(raw));

export const DEMOS = [
  { slug: "commerceflow", tagline: "Multi-vendor e-commerce", accent: "#6C8CFF", blueprint: ready(commerceflow) },
  { slug: "slotwise", tagline: "Appointment booking SaaS", accent: "#35C98A", blueprint: ready(slotwise) },
  { slug: "learnsphere", tagline: "Online course platform", accent: "#9B82F6", blueprint: ready(learnsphere) },
  { slug: "pulseboard", tagline: "Product analytics & alerting", accent: "#F0B65C", blueprint: ready(pulseboard) }
];

export function getDemo(slug) {
  return DEMOS.find(d => d.slug === slug) || null;
}
export { RECORDED } from "./verification.js";
