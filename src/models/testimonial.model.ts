import { Schema, model, type HydratedDocument, type Types } from "mongoose";

export interface ITestimonial {
  name: string;
  role?: string;
  quote: string;
  rating: number;
  avatar?: string;
  project?: Types.ObjectId;
  isPublished: boolean;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

export type TestimonialDocument = HydratedDocument<ITestimonial>;

const testimonialSchema = new Schema<ITestimonial>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    role: { type: String, trim: true, maxlength: 120 },
    quote: { type: String, required: true, trim: true, maxlength: 1200 },
    rating: { type: Number, min: 1, max: 5, default: 5 },
    avatar: { type: String, trim: true },
    project: { type: Schema.Types.ObjectId, ref: "Project" },
    isPublished: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

testimonialSchema.index({ isPublished: 1, order: 1 });
testimonialSchema.index({ project: 1, isPublished: 1 }, { partialFilterExpression: { project: { $exists: true } } });

export const Testimonial = model<ITestimonial>("Testimonial", testimonialSchema);
