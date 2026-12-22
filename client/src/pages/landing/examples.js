import { DEMOS } from "@inframind/engine/demos";

const pick = slug => DEMOS.find(d => d.slug === slug).blueprint;
export const shop = pick("commerceflow");
export const booking = pick("slotwise");
export const courses = pick("learnsphere");
