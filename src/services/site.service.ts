import { Types } from "mongoose";
import { SITE_DEFAULTS, type SiteContent } from "../constants/siteDefaults.js";
import { SiteSettings } from "../models/index.js";

const KEY = "main";
const PUBLIC_FIELDS = "-_id -key -updatedBy";

/**
 * Website content. Until an admin saves for the first time (or the seed runs),
 * the built-in defaults are returned so the website and the panel always have content.
 */
export async function getSite() {
  const doc = await SiteSettings.findOne({ key: KEY }).select(PUBLIC_FIELDS).lean();
  if (!doc) return { ...SITE_DEFAULTS, isDefault: true };
  return { ...SITE_DEFAULTS, ...doc, isDefault: false };
}

/** Admin view: also says who changed it last. */
export async function getSiteForEditor() {
  const doc = await SiteSettings.findOne({ key: KEY })
    .select("-_id -key")
    .populate<{ updatedBy: { name: string } | null }>("updatedBy", "name")
    .lean();
  if (!doc) return { ...SITE_DEFAULTS, isDefault: true, updatedBy: null, updatedAt: null };
  return { ...SITE_DEFAULTS, ...doc, isDefault: false };
}

/**
 * Replaces each section sent and leaves the others alone.
 * On the very first save the untouched sections are filled from the defaults,
 * so the stored document is always complete.
 */
export async function updateSite(input: Partial<SiteContent>, actorId: string) {
  const sent = new Set(Object.keys(input));
  const onInsert = Object.fromEntries(Object.entries(SITE_DEFAULTS).filter(([k]) => !sent.has(k)));

  await SiteSettings.findOneAndUpdate(
    { key: KEY },
    {
      $set: { ...input, updatedBy: new Types.ObjectId(actorId) },
      $setOnInsert: { key: KEY, ...onInsert },
    },
    { upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  return getSiteForEditor();
}

/** Seed helper: writes the defaults once, never overwrites edits. */
export async function ensureSite() {
  const res = await SiteSettings.updateOne(
    { key: KEY },
    { $setOnInsert: { key: KEY, ...SITE_DEFAULTS } },
    { upsert: true },
  );
  return res.upsertedCount > 0;
}
