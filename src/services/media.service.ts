import { randomUUID } from "node:crypto";
import { Types, type PipelineStage } from "mongoose";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { Media, Project, Service, SiteSettings, Testimonial, type MediaKind } from "../models/index.js";
import { ApiError } from "../utils/ApiError.js";
import { escapeRegex } from "../utils/helpers.js";
import { pageMeta } from "../utils/response.js";
import { putObject, removeObject } from "./storage.service.js";

/* ───────────── File type detection ─────────────
   The browser's Content-Type and the file name are chosen by the uploader, so neither is
   trusted. The type is read from the file's first bytes, and only these formats are accepted.
   SVG and HTML are refused on purpose: both can carry scripts. */

interface Detected {
  kind: MediaKind;
  mime: string;
  ext: string;
}

const LIMITS: Record<MediaKind, number> = {
  image: 8 * 1024 * 1024,
  document: 20 * 1024 * 1024,
  video: 60 * 1024 * 1024,
};
export const MAX_UPLOAD_BYTES = Math.max(...Object.values(LIMITS));

const ascii = (buf: Buffer, start: number, end: number) => buf.subarray(start, end).toString("latin1");

export function detectType(buf: Buffer): Detected | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { kind: "image", mime: "image/png", ext: "png" };
  if (ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 12) === "WEBP") return { kind: "image", mime: "image/webp", ext: "webp" };
  if (ascii(buf, 0, 6) === "GIF87a" || ascii(buf, 0, 6) === "GIF89a") return { kind: "image", mime: "image/gif", ext: "gif" };
  if (ascii(buf, 4, 8) === "ftyp") {
    const brand = ascii(buf, 8, 12);
    if (brand === "avif" || brand === "avis") return { kind: "image", mime: "image/avif", ext: "avif" };
    if (["isom", "iso2", "mp41", "mp42", "avc1", "M4V ", "dash"].includes(brand))
      return { kind: "video", mime: "video/mp4", ext: "mp4" };
    return null; // HEIC, QuickTime etc. would not play in every browser
  }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3)
    return { kind: "video", mime: "video/webm", ext: "webm" };
  if (ascii(buf, 0, 5) === "%PDF-") return { kind: "document", mime: "application/pdf", ext: "pdf" };
  return null;
}


/** Keeps a readable, harmless version of the original name for the library. */
const cleanName = (name: string) =>
  name
    .normalize("NFKC")
    .replace(/[^\w.\- ()]+/g, "")
    .slice(0, 120) || "file";

/* ───────────── Service ───────────── */

export async function uploadMedia(
  file: { buffer: Buffer; originalname: string; size: number },
  meta: { folder: string; alt?: string },
  actorId: string,
) {
  const type = detectType(file.buffer);
  if (!type) {
    throw ApiError.badRequest("Unsupported file. Upload JPG, PNG, WebP, AVIF or GIF images, MP4 or WebM videos, or PDF files.");
  }
  if (file.size > LIMITS[type.kind]) {
    throw ApiError.badRequest(`This ${type.kind} is too large. The limit is ${LIMITS[type.kind] / 1024 / 1024} MB.`);
  }

  const now = new Date();
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.${type.ext}`;
  await putObject(key, file.buffer, type.mime);

  try {
    const doc = await Media.create({
      kind: type.kind,
      mime: type.mime,
      size: file.size,
      key,
      url: `${env.publicUrl}/uploads/${key}`,
      originalName: cleanName(file.originalname),
      alt: meta.alt,
      folder: meta.folder,
      uploadedBy: new Types.ObjectId(actorId),
    });
    return doc.toJSON();
  } catch (err) {
    await removeObject(key).catch(() => {});
    throw err;
  }
}

export interface ListMediaInput {
  page: number;
  limit: number;
  kind?: MediaKind;
  folder?: string;
  q?: string;
}

/** Library grid plus folder and type counts, in one round trip. */
export async function listMedia({ page, limit, kind, folder, q }: ListMediaInput) {
  const match: Record<string, unknown> = {};
  if (kind) match.kind = kind;
  if (folder) match.folder = folder;
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    match.$or = [{ originalName: rx }, { alt: rx }];
  }

  const pipeline: PipelineStage[] = [
    {
      $facet: {
        items: [
          { $match: match },
          { $sort: { createdAt: -1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $lookup: { from: "users", localField: "uploadedBy", foreignField: "_id", as: "uploader", pipeline: [{ $project: { name: 1 } }] } },
          { $set: { uploadedBy: { $first: "$uploader" } } },
          { $project: { uploader: 0, key: 0 } },
        ],
        total: [{ $match: match }, { $count: "n" }],
        folders: [{ $group: { _id: "$folder", count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        usage: [{ $group: { _id: "$kind", count: { $sum: 1 }, bytes: { $sum: "$size" } } }],
      },
    },
  ];

  const [r] = await Media.aggregate<{
    items: unknown[];
    total: { n: number }[];
    folders: { _id: string; count: number }[];
    usage: { _id: MediaKind; count: number; bytes: number }[];
  }>(pipeline);

  return {
    items: r?.items ?? [],
    meta: {
      ...pageMeta(page, limit, r?.total[0]?.n ?? 0),
      folders: (r?.folders ?? []).map((f) => ({ folder: f._id, count: f.count })),
      usage: (r?.usage ?? []).map((u) => ({ kind: u._id, count: u.count, bytes: u.bytes })),
    },
  };
}

export async function updateMedia(id: string, input: { alt?: string; folder?: string }) {
  const doc = await Media.findByIdAndUpdate(id, { $set: input }, { returnDocument: "after", runValidators: true });
  if (!doc) throw ApiError.notFound("File not found");
  return doc.toJSON();
}

/** Where the website still shows this file. Prevents deleting an image that a live page needs. */
export async function findUsage(url: string) {
  const [projects, services, testimonials, site] = await Promise.all([
    Project.find({
      $or: [{ "media.cover": url }, { "media.gallery": url }, { "media.brochure": url }, { "media.video": url }, { "media.tour360": url }],
    })
      .select("name")
      .lean(),
    Service.find({ image: url }).select("title").lean(),
    Testimonial.find({ avatar: url }).select("name").lean(),
    SiteSettings.exists({
      $or: [{ "company.logo": url }, { "seo.ogImage": url }, { "heroSlides.video": url }, { "heroSlides.poster": url }, { "brochure.url": url }, { "rateCard.url": url }],
    }),
  ]);
  return [
    ...projects.map((p) => `Project: ${p.name}`),
    ...services.map((s) => `Service: ${s.title}`),
    ...testimonials.map((t) => `Testimonial: ${t.name}`),
    ...(site ? ["Website content"] : []),
  ];
}

export async function deleteMedia(id: string, { force = false } = {}) {
  const doc = await Media.findById(id);
  if (!doc) throw ApiError.notFound("File not found");

  if (!force) {
    const usedBy = await findUsage(doc.url);
    if (usedBy.length) {
      throw ApiError.conflict("This file is still used on the website. Replace it there first.", { usedBy });
    }
  }

  await doc.deleteOne();
  await removeObject(doc.key).catch((err: Error) => logger.error({ err, key: doc.key }, "Could not remove file"));
  return { id, label: doc.originalName };
}
