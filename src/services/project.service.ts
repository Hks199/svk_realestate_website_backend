import { Types, type PipelineStage } from "mongoose";
import type { ProjectCategory, ProjectStatus } from "../constants/index.js";
import { Lead, Project, Testimonial, type IProject } from "../models/index.js";
import { ApiError } from "../utils/ApiError.js";
import { escapeRegex, formatInr, slugify } from "../utils/helpers.js";
import { pageMeta } from "../utils/response.js";
import type { PROJECT_SORTS } from "../validators/project.validator.js";

export interface ListProjectsInput {
  page: number;
  limit: number;
  category?: ProjectCategory[];
  status?: ProjectStatus[];
  city?: string;
  locality?: string;
  minPrice?: number;
  maxPrice?: number;
  featured?: boolean;
  q?: string;
  near?: string;
  radiusKm: number;
  sort: (typeof PROJECT_SORTS)[number];
  includeDrafts: boolean;
}

/** Fields shown on a project card (listing pages never ship full descriptions / galleries). */
const CARD_PROJECTION = {
  slug: 1,
  name: 1,
  tagline: 1,
  category: 1,
  status: 1,
  "location.locality": 1,
  "location.city": 1,
  price: 1,
  configurationLabel: 1,
  area: 1,
  inventory: 1,
  possession: 1,
  "rera.status": 1,
  "media.cover": 1,
  // The website shows a "Video tour" badge and hover preview on cards that have a video.
  "media.video": 1,
  isFeatured: 1,
  isPublished: 1,
  distanceKm: 1,
  soldPercent: {
    $cond: [
      { $gt: [{ $ifNull: ["$inventory.total", 0] }, 0] },
      {
        $round: [
          {
            $multiply: [
              { $divide: [{ $subtract: ["$inventory.total", { $ifNull: ["$inventory.available", 0] }] }, "$inventory.total"] },
              100,
            ],
          },
          0,
        ],
      },
      null,
    ],
  },
} as const;

const exactCI = (v: string) => new RegExp(`^${escapeRegex(v)}$`, "i");

/**
 * Public / admin project search. One aggregation returns:
 *  • the requested page of cards,
 *  • the total count,
 *  • facet counts for the filter chips (each facet ignores its own filter, like an e-commerce sidebar),
 *  • the price range and top localities for the current search.
 */
