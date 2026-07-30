/**
 * MongoDB data model.
 *
 * Why MongoDB only: blueprints are deeply nested and their shape varies by
 * domain (a booking system and an analytics pipeline have very different
 * artifacts and extra keys). We store each blueprint revision as one document
 * and keep small, query-friendly summary fields next to it.
 *
 *   users            accounts (password hash never selected by default)
 *   sessions         refresh-token sessions, hashed, TTL-expired
 *   password_resets  one-time reset tokens, hashed, TTL-expired
 *   projects         lightweight project head: name, spec, status, head pointer, stats
 *   revisions        immutable blueprint snapshots, one per version (unique project+version)
 *   generation_runs  AI pipeline runs with stage status and logs (replayed over SSE)
 *   change_requests  proposed patches with impact + compiler verdict, accepted/rejected
 *   activities       per-user activity feed, TTL 180 days
 */
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const { Schema, model, models } = mongoose;
const ObjectId = Schema.Types.ObjectId;

// ─── users ──────────────────────────────────────────────────────────────────
const userSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  displayName: { type: String, trim: true, maxlength: 80, default: "" },
  passwordHash: { type: String, required: true, select: false },
  preferences: { type: Schema.Types.Mixed, default: () => ({ theme: "dark" }) },
  lastLoginAt: { type: Date, default: null }
}, { timestamps: true });

userSchema.statics.hashPassword = (plain) => bcrypt.hash(plain, 12);
userSchema.methods.verifyPassword = function (plain) { return bcrypt.compare(plain, this.passwordHash); };
userSchema.methods.toSafe = function () {
  return { id: String(this._id), email: this.email, displayName: this.displayName, preferences: this.preferences || {}, createdAt: this.createdAt };
};
export const User = models.User || model("User", userSchema, "users");

