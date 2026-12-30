import Joi from "joi";
import { PAGINATION } from "../constants/index.js";

export const objectId = Joi.string()
  .hex()
  .length(24)
  .messages({ "string.hex": "must be a valid id", "string.length": "must be a valid id" });

export const slug = Joi.string()
  .lowercase()
  .pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(90)
  .messages({ "string.pattern.base": "must contain only lowercase letters, numbers and hyphens" });

/** Indian mobile / landline, typed any common way: "98765 43210", "+91-98765-43210", "0771 4000000". */
export const phone = Joi.string()
  .trim()
  .pattern(/^[0-9+\-\s()]{10,18}$/)
  .custom((value: string, helpers) => {
    const digits = value.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 13) return helpers.error("string.pattern.base");
    return value;
  })
  .messages({ "string.pattern.base": "must be a valid phone number" });

export const personName = Joi.string()
  .trim()
  .min(2)
  .max(100)
  .pattern(/^[\p{L}\p{M}.'\- ]+$/u)
  .messages({ "string.pattern.base": "must contain only letters" });

export const email = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(120);

export const url = Joi.string().trim().uri({ scheme: ["http", "https"] }).max(500);

/** Path or absolute URL for media (e.g. "/tour/arrival.jpg" or an image CDN URL). */
export const mediaUrl = Joi.alternatives().try(url, Joi.string().trim().pattern(/^\/[\w\-./]+$/).max(300));

export const pagination = {
  page: Joi.number().integer().min(1).max(10_000).default(1),
  limit: Joi.number().integer().min(1).max(PAGINATION.maxLimit).default(PAGINATION.defaultLimit),
};

export const searchText = Joi.string().trim().max(100);

/** Accepts "a,b" or ["a","b"] and returns a de-duplicated array of allowed values. */
export const csvOf = (allowed: readonly string[]) =>
  Joi.any().custom((value: unknown, helpers) => {
    const list = (Array.isArray(value) ? value : String(value).split(","))
      .map((s) => String(s).trim())
      .filter(Boolean);
    const bad = list.find((s) => !allowed.includes(s));
    if (bad) return helpers.message({ custom: `"${bad}" is not allowed. Use: ${allowed.join(", ")}` });
    return [...new Set(list)];
  });

export const idParam = Joi.object({ id: objectId.required() });
export const slugParam = Joi.object({ slug: slug.required() });
export const slugOrIdParam = Joi.object({ idOrSlug: Joi.alternatives(objectId, slug).required() });

/**
 * Number that must be ≥ a sibling field, but only when that sibling is present
 * (a bare `.min(Joi.ref(x))` fails when x is omitted).
 */
export const atLeast = (sibling: string) =>
  Joi.number().min(0).when(sibling, { is: Joi.exist(), then: Joi.number().min(Joi.ref(sibling)) });

/** Date range used by reports: defaults to the last 30 days. */
export const dateRange = {
  from: Joi.date().iso(),
  to: Joi.date().iso().when("from", { is: Joi.exist(), then: Joi.date().min(Joi.ref("from")) }),
};
