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
import { errorHandler, notFoundHandler } from "./lib/http.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cors({ origin: config.CLIENT_ORIGIN.split(",").map(s => s.trim()), credentials: true }));
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());
  app.use("/api", rateLimit({ windowMs: 60_000, limit: config.isTest ? 10_000 : 300, standardHeaders: true, legacyHeaders: false }));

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
