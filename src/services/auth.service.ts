import bcrypt from "bcryptjs";
import { User, type UserDocument } from "../models/index.js";
import { ApiError } from "../utils/ApiError.js";
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../utils/jwt.js";

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser-not-a-real-password", 12);

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

const issueTokens = (user: Pick<UserDocument, "id" | "role" | "tokenVersion">): AuthTokens => ({
  accessToken: signAccessToken({ sub: user.id, role: user.role, ver: user.tokenVersion }),
  refreshToken: signRefreshToken({ sub: user.id, ver: user.tokenVersion }),
});

/** Same message for "no such user" and "wrong password": e-mail addresses cannot be enumerated. */
const INVALID = () => ApiError.unauthorized("Invalid email or password");

export async function login(email: string, password: string) {
  const user = await User.findOne({ email }).select("+password +failedLoginAttempts +lockUntil +tokenVersion");
  if (!user) {
    // Still spend bcrypt time so response timing does not reveal whether the account exists.
    await bcrypt.compare(password, DUMMY_HASH);
    throw INVALID();
  }
  if (user.isLocked()) {
    throw new ApiError(423, `Account locked after too many attempts. Try again in ${LOCK_MINUTES} minutes.`, "ACCOUNT_LOCKED");
  }

  const valid = await user.comparePassword(password);
  if (!valid) {
    const attempts = user.failedLoginAttempts + 1;
    await User.updateOne(
      { _id: user._id },
      attempts >= MAX_FAILED_LOGINS
        ? { $set: { failedLoginAttempts: 0, lockUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } }
        : { $set: { failedLoginAttempts: attempts } },
    );
    throw INVALID();
  }
  if (!user.isActive) throw ApiError.forbidden("Your account has been deactivated");

  await User.updateOne(
    { _id: user._id },
    { $set: { failedLoginAttempts: 0, lastLoginAt: new Date() }, $unset: { lockUntil: 1 } },
  );

  return { user: user.toJSON(), tokens: issueTokens(user) };
}

/** Rotates the refresh token. A token issued before logout / password change is rejected. */
export async function refresh(refreshToken: string | undefined) {
  if (!refreshToken) throw ApiError.unauthorized("Missing refresh token");
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw ApiError.unauthorized("Session expired, please sign in again");
  }
  const user = await User.findById(payload.sub).select("+tokenVersion");
  if (!user || !user.isActive || user.tokenVersion !== payload.ver) {
    throw ApiError.unauthorized("Session expired, please sign in again");
  }
  return { user: user.toJSON(), tokens: issueTokens(user) };
}

/** Signs the user out of every device by invalidating all refresh tokens. */
export async function logoutEverywhere(userId: string) {
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await User.findById(userId).select("+password +tokenVersion");
  if (!user) throw ApiError.notFound("User not found");
  if (!(await user.comparePassword(currentPassword))) {
    throw ApiError.badRequest("Current password is incorrect");
  }
  user.password = newPassword; // hashed + tokenVersion bumped in the pre-save hook
  await user.save();
  return issueTokens(user);
}

export async function getProfile(userId: string) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound("User not found");
  return user.toJSON();
}
