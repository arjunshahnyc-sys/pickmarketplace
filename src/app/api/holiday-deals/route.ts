import { NextResponse } from "next/server";
import { isAffiliateUrl } from "@/lib/affiliate";
import type { HomeDeal, HomeDeals } from "@/lib/holidayDeal";
import { realDeals } from "@/lib/priceCheck";
import { loadPriceCheck } from "@/lib/priceCheckData";
import { isHolidayDealsWindow } from "@/lib/season";

// The real deals the landing page's Holiday Deals band leads with: the
// products on /price-check/holiday-deals whose lowest confirmed price today
// is below their usual range. It reads the same day-long data the page
// does (lib/priceCheckData.ts), so it runs no searches of its own unless it
// is the first to ask that day. The CDN keeps the answer for an hour, so
// the function itself runs about once an hour whatever the traffic.
//
// Anything that goes wrong is an empty list, not cached: the band then
// shows its plain headline.

/** How many tiles the band shows. */
const SHOWN = 4;
/** The first fold always has at least this many products to turn through. */
const MIN_ROTATION = 3;
// The first ask of the day waits on 35 searches.
export const maxDuration = 120;

const EMPTY: HomeDeals = { hero: null, deals: [], total: 0 };

/**
 * The deal the first fold shows. It is the page's opening example, so it is
 * the deepest deal that tells the whole story (a store sticker to compare
 * with) and whose seller is certain: an offer listed as "Walmart" can be a
 * third-party seller on walmart.com, so Walmart offers are passed over when
 * anything else qualifies.
 */
function pickHero(deals: HomeDeal[]): HomeDeal | null {
  const certain = deals.filter((d) => !/walmart/i.test(d.store));
  return certain.find((d) => d.crossedOut !== null) ?? certain[0] ?? deals[0] ?? null;
}

export async function GET() {
  if (!isHolidayDealsWindow(new Date())) {
    return NextResponse.json(EMPTY, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const { rows, checkedAt } = await loadPriceCheck("holiday-deals");
    const toDeal = (r: (typeof rows)[number]): HomeDeal => ({
        slug: r.entry.slug,
        name: r.entry.name,
        price: r.today!.price,
        usualLow: r.googleTypicalRange![0],
        usualHigh: r.googleTypicalRange![1],
        crossedOut: r.crossedOut,
        store: r.today!.store,
        image: r.image!,
        href: r.today!.clickUrl ?? r.today!.url,
        sponsored: isAffiliateUrl(r.today!.url),
      });
    const all: HomeDeal[] = realDeals(rows)
      .filter((r) => r.image)
      .map(toDeal);
    const hero = pickHero(all);
    // Fillers for the first fold on a thin day: confirmed prices inside the
    // usual range, the ones nearest its bottom first, sellers that are
    // certain first (see pickHero on Walmart).
    const missing = Math.max(0, MIN_ROTATION - all.length);
    const nearBottom = (r: (typeof rows)[number]) =>
      (r.today!.price - r.googleTypicalRange![0]) / Math.max(1, r.googleTypicalRange![1] - r.googleTypicalRange![0]);
    const more: HomeDeal[] =
      missing === 0
        ? []
        : rows
            .filter((r) => r.position === 'within' && r.today && r.googleTypicalRange && r.image)
            .sort((a, b) => nearBottom(a) - nearBottom(b))
            .map((r) => ({ ...toDeal(r), inRange: true }))
            .sort((a, b) => Number(/walmart/i.test(a.store)) - Number(/walmart/i.test(b.store)))
            .slice(0, missing);
    const body: HomeDeals = {
      hero,
      total: all.length,
      deals: all.filter((d) => d !== hero).slice(0, SHOWN),
      more,
      checkedAt,
    };
    return NextResponse.json(body, {
      headers: { "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400" },
    });
  } catch (error) {
    console.error("[holiday-deals]", error instanceof Error ? error.message : String(error));
    return NextResponse.json(EMPTY, { headers: { "Cache-Control": "no-store" } });
  }
}
