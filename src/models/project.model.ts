import { Schema, model, type HydratedDocument, type Types } from "mongoose";
import {
  PROJECT_CATEGORIES,
  PROJECT_STATUSES,
  RERA_STATUSES,
  type ProjectCategory,
  type ProjectStatus,
} from "../constants/index.js";

export interface IProject {
  slug: string;
  name: string;
  tagline?: string;
  category: ProjectCategory;
  status: ProjectStatus;
  location: {
    address?: string;
    locality: string;
    city: string;
    state: string;
    pincode?: string;
    /** GeoJSON point [lng, lat]: enables "projects near me" queries. */
    geo?: { type: "Point"; coordinates: [number, number] };
  };
  /** Prices in INR (numbers, so they can be filtered and sorted); label is the display text. */
  price: { min?: number; max?: number; label?: string };
  configurationLabel?: string;
  configurations: { label: string; areaMin?: number; areaMax?: number; priceFrom?: number }[];
  area: { min?: number; max?: number; unit: string };
  inventory: { total?: number; available?: number; unitLabel?: string };
  possession: { date?: Date; label?: string };
  rera: { number?: string; status: (typeof RERA_STATUSES)[number] };
  media: { cover: string; gallery: string[]; brochure?: string; video?: string; tour360?: string };
  description: string;
  highlights: string[];
  amenities: string[];
  isFeatured: boolean;
  isPublished: boolean;
  sortOrder: number;
  seo?: { title?: string; description?: string };
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type ProjectDocument = HydratedDocument<IProject>;

const geoSchema = new Schema(
  {
    type: { type: String, enum: ["Point"], required: true, default: "Point" },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (v: number[]) =>
          v.length === 2 && v[0]! >= -180 && v[0]! <= 180 && v[1]! >= -90 && v[1]! <= 90,
        message: "coordinates must be [longitude, latitude]",
      },
    },
  },
  { _id: false },
);

const projectSchema = new Schema<IProject>(
  {
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 90 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    tagline: { type: String, trim: true, maxlength: 160 },
    category: { type: String, enum: PROJECT_CATEGORIES, required: true },
    status: { type: String, enum: PROJECT_STATUSES, required: true },
    location: {
      address: { type: String, trim: true, maxlength: 240 },
      locality: { type: String, required: true, trim: true, maxlength: 120 },
      city: { type: String, required: true, trim: true, default: "Raipur", maxlength: 80 },
      state: { type: String, required: true, trim: true, default: "Chhattisgarh", maxlength: 80 },
      pincode: { type: String, trim: true, match: /^\d{6}$/ },
      geo: { type: geoSchema, default: undefined },
    },
    price: {
      min: { type: Number, min: 0 },
      max: { type: Number, min: 0 },
      label: { type: String, trim: true, maxlength: 60 },
    },
    configurationLabel: { type: String, trim: true, maxlength: 80 },
    configurations: {
      type: [
        new Schema(
          {
            label: { type: String, required: true, trim: true, maxlength: 60 },
            areaMin: { type: Number, min: 0 },
            areaMax: { type: Number, min: 0 },
            priceFrom: { type: Number, min: 0 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    area: {
      min: { type: Number, min: 0 },
      max: { type: Number, min: 0 },
      unit: { type: String, default: "sq. ft." },
    },
    inventory: {
      total: { type: Number, min: 0 },
      available: { type: Number, min: 0 },
      unitLabel: { type: String, trim: true, maxlength: 40 },
    },
    possession: {
      date: Date,
      label: { type: String, trim: true, maxlength: 60 },
    },
    rera: {
      number: { type: String, trim: true, uppercase: true, maxlength: 60 },
      status: { type: String, enum: RERA_STATUSES, default: "Applied" },
    },
    media: {
      cover: { type: String, required: true, trim: true },
      gallery: { type: [String], default: [] },
      brochure: { type: String, trim: true },
      video: { type: String, trim: true },
      tour360: { type: String, trim: true },
    },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    highlights: { type: [{ type: String, trim: true, maxlength: 160 }], default: [] },
    amenities: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] },
    isFeatured: { type: Boolean, default: false },
    isPublished: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    seo: {
      title: { type: String, trim: true, maxlength: 70 },
      description: { type: String, trim: true, maxlength: 170 },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

/* Indexes are shaped after the real queries (ESR rule: Equality → Sort → Range). */
projectSchema.index({ slug: 1 }, { unique: true });
// Public listing: published + category/status filters, sorted by sortOrder.
projectSchema.index({ isPublished: 1, category: 1, status: 1, sortOrder: 1 });
// Home page "featured" strip.
projectSchema.index({ isPublished: 1, isFeatured: 1, sortOrder: 1 });
// Budget filter / price sort.
projectSchema.index({ isPublished: 1, "price.min": 1 });
// Full-text search with weights.
projectSchema.index(
  { name: "text", tagline: "text", "location.locality": "text", description: "text", amenities: "text" },
  { weights: { name: 10, "location.locality": 6, tagline: 4, amenities: 2, description: 1 }, name: "project_text" },
);
// "Near me" search (2dsphere indexes skip documents without the field).
projectSchema.index({ "location.geo": "2dsphere" });

export const Project = model<IProject>("Project", projectSchema);
