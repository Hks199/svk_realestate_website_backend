import type { Request, Response } from "express";
import * as estimator from "../services/estimator.service.js";
import { ApiError } from "../utils/ApiError.js";
import { hashIp } from "../utils/helpers.js";
import { created, ok } from "../utils/response.js";
import { THANKS } from "./lead.controller.js";

type PackageParams = { packageId: string };
type IdParams = { id: string };

const isStaff = (req: Request) => Boolean(req.user);

/* ───────────── Website ───────────── */

export async function overview(req: Request, res: Response) {
  const staff = isStaff(req) && req.query.drafts === "true";
  res.set("Cache-Control", staff ? "private, no-store" : "public, max-age=60, stale-while-revalidate=600");
  ok(res, await estimator.getOverview({ includeDrafts: staff }));
}

export async function getPackage(req: Request<PackageParams>, res: Response) {
  const staff = isStaff(req);
  res.set("Cache-Control", staff ? "private, no-store" : "public, max-age=60, stale-while-revalidate=600");
  ok(res, await estimator.getPackage(req.params.packageId, { includeDrafts: staff }));
}

export async function createQuote(req: Request, res: Response) {
  const { website, ...input } = req.body as estimator.QuoteInput & { website?: string };
  if (website) {
    // Honeypot (a field people never see): store nothing. Unlike the lead forms there is no
    // fake success here, because the website would then open a quotation that does not exist.
    req.log.warn("Honeypot triggered, quotation discarded");
    throw ApiError.badRequest("Please call us to get your quotation");
  }
  const result = await estimator.createQuotation(input, {
    ipHash: hashIp(req.ip),
    userAgent: req.get("user-agent")?.slice(0, 300),
  });
  created(res, result, THANKS.construction_quote);
}

export async function sharedQuote(req: Request<{ token: string }>, res: Response) {
  res.set("Cache-Control", "private, no-store");
  res.set("X-Robots-Tag", "noindex");
  ok(res, await estimator.getSharedQuotation(req.params.token));
}

/* ───────────── Admin ───────────── */

export async function updatePackage(req: Request<PackageParams>, res: Response) {
  const pkg = await estimator.updatePackage(req.params.packageId, req.body, req.user!);
  res.locals.entityId = pkg.packageId;
  ok(res, pkg, { message: "Package saved" });
}

export async function updateSettings(req: Request, res: Response) {
  res.locals.entityLabel = "Estimator settings";
  ok(res, await estimator.updateSettings(req.body, req.user!), { message: "Settings saved" });
}

export async function importFile(req: Request, res: Response) {
  const file = req.file;
  if (!file) throw ApiError.badRequest("Choose the estimator Excel file (.xlsx) to upload");
  // An .xlsx file is a ZIP archive: check its first bytes, not its name.
  if (file.buffer.length < 4 || file.buffer.readUInt32LE(0) !== 0x04034b50) {
    throw ApiError.badRequest("This is not an Excel .xlsx file. In Excel use File → Save As → Excel Workbook (.xlsx).");
  }
  const apply = (req.query as { mode?: string }).mode === "apply";
  const result = await estimator.importWorkbook(file.buffer, {
    apply,
    fileName: file.originalname,
    user: req.user!,
  });
  // A preview (or a refused import) changes nothing: no audit entry, no website refresh.
  if (!result.applied) res.locals.skipTrack = true;
  res.locals.entityLabel = `Excel import: ${file.originalname}`.slice(0, 160);
  ok(res, result, { message: result.applied ? "Estimator updated from the Excel file" : undefined });
}

export async function exportFile(_req: Request, res: Response) {
  const buffer = await estimator.exportWorkbook();
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="sunvika-estimator-${stamp}.xlsx"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(buffer);
}

export async function listQuotes(req: Request, res: Response) {
  const { items, meta, summary, byPackage, topUpgrades } = await estimator.listQuotations(
    req.query as unknown as estimator.ListQuotationsInput,
  );
  ok(res, items, { meta: { ...meta, summary, byPackage, topUpgrades } });
}

export async function getQuote(req: Request<IdParams>, res: Response) {
  ok(res, await estimator.getQuotation(req.params.id));
}

export async function deleteQuote(req: Request<IdParams>, res: Response) {
  const q = await estimator.deleteQuotation(req.params.id);
  res.locals.entityLabel = q.quoteNo;
  ok(res, null, { message: "Quotation deleted" });
}
