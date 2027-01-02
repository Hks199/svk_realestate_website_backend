import Joi from "joi";
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from "../models/auditLog.model.js";
import { MEDIA_KINDS } from "../models/media.model.js";
import { dateRange, email, mediaUrl, objectId, pagination, phone, searchText, url } from "./common.validator.js";

/* ───────────── Site settings ───────────── */

/** A link the website may render: an internal path ("/solar#residential") or an http(s) URL. */
const link = Joi.alternatives().try(
  Joi.string()
    .trim()
    .pattern(/^\/[\w\-./#?=&]*$/)
    .max(200),
  url,
);

/** Social profile: a real URL, or empty / "#" while you have none. */
const socialLink = Joi.alternatives().try(url, Joi.string().valid("", "#"));

/**
 * The map is rendered in an <iframe>, so only Google Maps embeds are accepted:
 * an arbitrary URL there would let anyone with panel access frame any site.
 */
const mapEmbed = Joi.string()
  .trim()
  .max(1000)
  .pattern(/^https:\/\/(www\.)?google\.[a-z.]+\/maps(\/embed)?\?/)
  .allow("")
  .messages({ "string.pattern.base": "must be a Google Maps embed link (https://www.google.com/maps/embed?…)" });

const icon = Joi.string()
  .trim()
  .max(40)
  .pattern(/^[A-Za-z0-9]+$/)
  .messages({ "string.pattern.base": "must be an icon name such as ShieldCheck" });

/** A downloadable PDF (brochure, rate card): uploaded to the media library (S3), or a link. Empty hides its button. */
const pdfDownload = Joi.object({
  url: mediaUrl
    .allow("")
    .custom((v: string, h) => (v === "" || /\.pdf($|[?#])/i.test(v) ? v : h.error("any.invalid")))
    .messages({ "any.invalid": "must be a PDF file" }),
  label: Joi.string().trim().min(2).max(40).allow(""),
});

const sections = {
  company: Joi.object({
    name: Joi.string().trim().min(2).max(60).required(),
    fullName: Joi.string().trim().min(2).max(120).required(),
    tagline: Joi.string().trim().max(160).allow(""),
    description: Joi.string().trim().max(600).allow(""),
    founded: Joi.number().integer().min(1900).max(2100),
    logo: mediaUrl.allow(""),
  }),
  contact: Joi.object({
    phone: phone.required(),
    whatsapp: phone.allow(""),
    email: email.allow(""),
    address: Joi.string().trim().max(300).allow(""),
    hours: Joi.string().trim().max(120).allow(""),
    mapEmbed,
  }),
  socials: Joi.object({
    facebook: socialLink,
    instagram: socialLink,
    linkedin: socialLink,
    youtube: socialLink,
    x: socialLink,
  }),
  stats: Joi.array()
    .items(
      Joi.object({
        value: Joi.number().min(0).max(1e9).required(),
        suffix: Joi.string().trim().max(6).allow(""),
        label: Joi.string().trim().min(2).max(60).required(),
        decimals: Joi.number().integer().min(0).max(2),
      }),
    )
    .max(8),
  heroSlides: Joi.array()
    .items(
      Joi.object({
        key: Joi.string()
          .trim()
          .lowercase()
          .pattern(/^[a-z0-9-]+$/)
          .max(40)
          .required(),
        service: Joi.string().trim().min(2).max(40).required(),
        eyebrow: Joi.string().trim().max(80).allow(""),
        title: Joi.string().trim().min(3).max(140).required(),
        text: Joi.string().trim().max(300).allow(""),
        href: link.required(),
        cta: Joi.string().trim().min(2).max(40).required(),
        video: mediaUrl.allow(""),
        poster: mediaUrl.allow(""),
        isActive: Joi.boolean().default(true),
      }),
    )
    .max(10)
    .unique("key")
    .messages({ "array.unique": "each slide needs a different key" }),
  whyUs: Joi.array()
    .items(
      Joi.object({
        icon: icon.required(),
        title: Joi.string().trim().min(2).max(80).required(),
        text: Joi.string().trim().max(300).allow(""),
      }),
    )
    .max(12),
  process: Joi.array()
    .items(
      Joi.object({
        title: Joi.string().trim().min(2).max(60).required(),
        text: Joi.string().trim().max(200).allow(""),
      }),
    )
    .max(10),
  partners: Joi.array().items(Joi.string().trim().min(1).max(60)).max(40).unique(),
  seo: Joi.object({
    title: Joi.string().trim().max(70).allow(""),
    description: Joi.string().trim().max(170).allow(""),
    keywords: Joi.array().items(Joi.string().trim().max(40)).max(20).default([]),
    ogImage: mediaUrl.allow(""),
  }),
  brochure: pdfDownload,
  rateCard: pdfDownload,
};

export const SITE_SECTIONS = Object.keys(sections) as (keyof typeof sections)[];

/** Send any subset of sections; each section you send replaces the stored one. */
export const updateSiteSchema = Joi.object(sections).min(1);

/* ───────────── Media ───────────── */

const folder = Joi.string()
  .trim()
  .lowercase()
  .pattern(/^[a-z0-9-]{1,40}$/)
  .messages({ "string.pattern.base": "must contain only lowercase letters, numbers and hyphens" });

export const uploadMediaBody = Joi.object({
  folder: folder.default("general"),
  alt: Joi.string().trim().max(200).allow(""),
});

export const listMediaQuery = Joi.object({
  ...pagination,
  limit: pagination.limit.default(24),
  kind: Joi.string().valid(...MEDIA_KINDS),
  folder,
  q: searchText,
});

export const updateMediaSchema = Joi.object({
  alt: Joi.string().trim().max(200).allow(""),
  folder,
}).min(1);

export const deleteMediaQuery = Joi.object({
  /** Delete even if the website still uses the file. */
  force: Joi.boolean().default(false),
});

/* ───────────── Audit log ───────────── */

export const listAuditQuery = Joi.object({
  ...pagination,
  limit: pagination.limit.default(30),
  entity: Joi.string().valid(...AUDIT_ENTITIES),
  action: Joi.string().valid(...AUDIT_ACTIONS),
  actor: objectId,
  entityId: Joi.string().trim().max(40),
  ...dateRange,
});
