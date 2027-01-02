import type { Request, Response } from "express";
import * as audit from "../services/audit.service.js";
import * as mail from "../services/mail.service.js";
import * as media from "../services/media.service.js";
import * as site from "../services/site.service.js";
import { ApiError } from "../utils/ApiError.js";
import { created, ok } from "../utils/response.js";

type IdParams = { id: string };

/* ───────────── Website content ───────────── */

export async function getSite(req: Request, res: Response) {
  if (req.user) {
    res.set("Cache-Control", "private, no-store");
    return ok(res, await site.getSiteForEditor());
  }
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  ok(res, await site.getSite());
}

export async function mailStatus(_req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  ok(res, await mail.mailStatus());
}

export async function mailTest(_req: Request, res: Response) {
  try {
    const sent = await mail.sendTestMail();
    ok(res, sent, { message: `Test email sent to ${sent.to.join(", ")}` });
  } catch (err) {
    throw ApiError.badRequest(`Could not send: ${(err as Error).message}`);
  }
}

export async function updateSite(req: Request, res: Response) {
  res.locals.entityLabel = `Website content: ${Object.keys(req.body as object).join(", ")}`;
  ok(res, await site.updateSite(req.body, req.user!.id), { message: "Website content saved" });
}

/* ───────────── Media library ───────────── */

export async function upload(req: Request, res: Response) {
  if (!req.file) throw ApiError.badRequest('Attach a file in the "file" field');
  const body = req.body as { folder: string; alt?: string };
  created(res, await media.uploadMedia(req.file, body, req.user!.id), "File uploaded");
}

export async function listMedia(req: Request, res: Response) {
  const { items, meta } = await media.listMedia(req.query as unknown as media.ListMediaInput);
  ok(res, items, { meta });
}

export async function updateMedia(req: Request<IdParams>, res: Response) {
  ok(res, await media.updateMedia(req.params.id, req.body), { message: "File updated" });
}

export async function deleteMedia(req: Request<IdParams>, res: Response) {
  const { force } = req.query as unknown as { force: boolean };
  const result = await media.deleteMedia(req.params.id, { force });
  res.locals.entityLabel = result.label;
  ok(res, null, { message: "File deleted" });
}

/* ───────────── Audit log ───────────── */

export async function listAudit(req: Request, res: Response) {
  const { items, meta } = await audit.listAudit(req.query as unknown as audit.ListAuditInput);
  ok(res, items, { meta });
}
