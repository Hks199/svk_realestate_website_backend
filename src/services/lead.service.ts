import { Types, type PipelineStage } from "mongoose";
import {
  BUSINESS_TIMEZONE,
  LEAD_ACTIVITY_CAP,
  LEAD_DEDUPE_WINDOW_HOURS,
  type LeadPriority,
  type LeadStatus,
  type LeadType,
  type Role,
  type SolarSegment,
} from "../constants/index.js";
import { logger } from "../config/logger.js";
import { Lead, Project, User, type ILead, type ILeadActivity } from "../models/index.js";
import type { AuthUser } from "../types/express.js";
import { ApiError } from "../utils/ApiError.js";
import { escapeRegex, normalizePhone } from "../utils/helpers.js";
import { pageMeta } from "../utils/response.js";
import type { LEAD_SORTS } from "../validators/lead.validator.js";
import { notifyNewLead } from "./mail.service.js";
import { estimateSolar } from "./solar.service.js";

/* ════════════════════════ Public submissions ════════════════════════ */

export interface PublicLeadInput {
  name: string;
  phone: string;
  email?: string;
  interest?: string;
  message?: string;
  projectSlug?: string;
  source?: ILead["source"];
  consent?: Partial<ILead["consent"]>;
  // site visit
  preferredDate?: Date;
  timeSlot?: NonNullable<ILead["visit"]>["timeSlot"];
  visitors?: number;
  // solar
  segment?: SolarSegment;
  monthlyBill?: number;
  roofAreaSqft?: number;
  systemType?: NonNullable<ILead["solar"]>["systemType"];
  city?: string;
  // construction quotation (set by the estimator service, never from the request body)
  quote?: ILead["quote"];
}

export interface RequestMeta {
  ipHash?: string;
  userAgent?: string;
}

/** Rule-based priority so hot leads reach the top of the inbox automatically. */
function initialPriority(type: LeadType, input: PublicLeadInput): LeadPriority {
  if (type === "site_visit") return "high";
  if (type === "solar_quote" && input.segment === "commercial" && (input.monthlyBill ?? 0) >= 100_000) return "high";
  if (type === "callback") return "high";
  if (type === "construction_quote" && (input.quote?.total ?? 0) >= 5_000_000) return "high";
  return "medium";
}

const activity = (a: Omit<ILeadActivity, "at">): ILeadActivity => ({ ...a, at: new Date() });

/**
 * Stores a website lead. If the same phone number already submitted the same kind of
 * request in the last 24 h (and that lead is still open), the existing lead is updated
 * instead of creating a duplicate: the sales team calls each person once.
 */
