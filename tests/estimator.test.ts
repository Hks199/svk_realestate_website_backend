import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { EstimatorPackage, Lead, Quotation } from "../src/models/index.js";
import { api, signIn } from "./helpers.js";

/**
 * A small estimator workbook in the same layout as Sunvika_Estimator_Developer_File.xlsx:
 * a title and a description line, the header in row 4, then data.
 */
type Opt = [pkg: string, base: number, section: string, mid: string, mname: string, no: number, code: string, name: string, extra: number];

const OPTIONS: Opt[] = [
  ["G-B", 850, "Structure", "TMT", "TMT Steel", 1, "TMT-L", "Shreeji TMT", 0],
  ["G-B", 850, "Structure", "TMT", "TMT Steel", 2, "TMT-K", "Kamdhenu", 18],
  ["G-B", 850, "Structure", "TMT", "TMT Steel", 3, "TMT-J", "Jindal Panther", 25],
  ["G-B", 850, "Structure", "BRK", "Bricks", 1, "BRK-F", "Fly ash bricks", 0],
  ["G-B", 850, "Structure", "BRK", "Bricks", 2, "BRK-A", "AAC blocks", 18],
  ["G-B", 850, "Structure", "BRK", "Bricks", 3, "BRK-Z", "Red bricks", 0],
  ["V-B", 5000, "Kitchen", "VKT", "Kitchen", 1, "VKT-A", "Laminate kitchen", 0],
  ["V-B", 5000, "Kitchen", "VKT", "Kitchen", 2, "VKT-B", "Acrylic kitchen", 58],
];

