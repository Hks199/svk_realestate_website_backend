import { Router } from "express";
import * as content from "../controllers/content.controller.js";
import { authenticate, authorize, optionalAuth } from "../middlewares/auth.middleware.js";
import { track } from "../middlewares/track.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { idParam, slugParam } from "../validators/common.validator.js";
import {
  createServiceSchema,
  createTestimonialSchema,
  dashboardQuery,
  listServicesQuery,
  listTestimonialsQuery,
  updateServiceSchema,
  updateTestimonialSchema,
} from "../validators/content.validator.js";

const editors = [authenticate, authorize("admin", "manager")];

/* ───────────── /services ───────────── */
export const serviceRoutes = Router();
serviceRoutes.get("/", optionalAuth, validate({ query: listServicesQuery }), content.listServices);
serviceRoutes.get("/grouped", content.groupedServices);
serviceRoutes.get("/:slug", validate({ params: slugParam }), content.getService);
serviceRoutes.post("/", ...editors, validate({ body: createServiceSchema }), track("service", ["services"]), content.createService);
serviceRoutes.patch("/:id", ...editors, validate({ params: idParam, body: updateServiceSchema }), track("service", ["services"]), content.updateService);
serviceRoutes.delete("/:id", ...editors, validate({ params: idParam }), track("service", ["services"]), content.deleteService);

/* ───────────── /testimonials ───────────── */
export const testimonialRoutes = Router();
testimonialRoutes.get("/", optionalAuth, validate({ query: listTestimonialsQuery }), content.listTestimonials);
testimonialRoutes.post("/", ...editors, validate({ body: createTestimonialSchema }), track("testimonial", ["testimonials", "projects"]), content.createTestimonial);
testimonialRoutes.patch(
  "/:id",
  ...editors,
  validate({ params: idParam, body: updateTestimonialSchema }),
  track("testimonial", ["testimonials", "projects"]),
  content.updateTestimonial,
);
testimonialRoutes.delete("/:id", ...editors, validate({ params: idParam }), track("testimonial", ["testimonials", "projects"]), content.deleteTestimonial);

/* ───────────── /dashboard ───────────── */
export const dashboardRoutes = Router();
dashboardRoutes.get("/overview", authenticate, validate({ query: dashboardQuery }), content.overview);
