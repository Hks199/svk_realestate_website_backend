import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AuditLog, Media, Project, SiteSettings } from "../src/models/index.js";
import { seedProjects } from "../src/scripts/seed-data.js";
import { uploadRoot } from "../src/services/storage.service.js";
import { api, createUser, PASSWORD, signIn } from "./helpers.js";

/** A real 1×1 PNG. */
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex",
);

/** The audit entry is written once the response has finished, so give it a moment. */
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("website content (/site)", () => {
  it("serves the built-in content before anything is saved", async () => {
    const res = await api().get("/api/v1/site");
    expect(res.status).toBe(200);
    expect(res.body.data.isDefault).toBe(true);
    expect(res.body.data.company.name).toBe("Sunvika");
    expect(res.body.data.heroSlides.length).toBeGreaterThan(0);
    expect(res.headers["cache-control"]).toMatch(/public/);
  });

  it("lets a manager replace one section and keeps the others", async () => {
    const { auth } = await signIn("manager");
    const res = await api()
      .patch("/api/v1/site")
      .set(auth)
      .send({ contact: { phone: "+91 90000 11111", email: "sales@sunvika.in", address: "Raipur" } });
    expect(res.status).toBe(200);
    expect(res.body.data.contact.phone).toBe("+91 90000 11111");
    expect(res.body.data.updatedBy.name).toBe("Manager User");

    const pub = await api().get("/api/v1/site");
    expect(pub.body.data.isDefault).toBe(false);
    expect(pub.body.data.contact.email).toBe("sales@sunvika.in");
    expect(pub.body.data.company.fullName).toBe("Sunvika Builders & Developers"); // untouched section kept
    expect(pub.body.data.updatedBy).toBeUndefined(); // staff names are not public
    expect(await SiteSettings.countDocuments()).toBe(1);

    await settle();
    const log = await AuditLog.findOne({ entity: "site" }).lean();
    expect(log?.action).toBe("update");
    expect(log?.label).toContain("contact");
  });

  it("refuses sales staff and anonymous visitors", async () => {
    const { auth } = await signIn("sales");
    const body = { partners: ["UltraTech"] };
    expect((await api().patch("/api/v1/site").set(auth).send(body)).status).toBe(403);
    expect((await api().patch("/api/v1/site").send(body)).status).toBe(401);
  });

  it("only accepts Google Maps for the embedded map and safe links in slides", async () => {
    const { auth } = await signIn("admin");
    const map = await api()
      .patch("/api/v1/site")
      .set(auth)
      .send({ contact: { phone: "+91 90000 11111", mapEmbed: "https://evil.example/phish" } });
    expect(map.status).toBe(422);

    const slide = { key: "a", service: "Villas", title: "Hello *world*", href: "javascript:alert(1)", cta: "Go" };
    const res = await api().patch("/api/v1/site").set(auth).send({ heroSlides: [slide] });
    expect(res.status).toBe(422);
  });

  it("strips HTML from content", async () => {
    const { auth } = await signIn("admin");
    const res = await api()
      .patch("/api/v1/site")
      .set(auth)
      .send({ process: [{ title: "Consult<script>alert(1)</script>", text: "<b>Plan</b>" }] });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body.data.process)).not.toMatch(/<script|<b>/);
  });
});