// ─── sessions (refresh tokens) ──────────────────────────────────────────────
const sessionSchema = new Schema({
  user: { type: ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  userAgent: { type: String, maxlength: 300, default: "" },
  expiresAt: { type: Date, required: true },
  rotatedAt: { type: Date, default: null }
}, { timestamps: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Session = models.Session || model("Session", sessionSchema, "sessions");

// ─── password resets ────────────────────────────────────────────────────────
const resetSchema = new Schema({
  user: { type: ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  usedAt: { type: Date, default: null }
}, { timestamps: true });
resetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const PasswordReset = models.PasswordReset || model("PasswordReset", resetSchema, "password_resets");

// ─── projects ───────────────────────────────────────────────────────────────
const specSchema = new Schema({
  description: { type: String, maxlength: 12000, default: "" },
  targetUsers: { type: String, maxlength: 2000, default: "" },
  coreFeatures: { type: String, maxlength: 4000, default: "" },
  scale: { type: String, maxlength: 300, default: "" },
  stack: { type: String, maxlength: 600, default: "" },
  auth: { type: String, maxlength: 600, default: "" },
  integrations: { type: String, maxlength: 1000, default: "" },
  constraints: { type: String, maxlength: 2000, default: "" }
}, { _id: false, strict: false });

const compilerSummarySchema = new Schema({
  status: { type: String, enum: ["verified", "warnings", "failed", "not_evaluated"], default: "not_evaluated" },
  health: { type: Number, default: 0 },
  errors: { type: Number, default: 0 },
  warnings: { type: Number, default: 0 },
  passed: { type: Number, default: 0 },
  evaluated: { type: Number, default: 0 },
  rules: { type: Number, default: 0 },
  compilerVersion: { type: String, default: "" }
}, { _id: false });

const projectSchema = new Schema({
  owner: { type: ObjectId, ref: "User", required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 600, default: "" },
  specification: { type: specSchema, default: () => ({}) },
  template: { type: String, default: null },
  status: { type: String, enum: ["draft", "generating", "ready", "failed"], default: "draft" },
  headRevision: { type: ObjectId, ref: "Revision", default: null },
  headVersion: { type: Number, default: 0 },
  revisionCounter: { type: Number, default: 0 },
  stats: { type: Schema.Types.Mixed, default: null },
  compiler: { type: compilerSummarySchema, default: () => ({}) },
  lastOpenedAt: { type: Date, default: null },
  archivedAt: { type: Date, default: null }
}, { timestamps: true });
projectSchema.index({ owner: 1, updatedAt: -1 });
projectSchema.index({ owner: 1, archivedAt: 1, updatedAt: -1 });
projectSchema.index({ name: "text", description: "text" });
export const Project = models.Project || model("Project", projectSchema, "projects");

// ─── revisions (immutable) ──────────────────────────────────────────────────
const revisionSchema = new Schema({
  project: { type: ObjectId, ref: "Project", required: true },
  owner: { type: ObjectId, ref: "User", required: true },
  version: { type: Number, required: true },
  parentVersion: { type: Number, default: null },
  source: { type: String, enum: ["generate", "change", "repair", "restore", "import", "manual"], required: true },
  summary: { type: String, maxlength: 600, default: "" },
  author: { id: { type: ObjectId, ref: "User" }, name: { type: String, default: "" } },
  specification: { type: Schema.Types.Mixed, default: null },
  blueprint: { type: Schema.Types.Mixed, required: true },
  contentHash: { type: String, required: true },
  compiler: { type: compilerSummarySchema, default: () => ({}) },
  stats: { type: Schema.Types.Mixed, default: null },
  diff: { added: Number, modified: Number, removed: Number, description: String },
  changeRequest: { type: ObjectId, ref: "ChangeRequest", default: null },
  generationRun: { type: ObjectId, ref: "GenerationRun", default: null }
}, { timestamps: { createdAt: true, updatedAt: false }, minimize: false });
revisionSchema.index({ project: 1, version: -1 }, { unique: true });
const immutable = function () { throw new Error("Revisions are immutable."); };
for (const hook of ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"]) revisionSchema.pre(hook, immutable);
export const Revision = models.Revision || model("Revision", revisionSchema, "revisions");

// ─── generation runs ────────────────────────────────────────────────────────
const runSchema = new Schema({
  project: { type: ObjectId, ref: "Project", required: true, index: true },
  owner: { type: ObjectId, ref: "User", required: true, index: true },
  status: { type: String, enum: ["queued", "running", "succeeded", "failed", "cancelled"], default: "queued" },
  model: { type: String, default: "" },
  stages: [{
    _id: false,
    id: String, label: String,
    status: { type: String, enum: ["pending", "active", "completed", "failed", "skipped"], default: "pending" },
    startedAt: Date, finishedAt: Date, detail: String
  }],
  logs: [{ _id: false, at: Date, stage: String, level: { type: String, enum: ["info", "success", "warn", "error"] }, message: String }],
  error: { message: String, stage: String, retryable: Boolean },
  // What has been worked out so far, so the screen can draw it while the run continues.
  preview: { type: Schema.Types.Mixed, default: null },
  usage: { promptTokens: { type: Number, default: 0 }, completionTokens: { type: Number, default: 0 } },
  revision: { type: ObjectId, ref: "Revision", default: null },
  version: { type: Number, default: null },
  startedAt: Date,
  finishedAt: Date
}, { timestamps: true });
export const GenerationRun = models.GenerationRun || model("GenerationRun", runSchema, "generation_runs");

// ─── change requests ────────────────────────────────────────────────────────
const changeSchema = new Schema({
  project: { type: ObjectId, ref: "Project", required: true, index: true },
  owner: { type: ObjectId, ref: "User", required: true },
  baseVersion: { type: Number, required: true },
  source: { type: String, enum: ["ai", "manual", "repair", "restore"], required: true },
  prompt: { type: String, maxlength: 4000, default: "" },
  rationale: { type: String, maxlength: 4000, default: "" },
  ops: { type: Schema.Types.Mixed, required: true },
  diff: { added: Number, modified: Number, removed: Number, description: String },
  impact: { direct: Number, transitive: Number, potential: Number, risk: String },
  compilerBefore: { type: compilerSummarySchema, default: () => ({}) },
  compilerAfter: { type: compilerSummarySchema, default: () => ({}) },
  status: { type: String, enum: ["proposed", "accepted", "rejected", "stale"], default: "proposed" },
  resultVersion: { type: Number, default: null },
  decidedAt: { type: Date, default: null }
}, { timestamps: true });
changeSchema.set("minimize", false);
changeSchema.index({ project: 1, createdAt: -1 });
export const ChangeRequest = models.ChangeRequest || model("ChangeRequest", changeSchema, "change_requests");

// ─── activity feed ──────────────────────────────────────────────────────────
const activitySchema = new Schema({
  owner: { type: ObjectId, ref: "User", required: true },
  project: { type: ObjectId, ref: "Project", default: null },
  projectName: { type: String, default: "" },
  type: { type: String, required: true },
  message: { type: String, required: true, maxlength: 400 },
  meta: { type: Schema.Types.Mixed, default: null }
}, { timestamps: { createdAt: true, updatedAt: false } });
activitySchema.index({ owner: 1, createdAt: -1 });
activitySchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 });
export const Activity = models.Activity || model("Activity", activitySchema, "activities");
