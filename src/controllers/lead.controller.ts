import type { Request, Response } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { LeadType } from "../constants/index.js";
import * as leadService from "../services/lead.service.js";
import { estimateSolar } from "../services/solar.service.js";
import { hashIp } from "../utils/helpers.js";
import { created, ok } from "../utils/response.js";

type IdParams = { id: string };

export const THANKS: Record<LeadType, string> = {
  enquiry: "Thank you! Our advisor will call you within one working day.",
  site_visit: "Your site visit request is received. We will call you to confirm the time.",
  solar_quote: "Thank you! Our solar engineer will call you to schedule a free site survey.",
  callback: "Thank you! We will call you back shortly.",
  construction_quote: "Your quotation is ready. Our engineer will call you to discuss it and visit your site.",
};

/** Factory for the four public form endpoints. */
export const submit = (type: LeadType) => async (req: Request, res: Response) => {
  const { website, ...input } = req.body as leadService.PublicLeadInput & { website?: string };

  // Honeypot filled → a bot. Answer like a success so it learns nothing; store nothing.
  if (website) {
    req.log.warn({ type }, "Honeypot triggered, lead discarded");
    return created(res, { reference: Math.random().toString(36).slice(2, 10).toUpperCase(), type }, THANKS[type]);
  }

  const { lead } = await leadService.submitLead(type, input, {
    ipHash: hashIp(req.ip),
    userAgent: req.get("user-agent")?.slice(0, 300),
  });
  created(res, leadService.publicLeadView(lead), THANKS[type]);
};

/** Live calculator for the website (no data stored). */
export async function solarEstimate(req: Request, res: Response) {
  const { segment, monthlyBill } = req.query as unknown as { segment: "residential" | "commercial"; monthlyBill: number };
  res.set("Cache-Control", "public, max-age=3600");
  ok(res, estimateSolar(segment, monthlyBill));
}

/* ───────────── Admin ───────────── */

export async function list(req: Request, res: Response) {
  const { items, meta, counts } = await leadService.listLeads(
    req.query as unknown as leadService.ListLeadsInput,
    req.user!,
  );
  ok(res, items, { meta: { ...meta, counts } });
}

export async function getOne(req: Request<IdParams>, res: Response) {
  ok(res, await leadService.getLead(req.params.id, req.user!));
}

export async function related(req: Request<IdParams>, res: Response) {
  ok(res, await leadService.getRelatedLeads(req.params.id, req.user!));
}

export async function update(req: Request<IdParams>, res: Response) {
  ok(res, await leadService.updateLead(req.params.id, req.body, req.user!), { message: "Lead updated" });
}

export async function addActivity(req: Request<IdParams>, res: Response) {
  created(res, await leadService.addActivity(req.params.id, req.body, req.user!), "Activity added");
}

export async function bulkAssign(req: Request, res: Response) {
  const { ids, assignedTo } = req.body as { ids: string[]; assignedTo: string | null };
  ok(res, await leadService.bulkAssign(ids, assignedTo, req.user!), { message: "Leads updated" });
}

export async function remove(req: Request<IdParams>, res: Response) {
  await leadService.deleteLead(req.params.id);
  ok(res, null, { message: "Lead deleted" });
}

export async function exportCsv(req: Request, res: Response) {
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="sunvika-leads-${stamp}.csv"`);
  res.setHeader("Cache-Control", "no-store");
  await pipeline(Readable.from(leadService.exportLeadsCsv(req.query as Partial<leadService.ListLeadsInput>, req.user!)), res);
}
