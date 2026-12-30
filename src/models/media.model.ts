import { Schema, model, type HydratedDocument, type Types } from "mongoose";

export const MEDIA_KINDS = ["image", "video", "document"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** An uploaded file. The bytes live in storage (local disk by default); this is its catalogue entry. */
export interface IMedia {
  kind: MediaKind;
  /** Absolute public URL used by the website. */
  url: string;
  /** Storage key relative to the upload root, e.g. "2026/12/3f1c…e9.webp". */
  key: string;
  mime: string;
  size: number;
  originalName: string;
  alt?: string;
  folder: string;
  uploadedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type MediaDocument = HydratedDocument<IMedia>;

const mediaSchema = new Schema<IMedia>(
  {
    kind: { type: String, enum: MEDIA_KINDS, required: true },
    url: { type: String, required: true, trim: true },
    key: { type: String, required: true, trim: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    originalName: { type: String, trim: true, maxlength: 200 },
    alt: { type: String, trim: true, maxlength: 200 },
    folder: { type: String, trim: true, lowercase: true, maxlength: 40, default: "general" },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

mediaSchema.index({ key: 1 }, { unique: true });
mediaSchema.index({ url: 1 });
mediaSchema.index({ kind: 1, folder: 1, createdAt: -1 });
mediaSchema.index({ createdAt: -1 });

export const Media = model<IMedia>("Media", mediaSchema, "media");
