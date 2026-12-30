import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";
import type { Role } from "../constants/index.js";

const ISSUER = "sunvika-api";
const AUDIENCE = "sunvika-admin";
const ALGORITHM = "HS256" as const;

export interface AccessPayload {
  sub: string;
  role: Role;
  /** The account's tokenVersion when issued: a password reset, sign-out-everywhere or deactivation ends it at once. */
  ver: number;
}
export interface RefreshPayload {
  sub: string;
  ver: number;
}

const sign = (payload: object, secret: string, expiresIn: string) =>
  jwt.sign(payload, secret, {
    algorithm: ALGORITHM,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: expiresIn as SignOptions["expiresIn"],
  });

const verify = <T>(token: string, secret: string) =>
  jwt.verify(token, secret, { algorithms: [ALGORITHM], issuer: ISSUER, audience: AUDIENCE }) as T &
    jwt.JwtPayload;

export const signAccessToken = (p: AccessPayload) => sign(p, env.jwt.accessSecret, env.jwt.accessTtl);
export const signRefreshToken = (p: RefreshPayload) => sign(p, env.jwt.refreshSecret, env.jwt.refreshTtl);
export const verifyAccessToken = (t: string) => verify<AccessPayload>(t, env.jwt.accessSecret);
export const verifyRefreshToken = (t: string) => verify<RefreshPayload>(t, env.jwt.refreshSecret);

/** "15m" / "7d" / "3600" → milliseconds (used for cookie maxAge). */
export function ttlToMs(ttl: string): number {
  const m = /^(\d+)\s*(s|m|h|d)?$/.exec(ttl.trim());
  if (!m) return 0;
  const n = Number(m[1]);
  const unit = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[(m[2] ?? "s") as "s" | "m" | "h" | "d"];
  return n * unit;
}
