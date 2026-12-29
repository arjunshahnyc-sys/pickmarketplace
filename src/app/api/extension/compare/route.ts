import { after, NextRequest, NextResponse } from "next/server";
import { bumpStat } from "@/lib/dailyStats";
import { fetchOfferListJson } from "@/lib/exactOffers";
import {
  buildConfirmedExtensionCompare,
  comparableStores,
  pricedStores,
  searchPageUrl,
  STORES_ENOUGH,
  type ExtensionCompare,
} from "@/lib/extensionCompare";
import { SITE_ORIGIN } from "@/lib/priceWatch";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { refreshSearchBudget } from "@/lib/searchBudget";
import { performLiveSearch, type LiveSearchData } from "@/lib/searchService";
import { findStorePages } from "@/lib/storePages";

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
// The best price is then confirmed against Google's list of stores for
// that product (lib/extensionCompare.ts): up to 2 lookups, 2 credits each,
// under the same spending guard. The confirmed answer is kept for as long
// as the search it came from is (same query, same checkedAt), so reopening
// the popup on one product pays for neither again.
//
// When the answer names fewer than two trusted stores at a confirmed
// price, one web search (1 credit) looks for the product's pages on
// trusted stores' own sites (lib/storePages.ts). They are listed without a
// price, as places to check. Kept with the answer, so it is paid for once.
//
// No CORS headers on purpose. The extension's popup may call this origin
// because its manifest names it; an ordinary web page may not.
//
// Errors carry a `code` the popup maps to its own words, and always the
// link to the results page so the popup has somewhere to send the shopper.

// On globalThis because Next bundles each route with its own copy of a
// module-level Map (the same reason as searchService's cache).
const confirmed = ((globalThis as unknown as { __pickExtensionAnswers?: Map<string, Promise<ExtensionCompare>> }).__pickExtensionAnswers ??=
  new Map());
const MAX_KEPT_ANSWERS = 300;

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

async function answerFor(q: string, data: LiveSearchData, site: string): Promise<ExtensionCompare> {
  const compare = await buildConfirmedExtensionCompare(q, data.results, site, data.checkedAt, fetchOfferListJson);
  if (comparableStores(compare).length >= STORES_ENOUGH) return compare;
  return { ...compare, alsoAt: await findStorePages(q, pricedStores(compare)) };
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
    const site = origin(req);
    const key = `${q.toLowerCase()}|${data.checkedAt}|${site}`;
    let answer = confirmed.get(key);
    if (!answer) {
      if (confirmed.size >= MAX_KEPT_ANSWERS) confirmed.clear();
      answer = answerFor(q, data, site);
      confirmed.set(key, answer);
      answer.catch(() => confirmed.delete(key));
    }
    return reply(await answer);
  } catch (error) {
    console.error("Extension compare error:", error instanceof Error ? error.message : error);
    return fail(req, q, "unavailable", 500);
  }
}
