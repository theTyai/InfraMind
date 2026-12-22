export function timeAgo(iso) {
  if (!iso) return "never";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric"
  });
}

export function dateTime(iso) {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

export function prettyJson(v) {
  if (v == null) return "";
  if (typeof v === "string") {
    try {
      return JSON.stringify(JSON.parse(v), null, 2);
    } catch {
      return v;
    }
  }
  return JSON.stringify(v, null, 2);
}

/** "This adds 2 and removes 1 item." from a blueprint diff summary. */
export function summariseDiff({ added, modified, removed, total }) {
  if (!total) return "Nothing is different.";
  const bits = [added && `adds ${added}`, modified && `edits ${modified}`, removed && `removes ${removed}`].filter(Boolean);
  if (!bits.length) return "Only the project summary is different.";
  const list = bits.length > 1 ? `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}` : bits[0];
  return `This ${list} ${total === 1 ? "item" : "items"}.`;
}

/** A small amount of money: "$0.02", "under $0.01". */
export const money = usd => (usd <= 0 ? "free" : usd < 0.01 ? "under $0.01" : `$${usd.toFixed(2)}`);

/** Checker messages quote an item's name after its ID. People only need the name. */
export const plainMessage = message => message.replace(/\b[A-Z]{2,4}-[\w-]+ (?=")/g, "");

/** Where the needle of a health dial points. One problem counts for more than any amount of advice. */
export function healthReading({ errors, passed, evaluated }) {
  if (errors) return Math.max(6, 62 - errors * 14);
  return Math.round((passed / Math.max(1, evaluated)) * 100);
}