export async function submitLead(type: LeadType, input: PublicLeadInput, meta: RequestMeta) {
  const phone = normalizePhone(input.phone);

  let project: { _id: Types.ObjectId; name: string } | null = null;
  if (input.projectSlug) {
    project = await Project.findOne({ slug: input.projectSlug, isPublished: true }).select("name").lean();
    if (!project) throw ApiError.badRequest("Selected project was not found");
  }

  const solar =
    type === "solar_quote" && input.segment && input.monthlyBill !== undefined
      ? {
          segment: input.segment,
          monthlyBill: input.monthlyBill,
          roofAreaSqft: input.roofAreaSqft,
          systemType: input.systemType,
          city: input.city,
          estimate: estimateSolar(input.segment, input.monthlyBill),
        }
      : undefined;

  const visit =
    type === "site_visit"
      ? { preferredDate: input.preferredDate, timeSlot: input.timeSlot, visitors: input.visitors }
      : undefined;

  const interest =
    input.interest ||
    (solar ? `Solar: ${solar.segment === "residential" ? "Residential rooftop" : "Commercial / Industrial"}` : undefined) ||
    project?.name;

  const latest = {
    name: input.name,
    ...(input.email ? { email: input.email } : {}),
    ...(interest ? { interest } : {}),
    ...(input.message ? { message: input.message } : {}),
    ...(project ? { project: project._id, projectName: project.name } : {}),
    ...(visit ? { visit } : {}),
    ...(solar ? { solar } : {}),
    ...(input.quote ? { quote: input.quote } : {}),
  };

  const submissionNote = activity({
    kind: "submission",
    text: input.quote
      ? `Quotation ${input.quote.quoteNo}: ${input.quote.packageName}, ${input.quote.area.toLocaleString("en-IN")} sq ft, ₹${input.quote.total.toLocaleString("en-IN")}${input.message ? `. ${input.message.slice(0, 400)}` : ""}`
      : input.message
        ? input.message.slice(0, 500)
        : `Submitted ${type.replace("_", " ")} form`,
  });

  // 1) Merge into a recent open lead from the same person (atomic, race-safe).
  const since = new Date(Date.now() - LEAD_DEDUPE_WINDOW_HOURS * 3600_000);
  const merged = await Lead.findOneAndUpdate(
    { phone, type, lastSubmittedAt: { $gte: since }, status: { $nin: ["won", "lost", "spam"] } },
    {
      $set: { ...latest, lastSubmittedAt: new Date() },
      $inc: { submissions: 1 },
      $push: { activities: { $each: [submissionNote], $slice: -LEAD_ACTIVITY_CAP } },
    },
    { returnDocument: "after", sort: { lastSubmittedAt: -1 } },
  );
  if (merged) {
    // Still tell the team: the person is asking again (often for a quicker call back).
    notifyNewLead(merged, { repeat: merged.submissions }).catch((err) => logger.error({ err }, "notifyNewLead failed"));
    return { lead: merged, duplicate: true };
  }

  // 2) New lead.
  const lead = await Lead.create({
    ...latest,
    type,
    phone,
    priority: initialPriority(type, input),
    source: input.source ?? {},
    consent: { contact: input.consent?.contact ?? true, whatsapp: input.consent?.whatsapp ?? false },
    meta,
    activities: [submissionNote],
  });

  // Fire-and-forget: the visitor gets their response without waiting for SMTP.
  notifyNewLead(lead).catch((err) => logger.error({ err }, "notifyNewLead failed"));
  return { lead, duplicate: false };
}

/** What the website shows after a submission: never internal fields. */
export const publicLeadView = (lead: ILead & { _id: unknown }) => ({
  reference: String(lead._id).slice(-8).toUpperCase(),
  type: lead.type,
  ...(lead.solar?.estimate ? { estimate: lead.solar.estimate } : {}),
  ...(lead.visit?.preferredDate
    ? { visit: { preferredDate: lead.visit.preferredDate, timeSlot: lead.visit.timeSlot } }
    : {}),
});

/* ════════════════════════ Admin: access scope ════════════════════════ */

/** Sales staff only see leads assigned to them; managers and admins see everything. */
const scopeFor = (user: AuthUser): Record<string, unknown> =>
  user.role === "sales" ? { assignedTo: new Types.ObjectId(user.id) } : {};

const canManage = (role: Role) => role === "admin" || role === "manager";

async function findScoped(id: string, user: AuthUser) {
  const lead = await Lead.findOne({ _id: id, ...scopeFor(user) });
  if (!lead) throw ApiError.notFound("Lead not found");
  return lead;
}

/* ════════════════════════ Admin: inbox ════════════════════════ */

export interface ListLeadsInput {
  page: number;
  limit: number;
  status?: LeadStatus[];
  type?: LeadType[];
  priority?: LeadPriority[];
  assignedTo?: string;
  project?: string;
  q?: string;
  followUpDue?: boolean;
  from?: Date;
  to?: Date;
  sort: (typeof LEAD_SORTS)[number];
}

