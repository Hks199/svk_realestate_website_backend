/**
 * Loads the estimator Excel file into the database, the same way as
 * Admin panel → Estimator → Import Excel (same checks, one transaction).
 *   npm run import-estimator -- "C:\path\Sunvika_Estimator_Developer_File.xlsx"          (check only)
 *   npm run import-estimator -- "C:\path\Sunvika_Estimator_Developer_File.xlsx" --apply  (save)
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { connectDatabase, disconnectDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import { User } from "../models/index.js";
import { importWorkbook } from "../services/estimator.service.js";

async function run() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const apply = args.includes("--apply");
  if (!file) throw new Error('Give the Excel file: npm run import-estimator -- "path/to/file.xlsx" [--apply]');

  const buffer = await readFile(file);
  await connectDatabase();
  const admin =
    (env.admin.email && (await User.findOne({ email: env.admin.email.toLowerCase(), role: "admin" }).lean())) ||
    (await User.findOne({ role: "admin", isActive: true }).sort({ createdAt: 1 }).lean());
  if (!admin) throw new Error("No admin account found. Run npm run seed or npm run create-admin first.");

  const res = await importWorkbook(buffer, {
    apply,
    fileName: path.basename(file),
    user: { id: String(admin._id), name: admin.name, email: admin.email, role: admin.role },
  });

  console.log(`Sheets: ${res.sheets.join(", ")}`);
  console.log(
    `Found ${res.counts.packages} packages, ${res.counts.materials} materials, ${res.counts.options} options, ${res.counts.scope} scope items, ` +
      `${res.counts.extraCharges ?? "no"} extra charges, ${res.counts.terms ?? "no"} terms`,
  );
  for (const e of res.errors) console.log(`✖ ${e.sheet}${e.row ? ` row ${e.row}` : ""}: ${e.message}`);
  for (const w of res.warnings) console.log(`! ${w.sheet}${w.row ? ` row ${w.row}` : ""}: ${w.message}`);
  const c = res.changes;
  if (c.added.length) console.log(`+ new packages: ${c.added.join(", ")}`);
  if (c.removed.length) console.log(`- packages removed: ${c.removed.join(", ")}`);
  for (const r of c.rateChanges) console.log(`~ ${r.packageId} rate ₹${r.from} → ₹${r.to}`);
  for (const o of c.optionChanges) console.log(`~ ${o.packageId}: ${o.changed} options changed, ${o.added} added, ${o.removed} removed`);

  if (!res.ok) process.exitCode = 1;
  console.log(res.applied ? "✔ Saved." : res.ok ? "Checked only. Add --apply to save." : "Nothing saved: fix the errors above.");
  await disconnectDatabase();
}

run().catch(async (err: Error) => {
  console.error(err.message);
  await disconnectDatabase().catch(() => undefined);
  process.exit(1);
});
