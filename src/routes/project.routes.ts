import { Router } from "express";
import * as projects from "../controllers/project.controller.js";
import { authenticate, authorize, optionalAuth } from "../middlewares/auth.middleware.js";
import { track } from "../middlewares/track.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { idParam, slugOrIdParam } from "../validators/common.validator.js";
import {
  createProjectSchema,
  inventorySchema,
  listProjectsQuery,
  updateProjectSchema,
} from "../validators/project.validator.js";

const router = Router();

/* Public */
router.get("/", optionalAuth, validate({ query: listProjectsQuery }), projects.list);
router.get("/:idOrSlug", optionalAuth, validate({ params: slugOrIdParam }), projects.getOne);

/* Staff */
router.post("/", authenticate, authorize("admin", "manager"), validate({ body: createProjectSchema }), track("project", ["projects"]), projects.create);
router.patch(
  "/:id",
  authenticate,
  authorize("admin", "manager"),
  validate({ params: idParam, body: updateProjectSchema }),
  track("project", ["projects"]),
  projects.update,
);
router.patch(
  "/:id/inventory",
  authenticate,
  authorize("admin", "manager"),
  validate({ params: idParam, body: inventorySchema }),
  track("project", ["projects"]),
  projects.updateInventory,
);
router.delete("/:id", authenticate, authorize("admin"), validate({ params: idParam }), track("project", ["projects"]), projects.remove);

export default router;
