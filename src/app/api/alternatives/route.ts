import { NextRequest, NextResponse } from "next/server";
import { loadComparison } from "@/lib/comparisonData";
import { comparisonForQuery, getAlternativeSearch } from "@/lib/comparisons";
import type { CheaperAlternatives } from "@/lib/cheaperAlternatives";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { spendingPaused } from "@/lib/searchBudget";

// The "Cheaper ones like it" section above the homepage's results.
//
// A search for a named product returns listings of that product, so a
// cheaper, different product is almost never among them (zero of 40 on a
// live "sony wh-1000xm6" search, 2026-12-30). The comparison pages solve
// that with a second, brand-free search set up by hand for each catalog
// product (comparisons.ts). This endpoint hands the results page that same
// answer, from the same 3-day data cache the comparison page and its share
// image use (comparisonData.ts), for a search that names a catalog product.
//
// Any other search gets `{ match: false }` and the page shows no section.
// Nothing here is made up: no entry, no alternative search, a paused
// budget, a failed search or no pick that passed Pick's bar all read as
// "nothing to show".

const BOT_UA = /bot|crawl|spider|slurp|preview|fetch|monitor|headless|lighthouse|curl|wget|python|scrapy|httpclient/i;

/** Picks shown at most: the best one and two more. */
const MAX_PICKS = 3;

function json(body: CheaperAlternatives, status = 200) {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

export async function GET(req: NextRequest) {
  const entry = comparisonForQuery(req.nextUrl.searchParams.get("q") ?? "");
  // Textbooks have no alternative search on purpose: a different book is
  // not an equivalent.
  if (!entry || !getAlternativeSearch(entry.slug)) return json({ match: false });

  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOT_UA.test(ua)) return json({ match: false });
  if (!checkRateLimit(req, RATE_LIMITS.alternatives).ok) return json({ match: false }, 429);

  try {
    // A cold entry runs the comparison page's searches; with the day's
    // budget spent, wait for a later visit instead.
    if (await spendingPaused()) return json({ match: false });
    const comparison = await loadComparison(entry);
    const picks = [comparison.twin, ...comparison.moreTwins]
      .filter((twin): twin is NonNullable<typeof twin> => twin !== null)
      .slice(0, MAX_PICKS);
    if (picks.length === 0 || comparison.twinReferencePrice === null) return json({ match: false });
    return json({
      match: true,
      slug: entry.slug,
      name: entry.name,
      checkedAt: comparison.checkedAt,
      referencePrice: comparison.twinReferencePrice,
      referenceCurrency: comparison.item.top?.currency ?? "USD",
      search: comparison.twinSearch,
      picks,
    });
  } catch (error) {
    console.error("[alternatives] lookup failed:", error instanceof Error ? error.message : String(error));
    return json({ match: false });
  }
}
