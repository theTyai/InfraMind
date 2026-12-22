/**
 * Finds and masks credentials that people paste by accident. Used before text
 * goes to an AI provider, into logs or into generated files.
 */
const MASK = "[removed secret]";

const PATTERNS = [
  { name: "private key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { name: "database password", re: /\b([a-z][a-z0-9+]*:\/\/[^\s:@/"'<>]+):(?!<)([^\s@/"'<>]{3,})@/gi, keep: (_, before) => `${before}:${MASK}@` },
  { name: "API key", re: /\b(?:sk|pk|rk)[-_](?:live|test|or|ant|proj)[-_][A-Za-z0-9_-]{12,}/g },
  { name: "API key", re: /\bsk-[A-Za-z0-9]{20,}/g },
  { name: "AWS key", re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { name: "GitHub token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g },
  { name: "Google key", re: /\bAIza[A-Za-z0-9_-]{30,}/g },
  { name: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { name: "signed token", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g }
];

function scan(text, onHit) {
  let out = text;
  for (const p of PATTERNS) out = out.replace(p.re, (...m) => { onHit?.(p.name); return p.keep ? p.keep(...m) : MASK; });
  return out;
}

/** Names of the kinds of secret found anywhere inside a value. */
export function findSecrets(value) {
  const found = new Set();
  const visit = (v, depth) => {
    if (typeof v === "string") scan(v, name => found.add(name));
    else if (v && typeof v === "object" && depth < 40) for (const x of Object.values(v)) visit(x, depth + 1);
  };
  visit(value, 0);
  return [...found];
}

/** The same value with every secret masked. Objects are copied, never changed. */
export function redactSecrets(value) {
  if (typeof value === "string") return scan(value);
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactSecrets(v)]));
  return value;
}
