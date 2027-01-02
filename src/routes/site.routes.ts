import { Router } from "express";
import * as siteCtrl from "../controllers/site.controller.js";
import { authenticate, authorize, optionalAuth } from "../middlewares/auth.middleware.js";
import { uploadLimiter } from "../middlewares/rateLimit.middleware.js";
import { sanitizeInput } from "../middlewares/sanitize.middleware.js";
import { track } from "../middlewares/track.middleware.js";
import { singleUpload } from "../middlewares/upload.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { idParam } from "../validators/common.validator.js";
import {
  deleteMediaQuery,
  listAuditQuery,
  listMediaQuery,
  updateMediaSchema,
  updateSiteSchema,
  uploadMediaBody,
} from "../validators/site.validator.js";

const editors = [authenticate, authorize("admin", "manager")];

/* ───────────── /site: website content ───────────── */
export const siteRoutes = Router();
siteRoutes.get("/", optionalAuth, siteCtrl.getSite);
siteRoutes.patch("/", ...editors, validate({ body: updateSiteSchema }), track("site", ["site"]), siteCtrl.updateSite);
// E-mail delivery for lead alerts: status and a test send (admins only).
siteRoutes.get("/mail-status", authenticate, authorize("admin"), siteCtrl.mailStatus);
siteRoutes.post("/mail-test", authenticate, authorize("admin"), siteCtrl.mailTest);

/* ───────────── /media: uploads library ─────────────
   Upload order matters: authenticate before the body is read, so anonymous
   requests are refused without buffering their file. */
export const mediaRoutes = Router();
mediaRoutes.use(...editors);
mediaRoutes.get("/", validate({ query: listMediaQuery }), siteCtrl.listMedia);
mediaRoutes.post(
  "/",
  uploadLimiter,
  singleUpload,
  sanitizeInput, // multipart fields arrive after the global sanitiser ran
  validate({ body: uploadMediaBody }),
  track("media"),
  siteCtrl.upload,
);
mediaRoutes.patch("/:id", validate({ params: idParam, body: updateMediaSchema }), track("media"), siteCtrl.updateMedia);
mediaRoutes.delete(
  "/:id",
  validate({ params: idParam, query: deleteMediaQuery }),
  track("media"),
  siteCtrl.deleteMedia,
);

/* ───────────── /audit-logs: admin only ───────────── */
export const auditRoutes = Router();
auditRoutes.get("/", authenticate, authorize("admin"), validate({ query: listAuditQuery }), siteCtrl.listAudit);
