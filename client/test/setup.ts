import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// jsdom lacks these browser APIs used by layout code.
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as any).ResizeObserver ||= RO;
if (!window.matchMedia) {
  (window as any).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
