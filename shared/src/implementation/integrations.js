/** Clients for outside services and for the parts of this system that work on their own. */
import { camel, kebab, norm } from "../naming.js";
import { envPrefix } from "./facts.js";
import { Source, comment, objectLines, quote } from "./text.js";

const P = "server/src/platform/providers.js";
const READY = (i) => `ready(${quote(i.target.name)}, [${i.provider.env.map(quote).join(", ")}])`;

/** What a call to a service answers, by what the service does. Used to find answers a contract promises. */
export const OUTPUTS = {
  payments: { clientSecret: "clientSecret", paymentIntentId: "id", paymentId: "id" },
  checkout: { checkoutUrl: "url", paymentUrl: "url", sessionId: "id" },
  shipping: { trackingNumber: "trackingNumber", labelUrl: "labelUrl" },
  video: { uploadUrl: "uploadUrl", assetId: "assetId", uploadId: "id" },
  storage: { uploadUrl: "uploadUrl", fileUrl: "url" }
};

/** The kind of call a function makes: Stripe can take a payment or open a checkout page. */
export const callKind = (i, m = i.module.methods[0]) => (i.does === "payments" && /checkout/i.test(`${m?.name} ${m?.summary}`) ? "checkout" : i.does);
export const refundName = "refundPayment";

