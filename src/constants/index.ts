/** Single source of truth for enums shared by models, validators and services. */

export const ROLES = ["admin", "manager", "sales"] as const;
export type Role = (typeof ROLES)[number];

export const PROJECT_CATEGORIES = ["Residential", "Villas", "Commercial", "Plots"] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export const PROJECT_STATUSES = ["Upcoming", "Ongoing", "Completed"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const RERA_STATUSES = ["Registered", "Applied", "Not required"] as const;

export const SERVICE_CATEGORIES = ["construction", "design", "solar"] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

/** What the visitor submitted. */
export const LEAD_TYPES = ["enquiry", "site_visit", "solar_quote", "callback", "construction_quote"] as const;
export type LeadType = (typeof LEAD_TYPES)[number];

/** Sales pipeline. Order matters: it is the funnel order used by the dashboard. */
export const LEAD_STATUSES = [
  "new",
  "contacted",
  "qualified",
  "site_visit_scheduled",
  "negotiation",
  "won",
  "lost",
  "spam",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const OPEN_LEAD_STATUSES: LeadStatus[] = [
  "new",
  "contacted",
  "qualified",
  "site_visit_scheduled",
  "negotiation",
];

export const LEAD_PRIORITIES = ["low", "medium", "high"] as const;
export type LeadPriority = (typeof LEAD_PRIORITIES)[number];

export const VISIT_SLOTS = ["morning", "afternoon", "evening"] as const;

export const SOLAR_SEGMENTS = ["residential", "commercial"] as const;
export type SolarSegment = (typeof SOLAR_SEGMENTS)[number];
export const SOLAR_SYSTEM_TYPES = ["on-grid", "hybrid", "off-grid"] as const;

/** Same submission (phone + type) inside this window updates the existing lead instead of duplicating it. */
export const LEAD_DEDUPE_WINDOW_HOURS = 24;

/** Bounded embedded array: older activity entries are trimmed. */
export const LEAD_ACTIVITY_CAP = 200;

export const BUSINESS_TIMEZONE = "Asia/Kolkata";

export const PAGINATION = { defaultLimit: 12, maxLimit: 100 } as const;

/* ───────────── Construction cost estimator ───────────── */

/** "G-B", "GF-P", "V-S": letters and digits joined by hyphens. Used as the key in every sheet. */
export const PACKAGE_ID_PATTERN = /^[A-Z0-9]{1,6}(?:-[A-Z0-9]{1,6}){0,3}$/;
/** "TMT", "VLF": material codes are the stable keys for a customer's choices. */
export const MATERIAL_ID_PATTERN = /^[A-Z0-9_]{1,12}$/;

/** Hard caps so one import can never produce an oversized document or request. */
export const ESTIMATOR_LIMITS = {
  packages: 60,
  materialsPerPackage: 150,
  optionsPerMaterial: 12,
  scopePerPackage: 400,
  extraCharges: 100,
  termGroups: 10,
  termsPerGroup: 150,
  maxRate: 1_000_000,
  maxArea: 1_000_000,
  importBytes: 5 * 1024 * 1024,
} as const;

/** Shown on every estimate (from the estimator brief). Editable in the admin panel. */
export const ESTIMATE_DISCLAIMER =
  "Indicative estimate. Final price depends on approved drawings, site measurement and signed BOQ.";
