import { Schema, model, type HydratedDocument, type Types } from "mongoose";
import { MATERIAL_ID_PATTERN, PACKAGE_ID_PATTERN } from "../constants/index.js";

/**
 * Construction cost estimator, imported from the estimator Excel file
 * ("12 Packages", "Options Data", "Scope Data", "Extra Charges", "Terms").
 *
 * One document per package with its materials, options and scope EMBEDDED:
 * the website loads a whole package (≈90 options, ≈40 scope items) in a single
 * indexed read, and an import replaces a package atomically. The arrays are
 * bounded by ESTIMATOR_LIMITS, so documents stay far below the 16 MB limit.
 *
 * Calculation (from the estimator brief):
 *   final rate per sq ft = package rate + Σ extra of each selected option
 *   total                = final rate × built-up area
 * Option 1 of every material is the included one (extra 0), so a package
 * with nothing changed costs exactly its rate.
 */
export interface IEstimatorOption {
  optionNo: number;
  code: string;
  name: string;
  specification?: string;
  /** ₹ per sq ft added on top of the package rate. 0 = included / same rate. */
  extra: number;
}

export interface IEstimatorMaterial {
  materialId: string;
  name: string;
  section: string;
  options: IEstimatorOption[];
}

export interface IScopeItem {
  scopeId?: string;
  section: string;
  item: string;
  description?: string;
  /** What this package includes. For an item tied to a material, the included option. */
  includedText?: string;
  note?: string;
  /** Links the row to a material, so the website can show the option the customer picked. */
  materialId?: string;
}

export interface IEstimatorPackage {
  packageId: string;
  /** Long category name, e.g. "Grey + Finishing". */
  category: string;
  /** Short name used in package names and the "Applies to" columns, e.g. "Grey + Finish". */
  categoryLabel: string;
  categoryKey: string;
  categoryOrder: number;
  tier: string;
  name: string;
  rate: number;
  tagline?: string;
  bestFor?: string;
  order: number;
  isPublished: boolean;
  materials: IEstimatorMaterial[];
  scope: IScopeItem[];
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type EstimatorPackageDocument = HydratedDocument<IEstimatorPackage>;

const text = (max: number, required = false) => ({ type: String, trim: true, maxlength: max, required });

const optionSchema = new Schema<IEstimatorOption>(
  {
    optionNo: { type: Number, required: true, min: 1, max: 99 },
    code: text(30, true),
    name: text(200, true),
    specification: text(400),
    extra: { type: Number, required: true, min: 0, max: 1_000_000 },
  },
  { _id: false },
);

const materialSchema = new Schema<IEstimatorMaterial>(
  {
    materialId: { type: String, required: true, match: MATERIAL_ID_PATTERN },
    name: text(120, true),
    section: text(80, true),
    options: { type: [optionSchema], default: [] },
  },
  { _id: false },
);

const scopeSchema = new Schema<IScopeItem>(
  {
    scopeId: text(40),
    section: text(80, true),
    item: text(160, true),
    description: text(600),
    includedText: text(600),
    note: text(300),
    materialId: { type: String, match: MATERIAL_ID_PATTERN },
  },
  { _id: false },
);

const packageSchema = new Schema<IEstimatorPackage>(
  {
    packageId: { type: String, required: true, unique: true, match: PACKAGE_ID_PATTERN },
    category: text(80, true),
    categoryLabel: text(60, true),
    categoryKey: text(80, true),
    categoryOrder: { type: Number, default: 0 },
    tier: text(40, true),
    name: text(120, true),
    rate: { type: Number, required: true, min: 1, max: 1_000_000 },
    tagline: text(120),
    bestFor: text(300),
    order: { type: Number, default: 0 },
    isPublished: { type: Boolean, default: true },
    materials: { type: [materialSchema], default: [] },
    scope: { type: [scopeSchema], default: [] },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

// Website: published packages in category, then tier order.
packageSchema.index({ isPublished: 1, categoryOrder: 1, order: 1 });

export const EstimatorPackage = model<IEstimatorPackage>("EstimatorPackage", packageSchema, "estimator_packages");

/* ───────────── Settings: extra charges, terms and wording (one document) ───────────── */

export interface IExtraCharge {
  work: string;
  detail?: string;
  unit?: string;
  /** ₹ per unit. Empty when the rate is given on quote. */
  rate?: number | null;
  /** Shown instead of a rate, e.g. "On quote". */
  rateText?: string;
  /** Category labels this charge applies to (e.g. "Grey", "Villa"). Empty = all. */
  appliesTo: string[];
}

export interface ITermGroup {
  title: string;
  /** Category labels these terms are shown for. Empty = all. */
  appliesTo: string[];
  items: { title: string; text: string }[];
}

export interface IEstimatorSettings {
  key: "main";
  disclaimer: string;
  quoteValidityDays: number;
  extraCharges: IExtraCharge[];
  termGroups: ITermGroup[];
  lastImport?: {
    at: Date;
    by?: Types.ObjectId;
    byName?: string;
    fileName?: string;
    packages: number;
    materials: number;
    options: number;
    scope: number;
  };
  updatedBy?: Types.ObjectId;
  updatedAt: Date;
}

const settingsSchema = new Schema<IEstimatorSettings>(
  {
    key: { type: String, enum: ["main"], default: "main", unique: true },
    disclaimer: text(400),
    quoteValidityDays: { type: Number, min: 1, max: 365, default: 15 },
    extraCharges: {
      type: [
        new Schema<IExtraCharge>(
          {
            work: text(160, true),
            detail: text(300),
            unit: text(30),
            rate: { type: Number, min: 0, max: 100_000_000, default: null },
            rateText: text(60),
            appliesTo: { type: [text(60)], default: [] },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    termGroups: {
      type: [
        new Schema<ITermGroup>(
          {
            title: text(160, true),
            appliesTo: { type: [text(60)], default: [] },
            items: {
              type: [new Schema({ title: text(160, true), text: text(1000, true) }, { _id: false })],
              default: [],
            },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    lastImport: {
      type: new Schema(
        {
          at: Date,
          by: { type: Schema.Types.ObjectId, ref: "User" },
          byName: text(100),
          fileName: text(200),
          packages: Number,
          materials: Number,
          options: Number,
          scope: Number,
        },
        { _id: false },
      ),
      default: undefined,
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: { createdAt: false, updatedAt: true }, toJSON: { versionKey: false } },
);

export const EstimatorSettings = model<IEstimatorSettings>("EstimatorSettings", settingsSchema, "estimator_settings");
