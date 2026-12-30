import Joi from "joi";
import { SERVICE_CATEGORIES } from "../constants/index.js";
import { dateRange, mediaUrl, objectId, pagination, personName, slug } from "./common.validator.js";

/* ───────────── Services ───────────── */

const serviceFields = {
  slug,
  title: Joi.string().trim().min(2).max(100),
  category: Joi.string().valid(...SERVICE_CATEGORIES),
  summary: Joi.string().trim().min(10).max(400),
  description: Joi.string().trim().max(5000).allow(""),
  icon: Joi.string()
    .trim()
    .max(40)
    .pattern(/^[A-Za-z0-9]+$/),
  image: mediaUrl,
  href: Joi.string()
    .trim()
    .max(200)
    .pattern(/^\/[\w\-./#?=&]*$/),
  features: Joi.array().items(Joi.string().trim().max(160)).max(20),
  order: Joi.number().integer().min(0).max(1000),
  isActive: Joi.boolean(),
};

export const createServiceSchema = Joi.object(serviceFields).fork(["title", "category", "summary"], (s) =>
  s.required(),
);
export const updateServiceSchema = Joi.object(serviceFields).min(1);
export const listServicesQuery = Joi.object({
  category: Joi.string().valid(...SERVICE_CATEGORIES),
  includeInactive: Joi.boolean().default(false),
});

/* ───────────── Testimonials ───────────── */

const testimonialFields = {
  name: personName,
  role: Joi.string().trim().max(120).allow(""),
  quote: Joi.string().trim().min(10).max(1200),
  rating: Joi.number().integer().min(1).max(5),
  avatar: mediaUrl,
  project: objectId.allow(null),
  isPublished: Joi.boolean(),
  order: Joi.number().integer().min(0).max(1000),
};

export const createTestimonialSchema = Joi.object(testimonialFields).fork(["name", "quote"], (s) =>
  s.required(),
);
export const updateTestimonialSchema = Joi.object(testimonialFields).min(1);
export const listTestimonialsQuery = Joi.object({
  ...pagination,
  project: Joi.alternatives(objectId, slug),
  includeUnpublished: Joi.boolean().default(false),
});

/* ───────────── Dashboard ───────────── */

export const dashboardQuery = Joi.object({
  ...dateRange,
  granularity: Joi.string().valid("day", "week", "month").default("day"),
});
