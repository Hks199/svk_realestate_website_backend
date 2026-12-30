import type { ServiceCategory } from "../constants/index.js";
import { Service, type IService } from "../models/index.js";
import { ApiError } from "../utils/ApiError.js";
import { slugify } from "../utils/helpers.js";

/** Sunvika's service catalogue (construction, design, solar). */
export async function listServices({ category, includeInactive }: { category?: ServiceCategory; includeInactive: boolean }) {
  return Service.find({ ...(includeInactive ? {} : { isActive: true }), ...(category ? { category } : {}) })
    .sort({ order: 1, title: 1 })
    .lean();
}

/** Services grouped by category in one aggregation: drives the website's services page sections. */
export async function groupedServices() {
  return Service.aggregate([
    { $match: { isActive: true } },
    { $sort: { order: 1, title: 1 } },
    {
      $group: {
        _id: "$category",
        services: { $push: { slug: "$slug", title: "$title", summary: "$summary", icon: "$icon", href: "$href", image: "$image" } },
        firstOrder: { $min: "$order" },
      },
    },
    { $sort: { firstOrder: 1 } },
    { $project: { _id: 0, category: "$_id", services: 1 } },
  ]);
}

export async function getService(slug: string) {
  const service = await Service.findOne({ slug, isActive: true }).lean();
  if (!service) throw ApiError.notFound("Service not found");
  return service;
}

export async function createService(input: Partial<IService>) {
  const slug = input.slug ?? slugify(input.title!);
  if (await Service.exists({ slug })) throw ApiError.conflict("A service with this slug already exists");
  return (await Service.create({ ...input, slug })).toJSON();
}

export async function updateService(id: string, input: Partial<IService>) {
  if (input.slug && (await Service.exists({ slug: input.slug, _id: { $ne: id } }))) {
    throw ApiError.conflict("A service with this slug already exists");
  }
  const service = await Service.findByIdAndUpdate(id, { $set: input }, { returnDocument: "after", runValidators: true });
  if (!service) throw ApiError.notFound("Service not found");
  return service.toJSON();
}

export async function deleteService(id: string) {
  const res = await Service.deleteOne({ _id: id });
  if (!res.deletedCount) throw ApiError.notFound("Service not found");
}
