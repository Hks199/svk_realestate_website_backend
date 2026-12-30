import type { Request, Response } from "express";
import * as projectService from "../services/project.service.js";
import { created, ok } from "../utils/response.js";

type IdParams = { id: string };

/** Public catalogue. Short shared-cache lifetime: the site can serve it from a CDN. */
export async function list(req: Request, res: Response) {
  const query = req.query as unknown as projectService.ListProjectsInput;
  // Drafts only for signed-in staff.
  const input = { ...query, includeDrafts: !!req.user && query.includeDrafts };
  const { items, meta, facets } = await projectService.listProjects(input);
  if (!req.user) res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  ok(res, items, { meta: { ...meta, facets } });
}

export async function getOne(req: Request<{ idOrSlug: string }>, res: Response) {
  const project = await projectService.getProject(req.params.idOrSlug, { includeDrafts: !!req.user });
  if (!req.user) res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  ok(res, project);
}

export async function create(req: Request, res: Response) {
  created(res, await projectService.createProject(req.body, req.user!.id), "Project created");
}

export async function update(req: Request<IdParams>, res: Response) {
  ok(res, await projectService.updateProject(req.params.id, req.body, req.user!.id), { message: "Project updated" });
}

export async function updateInventory(req: Request<IdParams>, res: Response) {
  const { available } = req.body as { available: number };
  ok(res, await projectService.updateInventory(req.params.id, available, req.user!.id), {
    message: "Inventory updated",
  });
}

export async function remove(req: Request<IdParams>, res: Response) {
  const result = await projectService.deleteProject(req.params.id);
  ok(res, result, { message: result.deleted ? "Project deleted" : "Project has leads, so it was unpublished instead" });
}
