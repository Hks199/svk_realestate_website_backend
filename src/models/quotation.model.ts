import { Schema, model, type HydratedDocument, type Types } from "mongoose";
import type { IExtraCharge, IScopeItem, ITermGroup } from "./estimator.model.js";

/**
 * A quotation a visitor generated with the website estimator.
 *
 * It is a SNAPSHOT: package, rates, chosen options, scope, extra charges and terms are
 * copied in at the moment it is made. Re-importing the Excel file or changing a rate
 * later never changes a quotation a customer already holds.
 *
 * `token` is a long random value for the customer's shareable / printable link; the
 * quote number is the short reference the sales team uses on the phone.
 */
export interface IQuoteLine {
  materialId: string;
  material: string;
  section: string;
  optionNo: number;
  optionCode: string;
  option: string;
  specification?: string;
  extra: number;
}

export interface IQuotation {
  quoteNo: string;
  token: string;
  lead?: Types.ObjectId;
  package: {
    packageId: string;
    name: string;
    category: string;
    categoryLabel: string;
    tier: string;
    tagline?: string;
  };
  area: number;
  baseRate: number;
  upgradesPerSqft: number;
  finalRate: number;
  total: number;
  lines: IQuoteLine[];
  scope: IScopeItem[];
  extraCharges: IExtraCharge[];
  terms: ITermGroup[];
  disclaimer: string;
  validUntil: Date;
  customer: { name: string; phone: string; email?: string; city?: string };
  message?: string;
  meta: { ipHash?: string; userAgent?: string };
  createdAt: Date;
  updatedAt: Date;
}

export type QuotationDocument = HydratedDocument<IQuotation>;

const s = (max: number) => ({ type: String, trim: true, maxlength: max });

const lineSchema = new Schema<IQuoteLine>(
  {
    materialId: s(12),
    material: s(120),
    section: s(80),
    optionNo: Number,
    optionCode: s(30),
    option: s(200),
    specification: s(400),
    extra: Number,
  },
  { _id: false },
);

const quotationSchema = new Schema<IQuotation>(
  {
    quoteNo: { type: String, required: true, unique: true },
    token: { type: String, required: true, unique: true, select: false },
    lead: { type: Schema.Types.ObjectId, ref: "Lead" },
    package: {
      packageId: { ...s(20), required: true },
      name: { ...s(120), required: true },
      category: s(80),
      categoryLabel: s(60),
      tier: s(40),
      tagline: s(120),
    },
    area: { type: Number, required: true, min: 0 },
    baseRate: { type: Number, required: true },
    upgradesPerSqft: { type: Number, required: true },
    finalRate: { type: Number, required: true },
    total: { type: Number, required: true },
    lines: { type: [lineSchema], default: [] },
    // Snapshots: stored as plain sub-documents without their own validation.
    scope: { type: Schema.Types.Mixed, default: () => [] },
    extraCharges: { type: Schema.Types.Mixed, default: () => [] },
    terms: { type: Schema.Types.Mixed, default: () => [] },
    disclaimer: s(400),
    validUntil: Date,
    customer: {
      name: { ...s(100), required: true },
      phone: { ...s(16), required: true },
      email: { ...s(120), lowercase: true },
      city: s(80),
    },
    message: s(2000),
    meta: {
      ipHash: { type: String, select: false },
      userAgent: { type: String, maxlength: 300, select: false },
    },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

quotationSchema.index({ createdAt: -1 }); // admin list, newest first
quotationSchema.index({ "package.packageId": 1, createdAt: -1 }); // filter by package
quotationSchema.index({ "customer.phone": 1, createdAt: -1 }); // a customer's quotes
quotationSchema.index({ lead: 1 }, { partialFilterExpression: { lead: { $exists: true } } });

export const Quotation = model<IQuotation>("Quotation", quotationSchema, "quotations");
