import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Role } from "../constants/index.js";
import { User } from "../models/index.js";
import { ApiError } from "../utils/ApiError.js";
import { verifyAccessToken } from "../utils/jwt.js";

/**
 * Verifies the short-lived access token (Authorization: Bearer …) and loads the user,
 * so a deactivated account or a password change takes effect immediately.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
  if (!token) return next(ApiError.unauthorized());

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    const expired = err instanceof jwt.TokenExpiredError;
    return next(
      new ApiError(401, expired ? "Session expired" : "Invalid token", expired ? "TOKEN_EXPIRED" : "UNAUTHORIZED"),
    );
  }

  const user = await User.findById(payload.sub).select("+passwordChangedAt +tokenVersion name email role isActive").lean();
  if (!user || !user.isActive) return next(ApiError.unauthorized("Account is not active"));
  // Exact check: the version changes on a password reset, "sign out everywhere" and deactivation.
  if (typeof payload.ver === "number" && payload.ver !== user.tokenVersion) {
    return next(ApiError.unauthorized("Session ended, please sign in again"));
  }
  if (user.passwordChangedAt && payload.iat && user.passwordChangedAt.getTime() / 1000 > payload.iat + 1) {
    return next(ApiError.unauthorized("Password changed, please sign in again"));
  }

  req.user = { id: String(user._id), role: user.role, name: user.name, email: user.email };
  next();
}

/**
 * For public routes that show extra data to signed-in staff (e.g. draft projects).
 * A missing token means "anonymous"; a bad or expired token is rejected, so the client can refresh.
 */
export function optionalAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.headers.authorization) return next();
  return authenticate(req, res, next);
}

/** Role-based access control. Use after `authenticate`. */
export const authorize =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
    next();
  };
