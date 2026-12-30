import { Schema, model, type HydratedDocument, type Types } from "mongoose";
import {
  LEAD_PRIORITIES,
  LEAD_STATUSES,
  LEAD_TYPES,
  SOLAR_SEGMENTS,
  SOLAR_SYSTEM_TYPES,
  VISIT_SLOTS,
  type LeadPriority,
  type LeadStatus,
  type LeadType,
  type SolarSegment,
} from "../constants/index.js";

/**
 * One collection for every kind of website lead (enquiry, site visit, solar quote, callback).
 * The type-specific parts live in optional sub-documents, so the sales team gets ONE inbox,
 * one pipeline and one set of indexes, and the dashboard can aggregate across everything.
 */
export interface ILeadActivity {
  kind: "submission" | "note" | "status" | "assignment" | "call";
  text?: string;
  from?: string;
  to?: string;
  by?: Types.ObjectId;
  at: Date;
}

export interface ISolarEstimate {
  systemKw: number;
  panels: number;
  roofAreaSqft: number;
  monthlyUnits: number;
  monthlySavings: number;
  yearlySavings: number;
  systemCost: number;
  subsidy: number;
  netCost: number;
  paybackYears: number;
  co2TonnesPerYear: number;
  treesEquivalent: number;
}

/** Summary of the estimator quotation behind a "construction_quote" lead (full copy in `quotations`). */
export interface ILeadQuote {
  quotation: Types.ObjectId;
  quoteNo: string;
  packageId: string;
  packageName: string;
  area: number;
  finalRate: number;
  total: number;
  upgrades: number;
}

export interface ILead {
  type: LeadType;
  name: string;
  phone: string;
  email?: string;
  interest?: string;
  message?: string;
  project?: Types.ObjectId;
  /** Snapshot of the project name at submission time (survives renames / deletes). */
  projectName?: string;
  visit?: {
    preferredDate?: Date;
    timeSlot?: (typeof VISIT_SLOTS)[number];
    visitors?: number;
    scheduledFor?: Date;
    completedAt?: Date;
  };
  solar?: {
    segment: SolarSegment;
    monthlyBill: number;
    roofAreaSqft?: number;
    systemType?: (typeof SOLAR_SYSTEM_TYPES)[number];
    city?: string;
    estimate?: ISolarEstimate;
  };
  quote?: ILeadQuote;
  status: LeadStatus;
  priority: LeadPriority;
  assignedTo?: Types.ObjectId;
  followUpAt?: Date;
  firstResponseAt?: Date;
  closedAt?: Date;
  lostReason?: string;
  /** How many times the visitor submitted (duplicates within the dedupe window are merged). */
  submissions: number;
  lastSubmittedAt: Date;
  activities: ILeadActivity[];
  source: {
    page?: string;
    referrer?: string;
    utm?: { source?: string; medium?: string; campaign?: string; term?: string; content?: string };
  };
  consent: { contact: boolean; whatsapp: boolean };
  meta: { ipHash?: string; userAgent?: string };
  createdAt: Date;
  updatedAt: Date;
}

export type LeadDocument = HydratedDocument<ILead>;

const activitySchema = new Schema<ILeadActivity>(
  {
    kind: { type: String, enum: ["submission", "note", "status", "assignment", "call"], required: true },
    text: { type: String, trim: true, maxlength: 2000 },
    from: String,
    to: String,
    by: { type: Schema.Types.ObjectId, ref: "User" },
    at: { type: Date, default: Date.now },
  },
  { _id: true },
);

const estimateSchema = new Schema<ISolarEstimate>(
  {
    systemKw: Number,
    panels: Number,
    roofAreaSqft: Number,
    monthlyUnits: Number,
    monthlySavings: Number,
    yearlySavings: Number,
    systemCost: Number,
    subsidy: Number,
    netCost: Number,
    paybackYears: Number,
    co2TonnesPerYear: Number,
    treesEquivalent: Number,
  },
  { _id: false },
);