export function buildLeadMatch(input: Partial<ListLeadsInput>, user: AuthUser) {
  const match: Record<string, unknown> = { ...scopeFor(user) };
  if (input.status?.length) match.status = { $in: input.status };
  if (input.type?.length) match.type = { $in: input.type };
  if (input.priority?.length) match.priority = { $in: input.priority };
  if (input.project) match.project = new Types.ObjectId(input.project);
  if (input.assignedTo && user.role !== "sales") {
    if (input.assignedTo === "unassigned") match.assignedTo = { $exists: false };
    else match.assignedTo = new Types.ObjectId(input.assignedTo === "me" ? user.id : input.assignedTo);
  }
  if (input.followUpDue) match.followUpAt = { $lte: new Date() };
  if (input.from || input.to) {
    match.createdAt = { ...(input.from ? { $gte: input.from } : {}), ...(input.to ? { $lte: input.to } : {}) };
  }
  if (input.q) {
    const digits = input.q.replace(/\D/g, "");
    // Digits only → partial phone match (scans the compact phone index); anything else → weighted $text search.
    if (digits.length >= 4 && digits.length === input.q.replace(/[\s+\-()]/g, "").length) {
      match.phone = new RegExp(`${escapeRegex(digits)}`);
    } else {
      match.$text = { $search: input.q };
    }
  }
  return match;
}

const PRIORITY_RANK = { $switch: { branches: [
  { case: { $eq: ["$priority", "high"] }, then: 0 },
  { case: { $eq: ["$priority", "medium"] }, then: 1 },
], default: 2 } };

export async function listLeads(input: ListLeadsInput, user: AuthUser) {
  const { page, limit, sort } = input;
  const match = buildLeadMatch(input, user);

  const sortStage: Record<string, 1 | -1> = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    follow_up: { followUpAt: 1, createdAt: -1 },
    priority: { priorityRank: 1, createdAt: -1 },
  }[sort] as Record<string, 1 | -1>;
  sortStage._id = -1;

  const pipeline: PipelineStage[] = [
    { $match: match },
    ...(sort === "priority" ? [{ $set: { priorityRank: PRIORITY_RANK } } as PipelineStage] : []),
    {
      $facet: {
        items: [
          { $sort: sortStage },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $lookup: {
              from: User.collection.name,
              localField: "assignedTo",
              foreignField: "_id",
              pipeline: [{ $project: { name: 1, email: 1 } }],
              as: "assignedTo",
            },
          },
          { $set: { assignedTo: { $first: "$assignedTo" } } },
          {
            $project: {
              type: 1,
              name: 1,
              phone: 1,
              email: 1,
              interest: 1,
              projectName: 1,
              project: 1,
              status: 1,
              priority: 1,
              assignedTo: 1,
              followUpAt: 1,
              submissions: 1,
              lastSubmittedAt: 1,
              createdAt: 1,
              "visit.preferredDate": 1,
              "visit.timeSlot": 1,
              "solar.segment": 1,
              "solar.monthlyBill": 1,
              "solar.estimate.systemKw": 1,
              lastActivity: { $last: "$activities" },
              isOverdue: { $and: [{ $ne: ["$followUpAt", null] }, { $lt: ["$followUpAt", "$$NOW"] }] },
            },
          },
        ],
        total: [{ $count: "n" }],
        // Counts per status for the inbox tabs, for the same filters.
        byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
      },
    },
  ];

  const [res] = await Lead.aggregate<{
    items: unknown[];
    total: { n: number }[];
    byStatus: { _id: string; count: number }[];
  }>(pipeline);

  return {
    items: res?.items ?? [],
    meta: pageMeta(page, limit, res?.total[0]?.n ?? 0),
    counts: Object.fromEntries((res?.byStatus ?? []).map((b) => [b._id, b.count])),
  };
}

