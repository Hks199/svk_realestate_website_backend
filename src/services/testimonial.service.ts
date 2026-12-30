import { Types, type PipelineStage } from "mongoose";
import { Project, Testimonial, type ITestimonial } from "../models/index.js";
import { ApiError } from "../utils/ApiError.js";
import { pageMeta } from "../utils/response.js";

export async function listTestimonials(input: {
  page: number;
  limit: number;
  project?: string;
  includeUnpublished: boolean;
}) {
  const match: Record<string, unknown> = input.includeUnpublished ? {} : { isPublished: true };

  if (input.project) {
    const isId = Types.ObjectId.isValid(input.project) && input.project.length === 24;
    const project = isId
      ? { _id: new Types.ObjectId(input.project) }
      : await Project.findOne({ slug: input.project }).select("_id").lean();
    if (!project) throw ApiError.notFound("Project not found");
    match.project = project._id;
  }

  const pipeline: PipelineStage[] = [
    { $match: match },
    {
      $facet: {
        items: [
          { $sort: { order: 1, createdAt: -1 } },
          { $skip: (input.page - 1) * input.limit },
          { $limit: input.limit },
          {
            $lookup: {
              from: Project.collection.name,
              localField: "project",
              foreignField: "_id",
              pipeline: [{ $project: { name: 1, slug: 1 } }],
              as: "project",
            },
          },
          { $set: { project: { $first: "$project" } } },
          { $unset: "__v" },
        ],
        total: [{ $count: "n" }],
        rating: [{ $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }],
      },
    },
  ];

  const [res] = await Testimonial.aggregate(pipeline);
  const rating = res?.rating[0];
  return {
    items: res?.items ?? [],
    meta: pageMeta(input.page, input.limit, res?.total[0]?.n ?? 0),
    rating: rating ? { average: Math.round(rating.average * 10) / 10, count: rating.count } : { average: null, count: 0 },
  };
}

async function assertProject(id?: unknown) {
  if (id && !(await Project.exists({ _id: id }))) throw ApiError.badRequest("Project not found");
}

export async function createTestimonial(input: Partial<ITestimonial>) {
  await assertProject(input.project);
  return (await Testimonial.create(input)).toJSON();
}

export async function updateTestimonial(id: string, input: Partial<ITestimonial> & { project?: unknown }) {
  await assertProject(input.project);
  const { project, ...rest } = input;
  const update =
    project === null ? { $set: rest, $unset: { project: 1 } } : { $set: { ...rest, ...(project ? { project } : {}) } };
  const doc = await Testimonial.findByIdAndUpdate(id, update, { returnDocument: "after", runValidators: true });
  if (!doc) throw ApiError.notFound("Testimonial not found");
  return doc.toJSON();
}

export async function deleteTestimonial(id: string) {
  const res = await Testimonial.deleteOne({ _id: id });
  if (!res.deletedCount) throw ApiError.notFound("Testimonial not found");
}
