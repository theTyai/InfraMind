import { setTimeout as sleep } from "node:timers/promises";
import { redactSecrets } from "@systemwright/engine";
import { config } from "../../config.js";

export class AiError extends Error {
  constructor(message, { status = null, retryable = true, code = null, retryAfterMs = null } = {}) {
    super(redactSecrets(String(message)));
    this.name = "AiError";
    this.status = status;
    this.retryable = retryable;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

function extractJson(text) {
  const cleaned = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(cleaned); } catch { /* try to find the outer object */ }
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first >= 0 && last > first) {
    try { return JSON.parse(cleaned.slice(first, last + 1)); } catch { /* fallthrough */ }
  }
  throw new AiError("The model returned text that is not valid JSON.", { code: "invalid_json" });
}

async function request({ model, messages, jsonMode, signal, maxTokens }) {
  if (!config.OPENROUTER_API_KEY) {
    throw new AiError("AI generation is not configured. Set OPENROUTER_API_KEY in server/.env and restart the server.", { retryable: false, code: "not_configured" });
  }
  const body = {
    model: model || config.OPENROUTER_MODEL,
    messages,
    temperature: 0.2,
    max_tokens: maxTokens || config.OPENROUTER_MAX_TOKENS
  };
  if (jsonMode) body.response_format = { type: "json_object" };
  const timeout = AbortSignal.timeout(config.OPENROUTER_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response;
  try {
    response = await fetch(`${config.OPENROUTER_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": config.APP_URL,
        "X-Title": "SystemWright"
      },
      body: JSON.stringify(body),
      signal: combined
    });
  } catch (err) {
    if (signal?.aborted) throw new AiError("Generation was cancelled.", { retryable: true, code: "cancelled" });
    if (err?.name === "TimeoutError") throw new AiError("The AI provider timed out.", { code: "timeout" });
    throw new AiError(`Could not reach the AI provider: ${err.message}`, { code: "network" });
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    if (signal?.aborted) throw new AiError("Generation was cancelled.", { code: "cancelled" });
    if (timeout.aborted) throw new AiError("The AI provider timed out.", { code: "timeout" });
    payload = {};
  }
  if (!response.ok) {
    const message = payload?.error?.message || `AI provider error (${response.status}).`;
    throw new AiError(message, { status: response.status, retryable: response.status >= 500 || response.status === 429, code: payload?.error?.code || null, retryAfterMs: retryAfter(response) });
  }
  let content = payload?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) content = content.filter(p => p?.type === "text").map(p => p.text).join("\n");
  if (typeof content !== "string" || !content.trim()) throw new AiError("The AI provider returned an empty response.", { code: "empty" });
  return { content, usage: payload.usage || {}, finishReason: payload?.choices?.[0]?.finish_reason || null };
}

/** The pause a busy provider asks for, in seconds or as a date. */
function retryAfter(response) {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const ms = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** One answer from the model. Passing trouble is retried with growing, slightly random pauses. */
async function complete(options) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await request(options);
    } catch (err) {
      const passing = err instanceof AiError && err.retryable && err.code !== "cancelled";
      if (!passing || attempt >= config.OPENROUTER_MAX_RETRIES) throw err;
      const backoff = config.OPENROUTER_RETRY_BASE_MS * 2 ** attempt * (0.75 + Math.random() * 0.5);
      const waitMs = Math.round(Math.min(Math.max(backoff, err.retryAfterMs || 0), 60_000));
      await options.onRetry?.({ reason: err.message, waitMs, attempt: attempt + 1, of: config.OPENROUTER_MAX_RETRIES });
      await sleep(waitMs, undefined, { signal: options.signal }).catch(() => { throw new AiError("Generation was cancelled.", { code: "cancelled" }); });
    }
  }
}

/**
 * Ask for a JSON object and validate it with a zod schema. When the answer is
 * not JSON or does not fit, the model gets a limited number of corrections and
 * is told exactly what was wrong.
 */
export async function chatJson({ system, user, schema, model, signal, onUsage, onRetry, maxTokens }) {
  const messages = [
    { role: "system", content: `${system}\nRespond with a single JSON object only. No markdown, no commentary.` },
    { role: "user", content: user }
  ];
  let lastError;
  let jsonMode = true;
  for (let attempt = 0; attempt <= config.AI_CORRECTIONS; attempt += 1) {
    if (attempt > 0) await onRetry?.({ reason: lastError.message, waitMs: 0, attempt, of: config.AI_CORRECTIONS });
    const ask = () => complete({ model, messages, jsonMode, signal, maxTokens, onRetry });
    let res;
    try {
      res = await ask();
    } catch (err) {
      // Some providers reject response_format; go on without it.
      if (!(jsonMode && err instanceof AiError && err.status === 400 && /response_format|json_object|structured/i.test(err.message))) throw err;
      jsonMode = false;
      res = await ask();
    }
    await onUsage?.(res.usage);
    try {
      const parsed = schema.safeParse(extractJson(res.content));
      if (parsed.success) return parsed.data;
      const issues = parsed.error.issues.slice(0, 8).map(i => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
      lastError = new AiError(`The model's answer did not match the expected structure (${issues}).`, { code: "schema" });
    } catch (err) {
      lastError = err instanceof AiError ? err : new AiError(err.message, { code: "invalid_json" });
      if (res.finishReason === "length") lastError = new AiError("The model ran out of output tokens. Increase OPENROUTER_MAX_TOKENS or simplify the specification.", { code: "length" });
    }
    // Only the latest attempt is worth sending back; older ones would just cost tokens.
    messages.splice(2, messages.length,
      { role: "assistant", content: res.content.slice(0, 20000) },
      { role: "user", content: `That response was rejected: ${lastError.message} Return the corrected, complete JSON object only.` });
  }
  throw lastError;
}

let priceList = { at: 0, models: new Map() };

/** What OpenRouter charges per token, in US dollars. Remembered for an hour; empty when it cannot be fetched. */
export async function modelPrices() {
  if (Date.now() - priceList.at < 3600_000) return priceList.models;
  try {
    const response = await fetch(`${config.OPENROUTER_BASE_URL.replace(/\/$/, "")}/models`, { signal: AbortSignal.timeout(5000) });
    const { data } = await response.json();
    priceList = { at: Date.now(), models: new Map(data.map(m => [m.id, { name: m.name || m.id, prompt: Number(m.pricing?.prompt), completion: Number(m.pricing?.completion) }])) };
  } catch {
    // Prices are a courtesy. Try again in a minute instead of on every request.
    priceList = { at: Date.now() - 3540_000, models: priceList.models };
  }
  return priceList.models;
}
