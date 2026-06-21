import { config } from "../../config.js";

export class AiError extends Error {
  constructor(message, { status = null, retryable = true, code = null } = {}) {
    super(message);
    this.name = "AiError";
    this.status = status;
    this.retryable = retryable;
    this.code = code;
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

async function complete({ messages, jsonMode, signal, maxTokens }) {
  if (!config.OPENROUTER_API_KEY) {
    throw new AiError("AI generation is not configured. Set OPENROUTER_API_KEY in server/.env and restart the server.", { retryable: false, code: "not_configured" });
  }
  const body = {
    model: config.OPENROUTER_MODEL,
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
        "X-Title": "InfraMind"
      },
      body: JSON.stringify(body),
      signal: combined
    });
  } catch (err) {
    if (signal?.aborted) throw new AiError("Generation was cancelled.", { retryable: true, code: "cancelled" });
    if (err?.name === "TimeoutError") throw new AiError("The AI provider timed out.", { code: "timeout" });
    throw new AiError(`Could not reach the AI provider: ${err.message}`, { code: "network" });
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.message || `AI provider error (${response.status}).`;
    throw new AiError(message, { status: response.status, retryable: response.status >= 500 || response.status === 429, code: payload?.error?.code || null });
  }
  let content = payload?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) content = content.filter(p => p?.type === "text").map(p => p.text).join("\n");
  if (typeof content !== "string" || !content.trim()) throw new AiError("The AI provider returned an empty response.", { code: "empty" });
  return { content, usage: payload.usage || {}, finishReason: payload?.choices?.[0]?.finish_reason || null };
}

/**
 * Ask for a JSON object and validate it with a zod schema. On invalid JSON or a
 * schema mismatch, retry once, telling the model exactly what was wrong.
 */
export async function chatJson({ system, user, schema, signal, onUsage, maxTokens }) {
  const messages = [
    { role: "system", content: `${system}\nRespond with a single JSON object only. No markdown, no commentary.` },
    { role: "user", content: user }
  ];
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await complete({ messages, jsonMode: true, signal, maxTokens });
    } catch (err) {
      // Some providers reject response_format; retry once without it.
      if (err instanceof AiError && err.status === 400 && /response_format|json_object|structured/i.test(err.message)) {
        res = await complete({ messages, jsonMode: false, signal, maxTokens });
      } else throw err;
    }
    onUsage?.(res.usage);
    try {
      const json = extractJson(res.content);
      const parsed = schema.safeParse(json);
      if (parsed.success) return parsed.data;
      const issues = parsed.error.issues.slice(0, 8).map(i => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
      lastError = new AiError(`The model's answer did not match the expected structure (${issues}).`, { code: "schema" });
    } catch (err) {
      lastError = err instanceof AiError ? err : new AiError(err.message, { code: "invalid_json" });
      if (res.finishReason === "length") lastError = new AiError("The model ran out of output tokens. Increase OPENROUTER_MAX_TOKENS or simplify the specification.", { code: "length" });
    }
    messages.push({ role: "assistant", content: res.content.slice(0, 20000) });
    messages.push({ role: "user", content: `That response was rejected: ${lastError.message} Return the corrected, complete JSON object only.` });
  }
  throw lastError;
}
