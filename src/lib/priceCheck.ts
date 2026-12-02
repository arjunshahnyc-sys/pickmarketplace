// The price check behind /price-check/[event]: for each product, three
// numbers side by side, so a shopper can judge a sale sticker for
// themselves.
//
//   - the lowest price Pick could confirm today: a new unit of exactly the
//     product at a store Pick verifies (the comparison page's own figure,
//     comparisonPage.ts with exact-item evidence);
//   - that store's crossed-out price, if it shows one;
//   - the range Google says the product typically sells for.
//
// The only thing computed from them is where the first sits against the
// third, and whether the second sits above it.
//
// What this deliberately is not: a comparison of today's price with an
// earlier date. That was built first (2026-11-12) and dropped the same day.
// Two runs twenty minutes apart disagreed on 6 of 20 products, none of them
// a real price change: one run found Best Buy's $88 listing of the Sony
// WH-CH720N and the next found only Target's at $183.34, which a dated
// comparison reported as "108% higher". Each number Pick shows is a real
// offer; which offers a given search surfaces is not stable enough to call
// the difference between two days a price move.
//
// Pure; the page does the paid work.

import type { Comparison, ComparisonRow } from './comparisonPage';
import { COMPARISONS, type ComparisonCategory, type ComparisonEntry } from './comparisons';

export interface PriceCheckEvent {
  slug: string;
  /** "Holiday Deals": the short name, for headings and labels. */
  name: string;
  /** "Holiday Deals with Pick Marketplace": the page's banner line. */
  title: string;
  /** The last day the event runs, ISO date (lib/season.ts holds the same date). */
  endsOn: string;
}

// History: built for Black Friday 2026 at /price-check/black-friday, renamed
// for Cyber Monday on 2026-11-29. On 2026-12-02 (owner: "keep the page and
// make it holiday deals with Pick Marketplace") it became Holiday Deals,
// running through the holidays. The old addresses redirect here
// (next.config.ts).
export const PRICE_CHECK_EVENTS: PriceCheckEvent[] = [
  { slug: 'holiday-deals', name: 'Holiday Deals', title: 'Holiday Deals with Pick Marketplace', endsOn: '2027-01-04' },
];

export function getPriceCheckEvent(slug: string): PriceCheckEvent | undefined {
  return PRICE_CHECK_EVENTS.find((e) => e.slug === slug);
}

/**
 * The categories a price check covers, in page order. Every product in them
 * has an exact-item rule and is priced from Google's offer lists the same
 * way (lib/exactOffers.ts).
 *
 * Clothing joined on 2026-11-30 (owner: "we can't keep it tech only"). Its
 * comparison pages are still on the general grouping (EXACT_ITEM_CATEGORIES
 * says why): a jeans or sneaker price belongs to one colour and size, so the
 * lowest confirmed price is often one colourway's. The page says so beside
 * the clothing rows (CATEGORY_NOTES).
 */
export const PRICE_CHECK_CATEGORIES: ReadonlyArray<ComparisonCategory> = ['clothing', 'headphones', 'earbuds', 'dorm appliances'];

/** What a shopper has to know to read a category's prices; shown under its heading. */
export const CATEGORY_NOTES: Partial<Record<ComparisonCategory, string>> = {
  clothing: 'Each price is for one colour and size. Other colours and sizes of the same item can cost more.',
};

export function priceCheckProducts(): ComparisonEntry[] {
  return PRICE_CHECK_CATEGORIES.flatMap((category) => COMPARISONS.filter((c) => c.category === category));
}

/** Where a price sits against Google's typical range for the product. */
export type TypicalPosition = 'below' | 'within' | 'above';

/**
 * A price within this share of an end of the range is at that end, not
 * past it: $89.99 against "$90 to $130" is the bottom of the range, and
 * calling it "below" would be a verdict made of one cent.
 */
export const RANGE_TOLERANCE = 0.01;

export function typicalPosition(price: number, range: [number, number] | null): TypicalPosition | null {
  if (!range) return null;
  if (price < range[0] * (1 - RANGE_TOLERANCE)) return 'below';
  return price > range[1] * (1 + RANGE_TOLERANCE) ? 'above' : 'within';
}

/** One product's line on the page. */
export interface PriceCheckRow {
  entry: ComparisonEntry;
  /** Today's lowest confirmed price: a verified store's new unit of exactly the product. */
  today: ComparisonRow | null;
  /**
   * A photo of the product: Google's own from the exact-item lookup (the
   * large one), or failing that the confirmed listing's thumbnail, or any
   * listing's from the same search. Null when the search gave none.
   */
  image: string | null;
  /** The store's own crossed-out price, when it shows one above today's. */
  crossedOut: number | null;
  /** Google's typical price range for the product, when it gives one. */
  googleTypicalRange: [number, number] | null;
  /** Where today's price sits against that range; null without both. */
  position: TypicalPosition | null;
  /**
   * The crossed-out price is above the top of Google's typical range: the
   * discount is measured from a price the product does not usually sell at.
   */
  crossedOutAboveTypical: boolean;
}

/**
 * A row from the product's comparison (null when its search failed). A top
 * listing that is not a verified store's new unit is not a confirmed price.
 */
export function priceCheckRow(entry: ComparisonEntry, comparison: Comparison | null): PriceCheckRow {
  const today = comparison && comparison.item.topIsVerifiedNew ? comparison.item.top : null;
  const googleTypicalRange = comparison?.item.googleTypicalRange ?? null;
  const crossedOut = today && today.originalPrice !== null && today.originalPrice > today.price ? today.originalPrice : null;
  const photo = comparison?.item.googlePhoto || today?.image || comparison?.item.rows?.find((r) => r.image)?.image || '';
  return {
    entry,
    today,
    image: /^https:\/\//.test(photo) ? photo : null,
    crossedOut,
    googleTypicalRange,
    position: today ? typicalPosition(today.price, googleTypicalRange) : null,
    crossedOutAboveTypical: crossedOut !== null && typicalPosition(crossedOut, googleTypicalRange) === 'above',
  };
}

export interface PriceCheckSummary {
  /** Products with a confirmed price today. */
  confirmed: number;
  /** Of those, the ones Google gives a typical range for. */
  ranged: number;
  below: number;
  within: number;
  above: number;
  /** Products whose store's crossed-out price is above Google's typical range. */
  inflatedCrossedOut: number;
}

export function summarize(rows: PriceCheckRow[]): PriceCheckSummary {
  const count = (position: TypicalPosition) => rows.filter((r) => r.position === position).length;
  const below = count('below');
  const within = count('within');
  const above = count('above');
  return {
    confirmed: rows.filter((r) => r.today).length,
    ranged: below + within + above,
    below,
    within,
    above,
    inflatedCrossedOut: rows.filter((r) => r.crossedOutAboveTypical).length,
  };
}

/**
 * The real deals among the rows: a confirmed price below Google's typical
 * range. Deepest first, measured as the share below the bottom of the range.
 */
export function realDeals(rows: PriceCheckRow[]): PriceCheckRow[] {
  const depth = (r: PriceCheckRow) => (r.googleTypicalRange![0] - r.today!.price) / r.googleTypicalRange![0];
  return rows
    .filter((r) => r.position === 'below' && r.today && r.googleTypicalRange)
    .sort((a, b) => depth(b) - depth(a));
}
