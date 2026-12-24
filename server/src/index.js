import { config } from "./config.js";
import { connectDB, disconnectDB } from "./db.js";
import { createApp } from "./app.js";
import { recoverRuns, releaseRuns } from "./services/pipeline.js";

async function main() {
  try {
    await connectDB();
    console.log("[db] Connected to MongoDB");
  } catch (err) {
    console.error(`[db] Could not connect to MongoDB at ${config.MONGODB_URI.replace(/\/\/[^@]*@/, "//***@")}: ${err.message}`);
    process.exit(1);
  }
  const server = createApp().listen(config.PORT, () => {
    console.log(`SystemWright API listening on http://localhost:${config.PORT}`);
    if (!config.aiConfigured) console.warn("[ai] OPENROUTER_API_KEY is not set: generation and AI change requests are disabled. Templates, import and all deterministic features still work.");
  });
  // Continue blueprints that were being drawn when a server stopped.
  const recover = () => recoverRuns().catch(err => console.warn("[pipeline] recovery:", err.message));
  await recover();
  const recovery = setInterval(recover, 15_000);
  let stopping = false;
  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down…`);
    if (stopping) return;
    stopping = true;
    clearInterval(recovery);
    server.close();
    await releaseRuns().catch(() => {});
    await disconnectDB().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
