/**
 * Creates (or promotes) an admin account.
 *   npm run create-admin                       → ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD from .env
 *   npm run create-admin -- a@b.com "Full Name" → that e-mail and name, password from ADMIN_PASSWORD
 */
import { connectDatabase, disconnectDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import { User } from "../models/index.js";
import { strongPassword } from "../validators/auth.validator.js";

async function run() {
  const [emailArg, nameArg] = process.argv.slice(2);
  const email = (emailArg ?? env.admin.email).toLowerCase();
  const name = nameArg ?? env.admin.name;
  const password = env.admin.password;

  if (!email || !password) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env first.");
  const { error } = strongPassword.validate(password);
  if (error) throw new Error(`ADMIN_PASSWORD ${error.message.replace(/^"value" /, "")}`);

  await connectDatabase();
  const existing = await User.findOne({ email });
  if (existing) {
    existing.role = "admin";
    existing.isActive = true;
    await existing.save();
    console.log(`✔ ${email} is now an active admin`);
  } else {
    await User.create({ name, email, password, role: "admin" });
    console.log(`✔ admin ${email} created`);
  }
  await disconnectDatabase();
}

run().catch(async (err) => {
  console.error(`✖ ${err instanceof Error ? err.message : err}`);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
