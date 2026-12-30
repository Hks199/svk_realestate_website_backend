import { Router } from "express";
import authRoutes from "./auth.routes.js";
import { dashboardRoutes, serviceRoutes, testimonialRoutes } from "./content.routes.js";
import { estimatorRoutes, quotationRoutes } from "./estimator.routes.js";
import leadRoutes from "./lead.routes.js";
import projectRoutes from "./project.routes.js";
import { auditRoutes, mediaRoutes, siteRoutes } from "./site.routes.js";
import userRoutes from "./user.routes.js";

/** API v1. A future breaking change ships as /api/v2 alongside, never in place. */
const router = Router();

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/projects", projectRoutes);
router.use("/services", serviceRoutes);
router.use("/testimonials", testimonialRoutes);
router.use("/leads", leadRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/site", siteRoutes);
router.use("/media", mediaRoutes);
router.use("/audit-logs", auditRoutes);
router.use("/estimator", estimatorRoutes);
router.use("/quotations", quotationRoutes);

export default router;
