import type { PipelineStage } from "mongoose";
import { BUSINESS_TIMEZONE, LEAD_STATUSES, OPEN_LEAD_STATUSES } from "../constants/index.js";
import { Lead, Project, User } from "../models/index.js";
import type { AuthUser } from "../types/express.js";
import { buildLeadMatch } from "./lead.service.js";

export interface DashboardInput {
  from?: Date;
  to?: Date;
  granularity: "day" | "week" | "month";
}

const DAY = 864e5;

function resolveRange({ from, to }: Pick<DashboardInput, "from" | "to">) {
  const end = to ?? new Date();
  const start = from ?? new Date(end.getTime() - 30 * DAY);
  const span = end.getTime() - start.getTime();
  return { start, end, prevStart: new Date(start.getTime() - span), prevEnd: start };
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/**
 * Lead analytics for the admin dashboard, computed in a single $facet pass over the
 * period's leads (all facets share one index-backed $match on createdAt).
 */
async function leadAnalytics(user: AuthUser, input: DashboardInput) {
  const { start, end, prevStart, prevEnd } = resolveRange(input);
  const scope = buildLeadMatch({}, user);

  const pipeline: PipelineStage[] = [
    { $match: { ...scope, createdAt: { $gte: start, $lte: end } } },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              open: { $sum: { $cond: [{ $in: ["$status", OPEN_LEAD_STATUSES] }, 1, 0] } },
              won: { $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] } },
              lost: { $sum: { $cond: [{ $eq: ["$status", "lost"] }, 1, 0] } },
              spam: { $sum: { $cond: [{ $eq: ["$status", "spam"] }, 1, 0] } },
              unassigned: {
                $sum: {
                  $cond: [
                    { $and: [{ $in: ["$status", OPEN_LEAD_STATUSES] }, { $eq: [{ $type: "$assignedTo" }, "missing"] }] },
                    1,
                    0,
                  ],
                },
              },
              repeatVisitors: { $sum: { $cond: [{ $gt: ["$submissions", 1] }, 1, 0] } },
            },
          },
          { $project: { _id: 0 } },
        ],
        byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
        byType: [{ $group: { _id: "$type", count: { $sum: 1 } } }, { $sort: { count: -1 } }],
        bySource: [
          { $group: { _id: { $ifNull: ["$source.utm.source", "direct"] }, count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 8 },
        ],
        topInterests: [
          { $match: { interest: { $nin: [null, ""] } } },
          { $group: { _id: "$interest", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 8 },
        ],
        trend: [
          {
            $group: {
              _id: { $dateTrunc: { date: "$createdAt", unit: input.granularity, timezone: BUSINESS_TIMEZONE } },
              leads: { $sum: 1 },
              won: { $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] } },
              siteVisits: { $sum: { $cond: [{ $eq: ["$type", "site_visit"] }, 1, 0] } },
              solar: { $sum: { $cond: [{ $eq: ["$type", "solar_quote"] }, 1, 0] } },
            },
          },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, date: "$_id", leads: 1, won: 1, siteVisits: 1, solar: 1 } },
        ],
        // When do enquiries arrive? Helps staff the phones (IST).
        byHour: [
          { $group: { _id: { $hour: { date: "$createdAt", timezone: BUSINESS_TIMEZONE } }, count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, hour: "$_id", count: 1 } },
        ],
        responseTime: [
          { $match: { firstResponseAt: { $exists: true } } },
          { $set: { hours: { $divide: [{ $subtract: ["$firstResponseAt", "$createdAt"] }, 36e5] } } },
          {
            $group: {
              _id: null,
              avgHours: { $avg: "$hours" },
              medianHours: { $median: { input: "$hours", method: "approximate" } },
              within1h: { $sum: { $cond: [{ $lte: ["$hours", 1] }, 1, 0] } },
              responded: { $sum: 1 },
            },
          },
          { $project: { _id: 0 } },
        ],
        topProjects: [
          { $match: { project: { $exists: true } } },
          {
            $group: {
              _id: "$project",
              leads: { $sum: 1 },
              siteVisits: { $sum: { $cond: [{ $eq: ["$type", "site_visit"] }, 1, 0] } },
              won: { $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] } },
            },
          },
          { $sort: { leads: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: Project.collection.name,
              localField: "_id",
              foreignField: "_id",
              pipeline: [{ $project: { name: 1, slug: 1, category: 1 } }],
              as: "project",
            },
          },
          { $set: { project: { $first: "$project" } } },
          { $project: { _id: 0 } },
        ],
        solarPipeline: [
          { $match: { type: "solar_quote", status: { $nin: ["lost", "spam"] } } },
          {
            $group: {
              _id: "$solar.segment",
              quotes: { $sum: 1 },
              totalKw: { $sum: "$solar.estimate.systemKw" },
              pipelineValue: { $sum: "$solar.estimate.systemCost" },
              avgKw: { $avg: "$solar.estimate.systemKw" },
            },
          },
          { $project: { _id: 0, segment: "$_id", quotes: 1, totalKw: 1, pipelineValue: 1, avgKw: { $round: ["$avgKw", 1] } } },
        ],
        // Estimator quotations still in play, by package: what the website is generating for sales.
        quotePipeline: [
          { $match: { type: "construction_quote", quote: { $exists: true }, status: { $nin: ["lost", "spam"] } } },
          {
            $group: {
              _id: "$quote.packageId",
              packageName: { $last: "$quote.packageName" },
              quotes: { $sum: 1 },
              pipelineValue: { $sum: "$quote.total" },
              totalArea: { $sum: "$quote.area" },
              avgRate: { $avg: "$quote.finalRate" },
            },
          },
          { $sort: { pipelineValue: -1 } },
          { $limit: 12 },
          {
            $project: {
              _id: 0,
              packageId: "$_id",
              packageName: 1,
              quotes: 1,
              pipelineValue: 1,
              totalArea: 1,
              avgRate: { $round: ["$avgRate", 0] },
            },
          },
        ],
      },
    },
  ];

  const [[facets], previousTotal, overdueFollowUps, newToday] = await Promise.all([
    Lead.aggregate(pipeline),
    Lead.countDocuments({ ...scope, createdAt: { $gte: prevStart, $lt: prevEnd } }),
    Lead.countDocuments({ ...scope, status: { $in: OPEN_LEAD_STATUSES }, followUpAt: { $lt: new Date() } }),
    Lead.countDocuments({ ...scope, createdAt: { $gte: startOfTodayIST() } }),
  ]);

  const totals = facets.totals[0] ?? { total: 0, open: 0, won: 0, lost: 0, spam: 0, unassigned: 0, repeatVisitors: 0 };
  const statusMap = new Map<string, number>(facets.byStatus.map((s: { _id: string; count: number }) => [s._id, s.count]));
  const closed = totals.won + totals.lost;

  return {
    range: resolveRange(input),
    kpis: {
      ...totals,
      newToday,
      overdueFollowUps,
      conversionRate: pct(totals.won, closed),
      growthVsPrevious: previousTotal ? pct(totals.total - previousTotal, previousTotal) : null,
      previousTotal,
    },
    // Funnel keeps pipeline order and includes zero stages so charts stay stable.
    funnel: LEAD_STATUSES.map((status) => ({ status, count: statusMap.get(status) ?? 0 })),
    byType: facets.byType.map((b: { _id: string; count: number }) => ({ type: b._id, count: b.count })),
    bySource: facets.bySource.map((b: { _id: string; count: number }) => ({ source: b._id, count: b.count })),
    topInterests: facets.topInterests.map((b: { _id: string; count: number }) => ({ interest: b._id, count: b.count })),
    trend: facets.trend,
    byHour: facets.byHour,
    responseTime: facets.responseTime[0] ?? null,
    topProjects: facets.topProjects,
    solarPipeline: facets.solarPipeline,
    quotePipeline: facets.quotePipeline,
  };
}