export async function getLead(id: string, user: AuthUser) {
  const lead = await Lead.findOne({ _id: id, ...scopeFor(user) })
    .populate("assignedTo", "name email phone")
    .populate("project", "name slug media.cover location.locality")
    .populate("activities.by", "name");
  if (!lead) throw ApiError.notFound("Lead not found");
  return lead.toJSON();
}

/** Other leads from the same phone number: the "customer history" panel. */
export async function getRelatedLeads(id: string, user: AuthUser) {
  const lead = await findScoped(id, user);
  return Lead.find({ phone: lead.phone, _id: { $ne: lead._id }, ...scopeFor(user) })
    .select("type status interest projectName createdAt")
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
}

/* ════════════════════════ Admin: pipeline updates ════════════════════════ */

export interface UpdateLeadInput {
  status?: LeadStatus;
  priority?: LeadPriority;
  assignedTo?: string | null;
  followUpAt?: Date | null;
  lostReason?: string;
  scheduledVisitAt?: Date;
  note?: string;
}

export async function updateLead(id: string, input: UpdateLeadInput, user: AuthUser) {
  const lead = await findScoped(id, user);
  const by = new Types.ObjectId(user.id);
  const log: ILeadActivity[] = [];
  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};

  if (input.assignedTo !== undefined) {
    if (!canManage(user.role)) throw ApiError.forbidden("Only managers can reassign leads");
    if (input.assignedTo) {
      const assignee = await User.findOne({ _id: input.assignedTo, isActive: true }).select("name").lean();
      if (!assignee) throw ApiError.badRequest("Assignee not found or inactive");
      set.assignedTo = assignee._id;
      log.push(activity({ kind: "assignment", to: assignee.name, by }));
    } else {
      unset.assignedTo = 1;
      log.push(activity({ kind: "assignment", text: "Unassigned", by }));
    }
  }

  if (input.status && input.status !== lead.status) {
    set.status = input.status;
    log.push(activity({ kind: "status", from: lead.status, to: input.status, by }));
    if (lead.status === "new" && !lead.firstResponseAt) set.firstResponseAt = new Date();
    if (["won", "lost", "spam"].includes(input.status)) {
      set.closedAt = new Date();
      unset.followUpAt = 1;
    } else if (lead.closedAt) {
      unset.closedAt = 1; // re-opened
    }
    if (input.status === "lost") set.lostReason = input.lostReason;
  }

  if (input.priority) set.priority = input.priority;
  if (input.followUpAt !== undefined) {
    if (input.followUpAt) set.followUpAt = input.followUpAt;
    else unset.followUpAt = 1;
  }
  if (input.scheduledVisitAt) {
    set["visit.scheduledFor"] = input.scheduledVisitAt;
    if (!input.status && lead.status !== "site_visit_scheduled") {
      set.status = "site_visit_scheduled";
      log.push(activity({ kind: "status", from: lead.status, to: "site_visit_scheduled", by }));
    }
  }
  if (input.note) log.push(activity({ kind: "note", text: input.note, by }));

  const updated = await Lead.findByIdAndUpdate(
    lead._id,
    {
      ...(Object.keys(set).length ? { $set: set } : {}),
      ...(Object.keys(unset).length ? { $unset: unset } : {}),
      ...(log.length ? { $push: { activities: { $each: log, $slice: -LEAD_ACTIVITY_CAP } } } : {}),
    },
    { returnDocument: "after", runValidators: true },
  ).populate("assignedTo", "name email");
  return updated!.toJSON();
}

export async function addActivity(id: string, input: { kind: "note" | "call"; text: string }, user: AuthUser) {
  const lead = await findScoped(id, user);
  const by = new Types.ObjectId(user.id);
  const entry = activity({ kind: input.kind, text: input.text, by });
  const entries = [entry];
  const update: Record<string, unknown> = {};
  // Logging the first call on a new lead moves it forward in the pipeline, and the
  // history says so, so the timeline never skips a step.
  if (input.kind === "call" && lead.status === "new") {
    update.$set = { status: "contacted", firstResponseAt: lead.firstResponseAt ?? new Date() };
    entries.unshift(activity({ kind: "status", from: "new", to: "contacted", by }));
  }
  update.$push = { activities: { $each: entries, $slice: -LEAD_ACTIVITY_CAP } };
  const updated = await Lead.findByIdAndUpdate(lead._id, update, { returnDocument: "after" }).populate("activities.by", "name");
  return updated!.activities.at(-1);
}

