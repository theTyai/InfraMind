import crypto from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { config } from "../config.js";
import { User, Session, PasswordReset, Project, Revision, GenerationRun, ChangeRequest, CodeEdit, CodeRun, IdempotencyKey, Activity } from "../models/index.js";
import { HttpError, parse } from "../lib/http.js";
import { REFRESH_COOKIE, clearCookies, hashToken, optionalAuth, requireAuth, startSession } from "../middleware/auth.js";
import { logActivity } from "../services/activity.js";
import { cancelRun } from "../services/pipeline.js";

const router = Router();

const limiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.isTest ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait a few minutes and try again." }
});

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
const password = z.string().min(8, "Use at least 8 characters.").max(128)
  .refine(p => /[A-Za-z]/.test(p) && /\d/.test(p), "Use letters and at least one number.");

const DUMMY_HASH = bcrypt.hashSync("timing-equaliser", 10);

router.post("/signup", limiter, async (req, res) => {
  const body = parse(z.object({ email, password, displayName: z.string().trim().min(1).max(80).optional() }), req.body, "Please fix the highlighted fields.");
  if (await User.exists({ email: body.email })) throw new HttpError(409, "An account with this email already exists.", { email: ["An account with this email already exists."] });
  const user = await User.create({
    email: body.email,
    displayName: body.displayName || body.email.split("@")[0],
    passwordHash: await User.hashPassword(body.password)
  });
  await startSession(res, user, req.get("user-agent"));
  logActivity(user._id, "account.created", "Created your InfraMind account");
  res.status(201).json({ user: user.toSafe() });
});

router.post("/signin", limiter, async (req, res) => {
  const body = parse(z.object({ email, password: z.string().min(1).max(128) }), req.body, "Enter your email and password.");
  const user = await User.findOne({ email: body.email }).select("+passwordHash");
  const ok = user ? await user.verifyPassword(body.password) : await bcrypt.compare(body.password, DUMMY_HASH).then(() => false);
  if (!user || !ok) throw new HttpError(401, "Incorrect email or password.");
  user.lastLoginAt = new Date();
  await user.save();
  await startSession(res, user, req.get("user-agent"));
  res.json({ user: user.toSafe() });
});

/**
 * Rotate the refresh token. Each token works once: it is marked as used and a
 * new one of the same family replaces it. If a used token shows up again, two
 * people hold it, so the whole family is signed out. A short grace period lets
 * two tabs refresh at the same moment.
 */
router.post("/refresh", async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (!token) throw new HttpError(401, "No session.");
  const now = new Date();
  const tokenHash = hashToken(token);
  const expired = () => { clearCookies(res); return new HttpError(401, "Your session has expired. Please sign in again."); };
  let session = await Session.findOneAndUpdate({ tokenHash, usedAt: null, expiresAt: { $gt: now } }, { usedAt: now });
  if (!session) {
    session = await Session.findOne({ tokenHash, expiresAt: { $gt: now } });
    if (!session) throw expired();
    if (now - session.usedAt >= config.REFRESH_REUSE_GRACE_SEC * 1000) {
      const family = session.family || session._id;
      await Session.deleteMany({ user: session.user, $or: [{ _id: family }, { family }] });
      logActivity(session.user, "account.session_ended", "Signed out one of your sessions because its sign-in was used twice");
      throw expired();
    }
  }
  const user = await User.findById(session.user);
  if (!user) { clearCookies(res); throw new HttpError(401, "Account not found."); }
  await startSession(res, user, session.userAgent, session.family || session._id);
  // Signing out or a reuse elsewhere may have ended the family while we were busy.
  if (!await Session.exists({ _id: session._id })) {
    await Session.deleteMany({ user: user._id, family: session.family || session._id });
    throw expired();
  }
  res.json({ user: user.toSafe() });
});

router.post("/signout", async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  const session = token && await Session.findOne({ tokenHash: hashToken(token) });
  if (session) {
    const family = session.family || session._id;
    await Session.deleteMany({ user: session.user, $or: [{ _id: family }, { family }] });
  }
  clearCookies(res);
  res.json({ ok: true });
});

router.get("/session", optionalAuth, async (req, res) => {
  const user = req.userId ? await User.findById(req.userId) : null;
  res.json({
    user: user ? user.toSafe() : null,
    ai: { configured: config.aiConfigured, model: user && config.aiConfigured ? config.OPENROUTER_MODEL : null, models: user && config.aiConfigured ? config.models : [] }
  });
});

