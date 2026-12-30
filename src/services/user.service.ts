import { Types, type PipelineStage } from "mongoose";
import { OPEN_LEAD_STATUSES, type Role } from "../constants/index.js";
import { Lead, User } from "../models/index.js";
import { ApiError } from "../utils/ApiError.js";
import { escapeRegex } from "../utils/helpers.js";
import { pageMeta } from "../utils/response.js";

export interface ListUsersInput {
  page: number;
  limit: number;
  role?: Role;
  isActive?: boolean;
  q?: string;
}

/** Team list with each member's live workload (open / won leads) computed in one round trip. */
export async function listUsers({ page, limit, role, isActive, q }: ListUsersInput) {
  const match: Record<string, unknown> = {};
  if (role) match.role = role;
  if (isActive !== undefined) match.isActive = isActive;
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    match.$or = [{ name: rx }, { email: rx }];
  }

  const pipeline: PipelineStage[] = [
    { $match: match },
    {
      $facet: {
        items: [
          { $sort: { name: 1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $lookup: {
              from: Lead.collection.name,
              let: { uid: "$_id" },
              pipeline: [
                { $match: { $expr: { $eq: ["$assignedTo", "$$uid"] } } },
                {
                  $group: {
                    _id: null,
                    open: { $sum: { $cond: [{ $in: ["$status", OPEN_LEAD_STATUSES] }, 1, 0] } },
                    won: { $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] } },
                    total: { $sum: 1 },
                  },
                },
              ],
              as: "workload",
            },
          },
          {
            $project: {
              name: 1,
              email: 1,
              phone: 1,
              role: 1,
              isActive: 1,
              lastLoginAt: 1,
              createdAt: 1,
              workload: {
                $ifNull: [{ $first: "$workload" }, { open: 0, won: 0, total: 0 }],
              },
            },
          },
          { $unset: "workload._id" },
        ],
        total: [{ $count: "n" }],
      },
    },
  ];

  const [result] = await User.aggregate<{ items: unknown[]; total: { n: number }[] }>(pipeline);
  const total = result?.total[0]?.n ?? 0;
  return { items: result?.items ?? [], meta: pageMeta(page, limit, total) };
}

export async function createUser(input: { name: string; email: string; password: string; role: Role; phone?: string }) {
  const exists = await User.exists({ email: input.email });
  if (exists) throw ApiError.conflict("A user with this email already exists");
  const user = await User.create(input);
  return user.toJSON();
}

export async function updateUser(
  id: string,
  actorId: string,
  input: Partial<{ name: string; phone: string; role: Role; isActive: boolean }>,
) {
  if (id === actorId && (input.role || input.isActive === false)) {
    throw ApiError.badRequest("You cannot change your own role or deactivate yourself");
  }
  const update: Record<string, unknown> = { $set: input };
  // Deactivating someone signs them out everywhere.
  if (input.isActive === false) update.$inc = { tokenVersion: 1 };

  const user = await User.findByIdAndUpdate(id, update, { returnDocument: "after", runValidators: true });
  if (!user) throw ApiError.notFound("User not found");
  return user.toJSON();
}

/** Users are deactivated, not deleted, so lead history keeps its owner. Open leads are released. */
export async function deactivateUser(id: string, actorId: string) {
  if (id === actorId) throw ApiError.badRequest("You cannot deactivate yourself");
  const user = await User.findByIdAndUpdate(
    id,
    { $set: { isActive: false }, $inc: { tokenVersion: 1 } },
    { returnDocument: "after" },
  );
  if (!user) throw ApiError.notFound("User not found");
  const released = await Lead.updateMany(
    { assignedTo: new Types.ObjectId(id), status: { $in: OPEN_LEAD_STATUSES } },
    { $unset: { assignedTo: 1 } },
  );
  return { user: user.toJSON(), releasedLeads: released.modifiedCount };
}

/**
 * Admin sets a new password for someone else (forgotten password). Unlocks the account;
 * the model's save hook bumps tokenVersion, which signs them out on every device.
 */
export async function resetPassword(id: string, actorId: string, password: string) {
  if (id === actorId) throw ApiError.badRequest("Use Account settings to change your own password");
  const user = await User.findById(id).select("+password +failedLoginAttempts +lockUntil +tokenVersion");
  if (!user) throw ApiError.notFound("User not found");
  user.password = password;
  user.failedLoginAttempts = 0;
  user.lockUntil = undefined;
  await user.save();
  return user.toJSON();
}
