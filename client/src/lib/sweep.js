const STEP = 0.62; // seconds from one part to the next
const REST = 2.4;

/**
 * When one signal, sent from every entry point at once, passes each part and
 * connection. Returns seconds from the start, and how long one round lasts.
 */
export function sweep(bp) {
  const reached = new Set(bp.connections.map(c => c.to));
  const starts = bp.components.filter(c => !reached.has(c.id));
  const parts = new Map((starts.length ? starts : bp.components.slice(0, 1)).map(c => [c.id, 0]));
  const queue = [...parts.keys()];
  while (queue.length) {
    const at = queue.shift();
    for (const c of bp.connections)
      if (c.from === at && !parts.has(c.to)) {
        parts.set(c.to, parts.get(at) + STEP);
        queue.push(c.to);
      }
  }
  const links = new Map(bp.connections.map(c => [c.id, parts.get(c.from) || 0]));
  return { parts, links, seconds: Math.max(4.6, Math.max(0, ...parts.values()) + STEP + REST) };
}
