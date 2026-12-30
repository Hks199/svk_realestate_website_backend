import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

/** Cache tags the website uses. Keep in sync with sunvika_realestate_website/src/lib/api.ts. */
export const WEBSITE_TAGS = ["site", "projects", "services", "testimonials", "estimator"] as const;
export type WebsiteTag = (typeof WEBSITE_TAGS)[number];

/**
 * Asks the website to drop its cached copy of the given content, so a change made in
 * the admin panel shows on the next page view instead of after the cache expires.
 *
 * Fire-and-forget: never throws and never delays the API response. If the website is
 * down, it still refreshes on its own within its cache lifetime.
 */
export function refreshWebsite(tags: readonly WebsiteTag[]): void {
  const { url, secret } = env.revalidate;
  if (!url || !secret || env.isTest || tags.length === 0) return;

  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Revalidate-Secret": secret },
    body: JSON.stringify({ tags }),
    signal: AbortSignal.timeout(4000),
  })
    .then((res) => {
      if (!res.ok) logger.warn({ status: res.status, tags }, "Website refresh was rejected");
    })
    .catch((err: Error) => logger.warn({ err: err.message, tags }, "Website refresh failed"));
}