const leadSchema = new Schema<ILead>(
  {
    type: { type: String, enum: LEAD_TYPES, required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 16 },
    email: { type: String, trim: true, lowercase: true, maxlength: 120 },
    interest: { type: String, trim: true, maxlength: 120 },
    message: { type: String, trim: true, maxlength: 2000 },
    project: { type: Schema.Types.ObjectId, ref: "Project" },
    projectName: { type: String, trim: true, maxlength: 120 },
    visit: {
      type: new Schema(
        {
          preferredDate: Date,
          timeSlot: { type: String, enum: VISIT_SLOTS },
          visitors: { type: Number, min: 1, max: 20 },
          scheduledFor: Date,
          completedAt: Date,
        },
        { _id: false },
      ),
      default: undefined,
    },
    solar: {
      type: new Schema(
        {
          segment: { type: String, enum: SOLAR_SEGMENTS, required: true },
          monthlyBill: { type: Number, required: true, min: 0 },
          roofAreaSqft: { type: Number, min: 0 },
          systemType: { type: String, enum: SOLAR_SYSTEM_TYPES },
          city: { type: String, trim: true, maxlength: 80 },
          estimate: estimateSchema,
        },
        { _id: false },
      ),
      default: undefined,
    },
    quote: {
      type: new Schema<ILeadQuote>(
        {
          quotation: { type: Schema.Types.ObjectId, ref: "Quotation", required: true },
          quoteNo: { type: String, required: true, maxlength: 30 },
          packageId: { type: String, maxlength: 20 },
          packageName: { type: String, maxlength: 120 },
          area: Number,
          finalRate: Number,
          total: Number,
          upgrades: Number,
        },
        { _id: false },
      ),
      default: undefined,
    },
    status: { type: String, enum: LEAD_STATUSES, default: "new" },
    priority: { type: String, enum: LEAD_PRIORITIES, default: "medium" },
    assignedTo: { type: Schema.Types.ObjectId, ref: "User" },
    followUpAt: Date,
    firstResponseAt: Date,
    closedAt: Date,
    lostReason: { type: String, trim: true, maxlength: 300 },
    submissions: { type: Number, default: 1, min: 1 },
    lastSubmittedAt: { type: Date, default: Date.now },
    activities: { type: [activitySchema], default: [] },
    source: {
      page: { type: String, trim: true, maxlength: 200 },
      referrer: { type: String, trim: true, maxlength: 300 },
      utm: {
        source: { type: String, trim: true, maxlength: 100 },
        medium: { type: String, trim: true, maxlength: 100 },
        campaign: { type: String, trim: true, maxlength: 100 },
        term: { type: String, trim: true, maxlength: 100 },
        content: { type: String, trim: true, maxlength: 100 },
      },
    },
    consent: {
      contact: { type: Boolean, default: true },
      whatsapp: { type: Boolean, default: false },
    },
    meta: {
      ipHash: { type: String, select: false },
      userAgent: { type: String, maxlength: 300, select: false },
    },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

/* Indexes follow the admin inbox, the dashboard and the duplicate check. */
leadSchema.index({ status: 1, createdAt: -1 }); // inbox filtered by status, newest first
leadSchema.index({ type: 1, createdAt: -1 }); // inbox filtered by type / dashboard by type
leadSchema.index({ assignedTo: 1, status: 1, followUpAt: 1 }); // "my leads" + follow-up queue
leadSchema.index({ phone: 1, type: 1, lastSubmittedAt: -1 }); // duplicate detection + phone lookup
leadSchema.index({ project: 1, createdAt: -1 }, { partialFilterExpression: { project: { $exists: true } } });
leadSchema.index({ createdAt: -1 }); // date-range reports
leadSchema.index(
  { name: "text", email: "text", interest: "text", message: "text", projectName: "text" },
  { weights: { name: 10, email: 8, projectName: 4, interest: 3, message: 1 }, name: "lead_text" },
);

export const Lead = model<ILead>("Lead", leadSchema);
