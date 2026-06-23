import { config } from "./config.js";
import { connectDB, disconnectDB } from "./db.js";
import { createApp } from "./app.js";

async function main() {
  try {
    await connectDB();
    console.log("[db] Connected to MongoDB");
  } catch (err) {
    console.error(`[db] Could not connect to MongoDB at ${config.MONGODB_URI.replace(/\/\/[^@]*@/, "//***@")}: ${err.message}`);
    process.exit(1);
  }
  const server = createApp().listen(config.PORT, () => {
    console.log(`InfraMind API listening on http://localhost:${config.PORT}`);
    if (!config.aiConfigured) console.warn("[ai] OPENROUTER_API_KEY is not set: generation and AI change requests are disabled. Templates, import and all deterministic features still work.");
  });
  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down…`);
    server.close();
    await disconnectDB().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
