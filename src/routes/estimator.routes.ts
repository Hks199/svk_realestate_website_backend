import { Router } from "express";
import * as est from "../controllers/estimator.controller.js";
import { authenticate, authorize, optionalAuth } from "../middlewares/auth.middleware.js";
import { calculatorLimiter, leadLimiter, uploadLimiter } from "../middlewares/rateLimit.middleware.js";
import { track } from "../middlewares/track.middleware.js";
import { workbookUpload } from "../middlewares/upload.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { idParam } from "../validators/common.validator.js";
import {
  createQuoteSchema,
  importQuery,
  listQuotationsQuery,
  packageParam,
  tokenParam,
  updatePackageSchema,
  updateSettingsSchema,
} from "../validators/estimator.validator.js";

const editors = [authenticate, authorize("admin", "manager")];

/* ───────────── /estimator: packages, options, scope, extra charges, terms ───────────── */
export const estimatorRoutes = Router();

// Website (staff signed in to the panel also see unpublished packages).
estimatorRoutes.get("/", optionalAuth, est.overview);
estimatorRoutes.get("/packages/:packageId", optionalAuth, validate({ params: packageParam }), est.getPackage);

// Admin panel. Authenticate before multer reads the body, so anonymous uploads are never buffered.
estimatorRoutes.get("/export", ...editors, est.exportFile);
estimatorRoutes.post(
  "/import",
  ...editors,
  uploadLimiter,
  validate({ query: importQuery }),
  workbookUpload,
  track("estimator", ["estimator"]),
  est.importFile,
);
estimatorRoutes.patch("/settings", ...editors, validate({ body: updateSettingsSchema }), track("estimator", ["estimator"]), est.updateSettings);
estimatorRoutes.patch(
  "/packages/:packageId",
  ...editors,
  validate({ params: packageParam, body: updatePackageSchema }),
  track("estimator", ["estimator"]),
  est.updatePackage,
);

/* ───────────── /quotations: what visitors generated ───────────── */
export const quotationRoutes = Router();

quotationRoutes.post("/", leadLimiter, validate({ body: createQuoteSchema }), est.createQuote);
quotationRoutes.get("/shared/:token", calculatorLimiter, validate({ params: tokenParam }), est.sharedQuote);

quotationRoutes.use(authenticate);
quotationRoutes.get("/", validate({ query: listQuotationsQuery }), est.listQuotes);
quotationRoutes.get("/:id", validate({ params: idParam }), est.getQuote);
quotationRoutes.delete("/:id", authorize("admin"), validate({ params: idParam }), track("quotation"), est.deleteQuote);
