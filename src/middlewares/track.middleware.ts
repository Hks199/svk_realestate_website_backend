import type { NextFunction, Request, Response } from "express";
import type { AuditAction, AuditEntity } from "../models/index.js";
import * as audit from "../services/audit.service.js";
import { refreshWebsite, type WebsiteTag } from "../services/revalidate.service.js";

const ACTION: Record<string, AuditAction> = { POST: "create", PUT: "update", PATCH: "update", DELETE: "delete" };

/**
 * Put on a write route, after authenticate. Once the change has succeeded it
 *  1. writes an audit-log entry (who, what, when), and
 *  2. tells the website to refresh the affected content.
 * Nothing happens for a failed request, so the log only ever shows real changes.
 */
export const track =
  (entity: AuditEntity, tags: readonly WebsiteTag[] = []) =>
  (req: Request, res: Response, next: NextFunction) => {
    res.on("finish", () => {
      if (res.statusCode >= 400 || !req.user || res.locals.skipTrack) return;
      refreshWebsite(tags);
      const params = req.params as Record<string, string | undefined>;
      void audit.record({
        actor: req.user,
        action: ACTION[req.method] ?? "update",
        entity,
        entityId: params.id ?? (res.locals.entityId as string | undefined),
        label: res.locals.entityLabel as string | undefined,
        method: req.method,
        path: req.originalUrl.split("?")[0] ?? req.path,
        requestId: String(req.id),
      });
    });
    next();
  };
