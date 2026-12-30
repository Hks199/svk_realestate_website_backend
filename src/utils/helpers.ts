import { createHash } from "node:crypto";
import { env } from "../config/env.js";

/** "Aurum Heights, Raipur!" → "aurum-heights-raipur" */
export const slugify = (input: string) =>
  input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

/**
 * Normalises Indian phone numbers to E.164 (+91XXXXXXXXXX) so duplicates are detected
 * regardless of how the visitor typed them ("098765 43210", "+91-98765-43210" …).
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return `+${digits}`;
}

/** One-way salted hash: lets us rate-limit / spot abuse without storing personal IP addresses. */
export const hashIp = (ip: string | undefined) =>
  ip ? createHash("sha256").update(`${env.ipHashSalt}:${ip}`).digest("hex").slice(0, 32) : undefined;

/** Escape user text before using it inside a RegExp. */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "₹ 68 L" style label for an INR amount. */
export function formatInr(amount: number): string {
  if (amount >= 1e7) return `₹ ${trim(amount / 1e7)} Cr`;
  if (amount >= 1e5) return `₹ ${trim(amount / 1e5)} L`;
  return `₹ ${amount.toLocaleString("en-IN")}`;
}
const trim = (n: number) => Number(n.toFixed(2)).toString();

export const pick = <T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Pick<T, K> => {
  const out = {} as Pick<T, K>;
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
};