export async function bulkAssign(ids: string[], assignedTo: string | null, user: AuthUser) {
  let assigneeName = "Unassigned";
  if (assignedTo) {
    const assignee = await User.findOne({ _id: assignedTo, isActive: true }).select("name").lean();
    if (!assignee) throw ApiError.badRequest("Assignee not found or inactive");
    assigneeName = assignee.name;
  }
  const entry = activity({
    kind: "assignment",
    ...(assignedTo ? { to: assigneeName } : { text: "Unassigned" }),
    by: new Types.ObjectId(user.id),
  });
  const res = await Lead.updateMany(
    { _id: { $in: ids.map((i) => new Types.ObjectId(i)) } },
    {
      ...(assignedTo ? { $set: { assignedTo: new Types.ObjectId(assignedTo) } } : { $unset: { assignedTo: 1 } }),
      $push: { activities: { $each: [entry], $slice: -LEAD_ACTIVITY_CAP } },
    },
  );
  return { matched: res.matchedCount, modified: res.modifiedCount };
}

export async function deleteLead(id: string) {
  const res = await Lead.deleteOne({ _id: id });
  if (!res.deletedCount) throw ApiError.notFound("Lead not found");
}

/* ════════════════════════ Admin: CSV export ════════════════════════ */

/** Neutralises spreadsheet formula injection (=, +, -, @) and escapes quotes. */
const csvCell = (v: unknown) => {
  let s = v === undefined || v === null ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

const CSV_COLUMNS = [
  "createdAt",
  "type",
  "status",
  "priority",
  "name",
  "phone",
  "email",
  "interest",
  "projectName",
  "assignedTo",
  "visitDate",
  "solarSegment",
  "monthlyBill",
  "systemKw",
  "utmSource",
  "utmCampaign",
  "message",
] as const;

/** Streams matching leads as CSV rows (cursor-based: constant memory for any size). */
export async function* exportLeadsCsv(input: Partial<ListLeadsInput>, user: AuthUser) {
  yield `\uFEFF${CSV_COLUMNS.join(",")}\n`; // BOM so Excel opens UTF-8 (₹, names) correctly
  const cursor = Lead.aggregate([
    { $match: buildLeadMatch(input, user) },
    { $sort: { createdAt: -1 } },
    { $lookup: { from: User.collection.name, localField: "assignedTo", foreignField: "_id", as: "owner" } },
    {
      $project: {
        _id: 0,
        createdAt: {
          $dateToString: { date: "$createdAt", format: "%Y-%m-%d %H:%M", timezone: BUSINESS_TIMEZONE },
        },
        type: 1,
        status: 1,
        priority: 1,
        name: 1,
        phone: 1,
        email: 1,
        interest: 1,
        projectName: 1,
        assignedTo: { $first: "$owner.name" },
        visitDate: {
          $dateToString: { date: "$visit.preferredDate", format: "%Y-%m-%d", timezone: BUSINESS_TIMEZONE },
        },
        solarSegment: "$solar.segment",
        monthlyBill: "$solar.monthlyBill",
        systemKw: "$solar.estimate.systemKw",
        utmSource: "$source.utm.source",
        utmCampaign: "$source.utm.campaign",
        message: 1,
      },
    },
  ]).cursor({ batchSize: 500 });

  for await (const row of cursor) {
    yield `${CSV_COLUMNS.map((c) => csvCell((row as Record<string, unknown>)[c])).join(",")}\n`;
  }
}
