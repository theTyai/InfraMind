import type { Blueprint } from "../index";
export interface Demo { slug: string; tagline: string; accent: string; blueprint: Blueprint; }
export const DEMOS: Demo[];
export function getDemo(slug: string): Demo | null;
