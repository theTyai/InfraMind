import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Activity, GenerationRun, Project, Revision } from "../models/index.js";
import { parse } from "../lib/http.js";
import { requireAuth } from "../middleware/auth.js";
import { config } from "../config.js";
import { modelPrices } from "../services/ai/openrouter.js";

const router = Router();
router.use(requireAuth);

router.get("/activity", async (req, res) => {
  const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(100).default(20), project: z.string().optional() }), req.query);
  const filter = { owner: req.userId };
  if (q.project && mongoose.Types.ObjectId.isValid(q.project)) filter.project = q.project;
  const items = await Activity.find(filter).sort({ createdAt: -1 }).limit(q.limit).lean();
  res.json({ activity: items.map(a => ({ id: String(a._id), type: a.type, message: a.message, project: a.project ? String(a.project) : null, projectName: a.projectName, meta: a.meta, createdAt: a.createdAt })) });
});

/** Aggregated numbers for the dashboard header. */
router.get("/dashboard", async (req, res) => {
  const owner = new mongoose.Types.ObjectId(req.userId);
  const weekAgo = new Date(Date.now() - 7 * 864e5);
  const [agg] = await Project.aggregate([
    { $match: { owner, archivedAt: null } },
    { $group: {
      _id: null,
      total: { $sum: 1 },
      validated: { $sum: { $cond: [{ $eq: ["$compiler.status", "verified"] }, 1, 0] } },
      withWarnings: { $sum: { $cond: [{ $eq: ["$compiler.status", "warnings"] }, 1, 0] } },
      components: { $sum: { $ifNull: ["$stats.components", 0] } },
      endpoints: { $sum: { $ifNull: ["$stats.endpoints", 0] } }
    } }
  ]);
  const recentRevisions = await Revision.countDocuments({ owner, createdAt: { $gte: weekAgo } });
  res.json({
    stats: {
      totalProjects: agg?.total || 0,
      validatedBlueprints: agg?.validated || 0,
      blueprintsWithWarnings: agg?.withWarnings || 0,
      totalComponents: agg?.components || 0,
      totalEndpoints: agg?.endpoints || 0,
      recentRevisions
    }
  });
});

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * What a generation will probably cost with each model on offer. Based on this
 * person's own recent runs when there are any, otherwise on a rough guess from
 * the length of the description.
 */
router.get("/ai/estimate", async (req, res) => {
  const { characters } = parse(z.object({ characters: z.coerce.number().int().min(0).max(30_000).default(1000) }), req.query);
  if (!config.aiConfigured) return res.json({ basis: "none", models: [] });
  const [prices, runs] = await Promise.all([
    modelPrices(),
    GenerationRun.find({ owner: req.userId, status: "succeeded", "usage.promptTokens": { $gt: 0 } }, { usage: 1 }).sort({ createdAt: -1 }).limit(10).lean()
  ]);
  const past = runs.length > 0;
  const promptTokens = past ? median(runs.map(r => r.usage.promptTokens)) : Math.round(6 * (700 + characters / 4) + 6000);
  const completionTokens = past ? median(runs.map(r => r.usage.completionTokens)) : 12_000;
  res.json({
    basis: past ? "history" : "rough", promptTokens, completionTokens,
    models: config.models.map(id => {
      const price = prices.get(id);
      const cost = price ? price.prompt * promptTokens + price.completion * completionTokens : null;
      return { id, name: price?.name || id, cost: Number.isFinite(cost) && cost >= 0 ? cost : null };
    })
  });
});

export default router;