describe("media library (/media)", () => {
  it("uploads an image, detects its type from the bytes and serves it", async () => {
    const { auth } = await signIn("manager");
    const res = await api()
      .post("/api/v1/media")
      .set(auth)
      .field("folder", "projects")
      .field("alt", "Front elevation")
      .attach("file", PNG, { filename: "photo.jpg", contentType: "image/jpeg" }); // name and type lie
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ kind: "image", mime: "image/png", folder: "projects", alt: "Front elevation" });
    expect(res.body.data.url).toMatch(/^http:\/\/api\.test\/uploads\/\d{4}\/\d{2}\/[\w-]+\.png$/);

    const key = (await Media.findById(res.body.data._id).lean())!.key;
    expect(existsSync(path.join(uploadRoot(), key))).toBe(true);

    const file = await api().get(`/uploads/${key}`);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(file.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(file.headers["content-security-policy"]).toContain("sandbox");

    const list = await api().get("/api/v1/media?kind=image").set(auth);
    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0].uploadedBy.name).toBe("Manager User");
    expect(list.body.meta.folders).toEqual([{ folder: "projects", count: 1 }]);
  });

  it("rejects SVG, HTML and other files whatever they are called", async () => {
    const { auth } = await signIn("admin");
    for (const [name, body] of [
      ["logo.svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
      ["page.png", "<!doctype html><html><script>alert(1)</script></html>"],
    ] as const) {
      const res = await api().post("/api/v1/media").set(auth).attach("file", Buffer.from(body), name);
      expect(res.status).toBe(400);
    }
    expect(await Media.countDocuments()).toBe(0);
  });

  it("does not let sales staff or visitors upload", async () => {
    const { auth } = await signIn("sales");
    expect((await api().post("/api/v1/media").set(auth).attach("file", PNG, "a.png")).status).toBe(403);
    expect((await api().post("/api/v1/media").attach("file", PNG, "a.png")).status).toBe(401);
  });

  it("will not delete a file the website still uses unless forced", async () => {
    const { auth } = await signIn("admin");
    const up = await api().post("/api/v1/media").set(auth).attach("file", PNG, "cover.png");
    const { _id: id, url } = up.body.data as { _id: string; url: string };
    await Project.create({ ...seedProjects[0], media: { cover: url, gallery: [] } });

    const blocked = await api().delete(`/api/v1/media/${id}`).set(auth);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.details.usedBy).toEqual(["Project: Aurum Heights"]);

    const forced = await api().delete(`/api/v1/media/${id}?force=true`).set(auth);
    expect(forced.status).toBe(200);
    expect(await Media.countDocuments()).toBe(0);
  });
});

describe("team management", () => {
  it("lets an admin reset a password, unlocking and signing the person out", async () => {
    const { auth } = await signIn("admin");
    const member = await createUser("sales");
    const login = await api().post("/api/v1/auth/login").send({ email: member.email, password: PASSWORD });
    const oldToken = login.body.data.accessToken as string;

    const res = await api()
      .patch(`/api/v1/users/${member.id}/password`)
      .set(auth)
      .send({ password: "N3w!Passw0rd-2027" });
    expect(res.status).toBe(200);

    expect((await api().get("/api/v1/auth/me").set({ Authorization: `Bearer ${oldToken}` })).status).toBe(401);
    const relogin = await api().post("/api/v1/auth/login").send({ email: member.email, password: "N3w!Passw0rd-2027" });
    expect(relogin.status).toBe(200);
  });

  it("rejects a weak password and resetting your own", async () => {
    const { auth, user } = await signIn("admin");
    const member = await createUser("sales");
    expect(
      (await api().patch(`/api/v1/users/${member.id}/password`).set(auth).send({ password: "password" })).status,
    ).toBe(422);
    expect(
      (await api().patch(`/api/v1/users/${user.id}/password`).set(auth).send({ password: "N3w!Passw0rd-2027" })).status,
    ).toBe(400);
  });
});

describe("audit log", () => {
  it("records who changed what, and only admins can read it", async () => {
    const { auth } = await signIn("admin");
    const created = await api()
      .post("/api/v1/services")
      .set(auth)
      .send({ title: "Waterproofing", category: "construction", summary: "Terrace and basement waterproofing." });
    expect(created.status).toBe(201);

    const failed = await api().post("/api/v1/services").set(auth).send({ title: "x" });
    expect(failed.status).toBe(422);
    await settle();

    const res = await api().get("/api/v1/audit-logs").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1); // the failed request is not logged
    expect(res.body.data[0]).toMatchObject({
      action: "create",
      entity: "service",
      label: "Waterproofing",
      actorName: "Admin User",
      entityId: created.body.data._id,
    });
    expect(res.body.meta.byEntity).toEqual([{ entity: "service", count: 1 }]);

    const manager = await signIn("manager");
    expect((await api().get("/api/v1/audit-logs").set(manager.auth)).status).toBe(403);
  });
});
