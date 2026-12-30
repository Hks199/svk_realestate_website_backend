import type { Request, Response } from "express";
import * as userService from "../services/user.service.js";
import { created, ok } from "../utils/response.js";

type Params = { id: string };

export async function list(req: Request, res: Response) {
  const { items, meta } = await userService.listUsers(req.query as unknown as userService.ListUsersInput);
  ok(res, items, { meta });
}

export async function create(req: Request, res: Response) {
  created(res, await userService.createUser(req.body), "User created");
}

export async function update(req: Request<Params>, res: Response) {
  ok(res, await userService.updateUser(req.params.id, req.user!.id, req.body), { message: "User updated" });
}

export async function deactivate(req: Request<Params>, res: Response) {
  ok(res, await userService.deactivateUser(req.params.id, req.user!.id), { message: "User deactivated" });
}

export async function resetPassword(req: Request<Params>, res: Response) {
  const { password } = req.body as { password: string };
  ok(res, await userService.resetPassword(req.params.id, req.user!.id, password), {
    message: "Password changed. They have been signed out everywhere.",
  });
}
