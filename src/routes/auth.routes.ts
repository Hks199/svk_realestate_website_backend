import { Router } from "express";
import * as auth from "../controllers/auth.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authLimiter } from "../middlewares/rateLimit.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { changePasswordSchema, loginSchema } from "../validators/auth.validator.js";

const router = Router();

router.post("/login", authLimiter, validate({ body: loginSchema }), auth.login);
router.post("/refresh", authLimiter, auth.refresh);
router.post("/logout", authenticate, auth.logout);
router.get("/me", authenticate, auth.me);
router.patch("/password", authenticate, authLimiter, validate({ body: changePasswordSchema }), auth.changePassword);

export default router;
