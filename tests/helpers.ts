import request from "supertest";
import { createApp } from "../src/app.js";
import type { Role } from "../src/constants/index.js";
import { Project, User } from "../src/models/index.js";
import { seedProjects } from "../src/scripts/seed-data.js";

export const app = createApp();
export const api = () => request(app);

export const PASSWORD = "Str0ng!Passw0rd";

export async function createUser(role: Role, email = `${role}@sunvika.test`) {
  return User.create({ name: `${role[0]!.toUpperCase()}${role.slice(1)} User`, email, password: PASSWORD, role });
}

/** Creates a user and returns an Authorization header for it. */
export async function signIn(role: Role, email?: string) {
  const user = await createUser(role, email);
  const res = await api().post("/api/v1/auth/login").send({ email: user.email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { user, auth: { Authorization: `Bearer ${res.body.data.accessToken as string}` } };
}

export const seedAllProjects = () => Project.insertMany(seedProjects);

export const futureDate = (days = 5) => new Date(Date.now() + days * 864e5).toISOString();
