import Joi from "joi";
import { ESTIMATOR_LIMITS as L, MATERIAL_ID_PATTERN, PACKAGE_ID_PATTERN } from "../constants/index.js";
import { dateRange, pagination, searchText } from "./common.validator.js";
import { contactFields } from "./lead.validator.js";

const packageId = Joi.string()
  .trim()
  .uppercase()
  .pattern(PACKAGE_ID_PATTERN)
  .messages({ "string.pattern.base": "must be a package ID such as GF-B" });

const materialId = Joi.string()
  .trim()
  .uppercase()
  .pattern(MATERIAL_ID_PATTERN)
  .messages({ "string.pattern.base": "must be capital letters and digits, e.g. TMT" });

const t = (max: number) => Joi.string().trim().max(max);

export const packageParam = Joi.object({ packageId: packageId.required() });
export const tokenParam = Joi.object({
  token: Joi.string()
    .pattern(/^[\w-]{20,40}$/)
    .required(),
});

/* ───────────── Public ───────────── */

/** A visitor's quotation. Prices are computed on the server from packageId, area and choices. */
export const createQuoteSchema = Joi.object({
  ...contactFields,
  packageId: packageId.required(),
  area: Joi.number().greater(0).max(L.maxArea).precision(2).required().messages({
    "number.greater": "enter the built-up area in sq ft (more than 0)",
  }),
  /** { TMT: 3, CEM: 2 }: material id → option number. Materials not listed stay on option 1. */
  choices: Joi.object()
    .pattern(MATERIAL_ID_PATTERN, Joi.number().integer().min(1).max(99))
    .max(L.materialsPerPackage)
    .default({}),
  city: t(80).allow(""),
  message: t(1000).allow(""),
});

/* ───────────── Admin ───────────── */

const option = Joi.object({
  optionNo: Joi.number().integer().min(1).max(99).required(),
  code: t(30).required(),
  name: t(200).required(),
  specification: t(400).allow(""),
  extra: Joi.number().min(0).max(L.maxRate).required(),
});

const material = Joi.object({
  materialId: materialId.required(),
  name: t(120).required(),
  section: t(80).required(),
  options: Joi.array().items(option).min(1).max(L.optionsPerMaterial).required(),
});

const scopeItem = Joi.object({
  scopeId: t(40).allow(""),
  section: t(80).required(),
  item: t(160).required(),
  description: t(600).allow(""),
  includedText: t(600).allow(""),
  note: t(300).allow(""),
  materialId: materialId.allow(""),
});

export const updatePackageSchema = Joi.object({
  name: t(120),
  tagline: t(120).allow(""),
  bestFor: t(300).allow(""),
  rate: Joi.number().integer().min(1).max(L.maxRate),
  isPublished: Joi.boolean(),
  materials: Joi.array().items(material).max(L.materialsPerPackage),
  scope: Joi.array().items(scopeItem).max(L.scopePerPackage),
}).min(1);

const labels = Joi.array().items(t(60)).max(20).default([]);

export const updateSettingsSchema = Joi.object({
  disclaimer: t(400),
  quoteValidityDays: Joi.number().integer().min(1).max(365),
  extraCharges: Joi.array()
    .items(
      Joi.object({
        work: t(160).required(),
        detail: t(300).allow(""),
        unit: t(30).allow(""),
        rate: Joi.number().min(0).max(100_000_000).allow(null),
        rateText: t(60).allow(""),
        appliesTo: labels,
      }),
    )
    .max(L.extraCharges),
  termGroups: Joi.array()
    .items(
      Joi.object({
        title: t(160).required(),
        appliesTo: labels,
        items: Joi.array()
          .items(Joi.object({ title: t(160).required(), text: t(1000).required() }))
          .max(L.termsPerGroup)
          .required(),
      }),
    )
    .max(L.termGroups),
}).min(1);

export const importQuery = Joi.object({
  /** preview: check the file and show what would change. apply: save it. */
  mode: Joi.string().valid("preview", "apply").default("preview"),
});

export const listQuotationsQuery = Joi.object({
  ...pagination,
  limit: pagination.limit.default(20),
  q: searchText,
  packageId,
  ...dateRange,
});
