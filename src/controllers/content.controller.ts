import type { Request, Response } from "express";
import type { ServiceCategory } from "../constants/index.js";
import * as catalog from "../services/catalog.service.js";
import * as dashboard from "../services/dashboard.service.js";
import * as testimonials from "../services/testimonial.service.js";
import { created, ok } from "../utils/response.js";

type IdParams = { id: string };
const PUBLIC_CACHE = "public, max-age=300, stale-while-revalidate=600";

/* ───────────── Services catalogue ───────────── */

export async function listServices(req: Request, res: Response) {
  const q = req.query as unknown as { category?: ServiceCategory; includeInactive: boolean };
  const includeInactive = !!req.user && q.includeInactive;
  if (!req.user) res.set("Cache-Control", PUBLIC_CACHE);
  ok(res, await catalog.listServices({ ...q, includeInactive }));
}

export async function groupedServices(_req: Request, res: Response) {
  res.set("Cache-Control", PUBLIC_CACHE);
  ok(res, await catalog.groupedServices());
}

export async function getService(req: Request<{ slug: string }>, res: Response) {
  res.set("Cache-Control", PUBLIC_CACHE);
  ok(res, await catalog.getService(req.params.slug));
}

export async function createService(req: Request, res: Response) {
  created(res, await catalog.createService(req.body), "Service created");
}

export async function updateService(req: Request<IdParams>, res: Response) {
  ok(res, await catalog.updateService(req.params.id, req.body), { message: "Service updated" });
}

export async function deleteService(req: Request<IdParams>, res: Response) {
  await catalog.deleteService(req.params.id);
  ok(res, null, { message: "Service deleted" });
}

/* ───────────── Testimonials ───────────── */

export async function listTestimonials(req: Request, res: Response) {
  const q = req.query as unknown as Parameters<typeof testimonials.listTestimonials>[0];
  const includeUnpublished = !!req.user && q.includeUnpublished;
  if (!req.user) res.set("Cache-Control", PUBLIC_CACHE);
  const { items, meta, rating } = await testimonials.listTestimonials({ ...q, includeUnpublished });
  ok(res, items, { meta: { ...meta, rating } });
}

export async function createTestimonial(req: Request, res: Response) {
  created(res, await testimonials.createTestimonial(req.body), "Testimonial created");
}

export async function updateTestimonial(req: Request<IdParams>, res: Response) {
  ok(res, await testimonials.updateTestimonial(req.params.id, req.body), { message: "Testimonial updated" });
}

export async function deleteTestimonial(req: Request<IdParams>, res: Response) {
  await testimonials.deleteTestimonial(req.params.id);
  ok(res, null, { message: "Testimonial deleted" });
}

/* ───────────── Dashboard ───────────── */

export async function overview(req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  ok(res, await dashboard.getOverview(req.user!, req.query as unknown as dashboard.DashboardInput));
}