function startOfTodayIST() {
  // IST is UTC+5:30 with no DST.
  const offset = 330 * 60_000;
  const now = Date.now() + offset;
  return new Date(now - (now % DAY) - offset);
}

/** Inventory and sell-through per category / status. */
async function projectAnalytics() {
  const [res] = await Project.aggregate([
    {
      $facet: {
        byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        inventory: [
          { $match: { "inventory.total": { $gt: 0 } } },
          {
            $group: {
              _id: "$category",
              projects: { $sum: 1 },
              totalUnits: { $sum: "$inventory.total" },
              availableUnits: { $sum: { $ifNull: ["$inventory.available", 0] } },
            },
          },
          {
            $set: {
              soldUnits: { $subtract: ["$totalUnits", "$availableUnits"] },
              sellThrough: {
                $round: [
                  { $multiply: [{ $divide: [{ $subtract: ["$totalUnits", "$availableUnits"] }, "$totalUnits"] }, 100] },
                  1,
                ],
              },
            },
          },
          { $project: { _id: 0, category: "$_id", projects: 1, totalUnits: 1, availableUnits: 1, soldUnits: 1, sellThrough: 1 } },
          { $sort: { category: 1 } },
        ],
        published: [{ $group: { _id: "$isPublished", count: { $sum: 1 } } }],
      },
    },
  ]);
  const published = Object.fromEntries(
    (res?.published ?? []).map((p: { _id: boolean; count: number }) => [p._id ? "published" : "draft", p.count]),
  );
  return {
    byStatus: (res?.byStatus ?? []).map((b: { _id: string; count: number }) => ({ status: b._id, count: b.count })),
    inventory: res?.inventory ?? [],
    published: { published: published.published ?? 0, draft: published.draft ?? 0 },
  };
}