export async function listProjects(input: ListProjectsInput) {
  const { page, limit, category, status, q, near, sort } = input;

  const base: Record<string, unknown> = {};
  if (!input.includeDrafts) base.isPublished = true;
  if (input.city) base["location.city"] = exactCI(input.city);
  if (input.locality) base["location.locality"] = exactCI(input.locality);
  if (input.featured !== undefined) base.isFeatured = input.featured;
  if (input.minPrice !== undefined || input.maxPrice !== undefined) {
    base["price.min"] = {
      ...(input.minPrice !== undefined ? { $gte: input.minPrice } : {}),
      ...(input.maxPrice !== undefined ? { $lte: input.maxPrice } : {}),
    };
  }

  const pipeline: PipelineStage[] = [];
  const useText = !!q && !near;

  if (near) {
    // $geoNear must be the first stage; $text cannot be combined with it, so fall back to a name match.
    const [lng, lat] = near.split(",").map(Number) as [number, number];
    if (q) base.name = new RegExp(escapeRegex(q), "i");
    pipeline.push({
      $geoNear: {
        near: { type: "Point", coordinates: [lng, lat] },
        distanceField: "distanceMeters",
        maxDistance: input.radiusKm * 1000,
        spherical: true,
        query: base,
      },
    });
    pipeline.push({ $set: { distanceKm: { $round: [{ $divide: ["$distanceMeters", 1000] }, 1] } } });
  } else {
    pipeline.push({ $match: useText ? { ...base, $text: { $search: q } } : base });
    if (useText) pipeline.push({ $set: { score: { $meta: "textScore" } } });
  }

  const catMatch = category?.length ? { category: { $in: category } } : {};
  const statusMatch = status?.length ? { status: { $in: status } } : {};
  const bothMatch = { ...catMatch, ...statusMatch };

  const SORTS: Record<ListProjectsInput["sort"], Record<string, 1 | -1>> = {
    featured: { isFeatured: -1, sortOrder: 1, createdAt: -1 },
    newest: { createdAt: -1 },
    price_asc: { "price.min": 1 },
    price_desc: { "price.min": -1 },
    possession: { "possession.date": 1 },
  };
  const sortStage: Record<string, 1 | -1> = near
    ? { distanceKm: 1 }
    : { ...(useText ? { score: -1 as const } : {}), ...SORTS[sort] };
  sortStage._id = 1; // stable pagination

  pipeline.push({
    $facet: {
      items: [
        { $match: bothMatch },
        { $sort: sortStage },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $project: CARD_PROJECTION },
      ],
      total: [{ $match: bothMatch }, { $count: "n" }],
      categories: [{ $match: statusMatch }, { $group: { _id: "$category", count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      statuses: [{ $match: catMatch }, { $group: { _id: "$status", count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      priceRange: [
        { $match: bothMatch },
        {
          $group: {
            _id: null,
            min: { $min: "$price.min" },
            max: { $max: { $ifNull: ["$price.max", "$price.min"] } },
          },
        },
        { $project: { _id: 0 } },
      ],
      localities: [
        { $match: bothMatch },
        { $group: { _id: "$location.locality", count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
        { $limit: 20 },
      ],
    },
  });

  type Bucket = { _id: string; count: number };
  const [res] = await Project.aggregate<{
    items: unknown[];
    total: { n: number }[];
    categories: Bucket[];
    statuses: Bucket[];
    priceRange: { min: number | null; max: number | null }[];
    localities: Bucket[];
  }>(pipeline);

  const toList = (b: Bucket[] = []) => b.map(({ _id, count }) => ({ value: _id, count }));
  const total = res?.total[0]?.n ?? 0;
  return {
    items: res?.items ?? [],
    meta: pageMeta(page, limit, total),
    facets: {
      categories: toList(res?.categories),
      statuses: toList(res?.statuses),
      localities: toList(res?.localities),
      priceRange: res?.priceRange[0] ?? { min: null, max: null },
    },
  };
}

/** Project page: full details + published testimonials + 3 related projects, in one query. */
export async function getProject(idOrSlug: string, { includeDrafts = false } = {}) {
  const match: Record<string, unknown> = Types.ObjectId.isValid(idOrSlug) && idOrSlug.length === 24
    ? { _id: new Types.ObjectId(idOrSlug) }
    : { slug: idOrSlug.toLowerCase() };
  if (!includeDrafts) match.isPublished = true;

  const [project] = await Project.aggregate([
    { $match: match },
    { $limit: 1 },
    {
      $lookup: {
        from: Testimonial.collection.name,
        let: { pid: "$_id" },
        pipeline: [
          { $match: { $expr: { $and: [{ $eq: ["$project", "$$pid"] }, { $eq: ["$isPublished", true] }] } } },
          { $sort: { order: 1, createdAt: -1 } },
          { $limit: 6 },
          { $project: { name: 1, role: 1, quote: 1, rating: 1, avatar: 1 } },
        ],
        as: "testimonials",
      },
    },
    {
      $lookup: {
        from: Project.collection.name,
        let: { pid: "$_id", cat: "$category" },
        pipeline: [
          {
            $match: {
              isPublished: true,
              $expr: { $and: [{ $eq: ["$category", "$$cat"] }, { $ne: ["$_id", "$$pid"] }] },
            },
          },
          { $sort: { isFeatured: -1, sortOrder: 1 } },
          { $limit: 3 },
          { $project: CARD_PROJECTION },
        ],
        as: "related",
      },
    },
    { $unset: ["__v", "createdBy", "updatedBy"] },
  ]);

  if (!project) throw ApiError.notFound("Project not found");
  return project;
}

async function uniqueSlug(wanted: string, excludeId?: string) {
  const root = slugify(wanted) || "project";
  let candidate = root;
  for (let i = 2; i < 50; i++) {
    const clash = await Project.exists({ slug: candidate, ...(excludeId ? { _id: { $ne: excludeId } } : {}) });
    if (!clash) return candidate;
    candidate = `${root}-${i}`;
  }
  throw ApiError.conflict("Could not generate a unique slug, please provide one");
}

const withPriceLabel = <T extends Partial<IProject>>(input: T): T => {
  if (input.price && input.price.min !== undefined && !input.price.label) {
    input.price.label = `${formatInr(input.price.min)} onwards`;
  }
  return input;
};

export async function createProject(input: Partial<IProject>, actorId: string) {
  const slug = input.slug
    ? await (async () => {
        if (await Project.exists({ slug: input.slug })) throw ApiError.conflict("Slug already in use");
        return input.slug!;
      })()
    : await uniqueSlug(input.name!);
  const project = await Project.create({ ...withPriceLabel(input), slug, createdBy: actorId, updatedBy: actorId });
  return project.toJSON();
}

export async function updateProject(id: string, input: Partial<IProject>, actorId: string) {
  if (input.slug && (await Project.exists({ slug: input.slug, _id: { $ne: id } }))) {
    throw ApiError.conflict("Slug already in use");
  }
  const project = await Project.findByIdAndUpdate(
    id,
    { $set: { ...withPriceLabel(input), updatedBy: actorId } },
    { returnDocument: "after", runValidators: true },
  );
  if (!project) throw ApiError.notFound("Project not found");
  return project.toJSON();
}

export async function updateInventory(id: string, available: number, actorId: string) {
  const project = await Project.findOneAndUpdate(
    // Atomic guard: available can never exceed total.
    { _id: id, $or: [{ "inventory.total": { $exists: false } }, { "inventory.total": { $gte: available } }] },
    { $set: { "inventory.available": available, updatedBy: actorId } },
    { returnDocument: "after" },
  );
  if (!project) {
    if (await Project.exists({ _id: id })) throw ApiError.badRequest("Available units cannot exceed total units");
    throw ApiError.notFound("Project not found");
  }
  return project.toJSON();
}

/** Projects with leads attached are unpublished instead of deleted, so the sales history stays intact. */
export async function deleteProject(id: string) {
  const project = await Project.findById(id);
  if (!project) throw ApiError.notFound("Project not found");
  const leadCount = await Lead.countDocuments({ project: project._id });
  if (leadCount > 0) {
    project.isPublished = false;
    await project.save();
    return { deleted: false, unpublished: true, reason: `${leadCount} lead(s) reference this project` };
  }
  await Promise.all([project.deleteOne(), Testimonial.updateMany({ project: project._id }, { $unset: { project: 1 } })]);
  return { deleted: true, unpublished: false };
}