const BODIES = {
  payments: (i, name) => [
    `export async function ${name}({ amountCents, currency = config.currency, paymentMethodId, reference }) {`,
    `  if (!${READY(i)}) {`,
    `    const id = fakeId("pi");`,
    `    await ProviderCall.create({ provider: "stripe", kind: "payment", reference, externalId: id, amountCents });`,
    `    return { id, clientSecret: \`\${id}_secret\`, status: paymentMethodId ? "succeeded" : "requires_payment" };`,
    `  }`,
    `  const form = { amount: amountCents, currency, "automatic_payment_methods[enabled]": true, "automatic_payment_methods[allow_redirects]": "never", "metadata[reference]": reference };`,
    `  if (paymentMethodId) Object.assign(form, { payment_method: paymentMethodId, confirm: true });`,
    `  try {`,
    `    const intent = await stripeRequest("payment_intents", form, \`pay:\${reference}\`);`,
    `    await ProviderCall.create({ provider: "stripe", kind: "payment", reference, externalId: intent.id, amountCents });`,
    `    return { id: intent.id, clientSecret: intent.client_secret, status: intent.status === "succeeded" ? "succeeded" : "requires_payment" };`,
    `  } catch (error) {`,
    `    if (error.providerStatus === 402) return { id: null, clientSecret: null, status: "failed", reason: error.details };`,
    `    throw error;`,
    `  }`,
    `}`
  ],
  checkout: (i, name) => [
    `export async function ${name}({ amountCents, currency = config.currency, description, returnUrl, reference }) {`,
    `  if (!${READY(i)}) return { id: fakeId("cs"), url: \`\${returnUrl || config.appUrl}?simulated-checkout=\${reference}\` };`,
    `  const session = await stripeRequest("checkout/sessions", {`,
    `    mode: "payment", client_reference_id: reference, success_url: returnUrl || config.appUrl, cancel_url: returnUrl || config.appUrl,`,
    `    "line_items[0][quantity]": 1, "line_items[0][price_data][currency]": currency,`,
    `    "line_items[0][price_data][unit_amount]": amountCents, "line_items[0][price_data][product_data][name]": description`,
    `  }, \`checkout:\${reference}\`);`,
    `  await ProviderCall.create({ provider: "stripe", kind: "checkout", reference, externalId: session.id, amountCents });`,
    `  return { id: session.id, url: session.url };`,
    `}`
  ],
  sms: (i, name) => [
    `export async function ${name}({ to, text }) {`,
    `  if (!to) return { skipped: "There is no phone number." };`,
    `  if (!${READY(i)}) return { id: fakeId("SM") };`,
    `  const { TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: token, TWILIO_FROM: from } = process.env;`,
    `  const message = await call("Twilio", \`https://api.twilio.com/2010-04-01/Accounts/\${account}/Messages.json\`, {`,
    `    form: { To: to, From: from, Body: text },`,
    `    headers: { authorization: \`Basic \${Buffer.from(\`\${account}:\${token}\`).toString("base64")}\` }`,
    `  });`,
    `  return { id: message.sid };`,
    `}`
  ],
  shipping: (i, name) => [
    `export async function ${name}({ carrier, reference, shipment }) {`,
    `  if (!${READY(i)}) return { trackingNumber: fakeId(carrier || "track"), labelUrl: null };`,
    `  const label = await call("Shippo", "https://api.goshippo.com/transactions/", {`,
    `    json: { shipment, carrier_account: process.env.SHIPPO_CARRIER_ACCOUNT, servicelevel_token: \`\${carrier}_priority\`, metadata: reference, async: false },`,
    `    headers: { authorization: \`ShippoToken \${process.env.SHIPPO_API_KEY}\` }`,
    `  });`,
    `  if (label.status !== "SUCCESS") throw new HttpError(502, "Shippo could not make the label.", label.messages);`,
    `  return { trackingNumber: label.tracking_number, labelUrl: label.label_url };`,
    `}`
  ],
  video: (i, name) => [
    `export async function ${name}({ reference } = {}) {`,
    `  if (!${READY(i)}) {`,
    `    const id = fakeId("upload");`,
    `    return { id, assetId: id, uploadUrl: \`https://storage.mux.com/\${id}\` };`,
    `  }`,
    `  const { data } = await call("Mux", "https://api.mux.com/video/v1/uploads", {`,
    `    json: { cors_origin: config.appUrl, new_asset_settings: { playback_policies: ["signed"], passthrough: reference } },`,
    `    headers: { authorization: \`Basic \${Buffer.from(\`\${process.env.MUX_TOKEN_ID}:\${process.env.MUX_TOKEN_SECRET}\`).toString("base64")}\` }`,
    `  });`,
    `  // Mux names the asset once the file has arrived. Until then the upload stands for it.`,
    `  return { id: data.id, assetId: data.asset_id || data.id, uploadUrl: data.url };`,
    `}`
  ],
  chat: (i, name) => [
    `export async function ${name}({ url, text }) {`,
    `  if (!/^https:\\/\\/hooks\\.slack\\.com\\//.test(String(url))) throw new HttpError(400, "This is not a Slack webhook address.");`,
    `  if (config.test) return { delivered: true };`,
    `  await call("Slack", url, { json: { text } });`,
    `  return { delivered: true };`,
    `}`
  ],
  storage: (i, name) => [
    `/** A link that allows one upload or download for ten minutes, signed here so the file never passes through this server. */`,
    `export async function ${name}({ key, method = "PUT" }) {`,
    `  if (!${READY(i)}) return { key, uploadUrl: \`https://storage.example/\${key}?simulated=1\`, url: \`https://storage.example/\${key}\` };`,
    `  const { S3_BUCKET: bucket, S3_REGION: region, S3_ACCESS_KEY_ID: id, S3_SECRET_ACCESS_KEY: secret } = process.env;`,
    `  const host = \`\${bucket}.s3.\${region}.amazonaws.com\`;`,
    `  const now = new Date().toISOString().replace(/[-:]|\\.\\d{3}/g, "");`,
    `  const day = now.slice(0, 8), scope = \`\${day}/\${region}/s3/aws4_request\`;`,
    `  const path = \`/\${key.split("/").map(encodeURIComponent).join("/")}\`;`,
    `  const query = new URLSearchParams({ "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": \`\${id}/\${scope}\`, "X-Amz-Date": now, "X-Amz-Expires": "600", "X-Amz-SignedHeaders": "host" });`,
    `  query.sort();`,
    `  const request = [method, path, query, \`host:\${host}\\n\`, "host", "UNSIGNED-PAYLOAD"].join("\\n");`,
    `  const hmac = (k, text) => createHmac("sha256", k).update(text).digest();`,
    `  const signingKey = ["s3", "aws4_request"].reduce(hmac, hmac(hmac(\`AWS4\${secret}\`, day), region));`,
    `  const toSign = ["AWS4-HMAC-SHA256", now, scope, createHash("sha256").update(request).digest("hex")].join("\\n");`,
    `  const signature = createHmac("sha256", signingKey).update(toSign).digest("hex");`,
    `  return { key, uploadUrl: \`https://\${host}\${path}?\${query}&X-Amz-Signature=\${signature}\`, url: \`https://\${host}\${path}\` };`,
    `}`
  ],
  calendar: (i, name) => [
    `export async function ${name}({ title, start, end, reference }) {`,
    `  if (!${READY(i)}) return { id: fakeId("event") };`,
    `  const event = await call("Google Calendar", \`https://www.googleapis.com/calendar/v3/calendars/\${encodeURIComponent(process.env.GOOGLE_CALENDAR_ID)}/events\`, {`,
    `    json: { summary: title, start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(end).toISOString() }, extendedProperties: { private: { reference } } },`,
    `    headers: { authorization: \`Bearer \${process.env.GOOGLE_CALENDAR_TOKEN}\` }`,
    `  });`,
    `  return { id: event.id };`,
    `}`
  ],
  email: (i, name) => [
    `export async function ${name}({ to, subject, text }) {`,
    `  if (!${READY(i)}) return { id: fakeId("mail") };`,
    ...(i.provider.id === "resend" ? [
      `  const mail = await call("Resend", "https://api.resend.com/emails", { json: { from: process.env.MAIL_FROM, to, subject, text }, headers: { authorization: \`Bearer \${process.env.RESEND_API_KEY}\` } });`,
      `  return { id: mail.id };`
    ] : [
      `  await call("SendGrid", "https://api.sendgrid.com/v3/mail/send", {`,
      `    json: { personalizations: [{ to: [{ email: to }] }], from: { email: process.env.MAIL_FROM }, subject, content: [{ type: "text/plain", value: text }] },`,
      `    headers: { authorization: \`Bearer \${process.env.SENDGRID_API_KEY}\` }`,
      `  });`,
      `  return { id: null };`
    ]),
    `}`
  ],
  http: (i, name) => [
    `export async function ${name}(input) {`,
    `  if (!${READY(i)}) return { simulated: true, id: fakeId(${quote(kebab(i.target.name))}) };`,
    `  return call(${quote(i.target.name)}, \`\${process.env.${envPrefix(i.target.name)}_URL}/${kebab(name)}\`, {`,
    `    json: input,`,
    `    headers: { authorization: \`Bearer \${process.env.${envPrefix(i.target.name)}_API_KEY}\` }`,
    `  });`,
    `}`
  ]
};

