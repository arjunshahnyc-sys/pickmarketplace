import { after, NextRequest, NextResponse } from "next/server";
import { bumpStat } from "@/lib/dailyStats";
import { buildExtensionCompare, searchPageUrl } from "@/lib/extensionCompare";
import { SITE_ORIGIN } from "@/lib/priceWatch";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { refreshSearchBudget } from "@/lib/searchBudget";
import { performLiveSearch } from "@/lib/searchService";

// The browser extension's one call (extension/, lib/extensionCompare.ts):
// the cheapest trusted price for the product on the page the shopper is
// looking at, asked only when they open the extension's popup.
//
// It is the site's own search behind a smaller answer, so it spends what a
// search spends and is held by the same limits: the 30-minute search cache
// (a product somebody already searched costs nothing), the per-visitor
// search rate limit (the same bucket as /api/search-live, so the two cannot
// be stacked) and the daily spending guard.
//
// No CORS headers on purpose. The extension's popup may call this origin
// because its manifest names it; an ordinary web page may not.
//
// Errors carry a `code` the popup maps to its own words, and always the
// link to the results page so the popup has somewhere to send the shopper.

type ErrorCode = "bad-query" | "rate-limited" | "paused" | "unavailable";

function reply(body: unknown, init?: { status?: number; retryAfter?: number }) {
  const res = NextResponse.json(body, { status: init?.status ?? 200 });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  if (init?.retryAfter) res.headers.set("Retry-After", String(init.retryAfter));
  return res;
}

function origin(req: NextRequest): string {
  // Links in the answer point at the site the popup asked: the real one in
  // production, the local server when developing.
  return process.env.NODE_ENV === "production" ? SITE_ORIGIN : req.nextUrl.origin;
}

function fail(req: NextRequest, q: string, code: ErrorCode, status: number, retryAfter?: number) {
  return reply({ error: code, searchUrl: q ? searchPageUrl(origin(req), q) : origin(req) }, { status, retryAfter });
}

export async function GET(req: NextRequest) {
  // Collapse whitespace so "airpods  pro" and "airpods pro" share one cache
  // entry (each distinct key is a paid search).
  const q = (req.nextUrl.searchParams.get("q") ?? "").replace(/\s+/g, " ").trim();
  if (q.length < 2 || q.length > 200) return fail(req, "", "bad-query", 400);

  try {
    const rl = checkRateLimit(req, RATE_LIMITS.search);
    if (!rl.ok) return fail(req, q, "rate-limited", 429, rl.retryAfterSeconds);

    await refreshSearchBudget();
    const data = await performLiveSearch(q);
    if (data.budgetPaused) return fail(req, q, "paused", 503, 3600);
    if (data.allSourcesFailed && data.results.length === 0) return fail(req, q, "unavailable", 503);

    after(() => bumpStat("extension_search"));
    return reply(buildExtensionCompare(q, data.results, origin(req), data.checkedAt));
  } catch (error) {
    console.error("Extension compare error:", error instanceof Error ? error.message : error);
    return fail(req, q, "unavailable", 500);
  }
}
