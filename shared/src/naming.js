/** Turning names people write into names code can use. */
export const pascal = (s) => String(s || "").replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : "")).replace(/^./, c => c.toUpperCase()) || "Model";
export const camel = (s) => pascal(s).replace(/^./, c => c.toLowerCase());
export const kebab = (s) => String(s || "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "item";

/** "categories" → "category", "addresses" → "address", "bookings" → "booking", "status" stays. */
export function singularOf(s) {
  const w = String(s || "");
  if (/ies$/i.test(w) && w.length > 4) return w.replace(/ies$/i, "y");
  if (/zzes$/i.test(w)) return w.replace(/zes$/i, "");
  if (/(ss|sh|ch|x|z)es$/i.test(w)) return w.replace(/es$/i, "");
  if (/(ss|us|is|news)$/i.test(w)) return w;
  return w.replace(/s$/i, "");
}
export const pluralOf = (s) => (/[^aeiou]y$/i.test(s) ? s.replace(/y$/i, "ies") : /(s|sh|ch|x|z)$/i.test(s) ? `${s}es` : `${s}s`);

export const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

const COMMON = new Set("this that with from into when each then than them they their have only also over after before within without already every about must will been where which while request requests response service services server system user users data call calls send sends create creates created update updates updated list lists read reads write writes store stores stored return returns used uses based using api http https json".split(" "));
const stem = (w) => w.replace(/(ations?|ings?|ed|es|s)$/, "").replace(/(.)\1$/, "$1");
/** The words of a text that say something about its subject, cut to their stems. */
export function subjectWords(text) {
  return new Set(String(text || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3 && !COMMON.has(w)).map(stem).filter(w => w.length > 2));
}
/** The subject words two texts share. */
export function sharedWords(a, b) {
  const other = subjectWords(b);
  return [...subjectWords(a)].filter(w => other.has(w));
}

/** "a", "a and b", "a, b and c" */
export const sentenceList = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0] || "");
