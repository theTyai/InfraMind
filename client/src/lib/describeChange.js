const nameOf = x => (x && typeof x === "object" ? x.name ?? x.id ?? x.status ?? x.event ?? JSON.stringify(x) : String(x));
const show = v => (v === undefined || v === null || v === "" ? "nothing" : v === true ? "yes" : v === false ? "no" : typeof v === "object" ? JSON.stringify(v) : String(v));

/**
 * What really differs between two values. Lists are compared item by item, so a
 * removed field reads as one line and not as two long blocks of JSON.
 */
export function describeChange(before, after) {
  if (!Array.isArray(before) || !Array.isArray(after))
    return [
      { kind: "removed", text: show(before) },
      { kind: "added", text: show(after) }
    ];
  const old = new Map(before.map(x => [nameOf(x), x]));
  const now = new Map(after.map(x => [nameOf(x), x]));
  const lines = [];
  for (const k of old.keys()) if (!now.has(k)) lines.push({ kind: "removed", text: k });
  for (const [k, x] of now) {
    const was = old.get(k);
    if (was === undefined) lines.push({ kind: "added", text: k });
    else if (JSON.stringify(was) !== JSON.stringify(x))
      for (const key of new Set([...Object.keys(was), ...Object.keys(x)]))
        if (JSON.stringify(was[key]) !== JSON.stringify(x[key])) lines.push({ kind: "edited", text: `${k}: ${key} was ${show(was[key])}, now ${show(x[key])}` });
  }
  return lines.length ? lines : [{ kind: "edited", text: "The order changed" }];
}
