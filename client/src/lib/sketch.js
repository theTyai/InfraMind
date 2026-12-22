/**
 * A first sketch of a system from one sentence, for the landing page. It only
 * matches words, so it is instant and always gives the same answer. Real
 * blueprints are written by the AI pipeline and checked by the engine.
 */
const TOPICS = [
  { name: "Booking service", words: /\b(book\w*|appoint\w*|reserv\w*|schedul\w*|clinic\w*|barber\w*|salon\w*|hotel\w*)/i, needs: ["pay", "notify"] },
  { name: "Course service", words: /\b(course\w*|learn\w*|lesson\w*|quiz\w*|school\w*|student\w*|teach\w*)/i, needs: ["files", "notify"] },
  { name: "Delivery service", words: /\b(deliver\w*|courier\w*|food|rides?|taxi|parcel\w*)/i, needs: ["pay", "notify"] },
  { name: "Order service", words: /\b(shop\w*|store|sell\w*|market\w*|orders?|cart|product\w*|commerce|e-commerce)/i, needs: ["pay", "notify"] },
  { name: "Message service", words: /\b(chat\w*|messag\w*|social|communit\w*|forum\w*|friend\w*)/i, needs: ["notify", "files"] },
  { name: "Content service", words: /\b(blog\w*|news\w*|article\w*|portfolio\w*|music|recipe\w*|magazine\w*)/i, needs: ["files"] },
  { name: "Report service", words: /\b(dashboard\w*|analytic\w*|report\w*|metric\w*|monitor\w*|sensor\w*)/i, needs: ["notify"] },
  { name: "Billing service", words: /\b(bank\w*|budget\w*|expense\w*|payroll|invoic\w*|donat\w*)/i, needs: ["pay"] },
  { name: "Task service", words: /\b(tasks?|project\w*|ticket\w*|todo\w*|helpdesk|support)/i, needs: ["notify"] }
];
const EXTRAS = {
  pay: { name: "Card payments", kind: "external", link: "http", words: /\b(pay\w*|paid|card\w*|checkout|price\w*|subscri\w*|deposit\w*)/i },
  notify: { name: "Notifications", kind: "worker", link: "event", words: /\b(remind\w*|notif\w*|e?-?mail\w*|sms|alert\w*)/i },
  files: { name: "File storage", kind: "storage", link: "dataflow", words: /\b(photo\w*|video\w*|upload\w*|file\w*|image\w*|document\w*)/i }
};
const MAX_SERVICES = 2;

const found = (words, text) => text.match(words)?.[0];

export function sketchSystem(text) {
  const said = [];
  const services = TOPICS.map(t => ({ ...t, word: found(t.words, text) }))
    .filter(t => t.word)
    .sort((a, b) => text.indexOf(a.word) - text.indexOf(b.word))
    .slice(0, MAX_SERVICES);
  if (!services.length) services.push({ name: "Main service", needs: [], word: null });

  const always = "every app needs one";
  const parts = [
    { id: "web", kind: "frontend", name: "Frontend", why: always },
    { id: "gateway", kind: "gateway", name: "API gateway", why: always },
    { id: "auth", kind: "auth", name: "Authentication", why: always }
  ];
  const links = [
    ["web", "gateway", "http"],
    ["gateway", "auth", "auth"]
  ];
  services.forEach((s, i) => {
    parts.push({ id: `service-${s.name}`, kind: "backend", name: s.name, why: s.word ? `you said “${s.word}”` : "the core of your app" });
    links.push(["gateway", `service-${s.name}`, "http"], [`service-${s.name}`, "data", "database"]);
    if (s.word) said.push(s.word);
    if (i === 0) parts.push({ id: "data", kind: "database", name: "Database", why: "keeps everything" });
  });
  for (const [id, extra] of Object.entries(EXTRAS)) {
    const word = found(extra.words, text);
    const owner = services.find(s => s.needs.includes(id));
    if (!word && !owner) continue;
    if (word) said.push(word);
    parts.push({ id, kind: extra.kind, name: extra.name, why: word ? `you said “${word}”` : `goes with ${owner.name.split(" ")[0].toLowerCase()}s` });
    links.push([`service-${(owner || services[0]).name}`, id, extra.link]);
  }
  return {
    said,
    project: { name: "your idea" },
    components: parts.map(p => ({ ...p, technology: p.why })),
    connections: links.map(([from, to, kind]) => ({ id: `${from}>${to}`, from, to, kind }))
  };
}

/** Splits the sentence so the words that mattered can be marked. */
export function markWords(text, said) {
  const parts = [];
  let rest = text;
  while (rest) {
    const next = said.map(w => [rest.indexOf(w), w]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0] || b[1].length - a[1].length)[0];
    if (!next) break;
    if (next[0]) parts.push({ text: rest.slice(0, next[0]) });
    parts.push({ text: next[1], marked: true });
    rest = rest.slice(next[0] + next[1].length);
  }
  if (rest) parts.push({ text: rest });
  return parts;
}
