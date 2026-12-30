import { beforeEach, describe, expect, it } from "vitest";
import { Lead, Project, Testimonial } from "../src/models/index.js";
import { api, seedAllProjects, signIn } from "./helpers.js";

describe("projects", () => {
  beforeEach(async () => {
    await seedAllProjects();
  });

  it("lists published projects with facets for the filter sidebar", async () => {
    const res = await api().get("/api/v1/projects");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(6);
    expect(res.body.data[0].isFeatured).toBe(true); // default sort: featured first
    expect(res.body.data[0].description).toBeUndefined(); // card projection only
    const residential = res.body.meta.facets.categories.find((c: { value: string }) => c.value === "Residential");
    expect(residential.count).toBe(3);
    expect(res.headers["cache-control"]).toMatch(/public/);
  });

  it("filters by several categories and keeps facet counts for other categories", async () => {
    const res = await api().get("/api/v1/projects?category=Villas,Plots");
    expect(res.body.meta.total).toBe(2);
    // category facet ignores its own filter, so the sidebar still shows all options
    expect(res.body.meta.facets.categories).toHaveLength(4);
  });

  it("filters by budget and sorts by price", async () => {
    const res = await api().get("/api/v1/projects?maxPrice=5000000&sort=price_asc");
    const prices = res.body.data.map((p: { price: { min: number } }) => p.price.min);
    expect(prices).toEqual([...prices].sort((a: number, b: number) => a - b));
    expect(Math.max(...prices)).toBeLessThanOrEqual(5_000_000);
  });

  it("supports full-text search", async () => {
    const res = await api().get("/api/v1/projects?q=penthouse");
    expect(res.body.data[0].slug).toBe("sunvika-the-crest");
  });

  it("finds projects near a point, sorted by distance", async () => {
    const res = await api().get("/api/v1/projects?near=81.7036,21.2361&radiusKm=5");
    expect(res.status).toBe(200);
    expect(res.body.data[0].slug).toBe("sunvika-aurum-heights");
    expect(res.body.data[0].distanceKm).toBe(0);
  });

  it("returns a project page with testimonials and related projects", async () => {
    const crest = await Project.findOne({ slug: "sunvika-the-crest" });
    await Testimonial.create({ name: "Rahul Sharma", quote: "Wonderful penthouse, great team.", project: crest!._id });
    const res = await api().get("/api/v1/projects/sunvika-the-crest");
    expect(res.status).toBe(200);
    expect(res.body.data.testimonials).toHaveLength(1);
    expect(res.body.data.related.length).toBeGreaterThan(0);
    expect(res.body.data.related.every((p: { category: string }) => p.category === "Residential")).toBe(true);
  });

  it("hides drafts from the public but shows them to staff", async () => {
    await Project.updateOne({ slug: "sunvika-the-crest" }, { isPublished: false });
    expect((await api().get("/api/v1/projects/sunvika-the-crest")).status).toBe(404);
    const { auth } = await signIn("manager");
    expect((await api().get("/api/v1/projects/sunvika-the-crest").set(auth)).status).toBe(200);
  });

  it("validates and creates a project with an auto slug and price label", async () => {
    const { auth } = await signIn("manager");
    const bad = await api().post("/api/v1/projects").set(auth).send({ name: "X" });
    expect(bad.status).toBe(422);
    const res = await api()
      .post("/api/v1/projects")
      .set(auth)
      .send({
        name: "Sunvika Lake View",
        category: "Residential",
        status: "Upcoming",
        location: { locality: "Telibandha" },
        price: { min: 7500000 },
        media: { cover: "https://images.example.com/lake.jpg" },
        description: "Lake-facing homes with large balconies and a landscaped promenade.",
      });
    expect(res.status).toBe(201);
    expect(res.body.data.slug).toBe("sunvika-lake-view");
    expect(res.body.data.price.label).toBe("₹ 75 L onwards");
  });

  it("guards inventory and unpublishes (not deletes) projects that have leads", async () => {
    const { auth } = await signIn("admin");
    const p = await Project.findOne({ slug: "sunvika-palm-villas" });
    expect((await api().patch(`/api/v1/projects/${p!.id}/inventory`).set(auth).send({ available: 999 })).status).toBe(400);
    await Lead.create({ type: "enquiry", name: "A B", phone: "+919876543210", project: p!._id });
    const del = await api().delete(`/api/v1/projects/${p!.id}`).set(auth);
    expect(del.body.data).toMatchObject({ deleted: false, unpublished: true });
  });
});
