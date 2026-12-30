import Joi from "joi";
import {
  LEAD_PRIORITIES,
  LEAD_STATUSES,
  LEAD_TYPES,
  SOLAR_SEGMENTS,
  SOLAR_SYSTEM_TYPES,
  VISIT_SLOTS,
} from "../constants/index.js";
import { calc } from "../services/solar.service.js";
import { csvOf, dateRange, email, objectId, pagination, personName, phone, searchText, slug } from "./common.validator.js";

/* ───────────── Public forms ───────────── */

const utmField = Joi.string().trim().max(100);

/** Fields every public form shares. `website` is a honeypot: humans never see or fill it. */
export const contactFields = {
  name: personName.required(),
  phone: phone.required(),
  email: email.allow(""),
  projectSlug: slug,
  source: Joi.object({
    page: Joi.string().trim().max(200),
    referrer: Joi.string().trim().max(300).allow(""),
    utm: Joi.object({
      source: utmField,
      medium: utmField,
      campaign: utmField,
      term: utmField,
      content: utmField,
    }),
  }),
  consent: Joi.object({ contact: Joi.boolean().default(true), whatsapp: Joi.boolean().default(false) }),
  website: Joi.string().allow("").max(200),
};

/** Matches the website's ContactForm: name, phone, email, interest, message. */
export const enquirySchema = Joi.object({
  ...contactFields,
  interest: Joi.string().trim().max(120).allow(""),
  message: Joi.string().trim().max(2000).allow(""),
});

export const siteVisitSchema = Joi.object({
  ...contactFields,
  projectSlug: slug.required(),
  preferredDate: Joi.date()
    .iso()
    .min("now")
    .custom((value: Date, helpers) =>
      // Evaluated per request (a static .max() would be frozen at server start).
      value.getTime() > Date.now() + 120 * 864e5 ? helpers.error("date.max") : value,
    )
    .required()
    .messages({ "date.min": "must be a future date", "date.max": "must be within the next 4 months" }),
  timeSlot: Joi.string()
    .valid(...VISIT_SLOTS)
    .default("morning"),
  visitors: Joi.number().integer().min(1).max(20).default(2),
  message: Joi.string().trim().max(2000).allow(""),
});

export const solarQuoteSchema = Joi.object({
  ...contactFields,
  segment: Joi.string()
    .valid(...SOLAR_SEGMENTS)
    .required(),
  monthlyBill: Joi.number()
    .required()
    .when("segment", {
      is: "commercial",
      then: Joi.number().min(calc.commercial.min).max(calc.commercial.max * 5),
      otherwise: Joi.number().min(calc.residential.min).max(calc.residential.max * 5),
    }),
  roofAreaSqft: Joi.number().min(50).max(2_000_000),
  systemType: Joi.string()
    .valid(...SOLAR_SYSTEM_TYPES)
    .default("on-grid"),
  city: Joi.string().trim().max(80),
  message: Joi.string().trim().max(2000).allow(""),
});

export const callbackSchema = Joi.object({
  ...contactFields,
  interest: Joi.string().trim().max(120).allow(""),
});

/** Solar calculator (no contact details: the website shows the estimate live). */
export const solarEstimateQuery = Joi.object({
  segment: Joi.string()
    .valid(...SOLAR_SEGMENTS)
    .required(),
  monthlyBill: Joi.number().min(100).max(10_000_000).required(),
});

/* ───────────── Admin ───────────── */

export const LEAD_SORTS = ["newest", "oldest", "follow_up", "priority"] as const;

export const listLeadsQuery = Joi.object({
  ...pagination,
  limit: pagination.limit.default(20),
  status: csvOf(LEAD_STATUSES),
  type: csvOf(LEAD_TYPES),
  priority: csvOf(LEAD_PRIORITIES),
  /** "me", "unassigned" or a user id. */
  assignedTo: Joi.alternatives(Joi.string().valid("me", "unassigned"), objectId),
  project: objectId,
  q: searchText,
  followUpDue: Joi.boolean(),
  ...dateRange,
  sort: Joi.string()
    .valid(...LEAD_SORTS)
    .default("newest"),
});

export const updateLeadSchema = Joi.object({
  status: Joi.string().valid(...LEAD_STATUSES),
  priority: Joi.string().valid(...LEAD_PRIORITIES),
  assignedTo: objectId.allow(null),
  followUpAt: Joi.date().iso().allow(null),
  lostReason: Joi.string()
    .trim()
    .max(300)
    .when("status", { is: "lost", then: Joi.required() }),
  scheduledVisitAt: Joi.date().iso(),
  note: Joi.string().trim().max(2000),
}).min(1);

export const addActivitySchema = Joi.object({
  kind: Joi.string().valid("note", "call").default("note"),
  text: Joi.string().trim().min(1).max(2000).required(),
});

export const bulkAssignSchema = Joi.object({
  ids: Joi.array().items(objectId.required()).min(1).max(200).unique().required(),
  assignedTo: objectId.allow(null).required(),
});

export const exportLeadsQuery = Joi.object({
  status: csvOf(LEAD_STATUSES),
  type: csvOf(LEAD_TYPES),
  ...dateRange,
});
