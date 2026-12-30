import { Schema, model, type HydratedDocument } from "mongoose";
import { SERVICE_CATEGORIES, type ServiceCategory } from "../constants/index.js";

/** A service Sunvika offers (construction, interiors, residential / commercial solar …). */
export interface IService {
  slug: string;
  title: string;
  category: ServiceCategory;
  summary: string;
  description?: string;
  icon?: string;
  image?: string;
  /** Frontend link, e.g. /solar#residential */
  href?: string;
  features: string[];
  order: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ServiceDocument = HydratedDocument<IService>;

const serviceSchema = new Schema<IService>(
  {
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 90 },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    category: { type: String, enum: SERVICE_CATEGORIES, required: true },
    summary: { type: String, required: true, trim: true, maxlength: 400 },
    description: { type: String, trim: true, maxlength: 5000 },
    icon: { type: String, trim: true, maxlength: 40 },
    image: { type: String, trim: true },
    href: { type: String, trim: true, maxlength: 200 },
    features: { type: [{ type: String, trim: true, maxlength: 160 }], default: [] },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

serviceSchema.index({ slug: 1 }, { unique: true });
serviceSchema.index({ isActive: 1, category: 1, order: 1 });

export const Service = model<IService>("Service", serviceSchema);
