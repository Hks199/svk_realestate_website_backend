import Joi from "joi";
import { PROJECT_CATEGORIES, PROJECT_STATUSES, RERA_STATUSES } from "../constants/index.js";
import { atLeast, csvOf, mediaUrl, pagination, searchText, slug } from "./common.validator.js";

export const PROJECT_SORTS = ["featured", "newest", "price_asc", "price_desc", "possession"] as const;

export const listProjectsQuery = Joi.object({
  ...pagination,
  category: csvOf(PROJECT_CATEGORIES),
  status: csvOf(PROJECT_STATUSES),
  city: Joi.string().trim().max(80),
  locality: Joi.string().trim().max(120),
  minPrice: Joi.number().min(0),
  maxPrice: atLeast("minPrice"),
  featured: Joi.boolean(),
  q: searchText,
  /** "lng,lat": sorts by distance and limits to radiusKm. */
  near: Joi.string()
    .pattern(/^-?\d{1,3}(\.\d+)?,-?\d{1,2}(\.\d+)?$/)
    .messages({ "string.pattern.base": 'must be "longitude,latitude"' }),
  radiusKm: Joi.number().min(1).max(200).default(25),
  sort: Joi.string()
    .valid(...PROJECT_SORTS)
    .default("featured"),
  /** Admin only: include drafts. */
  includeDrafts: Joi.boolean().default(false),
});

const configuration = Joi.object({
  label: Joi.string().trim().max(60).required(),
  areaMin: Joi.number().min(0),
  areaMax: atLeast("areaMin"),
  priceFrom: Joi.number().min(0),
});

const fields = {
  slug,
  name: Joi.string().trim().min(2).max(120),
  tagline: Joi.string().trim().max(160).allow(""),
  category: Joi.string().valid(...PROJECT_CATEGORIES),
  status: Joi.string().valid(...PROJECT_STATUSES),
  location: Joi.object({
    address: Joi.string().trim().max(240).allow(""),
    locality: Joi.string().trim().max(120).required(),
    city: Joi.string().trim().max(80).default("Raipur"),
    state: Joi.string().trim().max(80).default("Chhattisgarh"),
    pincode: Joi.string().pattern(/^\d{6}$/),
    geo: Joi.object({
      type: Joi.string().valid("Point").default("Point"),
      coordinates: Joi.array()
        .ordered(Joi.number().min(-180).max(180).required(), Joi.number().min(-90).max(90).required())
        .length(2)
        .required(),
    }),
  }),
  price: Joi.object({
    min: Joi.number().min(0),
    max: atLeast("min"),
    label: Joi.string().trim().max(60),
  }),
  configurationLabel: Joi.string().trim().max(80),
  configurations: Joi.array().items(configuration).max(20),
  area: Joi.object({
    min: Joi.number().min(0),
    max: atLeast("min"),
    unit: Joi.string().trim().max(20).default("sq. ft."),
  }),
  inventory: Joi.object({
    total: Joi.number().integer().min(0),
    available: Joi.number().integer().min(0).when("total", { is: Joi.exist(), then: Joi.number().max(Joi.ref("total")) }),
    unitLabel: Joi.string().trim().max(40),
  }),
  possession: Joi.object({ date: Joi.date().iso(), label: Joi.string().trim().max(60) }),
  rera: Joi.object({
    number: Joi.string().trim().max(60).allow(""),
    status: Joi.string().valid(...RERA_STATUSES),
  }),
  media: Joi.object({
    cover: mediaUrl.required(),
    gallery: Joi.array().items(mediaUrl).max(30).default([]),
    brochure: mediaUrl,
    video: mediaUrl,
    tour360: mediaUrl,
  }),
  description: Joi.string().trim().min(20).max(5000),
  highlights: Joi.array().items(Joi.string().trim().max(160)).max(20),
  amenities: Joi.array().items(Joi.string().trim().max(80)).max(60),
  isFeatured: Joi.boolean(),
  isPublished: Joi.boolean(),
  sortOrder: Joi.number().integer().min(0).max(10_000),
  seo: Joi.object({
    title: Joi.string().trim().max(70),
    description: Joi.string().trim().max(170),
  }),
};

export const createProjectSchema = Joi.object(fields).fork(
  ["name", "category", "status", "location", "media", "description"],
  (s) => s.required(),
);

export const updateProjectSchema = Joi.object(fields).min(1);

export const inventorySchema = Joi.object({
  available: Joi.number().integer().min(0).required(),
});