/** Per-salesperson performance for the period. */
async function teamPerformance(input: DashboardInput) {
  const { start, end } = resolveRange(input);
  return User.aggregate([
    { $match: { isActive: true } },
    {
      $lookup: {
        from: Lead.collection.name,
        let: { uid: "$_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$assignedTo", "$$uid"] }, createdAt: { $gte: start, $lte: end } } },
          {
            $group: {
              _id: null,
              assigned: { $sum: 1 },
              open: { $sum: { $cond: [{ $in: ["$status", OPEN_LEAD_STATUSES] }, 1, 0] } },
              won: { $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] } },
              lost: { $sum: { $cond: [{ $eq: ["$status", "lost"] }, 1, 0] } },
              avgResponseHours: {
                $avg: {
                  $cond: [
                    { $ifNull: ["$firstResponseAt", false] },
                    { $divide: [{ $subtract: ["$firstResponseAt", "$createdAt"] }, 36e5] },
                    "$$REMOVE",
                  ],
                },
              },
            },
          },
        ],
        as: "stats",
      },
    },
    { $set: { stats: { $ifNull: [{ $first: "$stats" }, { assigned: 0, open: 0, won: 0, lost: 0, avgResponseHours: null }] } } },
    {
      $project: {
        name: 1,
        role: 1,
        assigned: "$stats.assigned",
        open: "$stats.open",
        won: "$stats.won",
        lost: "$stats.lost",
        avgResponseHours: { $round: ["$stats.avgResponseHours", 1] },
        winRate: {
          $cond: [
            { $gt: [{ $add: ["$stats.won", "$stats.lost"] }, 0] },
            { $round: [{ $multiply: [{ $divide: ["$stats.won", { $add: ["$stats.won", "$stats.lost"] }] }, 100] }, 1] },
            null,
          ],
        },
      },
    },
    { $sort: { won: -1, assigned: -1, name: 1 } },
  ]);
}

export async function getOverview(user: AuthUser, input: DashboardInput) {
  const manager = user.role !== "sales";
  const [leads, projects, team] = await Promise.all([
    leadAnalytics(user, input),
    manager ? projectAnalytics() : Promise.resolve(undefined),
    manager ? teamPerformance(input) : Promise.resolve(undefined),
  ]);
  return { leads, ...(projects ? { projects } : {}), ...(team ? { team } : {}) };
}
