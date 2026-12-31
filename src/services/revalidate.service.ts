import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

/** Cache tags the website uses. Keep in sync with sunvika_realestate_website/src/lib/data.ts. */
export const WEBSITE_TAGS = ["site", "projects", "services", "testimonials", "estimator"] as const;
export type WebsiteTag = (typeof WEBSITE_TAGS)[number];

/**
 * Asks each website in WEBSITE_REVALIDATE_URL to drop its cached copy of the given content,
 * so a change made in the admin panel shows on the next page view.
 *
 * Fire-and-forget: never throws and never delays the API response. If a website is down
 * or rejects the call, it still refreshes on its own within its cache lifetime (a minute).
 */
export function refreshWebsite(tags: readonly WebsiteTag[]): void {
  const { urls, secret } = env.revalidate;
  if (!urls.length || !secret || env.isTest || tags.length === 0) return;

  for (const url of urls) {
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Revalidate-Secret": secret },
      body: JSON.stringify({ tags }),
      signal: AbortSignal.timeout(4000),
    })
      .then((res) => {
        if (res.ok) logger.debug({ url, tags }, "Website refreshed");
        else
          logger.warn(
            { url, status: res.status, tags },
            res.status === 401
              ? "Website refresh was rejected: REVALIDATE_SECRET differs between the API and the website"
              : "Website refresh was rejected",
          );
      })
      .catch((err: Error) => logger.warn({ url, err: err.message, tags }, "Website refresh failed"));
  }
}
