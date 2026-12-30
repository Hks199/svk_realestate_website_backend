import { Router } from "express";
import * as leads from "../controllers/lead.controller.js";
import { authenticate, authorize } from "../middlewares/auth.middleware.js";
import { calculatorLimiter, leadLimiter } from "../middlewares/rateLimit.middleware.js";
import { track } from "../middlewares/track.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { idParam } from "../validators/common.validator.js";
import {
  addActivitySchema,
  bulkAssignSchema,
  callbackSchema,
  enquirySchema,
  exportLeadsQuery,
  listLeadsQuery,
  siteVisitSchema,
  solarEstimateQuery,
  solarQuoteSchema,
  updateLeadSchema,
} from "../validators/lead.validator.js";

const router = Router();

/* ───────────── Public website forms ───────────── */
router.post("/enquiry", leadLimiter, validate({ body: enquirySchema }), leads.submit("enquiry"));
router.post("/site-visit", leadLimiter, validate({ body: siteVisitSchema }), leads.submit("site_visit"));
router.post("/solar-quote", leadLimiter, validate({ body: solarQuoteSchema }), leads.submit("solar_quote"));
router.post("/callback", leadLimiter, validate({ body: callbackSchema }), leads.submit("callback"));
router.get("/solar-estimate", calculatorLimiter, validate({ query: solarEstimateQuery }), leads.solarEstimate);

/* ───────────── Sales CRM (staff only) ───────────── */
router.use(authenticate);

router.get("/", validate({ query: listLeadsQuery }), leads.list);
router.get("/export", authorize("admin", "manager"), validate({ query: exportLeadsQuery }), leads.exportCsv);
router.patch("/bulk-assign", authorize("admin", "manager"), validate({ body: bulkAssignSchema }), track("lead"), leads.bulkAssign);
router.get("/:id", validate({ params: idParam }), leads.getOne);
router.get("/:id/related", validate({ params: idParam }), leads.related);
router.patch("/:id", validate({ params: idParam, body: updateLeadSchema }), track("lead"), leads.update);
router.post("/:id/activities", validate({ params: idParam, body: addActivitySchema }), track("lead"), leads.addActivity);
router.delete("/:id", authorize("admin"), validate({ params: idParam }), track("lead"), leads.remove);

export default router;
