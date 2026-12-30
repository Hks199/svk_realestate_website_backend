import { describe, expect, it } from "vitest";
import { Lead } from "../src/models/index.js";
import { api, futureDate, seedAllProjects, signIn } from "./helpers.js";

const enquiry = { name: "Asha Verma", phone: "+91 98765-43210", email: "asha@example.com", interest: "Aurum Heights", message: "3 BHK price?" };

describe("public lead forms", () => {
  it("accepts the website's contact form and normalises the phone", async () => {
    const res = await api().post("/api/v1/leads/enquiry").send(enquiry);
    expect(res.status).toBe(201);
    expect(res.body.data.reference).toHaveLength(8);
    const lead = await Lead.findOne().select("+meta.ipHash").lean();
    expect(lead?.phone).toBe("+919876543210");
    expect(lead?.meta.ipHash).toHaveLength(32); // hashed, never the raw IP
  });

  it("returns field-level validation errors", async () => {
    const res = await api().post("/api/v1/leads/enquiry").send({ name: "A", phone: "123", email: "nope" });
    expect(res.status).toBe(422);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(["name", "phone", "email"]));
  });

  it("merges a repeat submission instead of creating a duplicate", async () => {
    await api().post("/api/v1/leads/enquiry").send(enquiry);
    await api().post("/api/v1/leads/enquiry").send({ ...enquiry, phone: "09876543210", message: "Any offers?" });
    const leads = await Lead.find().lean();
    expect(leads).toHaveLength(1);
    expect(leads[0]!.submissions).toBe(2);
    expect(leads[0]!.message).toBe("Any offers?");
  });

  it("silently discards honeypot (bot) submissions", async () => {
    const res = await api().post("/api/v1/leads/enquiry").send({ ...enquiry, website: "http://spam.example" });
    expect(res.status).toBe(201);
    expect(await Lead.countDocuments()).toBe(0);
  });

  it("books a site visit for a published project with high priority", async () => {
    await seedAllProjects();
    const res = await api()
      .post("/api/v1/leads/site-visit")
      .send({ name: "Ravi Kumar", phone: "9123456780", projectSlug: "sunvika-palm-villas", preferredDate: futureDate(), timeSlot: "evening" });
    expect(res.status).toBe(201);
    const lead = await Lead.findOne().lean();
    expect(lead).toMatchObject({ type: "site_visit", priority: "high", projectName: "Palm Villas" });

    const past = await api()
      .post("/api/v1/leads/site-visit")
      .send({ name: "Ravi Kumar", phone: "9123456780", projectSlug: "sunvika-palm-villas", preferredDate: "2020-01-01" });
    expect(past.status).toBe(422);
  });

  it("computes the solar quote on the server (client numbers are ignored)", async () => {
    const res = await api()
      .post("/api/v1/leads/solar-quote")
      .send({ name: "Meena Joshi", phone: "9988776655", segment: "residential", monthlyBill: 3000, estimate: { systemKw: 999 } });
    expect(res.status).toBe(201);
    // ₹3000 / ₹7 = 428.6 units → 3.57 kW → rounded up to 4 kW; subsidy capped at ₹78,000
    expect(res.body.data.estimate).toMatchObject({ systemKw: 4, panels: 8, systemCost: 232000, subsidy: 78000, netCost: 154000 });
  });

  it("serves the live solar calculator", async () => {
    const res = await api().get("/api/v1/leads/solar-estimate?segment=commercial&monthlyBill=150000");
    expect(res.status).toBe(200);
    expect(res.body.data.systemKw).toBe(139);
  });
});