router.get("/me", requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new HttpError(401, "Account not found.");
  res.json({ user: user.toSafe(), ai: { configured: config.aiConfigured, model: config.aiConfigured ? config.OPENROUTER_MODEL : null } });
});

router.patch("/me", requireAuth, async (req, res) => {
  const body = parse(z.object({
    displayName: z.string().trim().min(1).max(80).optional(),
    preferences: z.object({ theme: z.enum(["dark", "light"]).optional(), panels: z.record(z.string(), z.unknown()).optional() }).partial().optional()
  }), req.body);
  const user = await User.findById(req.userId);
  if (!user) throw new HttpError(401, "Account not found.");
  if (body.displayName) user.displayName = body.displayName;
  if (body.preferences) { user.preferences = { ...(user.preferences || {}), ...body.preferences }; user.markModified("preferences"); }
  await user.save();
  res.json({ user: user.toSafe() });
});

router.post("/change-password", requireAuth, limiter, async (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: password }), req.body, "Please fix the highlighted fields.");
  const user = await User.findById(req.userId).select("+passwordHash");
  if (!user || !(await user.verifyPassword(body.currentPassword))) throw new HttpError(400, "Current password is incorrect.", { currentPassword: ["Current password is incorrect."] });
  user.passwordHash = await User.hashPassword(body.newPassword);
  await user.save();
  await Session.deleteMany({ user: user._id });
  await startSession(res, user, req.get("user-agent"));
  res.json({ ok: true });
});

/**
 * Always answers the same way so the endpoint cannot be used to discover accounts.
 * No email provider is wired in yet: outside production the reset link is written
 * to the server log so the flow can be completed locally.
 */
router.post("/forgot-password", limiter, async (req, res) => {
  const body = parse(z.object({ email }), req.body, "Enter a valid email address.");
  const user = await User.findOne({ email: body.email });
  if (user) {
    const token = crypto.randomBytes(32).toString("base64url");
    await PasswordReset.deleteMany({ user: user._id, usedAt: null }); // only the newest link works
    await PasswordReset.create({ user: user._id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 30 * 60_000) });
    const link = `${config.APP_URL}/reset-password?token=${token}`;
    if (!config.isProd) console.log(`[auth] Password reset link for ${user.email}: ${link}`);
    if (config.isTest) res.set("x-test-reset-token", token);
  }
  res.json({ ok: true, message: "If an account exists for that email, a reset link is on its way." });
});

router.post("/reset-password", limiter, async (req, res) => {
  const body = parse(z.object({ token: z.string().min(20).max(200), password }), req.body, "Please fix the highlighted fields.");
  const reset = await PasswordReset.findOneAndUpdate(
    { tokenHash: hashToken(body.token), usedAt: null, expiresAt: { $gt: new Date() } },
    { usedAt: new Date() }
  );
  if (!reset) throw new HttpError(400, "This reset link is invalid or has expired. Request a new one.");
  const user = await User.findById(reset.user);
  if (!user) throw new HttpError(400, "This reset link is invalid or has expired.");
  user.passwordHash = await User.hashPassword(body.password);
  await user.save();
  await Session.deleteMany({ user: user._id });
  res.json({ ok: true });
});

router.delete("/me", requireAuth, limiter, async (req, res) => {
  const body = parse(z.object({ password: z.string().min(1) }), req.body, "Enter your password to confirm.");
  const user = await User.findById(req.userId).select("+passwordHash");
  if (!user || !(await user.verifyPassword(body.password))) throw new HttpError(400, "Password is incorrect.", { password: ["Password is incorrect."] });
  const owner = user._id;
  for (const run of await GenerationRun.find({ owner, active: true }, { _id: 1 })) await cancelRun(run._id);
  await Promise.all([
    Project.deleteMany({ owner }), Revision.deleteMany({ owner }), GenerationRun.deleteMany({ owner }), CodeEdit.deleteMany({ owner }), CodeRun.deleteMany({ owner }),
    ChangeRequest.deleteMany({ owner }), IdempotencyKey.deleteMany({ owner }), Activity.deleteMany({ owner }), Session.deleteMany({ user: owner }), PasswordReset.deleteMany({ user: owner })
  ]);
  await user.deleteOne();
  clearCookies(res);
  res.json({ ok: true });
});

export default router;
