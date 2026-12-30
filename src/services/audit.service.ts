import { Types, type PipelineStage } from "mongoose";
import { logger } from "../config/logger.js";
import { AuditLog, type AuditAction, type AuditEntity } from "../models/index.js";
import type { AuthUser } from "../types/express.js";
import { pageMeta } from "../utils/response.js";

export interface AuditEntry {
  actor: AuthUser;
  action: AuditAction;
  entity: AuditEntity;
  entityId?: string;
  label?: string;
  method: string;
  path: string;
  requestId?: string;
}

/** Never throws: losing an audit line must not fail the change that was already made. */
export async function record(entry: AuditEntry) {
  try {
    await AuditLog.create({
      actor: new Types.ObjectId(entry.actor.id),
      actorName: entry.actor.name,
      actorRole: entry.actor.role,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      label: entry.label?.slice(0, 160),
      method: entry.method,
      path: entry.path.slice(0, 200),
      requestId: entry.requestId,
    });
  } catch (err) {
    logger.error({ err }, "Failed to write audit log");
  }
}

export interface ListAuditInput {
  page: number;
  limit: number;
  entity?: AuditEntity;
  action?: AuditAction;
  actor?: string;
  entityId?: string;
  from?: Date;
  to?: Date;
}

/** Activity feed with per-entity and per-person counts for the same filter, in one query. */
export async function listAudit({ page, limit, entity, action, actor, entityId, from, to }: ListAuditInput) {
  const match: Record<string, unknown> = {};
  if (entity) match.entity = entity;
  if (action) match.action = action;
  if (actor) match.actor = new Types.ObjectId(actor);
  if (entityId) match.entityId = entityId;
  if (from || to) match.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };

  const pipeline: PipelineStage[] = [
    { $match: match },
    {
      $facet: {
        items: [
          { $sort: { createdAt: -1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $project: { method: 0, requestId: 0 } },
        ],
        total: [{ $count: "n" }],
        byEntity: [{ $group: { _id: "$entity", count: { $sum: 1 } } }, { $sort: { count: -1 } }],
        byActor: [
          { $group: { _id: "$actor", name: { $last: "$actorName" }, count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 10 },
        ],
      },
    },
  ];

  const [r] = await AuditLog.aggregate<{
    items: unknown[];
    total: { n: number }[];
    byEntity: { _id: string; count: number }[];
    byActor: { _id: Types.ObjectId; name: string; count: number }[];
  }>(pipeline);

  return {
    items: r?.items ?? [],
    meta: {
      ...pageMeta(page, limit, r?.total[0]?.n ?? 0),
      byEntity: (r?.byEntity ?? []).map((e) => ({ entity: e._id, count: e.count })),
      byActor: (r?.byActor ?? []).map((a) => ({ id: a._id, name: a.name, count: a.count })),
    },
  };
}
