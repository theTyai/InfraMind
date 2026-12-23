import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { config } from "./config.js";
import { dbReady } from "./db.js";
import authRoutes from "./routes/auth.js";
import projectRoutes from "./routes/projects.js";
import workspaceRoutes from "./routes/workspace.js";
import { sameOriginOnly } from "./middleware/csrf.js";
import { errorHandler, notFoundHandler } from "./lib/http.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cors({ origin: config.CLIENT_ORIGIN.split(",").map(s => s.trim()), credentials: true, exposedHeaders: ["Idempotency-Replayed", "Retry-After"] }));
  // Whole blueprints arrive only when importing or changing a project; everything else is small.
  const small = express.json({ limit: "200kb" }), large = express.json({ limit: "2mb" });
  app.use((req, res, next) => (/^\/api\/projects\/(import|[^/]+\/changes|[^/]+\/code\/(?:file|run))\/?$/.test(req.path) ? large : small)(req, res, next));
  app.use(cookieParser());
  app.use("/api", rateLimit({ windowMs: 60_000, limit: config.isTest ? 10_000 : 300, standardHeaders: true, legacyHeaders: false }));

  app.use("/api", sameOriginOnly);

  app.get("/api/health", (_req, res) => res.status(dbReady() ? 200 : 503).json({
    status: dbReady() ? "ok" : "degraded",
    database: dbReady() ? "connected" : "disconnected",
    ai: config.aiConfigured ? "configured" : "not_configured",
    version: "2.0.0"
  }));

  // Every API route below needs MongoDB.
  app.use("/api", (req, res, next) => (dbReady() ? next() : res.status(503).json({ error: "Database unavailable. Check MONGODB_URI and that MongoDB is running." })));
  app.use("/api/auth", authRoutes);
  app.use("/api/projects", projectRoutes);
  app.use("/api", workspaceRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