const ABOUT = {
  payments: "Takes a payment. With a payment method it is charged at once, without one the browser finishes it.",
  checkout: "Opens a payment page at Stripe and returns its address.",
  sms: "Sends one text message.", shipping: "Buys a shipping label.", video: "Gets an address the browser can upload a video to.",
  chat: "Posts a message to a channel.", storage: "Signs an upload.", calendar: "Adds an event to the calendar.", email: "Sends one email.", http: "Calls the service with this input."
};

/** The source of one integration module. `also` names functions the services need beyond the design. */
export function integrationSource(facts, i, decide) {
  const src = new Source(i.module.file);
  const needs = new Set();
  const body = [];
  const names = new Set();
  const methods = i.module.methods.length ? i.module.methods : [{ name: camel(`call ${i.target?.name || "service"}`), summary: "", params: ["input"] }];
  const put = (m, lines, about) => {
    if (names.has(m.name)) return;
    names.add(m.name);
    body.push(`/** ${comment(about)}${m.connection ? ` ${m.connection}` : ""} */`, ...lines, "");
  };
  for (const m of methods) {
    if (i.does === "queue") {
      const q = facts.queues.find(x => x.integration === i && x.method === m);
      src.use("server/src/platform/queue.js", "publish");
      put(m, [`export const ${m.name} = (message, options) => publish(${quote(q.topic)}, message, options);`], `Hands ${quote(q.topic)} to the background worker.`);
    } else if (i.does === "cache") {
      src.use("server/src/platform/cache.js", "remember");
      put(m, [`export const ${m.name} = (key, load, seconds = 60) => remember(\`${kebab(m.name)}:\${key}\`, seconds, load);`], "Answers from the cache, or loads and keeps the answer for a minute.");
    } else if (i.does === "stock") {
      stock(m);
    } else if (i.does === "internal") {
      const d = decide({ title: `What ${i.target?.name || "the other part"} does for “${m.summary || m.name}”`, text: `The blueprint connects ${facts.bp.components.find(c => c.id === i.module.component)?.name} to ${i.target?.name || "another part"} but has no API request or rule behind it.`, refs: [m.connection, i.target?.id], file: i.module.file, fn: m.name });
      src.use("server/src/platform/undecided.js", "undecided");
      put(m, [`export async function ${m.name}(input) {`, `  return undecided(${quote(d.id)}, ${quote(d.title)}, { accepted: true, input });`, `}`], m.summary || m.name);
    } else if (i.next) {
      const from = i.next.module;
      const target = from.methods[0].name;
      put(m, target === m.name ? [`export { ${m.name} } from ${quote(relativeTo(src, from.file))};`] : [`export { ${target} as ${m.name} } from ${quote(relativeTo(src, from.file))};`], `${i.target.name} passes this on to ${i.next.target.name}. Both run in this server, so it is a plain function call.`);
    } else {
      const kind = callKind(i, m);
      put(m, BODIES[kind](i, m.name), ABOUT[kind]);
      if (["payments", "checkout"].includes(kind)) needs.add("stripe");
    }
  }
  if (i.does === "payments" && !names.has(refundName)) {
    if (i.next) body.push(`export { ${refundName} } from ${quote(relativeTo(src, i.next.module.file))};`, "");
    else {
      needs.add("stripe");
      body.push(
        `/** Gives money back for the payment that was made under this reference. */`,
        `export async function ${refundName}({ reference, amountCents }) {`,
        `  const payment = await ProviderCall.findOne({ reference, kind: { $in: ["payment", "checkout"] } }).sort({ createdAt: -1 });`,
        `  if (!payment) return { refunded: false };`,
        `  if (${READY(i)}) {`,
        `    await stripeRequest("refunds", { payment_intent: payment.externalId, ...(amountCents ? { amount: amountCents } : {}) }, \`refund:\${reference}:\${amountCents || "all"}\`);`,
        `  }`,
        `  await ProviderCall.create({ provider: "stripe", kind: "refund", reference, externalId: payment.externalId, amountCents: amountCents ?? payment.amountCents });`,
        `  return { refunded: true };`,
        `}`, ""
      );
    }
  }
  if (needs.has("stripe")) body.unshift(
    `const stripeRequest = (path, form, key) => call("Stripe", \`https://api.stripe.com/v1/\${path}\`, {`,
    `  form, headers: { authorization: \`Bearer \${process.env.STRIPE_SECRET_KEY}\`, "idempotency-key": key }`,
    `});`, ""
  );
  const text = body.join("\n");
  for (const n of ["ready", "call", "fakeId", "ProviderCall"]) if (new RegExp(`\\b${n}\\b[(.]`).test(text)) src.use(P, n);
  if (/\bconfig\./.test(text)) src.use("server/src/config.js", "config");
  if (/new HttpError/.test(text)) src.use("server/src/platform/errors.js", "HttpError");
  if (/createHmac/.test(text)) { src.use("node:crypto", "createHmac"); src.use("node:crypto", "createHash"); }
  return src.add(...body);

  function stock(m) {
    const { c, field } = i.stock;
    const model = src.use(c.file, c.model, "default");
    src.use("server/src/platform/errors.js", "HttpError");
    const id = `${c.v}Id`;
    put(m, [
      `export async function ${m.name}(lines) {`,
      `  const taken = [];`,
      `  for (const line of lines) {`,
      `    const updated = await ${model}.findOneAndUpdate({ _id: line.${id}, ${field.name}: { $gte: line.qty } }, { $inc: { ${field.name}: -line.qty } });`,
      `    if (updated) { taken.push(line); continue; }`,
      `    await releaseStock(taken);`,
      `    throw new HttpError(409, "Some items are no longer available.", { ${id}: line.${id} });`,
      `  }`,
      `}`
    ], `Takes the ordered quantity out of ${field.name}, for all lines or for none.`);
    if (!names.has("releaseStock")) {
      names.add("releaseStock");
      body.push(`/** Puts reserved quantities back. */`, `export async function releaseStock(lines) {`, `  for (const line of lines) await ${model}.updateOne({ _id: line.${id} }, { $inc: { ${field.name}: line.qty } });`, `}`, "");
    }
  }
}
const relativeTo = (src, file) => { const s = new Source(src.path); s.use(file, "x"); return [...s.imports.keys()][0]; };
export const topicFor = (facts, i, name) => facts.queues.find(q => q.integration === i && q.method.name === name)?.topic || null;
export const sameRecord = (a, b) => norm(a) === norm(b);
export { objectLines };
