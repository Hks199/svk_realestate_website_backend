import type { NextFunction, Request, Response } from "express";
import { FilterXSS } from "xss";

/**
 * Two layers of input hygiene applied to body, query and params:
 *  1. NoSQL-injection guard: drops any key that starts with "$" or contains "."
 *     (e.g. { "email": { "$gt": "" } } or { "role.$": … }).
 *  2. XSS guard: strips every HTML tag from strings. The API stores plain text only;
 *     the frontend escapes on render as a second line of defence.
 */
const xss = new FilterXSS({
  whiteList: {},
  stripIgnoreTag: true,
  stripIgnoreTagBody: ["script", "style", "iframe", "object", "embed"],
});

/** Plain text only: for text that reaches the database without passing through a request body (e.g. an Excel import). */
export const stripTags = (value: string) => (value.includes("<") ? xss.process(value) : value);

const MAX_DEPTH = 10;
/** Secrets are hashed, never rendered: altering them would silently change the user's password. */
const RAW_KEYS = new Set(["password", "currentPassword", "newPassword"]);

function clean(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return undefined;
  if (typeof value === "string") return value.includes("<") ? xss.process(value) : value;
  if (Array.isArray(value)) return value.map((v) => clean(v, depth + 1));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      if (key.startsWith("$") || key.includes(".") || key === "__proto__" || key === "constructor") continue;
      out[key] = RAW_KEYS.has(key) && typeof v === "string" ? v : clean(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Express 5 exposes req.query as a getter, so it is replaced with an own property. */
export const setQuery = (req: Request, value: unknown) =>
  Object.defineProperty(req, "query", { value, writable: true, configurable: true, enumerable: true });

/**
 * HTTP Parameter Pollution guard (what the `hpp` package does, which cannot write to
 * Express 5's read-only req.query): "?sort=a&sort=b" collapses to the last value, except
 * for keys that legitimately accept several values (multi-select filters).
 */
const MULTI_VALUE_KEYS = new Set(["category", "status", "type", "priority"]);

function collapseDuplicates(query: Record<string, unknown>) {
  for (const [key, v] of Object.entries(query)) {
    if (Array.isArray(v) && !MULTI_VALUE_KEYS.has(key)) query[key] = v.at(-1);
  }
  return query;
}

export function sanitizeInput(req: Request, _res: Response, next: NextFunction) {
  if (req.body && typeof req.body === "object") req.body = clean(req.body);
  if (req.params) req.params = clean(req.params) as Request["params"];
  setQuery(req, collapseDuplicates(clean(req.query) as Record<string, unknown>));
  next();
}
