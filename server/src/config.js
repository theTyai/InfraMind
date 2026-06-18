import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  MONGODB_URI: z.string().default("mongodb://127.0.0.1:27017/inframind"),
  JWT_SECRET: z.string().optional(),
  ACCESS_TOKEN_TTL_MIN: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(14),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().default("openai/gpt-4o-mini"),
  OPENROUTER_BASE_URL: z.string().default("https://openrouter.ai/api/v1"),
  OPENROUTER_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
  OPENROUTER_MAX_TOKENS: z.coerce.number().int().positive().default(8000),
  APP_URL: z.string().default("http://localhost:5173"),
  GENERATIONS_PER_HOUR: z.coerce.number().int().positive().default(12)
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const env = parsed.data;

let jwtSecret = env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  if (env.NODE_ENV === "production") {
    console.error("JWT_SECRET must be set to at least 32 characters in production.");
    process.exit(1);
  }
  // Development/test only: an ephemeral secret means sessions reset on restart.
  jwtSecret = `dev-only-${Math.random().toString(36).slice(2)}-${Date.now()}-not-for-production`;
  if (env.NODE_ENV === "development") console.warn("[config] JWT_SECRET not set; using an ephemeral development secret.");
}

export const config = {
  ...env,
  isProd: env.NODE_ENV === "production",
  isTest: env.NODE_ENV === "test",
  jwtSecret,
  aiConfigured: Boolean(env.OPENROUTER_API_KEY)
};
