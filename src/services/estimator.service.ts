import { randomBytes, randomInt } from "node:crypto";
import mongoose, { Types, type PipelineStage } from "mongoose";
import { ESTIMATE_DISCLAIMER } from "../constants/index.js";
import {
  EstimatorPackage,
  EstimatorSettings,
  Lead,
  Quotation,
  type IEstimatorPackage,
  type IEstimatorSettings,
  type IQuoteLine,
} from "../models/index.js";
import type { AuthUser } from "../types/express.js";
import { ApiError } from "../utils/ApiError.js";
import { escapeRegex, normalizePhone } from "../utils/helpers.js";
import { pageMeta } from "../utils/response.js";
import { buildWorkbook, parseWorkbook, type ImportIssue, type ParsedPackage } from "./estimatorWorkbook.js";
import { submitLead, type PublicLeadInput, type RequestMeta } from "./lead.service.js";

const KEY = "main";
const SETTINGS_DEFAULTS = {
  disclaimer: ESTIMATE_DISCLAIMER,
  quoteValidityDays: 15,
  extraCharges: [],
  termGroups: [],
};

/* ════════════════════════ Website ════════════════════════ */

async function getSettingsDoc() {
  const doc = await EstimatorSettings.findOne({ key: KEY }).select("-_id -key").lean();
  return { ...SETTINGS_DEFAULTS, ...doc };
}

/**
 * Package cards for the website (no materials or scope, so the first load is small),
 * plus the lowest / highest possible rate of each package, computed in the database:
 * highest = rate + the most expensive option of every material.
 */
export async function getOverview(opts: { includeDrafts?: boolean } = {}) {
  const pipeline: PipelineStage[] = [
    ...(opts.includeDrafts ? [] : [{ $match: { isPublished: true } }]),
    { $sort: { categoryOrder: 1, order: 1 } },
    {
      $project: {
        _id: 0,
        packageId: 1,
        category: 1,
        categoryLabel: 1,
        categoryKey: 1,
        categoryOrder: 1,
        tier: 1,
        name: 1,
        rate: 1,
        tagline: 1,
        bestFor: 1,
        order: 1,
        isPublished: 1,
        updatedAt: 1,
        materialCount: { $size: "$materials" },
        optionCount: { $sum: { $map: { input: "$materials", as: "m", in: { $size: "$$m.options" } } } },
        scopeCount: { $size: "$scope" },
        sections: { $setUnion: [{ $map: { input: "$materials", as: "m", in: "$$m.section" } }, []] },
        maxRate: {
          $add: ["$rate", { $sum: { $map: { input: "$materials", as: "m", in: { $max: "$$m.options.extra" } } } }],
        },
      },
    },
  ];
  const [packages, settings] = await Promise.all([EstimatorPackage.aggregate(pipeline), getSettingsDoc()]);

  // Categories in sheet order, each with its tiers.
  const categories: { key: string; label: string; name: string; fromRate: number; packages: string[] }[] = [];
  for (const p of packages) {
    let c = categories.find((x) => x.key === p.categoryKey);
    if (!c) {
      c = { key: p.categoryKey, label: p.categoryLabel, name: p.category, fromRate: p.rate, packages: [] };
      categories.push(c);
    }
    c.fromRate = Math.min(c.fromRate, p.rate);
    c.packages.push(p.packageId);
  }

  return {
    categories,
    packages,
    combinedSavings: combinedSavings(packages),
    extraCharges: settings.extraCharges,
    termGroups: settings.termGroups,
    disclaimer: settings.disclaimer || ESTIMATE_DISCLAIMER,
    quoteValidityDays: settings.quoteValidityDays,
    ...(opts.includeDrafts ? { lastImport: settings.lastImport ?? null, updatedAt: settings.updatedAt ?? null } : {}),
  };
}

/**
 * "Saving when Grey + Finish is taken together": for each tier, the combined package
 * against Grey + Finish bought separately. Only when all three categories exist.
 */
