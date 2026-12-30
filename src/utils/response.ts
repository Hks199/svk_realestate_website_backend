import type { Response } from "express";

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
}

/** Uniform success envelope: { success, message?, data, meta? }. */
export function ok<T>(res: Response, data: T, opts: { status?: number; message?: string; meta?: unknown } = {}) {
  describeEntity(res, data);
  return res.status(opts.status ?? 200).json({
    success: true,
    ...(opts.message ? { message: opts.message } : {}),
    data,
    ...(opts.meta ? { meta: opts.meta } : {}),
  });
}

export const created = <T>(res: Response, data: T, message?: string) =>
  ok(res, data, { status: 201, ...(message ? { message } : {}) });

export function pageMeta(page: number, limit: number, total: number): PageMeta {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return { page, limit, total, totalPages, hasNext: page < totalPages };
}

/**
 * Remembers the id and a readable name of the record a write returned, for the audit log
 * (see track.middleware.ts). Accepts the document itself or a wrapper like { user: doc }.
 */
function describeEntity(res: Response, data: unknown) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return;
  const d = data as Record<string, unknown>;
  const doc = (d._id ? d : (d.user ?? d.project ?? d.lead)) as Record<string, unknown> | undefined;
  const src = doc ?? d;
  const id = src._id ?? src.id;
  if (id) res.locals.entityId ??= String(id);
  const label = src.name ?? src.title ?? src.label ?? src.originalName ?? src.reference;
  if (typeof label === "string") res.locals.entityLabel ??= label;
}
