import { describe, expect, it } from "vitest";
import { Lead } from "../src/models/index.js";
import { api } from "./helpers.js";

describe("platform & security", () => {
  it("serves health and readiness checks", async () => {
    expect((await api().get("/health")).status).toBe(200);
    const ready = await api().get("/ready");
    expect(ready.status).toBe(200);
    expect(ready.body.database).toBe(true);
  });

  it("sets hardened headers and hides the framework", async () => {
    const res = await api().get("/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("allows listed origins and rejects others", async () => {
    const okRes = await api().get("/api/v1/services").set("Origin", "http://localhost:3000");
    expect(okRes.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    const bad = await api().get("/api/v1/services").set("Origin", "https://evil.example");
    expect(bad.status).toBe(403);
    expect(bad.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("returns a JSON 404 for unknown routes", async () => {
    const res = await api().get("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
  });

  it("rejects malformed JSON cleanly", async () => {
    const res = await api().post("/api/v1/leads/enquiry").set("Content-Type", "application/json").send("{bad json");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Malformed JSON/);
  });

  it("blocks NoSQL operator injection", async () => {
    const res = await api()
      .post("/api/v1/auth/login")
      .send({ email: { $gt: "" }, password: { $ne: null } });
    expect(res.status).toBe(422);
  });

  it("strips HTML / script from stored text (XSS)", async () => {
    const res = await api()
      .post("/api/v1/leads/enquiry")
      .send({
        name: "Asha Verma",
        phone: "98765 43210",
        message: 'Hello <script>alert("x")</script><b>3 BHK</b> <img src=x onerror=alert(1)>please',
      });
    expect(res.status).toBe(201);
    const lead = await Lead.findOne().lean();
    expect(lead?.message).not.toMatch(/<|script|onerror/i);
    expect(lead?.message).toContain("3 BHK");
  });

  it("collapses duplicated query parameters (HPP)", async () => {
    const res = await api().get("/api/v1/projects?sort=newest&sort=price_asc&limit=5&limit=2");
    expect(res.status).toBe(200);
    expect(res.body.meta.limit).toBe(2);
  });

  it("caps request body size", async () => {
    const res = await api()
      .post("/api/v1/leads/enquiry")
      .send({ name: "A B", phone: "9876543210", message: "x".repeat(200_000) });
    expect(res.status).toBe(413);
  });
});