function combinedSavings(packages: { categoryKey: string; tier: string; rate: number }[]) {
  const rate = (cat: string, tier: string) => packages.find((p) => p.categoryKey === cat && p.tier === tier)?.rate;
  return [...new Set(packages.map((p) => p.tier))]
    .map((tier) => {
      const g = rate("grey", tier);
      const f = rate("finish", tier);
      const gf = rate("grey-finish", tier);
      if (g === undefined || f === undefined || gf === undefined) return null;
      return { tier, separate: g + f, combined: gf, saving: g + f - gf };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null && x.saving > 0);
}

/** One package with its materials and scope. Drafts only for staff. */
export async function getPackage(packageId: string, opts: { includeDrafts?: boolean } = {}) {
  const pkg = await EstimatorPackage.findOne({
    packageId: packageId.toUpperCase(),
    ...(opts.includeDrafts ? {} : { isPublished: true }),
  })
    .select("-_id -__v -updatedBy")
    .lean();
  if (!pkg) throw ApiError.notFound("Package not found");
  return pkg;
}

/* ════════════════════════ Pricing ════════════════════════ */

type Choices = Record<string, number>;

/**
 * The estimator calculation from the brief, always run on the server:
 *   final rate = package rate + Σ extra of each selected option;  total = final rate × area.
 * Materials not chosen stay on option 1 (included). An unknown material or option is refused.
 */
export function price(pkg: Pick<IEstimatorPackage, "rate" | "materials">, area: number, choices: Choices = {}) {
  const known = new Set(pkg.materials.map((m) => m.materialId));
  const unknown = Object.keys(choices).filter((k) => !known.has(k));
  if (unknown.length) throw ApiError.badRequest(`Unknown material for this package: ${unknown.join(", ")}`);

  const lines: IQuoteLine[] = pkg.materials.map((m) => {
    const wanted = choices[m.materialId] ?? m.options[0]?.optionNo ?? 1;
    const opt = m.options.find((o) => o.optionNo === wanted);
    if (!opt) throw ApiError.badRequest(`${m.name}: option ${wanted} does not exist`);
    return {
      materialId: m.materialId,
      material: m.name,
      section: m.section,
      optionNo: opt.optionNo,
      optionCode: opt.code,
      option: opt.name,
      specification: opt.specification,
      extra: opt.extra,
    };
  });
  const upgradesPerSqft = lines.reduce((s, l) => s + l.extra, 0);
  const finalRate = pkg.rate + upgradesPerSqft;
  return { lines, baseRate: pkg.rate, upgradesPerSqft, finalRate, total: Math.round(finalRate * area) };
}

/* ════════════════════════ Quotations ════════════════════════ */

export interface QuoteInput extends PublicLeadInput {
  packageId: string;
  area: number;
  choices?: Choices;
}

const newQuoteNo = () => {
  const d = new Date(Date.now() + 330 * 60_000); // IST date in the number
  const ymd = d.toISOString().slice(2, 10).replace(/-/g, "");
  return `SVK-${ymd}-${randomInt(0, 36 ** 4).toString(36).toUpperCase().padStart(4, "0")}`;
};

/** Stores a quotation (a full snapshot) and the matching sales lead. */
export async function createQuotation(input: QuoteInput, meta: RequestMeta) {
  const [pkg, settings] = await Promise.all([getPackage(input.packageId), getSettingsDoc()]);
  const priced = price(pkg, input.area, input.choices);
  const applies = (list: string[]) => list.length === 0 || list.includes(pkg.categoryLabel);
  const quotationId = new Types.ObjectId();
  const quoteNo = newQuoteNo();
  const upgrades = priced.lines.filter((l) => l.optionNo !== 1);

  // Lead first: if it fails (e.g. validation), no orphan quotation is left behind.
  const { lead } = await submitLead(
    "construction_quote",
    {
      ...input,
      interest: `Construction: ${pkg.name}`,
      quote: {
        quotation: quotationId,
        quoteNo,
        packageId: pkg.packageId,
        packageName: pkg.name,
        area: input.area,
        finalRate: priced.finalRate,
        total: priced.total,
        upgrades: upgrades.length,
      },
    },
    meta,
  );

  const quotation = await Quotation.create({
    _id: quotationId,
    quoteNo,
    token: randomBytes(18).toString("base64url"),
    lead: lead._id,
    package: {
      packageId: pkg.packageId,
      name: pkg.name,
      category: pkg.category,
      categoryLabel: pkg.categoryLabel,
      tier: pkg.tier,
      tagline: pkg.tagline,
    },
    area: input.area,
    ...priced,
    scope: pkg.scope,
    extraCharges: settings.extraCharges.filter((e) => applies(e.appliesTo)),
    terms: settings.termGroups.filter((g) => applies(g.appliesTo)),
    disclaimer: settings.disclaimer || ESTIMATE_DISCLAIMER,
    validUntil: new Date(Date.now() + settings.quoteValidityDays * 864e5),
    customer: {
      name: input.name,
      phone: normalizePhone(input.phone),
      ...(input.email ? { email: input.email } : {}),
      ...(input.city ? { city: input.city } : {}),
    },
    message: input.message || undefined,
    meta,
  });

  // `token` is hidden from queries (select: false) but set on the document just created.
  return { quoteNo, token: quotation.token, total: priced.total, finalRate: priced.finalRate };
}

/** The customer's printable copy. Contact details are masked: the link may be forwarded. */
export async function getSharedQuotation(token: string) {
  const q = await Quotation.findOne({ token }).select("-lead -meta -token -message").lean();
  if (!q) throw ApiError.notFound("This quotation link is not valid");
  const phone = q.customer.phone;
  return {
    ...q,
    customer: {
      name: q.customer.name,
      city: q.customer.city,
      phone: phone.length > 4 ? `${"•".repeat(phone.length - 4)}${phone.slice(-4)}` : phone,
    },
  };
}

export interface ListQuotationsInput {
  page: number;
  limit: number;
  q?: string;
  packageId?: string;
  from?: Date;
  to?: Date;
}

/** Staff list: one aggregation for the page, the total and the per-package summary. */
export async function listQuotations(input: ListQuotationsInput) {
  const match: Record<string, unknown> = {};
  if (input.packageId) match["package.packageId"] = input.packageId.toUpperCase();
  if (input.from || input.to) {
    match.createdAt = { ...(input.from ? { $gte: input.from } : {}), ...(input.to ? { $lte: input.to } : {}) };
  }
  if (input.q) {
    const rx = new RegExp(escapeRegex(input.q), "i");
    const digits = input.q.replace(/\D/g, "");
    match.$or = [
      { quoteNo: rx },
      { "customer.name": rx },
      { "customer.email": rx },
      ...(digits.length >= 4 ? [{ "customer.phone": new RegExp(escapeRegex(digits)) }] : []),
    ];
  }

  const [res] = await Quotation.aggregate([
    { $match: match },
    {
      $facet: {
        items: [
          { $sort: { createdAt: -1 } },
          { $skip: (input.page - 1) * input.limit },
          { $limit: input.limit },
          {
            $lookup: {
              from: Lead.collection.name,
              localField: "lead",
              foreignField: "_id",
              pipeline: [{ $project: { status: 1, assignedTo: 1 } }],
              as: "leadInfo",
            },
          },
          {
            $project: {
              quoteNo: 1,
              package: 1,
              area: 1,
              baseRate: 1,
              upgradesPerSqft: 1,
              finalRate: 1,
              total: 1,
              customer: 1,
              createdAt: 1,
              validUntil: 1,
              lead: 1,
              leadStatus: { $first: "$leadInfo.status" },
              upgrades: { $size: { $filter: { input: "$lines", as: "l", cond: { $ne: ["$$l.optionNo", 1] } } } },
            },
          },
        ],
        total: [{ $count: "n" }],
        summary: [
          {
            $group: {
              _id: null,
              quotes: { $sum: 1 },
              value: { $sum: "$total" },
              area: { $sum: "$area" },
              avgRate: { $avg: "$finalRate" },
              upgraded: { $sum: { $cond: [{ $gt: ["$upgradesPerSqft", 0] }, 1, 0] } },
            },
          },
          { $project: { _id: 0, avgRate: { $round: ["$avgRate", 0] }, quotes: 1, value: 1, area: 1, upgraded: 1 } },
        ],
        byPackage: [
          { $group: { _id: "$package.packageId", name: { $last: "$package.name" }, quotes: { $sum: 1 }, value: { $sum: "$total" } } },
          { $sort: { quotes: -1 } },
          { $project: { _id: 0, packageId: "$_id", name: 1, quotes: 1, value: 1 } },
        ],
        // Which upgrades customers pick most: useful when re-pricing.
        topUpgrades: [
          { $unwind: "$lines" },
          { $match: { "lines.optionNo": { $ne: 1 } } },
          { $group: { _id: { m: "$lines.material", o: "$lines.option" }, count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 8 },
          { $project: { _id: 0, material: "$_id.m", option: "$_id.o", count: 1 } },
        ],
      },
    },
  ]);
  const total = res?.total[0]?.n ?? 0;
  return {
    items: res?.items ?? [],
    meta: pageMeta(input.page, input.limit, total),
    summary: res?.summary[0] ?? { quotes: 0, value: 0, area: 0, avgRate: 0, upgraded: 0 },
    byPackage: res?.byPackage ?? [],
    topUpgrades: res?.topUpgrades ?? [],
  };
}

export async function getQuotation(id: string) {
  const q = await Quotation.findById(id)
    .select("+token")
    .populate<{ lead: { _id: Types.ObjectId; status: string; assignedTo?: { name: string } } | null }>({
      path: "lead",
      select: "status assignedTo",
      populate: { path: "assignedTo", select: "name" },
    })
    .lean();
  if (!q) throw ApiError.notFound("Quotation not found");
  return q;
}

export async function deleteQuotation(id: string) {
  const q = await Quotation.findByIdAndDelete(id).lean();
  if (!q) throw ApiError.notFound("Quotation not found");
  if (q.lead) await Lead.updateOne({ _id: q.lead, "quote.quotation": q._id }, { $unset: { quote: 1 } });
  return q;
}

/* ════════════════════════ Admin: editing ════════════════════════ */

export type PackagePatch = Partial<
  Pick<IEstimatorPackage, "name" | "tagline" | "bestFor" | "rate" | "isPublished" | "materials" | "scope">
>;

export async function updatePackage(packageId: string, patch: PackagePatch, user: AuthUser) {
  if (patch.materials) checkMaterials(patch.materials);
  if (patch.scope && patch.materials) {
    const ids = new Set(patch.materials.map((m) => m.materialId));
    for (const s of patch.scope) if (s.materialId && !ids.has(s.materialId)) delete s.materialId;
  }
  const pkg = await EstimatorPackage.findOneAndUpdate(
    { packageId: packageId.toUpperCase() },
    { $set: { ...patch, updatedBy: new Types.ObjectId(user.id) } },
    { returnDocument: "after", runValidators: true },
  )
    .select("-_id -__v")
    .lean();
  if (!pkg) throw ApiError.notFound("Package not found");
  return pkg;
}

/** Same rules as the import: unique ids, option 1 present and free, unique option numbers. */
function checkMaterials(materials: IEstimatorPackage["materials"]) {
  const details: { location: string; field: string; message: string }[] = [];
  const seen = new Set<string>();
  materials.forEach((m, i) => {
    if (seen.has(m.materialId)) details.push({ location: "body", field: `materials.${i}.materialId`, message: `${m.materialId} is used twice` });
    seen.add(m.materialId);
    m.options.sort((a, b) => a.optionNo - b.optionNo);
    const nos = m.options.map((o) => o.optionNo);
    if (new Set(nos).size !== nos.length) details.push({ location: "body", field: `materials.${i}.options`, message: "option numbers must be unique" });
    if (nos[0] !== 1) details.push({ location: "body", field: `materials.${i}.options`, message: "option 1 (the included option) is required" });
    else if (m.options[0]!.extra !== 0) {
      details.push({ location: "body", field: `materials.${i}.options.0.extra`, message: "option 1 is included, so its extra must be 0" });
    }
  });
  if (details.length) throw ApiError.validation(details);
}

export async function updateSettings(
  patch: Partial<Pick<IEstimatorSettings, "disclaimer" | "quoteValidityDays" | "extraCharges" | "termGroups">>,
  user: AuthUser,
) {
  await EstimatorSettings.findOneAndUpdate(
    { key: KEY },
    { $set: { ...patch, updatedBy: new Types.ObjectId(user.id) }, $setOnInsert: { key: KEY } },
    { upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  return getOverview({ includeDrafts: true });
}

/* ════════════════════════ Admin: Excel import / export ════════════════════════ */

export interface ImportPreview {
  ok: boolean;
  applied: boolean;
  fileName?: string;
  sheets: string[];
  errors: ImportIssue[];
  warnings: ImportIssue[];
  counts: { packages: number; materials: number; options: number; scope: number; extraCharges: number | null; terms: number | null };
  changes: {
    added: string[];
    removed: string[];
    rateChanges: { packageId: string; name: string; from: number; to: number }[];
    optionChanges: { packageId: string; name: string; changed: number; added: number; removed: number }[];
  };
}

const optionKey = (pid: string, mid: string, no: number) => `${pid}|${mid}|${no}`;

/** What an import would change, package by package. */
async function diff(parsed: ParsedPackage[]): Promise<ImportPreview["changes"]> {
  const current = await EstimatorPackage.find().select("packageId name rate materials").lean();
  const now = new Map(current.map((p) => [p.packageId, p]));
  const incoming = new Set(parsed.map((p) => p.packageId));
  const changes: ImportPreview["changes"] = {
    added: parsed.filter((p) => !now.has(p.packageId)).map((p) => p.packageId),
    removed: current.filter((p) => !incoming.has(p.packageId)).map((p) => p.packageId),
    rateChanges: [],
    optionChanges: [],
  };
  for (const p of parsed) {
    const old = now.get(p.packageId);
    if (!old) continue;
    if (old.rate !== p.rate) changes.rateChanges.push({ packageId: p.packageId, name: p.name, from: old.rate, to: p.rate });
    const before = new Map<string, string>();
    for (const m of old.materials) for (const o of m.options) before.set(optionKey(p.packageId, m.materialId, o.optionNo), `${o.name}|${o.extra}|${o.specification ?? ""}`);
    let changed = 0;
    let added = 0;
    for (const m of p.materials) {
      for (const o of m.options) {
        const k = optionKey(p.packageId, m.materialId, o.optionNo);
        const was = before.get(k);
        if (was === undefined) added++;
        else if (was !== `${o.name}|${o.extra}|${o.specification ?? ""}`) changed++;
        before.delete(k);
      }
    }
    if (changed || added || before.size) {
      changes.optionChanges.push({ packageId: p.packageId, name: p.name, changed, added, removed: before.size });
    }
  }
  return changes;
}

/**
 * Reads the estimator Excel file. With apply=false it only reports what would change.
 * With apply=true and no errors, it replaces every package, the extra charges and the
 * terms in ONE transaction: the website never sees a half-imported price list.
 * Packages missing from the file are removed; their published state is kept for the rest.
 */
export async function importWorkbook(
  buffer: Buffer,
  opts: { apply: boolean; fileName?: string; user: AuthUser },
): Promise<ImportPreview> {
  const parsed = await parseWorkbook(buffer);
  const counts = {
    packages: parsed.packages.length,
    materials: parsed.packages.reduce((s, p) => s + p.materials.length, 0),
    options: parsed.packages.reduce((s, p) => s + p.materials.reduce((t, m) => t + m.options.length, 0), 0),
    scope: parsed.packages.reduce((s, p) => s + p.scope.length, 0),
    extraCharges: parsed.extraCharges?.length ?? null,
    terms: parsed.termGroups ? parsed.termGroups.reduce((s, g) => s + g.items.length, 0) : null,
  };
  const ok = parsed.errors.length === 0 && parsed.packages.length > 0;
  const preview: ImportPreview = {
    ok,
    applied: false,
    fileName: opts.fileName,
    sheets: parsed.sheets,
    errors: parsed.errors,
    warnings: parsed.warnings,
    counts,
    changes: ok ? await diff(parsed.packages) : { added: [], removed: [], rateChanges: [], optionChanges: [] },
  };
  if (!opts.apply || !ok) return preview;

  const by = new Types.ObjectId(opts.user.id);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const ids = parsed.packages.map((p) => p.packageId);
      await EstimatorPackage.deleteMany({ packageId: { $nin: ids } }, { session });
      await EstimatorPackage.bulkWrite(
        parsed.packages.map((p) => ({
          updateOne: {
            filter: { packageId: p.packageId },
            update: { $set: { ...p, updatedBy: by }, $setOnInsert: { isPublished: true } },
            upsert: true,
          },
        })),
        { session },
      );
      await EstimatorSettings.updateOne(
        { key: KEY },
        {
          $set: {
            ...(parsed.extraCharges ? { extraCharges: parsed.extraCharges } : {}),
            ...(parsed.termGroups ? { termGroups: parsed.termGroups } : {}),
            ...(parsed.disclaimer ? { disclaimer: parsed.disclaimer } : {}),
            ...(parsed.quoteValidityDays ? { quoteValidityDays: parsed.quoteValidityDays } : {}),
            lastImport: {
              at: new Date(),
              by,
              byName: opts.user.name,
              fileName: opts.fileName?.slice(0, 200),
              packages: counts.packages,
              materials: counts.materials,
              options: counts.options,
              scope: counts.scope,
            },
            updatedBy: by,
          },
          $setOnInsert: { key: KEY },
        },
        { upsert: true, session },
      );
    });
  } finally {
    await session.endSession();
  }
  return { ...preview, applied: true };
}

export async function exportWorkbook() {
  const [packages, settings] = await Promise.all([
    EstimatorPackage.find().sort({ categoryOrder: 1, order: 1 }).lean(),
    getSettingsDoc(),
  ]);
  return buildWorkbook({
    packages,
    extraCharges: settings.extraCharges,
    termGroups: settings.termGroups,
    disclaimer: settings.disclaimer,
  });
}