describe("sales CRM", () => {
  it("scopes sales staff to their own leads", async () => {
    const { auth: managerAuth } = await signIn("manager");
    const { user: sales, auth: salesAuth } = await signIn("sales");
    await Lead.create([
      { type: "enquiry", name: "Mine Lead", phone: "+919000000001", assignedTo: sales._id },
      { type: "enquiry", name: "Other Lead", phone: "+919000000002" },
    ]);
    const mine = await api().get("/api/v1/leads").set(salesAuth);
    expect(mine.body.data.map((l: { name: string }) => l.name)).toEqual(["Mine Lead"]);
    const all = await api().get("/api/v1/leads").set(managerAuth);
    expect(all.body.meta.total).toBe(2);
    expect(all.body.meta.counts.new).toBe(2);
  });

  it("tracks the pipeline: first response, activity log, lost reason", async () => {
    const { user, auth } = await signIn("manager");
    const lead = await Lead.create({ type: "enquiry", name: "Kiran Rao", phone: "+919000000003" });

    const assigned = await api().patch(`/api/v1/leads/${lead.id}`).set(auth).send({ assignedTo: user.id, status: "contacted" });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.firstResponseAt).toBeTruthy();
    expect(assigned.body.data.assignedTo.name).toBe(user.name);

    const noReason = await api().patch(`/api/v1/leads/${lead.id}`).set(auth).send({ status: "lost" });
    expect(noReason.status).toBe(422);
    const lost = await api().patch(`/api/v1/leads/${lead.id}`).set(auth).send({ status: "lost", lostReason: "Budget" });
    expect(lost.body.data.closedAt).toBeTruthy();

    const detail = await api().get(`/api/v1/leads/${lead.id}`).set(auth);
    const kinds = detail.body.data.activities.map((a: { kind: string }) => a.kind);
    expect(kinds).toEqual(["assignment", "status", "status"]);
  });

  it("logging the first call moves a new lead to contacted and records it in the history", async () => {
    const { auth } = await signIn("manager");
    await api().post("/api/v1/leads/enquiry").send(enquiry);
    const lead = (await Lead.findOne().lean())!;
    const res = await api().post(`/api/v1/leads/${lead._id}/activities`).set(auth).send({ kind: "call", text: "Wants a 3 BHK" });
    expect(res.status).toBe(201);
    const after = (await Lead.findById(lead._id).lean())!;
    expect(after.status).toBe("contacted");
    expect(after.firstResponseAt).toBeInstanceOf(Date);
    expect(after.activities.map((a) => a.kind)).toEqual(["submission", "status", "call"]);
    expect(after.activities[1]).toMatchObject({ from: "new", to: "contacted" });
  });

  it("finds leads by partial phone number and by text", async () => {
    const { auth } = await signIn("admin");
    await Lead.create([
      { type: "enquiry", name: "Sunita Patel", phone: "+919811122233", interest: "Villas" },
      { type: "callback", name: "Arjun Mehta", phone: "+919700000000" },
    ]);
    expect((await api().get("/api/v1/leads?q=22233").set(auth)).body.data[0].name).toBe("Sunita Patel");
    expect((await api().get("/api/v1/leads?q=arjun").set(auth)).body.data[0].name).toBe("Arjun Mehta");
  });

  it("exports CSV with spreadsheet-formula injection neutralised", async () => {
    const { auth } = await signIn("admin");
    await Lead.create({ type: "enquiry", name: "Evil Person", phone: "+919000000004", message: "=HYPERLINK(\"http://x\")" });
    const res = await api().get("/api/v1/leads/export").set(auth);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.text).toContain(`"'=HYPERLINK(""http://x"")"`);
  });

  it("builds the dashboard with aggregations", async () => {
    const { auth } = await signIn("admin");
    await seedAllProjects();
    await api().post("/api/v1/leads/enquiry").send(enquiry);
    await api().post("/api/v1/leads/solar-quote").send({ name: "Meena Joshi", phone: "9988776655", segment: "commercial", monthlyBill: 150000 });
    const res = await api().get("/api/v1/dashboard/overview").set(auth);
    expect(res.status).toBe(200);
    const { leads, projects, team } = res.body.data;
    expect(leads.kpis.total).toBe(2);
    expect(leads.funnel).toHaveLength(8);
    expect(leads.solarPipeline[0]).toMatchObject({ segment: "commercial", quotes: 1, totalKw: 139 });
    expect(projects.inventory.length).toBeGreaterThan(0);
    expect(Array.isArray(team)).toBe(true);
  });
});
