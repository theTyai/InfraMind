import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { Session } from "../models/index.js";
import { HttpError } from "../lib/http.js";

export const ACCESS_COOKIE = "im_access";
export const REFRESH_COOKIE = "im_refresh";

const baseCookie = () => ({ httpOnly: true, sameSite: "lax", secure: config.isProd });

export const hashToken = (t) => crypto.createHash("sha256").update(t).digest("hex");

export function signAccess(userId) {
  return jwt.sign({ sub: String(userId), typ: "access" }, config.jwtSecret, { expiresIn: `${config.ACCESS_TOKEN_TTL_MIN}m` });
}

/** Create a refresh session in MongoDB and set both cookies. `family` links it to the sign-in it continues. */
export async function startSession(res, user, userAgent = "", family = null) {
  const refresh = crypto.randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 864e5);
  await Session.create({ user: user._id, tokenHash: hashToken(refresh), userAgent: String(userAgent).slice(0, 300), expiresAt, family });
  setCookies(res, signAccess(user._id), refresh, expiresAt);
}

export function setCookies(res, access, refresh, refreshExpiresAt) {
  res.cookie(ACCESS_COOKIE, access, { ...baseCookie(), path: "/", maxAge: config.ACCESS_TOKEN_TTL_MIN * 60_000 });
  res.cookie(REFRESH_COOKIE, refresh, { ...baseCookie(), path: "/api/auth", expires: refreshExpiresAt });
}

export function clearCookies(res) {
  res.clearCookie(ACCESS_COOKIE, { ...baseCookie(), path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...baseCookie(), path: "/api/auth" });
}

function readAccess(req) {
  const token = req.cookies?.[ACCESS_COOKIE];
  if (!token) return null;
  try {
    const p = jwt.verify(token, config.jwtSecret);
    return p.typ === "access" ? p.sub : null;
  } catch {
    return null;
  }
}

export function requireAuth(req, _res, next) {
  const uid = readAccess(req);
  if (!uid) return next(new HttpError(401, "Your session has expired. Please sign in again."));
  req.userId = uid;
  next();
}

export function optionalAuth(req, _res, next) {
  const uid = readAccess(req);
  if (uid) req.userId = uid;
  next();
}
