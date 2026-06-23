import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Activity, Project, Revision } from "../models/index.js";
import { parse } from "../lib/http.js";
import { requireAuth } from "../middleware/auth.js";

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

export default router;
