import { Router } from "express";
import * as users from "../controllers/user.controller.js";
import { authenticate, authorize } from "../middlewares/auth.middleware.js";
import { track } from "../middlewares/track.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { idParam } from "../validators/common.validator.js";
import { createUserSchema, listUsersQuery, updateUserSchema, resetPasswordSchema } from "../validators/user.validator.js";

const router = Router();

router.use(authenticate);

router.get("/", authorize("admin", "manager"), validate({ query: listUsersQuery }), users.list);
router.post("/", authorize("admin"), validate({ body: createUserSchema }), track("user"), users.create);
router.patch("/:id", authorize("admin"), validate({ params: idParam, body: updateUserSchema }), track("user"), users.update);
router.delete("/:id", authorize("admin"), validate({ params: idParam }), track("user"), users.deactivate);
router.patch(
  "/:id/password",
  authorize("admin"),
  validate({ params: idParam, body: resetPasswordSchema }),
  track("user"),
  users.resetPassword,
);

export default router;
