import type { Request, Response } from "express";
import { ipKeyGenerator, rateLimit, type Options } from "express-rate-limit";
import { env } from "../config/env.js";
import { verifyAccessToken } from "../utils/jwt.js";

/*
 * In-memory store: fine for a single instance. When running several instances,
 * plug in a shared store (e.g. rate-limit-redis) via the `store` option.
 */
const handler: Options["handler"] = (_req: Request, res: Response, _next, options) => {
  res.status(options.statusCode).json({
    success: false,
    error: { code: "TOO_MANY_REQUESTS", message: options.message as string },
  });
};

const base = {
  standardHeaders: "draft-8" as const,
  legacyHeaders: false,
  handler,
  skip: () => env.isTest,
};

/** True only for a genuine, unexpired staff token (a made-up header does not count). */
function hasValidStaffToken(req: Request) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return false;
  try {
    verifyAccessToken(header.slice(7));
    return true;
  } catch {
    return false;
  }
}

/**
 * Whole API: generous, stops scraping / floods. Signed-in staff are exempt: the admin
 * panel makes many calls and a whole office often shares one IP address.
 */
export const apiLimiter = rateLimit({
  ...base,
  skip: (req) => env.isTest || hasValidStaffToken(req),
  windowMs: 15 * 60 * 1000,
  limit: 600,
  message: "Too many requests, please slow down.",
});

/** Login / refresh: per IP + e-mail, slows down password guessing. */
export const authLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === "string" ? req.body.email.toLowerCase() : "";
    return `${ipKeyGenerator(req.ip ?? "")}:${email}`;
  },
  message: "Too many sign-in attempts. Please try again in 15 minutes.",
});

/** Public forms (enquiry, site visit, solar quote): stops spam bots. */
export const leadLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60 * 1000,
  limit: 8,
  message: "You have sent several requests already. Our team will call you shortly.",
});

/** Solar calculator is cheap but public: keep it from being hammered. */
export const calculatorLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: 60,
  message: "Too many calculations, please wait a minute.",
});

/** Media uploads: large bodies, so a tight cap per IP. */
export const uploadLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 120,
  message: "Too many uploads. Please wait a few minutes.",
});