async function workbook(edit?: (wb: ExcelJS.Workbook) => void) {
  const wb = new ExcelJS.Workbook();
  const pk = wb.addWorksheet("12 Packages");
  pk.addRow(["12 Packages"]);
  pk.addRow(["Base rate per sq ft of built-up area."]);
  pk.addRow([]);
  pk.addRow(["Package ID", "Category", "Package", "Name on website", "Rate (₹ per sq ft)", "Tagline (suggested)", "Best for"]);
  pk.addRow(["G-B", "Grey Structure", "Basic", "Grey - Basic", 850, "Strong Start", "Budget homes"]);
  pk.addRow(["V-B", "Villa Turnkey", "Basic", "Villa - Basic", 5000, "Comfort Villa", "Practical villa"]);
  pk.addRow([]);
  pk.addRow(["Saving when Grey + Finish is taken together"]); // notes below the table are ignored

  const op = wb.addWorksheet("Options Data");
  op.addRow(["Options Data"]);
  op.addRow(["One row per option."]);
  op.addRow([]);
  op.addRow(["record_id", "package_id", "base_rate", "section", "material_id", "material_name", "option_no", "option_code", "option_name", "specification", "is_included", "extra_per_sqft"]);
  for (const [pkg, base, section, mid, mname, no, code, name, extra] of OPTIONS) {
    op.addRow([`${pkg}-${mid}-${no}`, pkg, base, section, mid, mname, no, code, name, `${name} spec`, no === 1 ? "YES" : "NO", extra]);
  }

  const sc = wb.addWorksheet("Scope Data");
  sc.addRow(["Scope Data"]);
  sc.addRow(["One row per package and item."]);
  sc.addRow([]);
  sc.addRow(["scope_id", "package_id", "sort_order", "section", "item", "description", "included_text", "note", "material_id"]);
  sc.addRow(["G-B-S02", "G-B", 2, "Foundation", "Excavation", "Column pits", "Up to 6 ft", "Deeper is extra", ""]);
  sc.addRow(["G-B-S01", "G-B", 1, "Structure", "TMT Steel", "Bars as per drawing", "Shreeji TMT\nFe 500D", "", "TMT"]);

  const ex = wb.addWorksheet("Extra Charges");
  ex.addRow(["Extra Charges"]);
  ex.addRow(["Never added to the total."]);
  ex.addRow([]);
  ex.addRow(["Work", "Detail", "Unit", "Rate (₹)", "Applies to"]);
  ex.addRow(["Boundary wall", "Up to 6 ft", "sq ft", 250, "Grey"]);
  ex.addRow(["Architect fees", "Client cost", "-", "On quote", "Villa"]);

  const tm = wb.addWorksheet("Terms");
  tm.addRow(["Terms and Conditions"]);
  tm.addRow(["Show Villa terms for villa packages."]);
  tm.addRow([]);
  tm.addRow(["Grey packages"]);
  tm.addRow(["Quotation validity", "15 days from quotation receipt"]);
  tm.addRow(["Final payment", "Within 7 days after handover"]);
  tm.addRow([]);
  tm.addRow(["Villa packages"]);
  tm.addRow(["Rate basis", "Rate is indicative until drawings and BOQ are approved"]);

  edit?.(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const XLSX = "estimator.xlsx";

async function importAs(auth: Record<string, string>, file: Buffer, mode: "preview" | "apply") {
  return api().post(`/api/v1/estimator/import?mode=${mode}`).set(auth).attach("file", file, XLSX);
}

async function loaded() {
  const { auth } = await signIn("admin");
  const res = await importAs(auth, await workbook(), "apply");
  expect(res.status).toBe(200);
  expect(res.body.data.applied).toBe(true);
  return auth;
}

const customer = { name: "Ravi Kumar", phone: "98765 43210", email: "ravi@example.com", city: "Raipur" };

describe("estimator Excel import", () => {
  it("previews a file without saving it, then applies it", async () => {
    const { auth } = await signIn("manager");
    const preview = await importAs(auth, await workbook(), "preview");
    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({
      ok: true,
      applied: false,
      counts: { packages: 2, materials: 3, options: 8, scope: 2, extraCharges: 2, terms: 3 },
      changes: { added: ["G-B", "V-B"], removed: [] },
    });
    expect(await EstimatorPackage.countDocuments()).toBe(0);

    const applied = await importAs(auth, await workbook(), "apply");
    expect(applied.body.data.applied).toBe(true);
    const gb = await EstimatorPackage.findOne({ packageId: "G-B" }).lean();
    expect(gb).toMatchObject({ categoryLabel: "Grey", categoryKey: "grey", tier: "Basic", rate: 850, isPublished: true });
    expect(gb!.materials.map((m) => m.materialId)).toEqual(["TMT", "BRK"]);
    // Scope rows follow sort_order; the material link is kept.
    expect(gb!.scope.map((s) => s.item)).toEqual(["TMT Steel", "Excavation"]);
    expect(gb!.scope[0]).toMatchObject({ materialId: "TMT", includedText: "Shreeji TMT\nFe 500D" });
  });

  it("refuses a file with errors and saves nothing", async () => {
    const { auth } = await signIn("admin");
    const bad = await workbook((wb) => {
      const op = wb.getWorksheet("Options Data")!;
      op.getCell("L5").value = 12; // option 1 must be free
      op.addRow(["x", "Z-Z", 1, "S", "TMT", "TMT", 1, "c", "n", "", "YES", 0]); // unknown package
    });
    const res = await importAs(auth, bad, "apply");
    expect(res.status).toBe(200);
    expect(res.body.data.ok).toBe(false);
    expect(res.body.data.applied).toBe(false);
    const messages = res.body.data.errors.map((e: { message: string; row?: number }) => `${e.row}:${e.message}`);
    expect(messages.join("\n")).toMatch(/option 1 is the included option/);
    expect(messages.join("\n")).toMatch(/Package "Z-Z" is not in the 12 Packages sheet/);
    expect(await EstimatorPackage.countDocuments()).toBe(0);
  });

  it("only accepts real .xlsx files, from admins and managers", async () => {
    const { auth } = await signIn("admin");
    const fake = await api().post("/api/v1/estimator/import").set(auth).attach("file", Buffer.from("name,rate\nx,1"), "prices.xlsx");
    expect(fake.status).toBe(400);
    expect(fake.body.error.message).toMatch(/not an Excel .xlsx file/);

    const { auth: sales } = await signIn("sales", "s@sunvika.test");
    expect((await importAs(sales, await workbook(), "apply")).status).toBe(403);
    expect((await api().post("/api/v1/estimator/import").attach("file", await workbook(), XLSX)).status).toBe(401);
  });

  it("exports a file that imports back with no changes", async () => {
    const auth = await loaded();
    const exp = await api()
      .get("/api/v1/estimator/export")
      .set(auth)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(exp.status).toBe(200);
    expect(exp.headers["content-type"]).toMatch(/spreadsheetml/);

    const again = await importAs(auth, exp.body as Buffer, "preview");
    expect(again.body.data.ok).toBe(true);
    expect(again.body.data.counts).toMatchObject({ packages: 2, options: 8, scope: 2, extraCharges: 2, terms: 3 });
    expect(again.body.data.changes).toEqual({ added: [], removed: [], rateChanges: [], optionChanges: [] });
  });
});

describe("estimator on the website", () => {
  it("lists packages with their rate range, extra charges and terms", async () => {
    await loaded();
    const res = await api().get("/api/v1/estimator");
    expect(res.status).toBe(200);
    const { packages, categories, extraCharges, termGroups, disclaimer, quoteValidityDays } = res.body.data;
    expect(categories.map((c: { label: string }) => c.label)).toEqual(["Grey", "Villa"]);
    // Highest rate = rate + the dearest option of each material: 850 + 25 + 18.
    expect(packages[0]).toMatchObject({ packageId: "G-B", rate: 850, maxRate: 893, materialCount: 2, optionCount: 6 });
    expect(packages[0].materials).toBeUndefined();
    expect(extraCharges[1]).toMatchObject({ work: "Architect fees", rate: null, rateText: "On quote", appliesTo: ["Villa"] });
    expect(termGroups.map((g: { appliesTo: string[] }) => g.appliesTo)).toEqual([["Grey"], ["Villa"]]);
    expect(disclaimer).toMatch(/Indicative estimate/);
    expect(quoteValidityDays).toBe(15);

    const pkg = await api().get("/api/v1/estimator/packages/g-b");
    expect(pkg.status).toBe(200);
    expect(pkg.body.data.materials[0].options).toHaveLength(3);
  });

  it("hides an unpublished package from visitors but not from staff", async () => {
    const auth = await loaded();
    await api().patch("/api/v1/estimator/packages/V-B").set(auth).send({ isPublished: false }).expect(200);
    expect((await api().get("/api/v1/estimator/packages/V-B")).status).toBe(404);
    expect((await api().get("/api/v1/estimator")).body.data.packages).toHaveLength(1);
    expect((await api().get("/api/v1/estimator/packages/V-B").set(auth)).status).toBe(200);
    expect((await api().get("/api/v1/estimator?drafts=true").set(auth)).body.data.packages).toHaveLength(2);
  });
});

describe("quotations", () => {
  it("prices on the server, stores a snapshot and creates a sales lead", async () => {
    await loaded();
    const res = await api()
      .post("/api/v1/quotations")
      .send({ ...customer, packageId: "G-B", area: 1500, choices: { BRK: 2, TMT: 3 }, finalRate: 1 });
    expect(res.status).toBe(201);
    // 850 + 25 + 18 = 893 per sq ft; the client's "finalRate" is ignored.
    expect(res.body.data).toMatchObject({ finalRate: 893, total: 1_339_500 });
    expect(res.body.data.quoteNo).toMatch(/^SVK-\d{6}-[0-9A-Z]{4}$/);

    const q = await Quotation.findOne().lean();
    expect(q).toMatchObject({ baseRate: 850, upgradesPerSqft: 43, area: 1500 });
    expect(q!.lines.map((l) => [l.materialId, l.optionNo, l.extra])).toEqual([["TMT", 3, 25], ["BRK", 2, 18]]);
    // Only the Grey extra charge and Grey terms are copied in.
    expect(q!.extraCharges.map((e) => e.work)).toEqual(["Boundary wall"]);
    expect(q!.terms.map((t) => t.title)).toEqual(["Grey packages"]);

    const lead = await Lead.findOne().lean();
    expect(lead).toMatchObject({ type: "construction_quote", interest: "Construction: Grey - Basic", phone: "+919876543210" });
    expect(lead!.quote).toMatchObject({ quoteNo: res.body.data.quoteNo, total: 1_339_500, upgrades: 2 });
    expect(String(q!.lead)).toBe(String(lead!._id));
  });

  it("matches the test cases in the estimator file", async () => {
    await loaded();
    const all = await api().post("/api/v1/quotations").send({ ...customer, packageId: "V-B", area: 2500 });
    expect(all.body.data).toMatchObject({ finalRate: 5000, total: 12_500_000 }); // nothing changed = package rate
    const same = await api().post("/api/v1/quotations").send({ ...customer, packageId: "G-B", area: 1000, choices: { BRK: 3 } });
    expect(same.body.data.finalRate).toBe(850); // an upgrade with 0 extra keeps the rate
  });

  it("refuses unknown materials or options and bad areas", async () => {
    await loaded();
    const unknown = await api().post("/api/v1/quotations").send({ ...customer, packageId: "G-B", area: 1000, choices: { VKT: 2 } });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.message).toMatch(/Unknown material/);
    const option = await api().post("/api/v1/quotations").send({ ...customer, packageId: "G-B", area: 1000, choices: { TMT: 9 } });
    expect(option.status).toBe(400);
    const area = await api().post("/api/v1/quotations").send({ ...customer, packageId: "G-B", area: 0 });
    expect(area.status).toBe(422);
    const pkg = await api().post("/api/v1/quotations").send({ ...customer, packageId: "X-X", area: 900 });
    expect(pkg.status).toBe(404);
    expect(await Quotation.countDocuments()).toBe(0);
    expect(await Lead.countDocuments()).toBe(0);
  });

  it("shares a printable copy by link with the phone masked", async () => {
    await loaded();
    const { body } = await api().post("/api/v1/quotations").send({ ...customer, packageId: "G-B", area: 1200 });
    const shared = await api().get(`/api/v1/quotations/shared/${body.data.token}`);
    expect(shared.status).toBe(200);
    expect(shared.body.data.customer).toEqual({ name: "Ravi Kumar", city: "Raipur", phone: "•••••••••3210" });
    expect(shared.body.data.lead).toBeUndefined();
    expect(shared.body.data.token).toBeUndefined();
    expect(shared.headers["cache-control"]).toMatch(/no-store/);
    expect((await api().get("/api/v1/quotations/shared/notarealtokenatall12345")).status).toBe(404);
  });

  it("gives staff a list with totals, and lets only admins delete", async () => {
    await loaded();
    await api().post("/api/v1/quotations").send({ ...customer, packageId: "G-B", area: 1000, choices: { TMT: 2 } });
    await api().post("/api/v1/quotations").send({ ...customer, phone: "9000000001", packageId: "V-B", area: 2000 });
    const { auth: sales } = await signIn("sales", "s@sunvika.test");
    const list = await api().get("/api/v1/quotations").set(sales);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(2);
    expect(list.body.meta.summary).toMatchObject({ quotes: 2, value: 868_000 + 10_000_000, upgraded: 1 });
    expect(list.body.meta.topUpgrades[0]).toMatchObject({ material: "TMT Steel", option: "Kamdhenu", count: 1 });
    expect(list.body.data[0].leadStatus).toBe("new");

    const id = list.body.data[0]._id as string;
    expect((await api().delete(`/api/v1/quotations/${id}`).set(sales)).status).toBe(403);
    const { auth: admin } = await signIn("admin", "a2@sunvika.test");
    expect((await api().delete(`/api/v1/quotations/${id}`).set(admin)).status).toBe(200);
    expect(await Quotation.countDocuments()).toBe(1);
  });

  it("requires anonymous visitors to give a name and phone", async () => {
    await loaded();
    const res = await api().post("/api/v1/quotations").send({ packageId: "G-B", area: 1000 });
    expect(res.status).toBe(422);
    expect(res.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(["name", "phone"]);
  });
});

describe("editing a package in the admin panel", () => {
  it("keeps option 1 free and option numbers unique", async () => {
    const auth = await loaded();
    const { body } = await api().get("/api/v1/estimator/packages/G-B").set(auth);
    const materials = body.data.materials;
    materials[0].options[0].extra = 5;
    const res = await api().patch("/api/v1/estimator/packages/G-B").set(auth).send({ materials });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0].message).toMatch(/option 1 is included/);

    materials[0].options[0].extra = 0;
    materials[0].options[1].extra = 30;
    const okRes = await api().patch("/api/v1/estimator/packages/G-B").set(auth).send({ materials, rate: 900 });
    expect(okRes.status).toBe(200);
    const q = await api().post("/api/v1/quotations").send({ ...customer, packageId: "G-B", area: 100, choices: { TMT: 2 } });
    expect(q.body.data.finalRate).toBe(930);
  });
});
