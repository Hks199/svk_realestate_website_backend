/**
 * Idempotent seed: upserts projects, services and testimonials by slug, creates the first
 * admin from ADMIN_* env vars, and syncs every collection's indexes.
 *   npm run seed
 * Safe to run repeatedly: it never deletes data and never touches leads.
 */
import mongoose from "mongoose";
import { connectDatabase, disconnectDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import {
  AuditLog,
  EstimatorPackage,
  EstimatorSettings,
  Lead,
  Media,
  Project,
  Quotation,
  Service,
  SiteSettings,
  Testimonial,
  User,
} from "../models/index.js";
import { ensureSite } from "../services/site.service.js";
import { seedProjects, seedServices, seedTestimonials } from "./seed-data.js";

async function run() {
  await connectDatabase();
  console.log(`Seeding ${mongoose.connection.name}…`);

  for (const model of [
    User,
    Project,
    Service,
    Testimonial,
    Lead,
    SiteSettings,
    Media,
    AuditLog,
    EstimatorPackage,
    EstimatorSettings,
    Quotation,
  ] as mongoose.Model<unknown>[]) {
    await model.syncIndexes();
  }
  console.log("✔ indexes synced");

  const projectOps = seedProjects.map((p) => ({
    updateOne: { filter: { slug: p.slug }, update: { $setOnInsert: p }, upsert: true },
  }));
  const pr = await Project.bulkWrite(projectOps);
  console.log(`✔ projects: ${pr.upsertedCount} added, ${seedProjects.length - pr.upsertedCount} already present`);

  const sr = await Service.bulkWrite(
    seedServices.map((s) => ({ updateOne: { filter: { slug: s.slug }, update: { $setOnInsert: s }, upsert: true } })),
  );
  console.log(`✔ services: ${sr.upsertedCount} added`);

  if ((await Testimonial.estimatedDocumentCount()) === 0) {
    const bySlug = new Map((await Project.find().select("slug").lean()).map((p) => [p.slug, p._id]));
    await Testimonial.insertMany(
      seedTestimonials.map(({ projectSlug, ...t }) => ({
        ...t,
        isPublished: false,
        ...(projectSlug && bySlug.get(projectSlug) ? { project: bySlug.get(projectSlug) } : {}),
      })),
    );
    console.log(`✔ testimonials: ${seedTestimonials.length} placeholders added (unpublished)`);
  }

  console.log((await ensureSite()) ? "✔ website content added" : "✔ website content already present");

  if (env.admin.email && env.admin.password) {
    if (await User.exists({ email: env.admin.email.toLowerCase() })) {
      console.log(`✔ admin ${env.admin.email} already exists`);
    } else {
      await User.create({ name: env.admin.name, email: env.admin.email, password: env.admin.password, role: "admin" });
      console.log(`✔ admin ${env.admin.email} created — change the password after first sign-in`);
    }
  }

  await disconnectDatabase();
  console.log("Done.");
}

run().catch(async (err) => {
  console.error(err);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
