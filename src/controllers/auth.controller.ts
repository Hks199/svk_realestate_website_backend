import type { CookieOptions, Request, Response } from "express";
import { env } from "../config/env.js";
import * as authService from "../services/auth.service.js";
import { ok } from "../utils/response.js";
import { ttlToMs } from "../utils/jwt.js";

export const REFRESH_COOKIE = "svk_rt";

/** Refresh token lives in an httpOnly cookie scoped to the auth routes: unreadable by JS (XSS-safe). */
const refreshCookie = (): CookieOptions => ({
  httpOnly: true,
  secure: env.cookie.secure,
  sameSite: "strict",
  path: "/api/v1/auth",
  maxAge: ttlToMs(env.jwt.refreshTtl),
  ...(env.cookie.domain ? { domain: env.cookie.domain } : {}),
});

const sendSession = (res: Response, data: Awaited<ReturnType<typeof authService.login>>, message?: string) => {
  res.cookie(REFRESH_COOKIE, data.tokens.refreshToken, refreshCookie());
  return ok(
    res,
    { user: data.user, accessToken: data.tokens.accessToken, expiresIn: env.jwt.accessTtl },
    message ? { message } : {},
  );
};

export async function login(req: Request, res: Response) {
  const { email, password } = req.body as { email: string; password: string };
  sendSession(res, await authService.login(email, password), "Signed in");
}

export async function refresh(req: Request, res: Response) {
  const token = (req.cookies?.[REFRESH_COOKIE] as string | undefined) ?? (req.body?.refreshToken as string | undefined);
  sendSession(res, await authService.refresh(token));
}

export async function logout(req: Request, res: Response) {
  if (req.user) await authService.logoutEverywhere(req.user.id);
  const { maxAge: _maxAge, ...opts } = refreshCookie();
  res.clearCookie(REFRESH_COOKIE, opts);
  ok(res, null, { message: "Signed out" });
}

export async function me(req: Request, res: Response) {
  ok(res, await authService.getProfile(req.user!.id));
}

export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string };
  const tokens = await authService.changePassword(req.user!.id, currentPassword, newPassword);
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, refreshCookie());
  ok(res, { accessToken: tokens.accessToken }, { message: "Password updated. Other devices have been signed out." });
}
