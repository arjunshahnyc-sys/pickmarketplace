// Ordering rules that keep a real price at the top of the results (plan
// item 2 in eval/PLAN.md, approved 2026-10-03). A 2026-09-22 capture of 50
// queries put eBay listings at $80.60 and $15.59 on top for AirPods while
// Best Buy sold them at $199.99 and $129.99, and put refurbished and resale
// units above new ones.
//
// Applied to the list the shopper sees, after the chosen sort and the
// grouping pass (productGrouping.ts), so every flag below is already set:
//   1. Possible scam listings go last in every sort.
//   2. A listing Pick flagged as priced far below what verified stores
//      charge for the same item (priceFlag) goes after every unflagged
//      listing in every sort; its card says why.
//   3. In the default and relevance orders, within one same-item group, a
//      unit that is not new (condition.ts) never ranks above a new one: the
//      group keeps its positions, refilled new units first. Item-price and
//      sale sorts keep strict price order; the card labels the condition.
//   4. In the default "Total cost" order, when the listing on top is not a
//      verified store's new unit, the first verified store's new listing of
//      the searched item takes the top slot, if it is in the same cost
//      bucket (a complete total never yields the top slot to a partial one).
// Order within each rule's groups is otherwise untouched.
//
// GROUPS WITH HEADINGS (2026-12-30). A shopper who picked "Total cost: Low
// to High" saw $397.87, $296.79, $402.79, $400.68 and read it as a broken
// sort: rule 4 had lifted a verified store to the top, rule 3 had swapped
// new units ahead of refurbished ones, and sellers with no total sat in
// feed order. Every one of those moves is deliberate, but none was
// labelled. sectionsForTrust returns the same list as named groups, so the
// page can put a heading on each, and in the default order the totals
// inside each group now run strictly low to high:
//   - the verified store lifted by rule 4 is a one-card group of its own;
//   - units that are not new form their own group after the new ones of
//     the same cost bucket (rule 3's purpose, without the swapping);
//   - sellers Pick cannot total are listed by item price, and say so.
// orderForTrust is the groups laid end to end.

import { isNotNew, listingCondition } from './condition';
import { totalResolution } from './landedCost/rank';
import type { EnhancedProduct } from './productGrouping';
import { classifySeller } from './retailerTrust';

/** Sorts that order by how good the deal is, where rules 3 and 4 apply. */
const DEAL_ORDERS = new Set(['total-cost', 'relevance']);

interface Facts {
  verified: boolean;
  notNew: boolean;
  bucket: string;
}

function factsOf(product: EnhancedProduct): Facts & { scam: boolean } {
  const level = classifySeller(product.retailer, { market: product.sourceMarket, url: product.url }).level;
  return {
    verified: level === 'verified',
    scam: level === 'flagged',
    notNew: isNotNew(listingCondition(product, level)),
    bucket: product.landedCost ? totalResolution(product.landedCost) : 'none',
  };
}

/**
 * Rule 3: inside each same-item group, new units take the group's first
 * positions. Only listings in the same cost bucket trade places, so a
 * listing Pick cannot total never jumps above a complete total.
 */
function newUnitsFirst<T extends EnhancedProduct>(list: T[], facts: Map<T, Facts>): T[] {
  const positions = new Map<string, number[]>();
  list.forEach((product, i) => {
    if (!product.groupId) return;
    const key = `${product.groupId}|${facts.get(product)?.bucket}`;
    positions.set(key, [...(positions.get(key) ?? []), i]);
  });
  const out = [...list];
  for (const indexes of positions.values()) {
    const members = indexes.map((i) => list[i]);
    const refill = [
      ...members.filter((p) => !facts.get(p)?.notNew),
      ...members.filter((p) => facts.get(p)?.notNew),
    ];
    indexes.forEach((position, k) => {
      out[position] = refill[k];
    });
  }
  return out;
}

/** Rule 4: a verified store's new listing of the searched item on top. */
function verifiedOnTop<T extends EnhancedProduct>(list: T[], facts: Map<T, Facts>): T[] {
  const top = list[0];
  if (!top) return list;
  const topFacts = facts.get(top) as Facts;
  const credible = (p: T) => {
    const f = facts.get(p) as Facts;
    return f.verified && !f.notNew;
  };
  if (credible(top)) return list;
  const j = list.findIndex(
    (p, i) => i > 0 && p.inSearchedItem && credible(p) && (facts.get(p) as Facts).bucket === topFacts.bucket
  );
  if (j < 0) return list;
  return [list[j], ...list.slice(0, j), ...list.slice(j + 1)];
}

export type ResultSectionKey =
  | 'all'
  | 'verified-top'
  | 'total'
  | 'total-not-new'
  | 'partial'
  | 'partial-not-new'
  | 'no-total'
  | 'no-total-not-new'
  | 'far-below'
  | 'possible-scam';

export interface ResultSection<T> {
  key: ResultSectionKey;
  /** The line above the group; null for the one group that needs none. */
  heading: string | null;
  /** A second, smaller line: why these are apart, or how they are ordered. */
  note?: string;
  products: T[];
}

const NOT_NEW = 'Refurbished, used or open box';

const SECTION_TEXT: Record<Exclude<ResultSectionKey, 'all'>, { heading: string; note?: string }> = {
  'verified-top': {
    heading: 'Lowest total from a verified store',
    note: 'A new one of what you searched for, from a store Pick has verified.',
  },
  total: { heading: 'Estimated total, low to high' },
  'total-not-new': { heading: `${NOT_NEW}, by estimated total` },
  partial: {
    heading: 'Part of the total is unknown',
    note: 'Ordered by the part Pick could work out. Each card names what is missing.',
  },
  'partial-not-new': { heading: `${NOT_NEW}, part of the total unknown` },
  'no-total': {
    heading: 'No total estimate',
    note: 'Pick could not work out shipping, tax or import charges for these sellers. Ordered by item price.',
  },
  'no-total-not-new': { heading: `${NOT_NEW}, no total estimate`, note: 'Ordered by item price.' },
  'far-below': {
    heading: 'Priced far below verified stores',
    note: 'Kept apart from the list above whatever the price. Read the warning on each card before you buy.',
  },
  'possible-scam': {
    heading: 'Possible scam',
    note: 'Kept last whatever the price.',
  },
};

/** Item price low to high, when the prices are in one currency; otherwise as given. */
function byItemPrice<T extends EnhancedProduct>(list: T[]): T[] {
  const currencies = new Set(list.map((p) => p.currency ?? 'USD'));
  if (currencies.size > 1) return list;
  return list
    .map((product, i) => ({ product, i }))
    .sort((a, b) => a.product.price - b.product.price || a.i - b.i)
    .map((x) => x.product);
}

/**
 * The results as named groups, in display order; empty groups are left
 * out. `products` must already be in the chosen sort's order (the page
 * sorts, then groups).
 */
export function sectionsForTrust<T extends EnhancedProduct>(products: T[], sort: string): ResultSection<T>[] {
  const facts = new Map<T, Facts & { scam: boolean }>(products.map((p) => [p, factsOf(p)]));
  const scam = products.filter((p) => facts.get(p)?.scam);
  const bait = products.filter((p) => !facts.get(p)?.scam && p.priceFlag);
  let regular = products.filter((p) => !facts.get(p)?.scam && !p.priceFlag);

  const sections: ResultSection<T>[] = [];
  const add = (key: Exclude<ResultSectionKey, 'all'>, list: T[]) => {
    if (list.length > 0) sections.push({ key, ...SECTION_TEXT[key], products: list });
  };

  if (sort === 'total-cost') {
    const of = (list: T[], bucket: string[], notNew: boolean) =>
      list.filter((p) => bucket.includes(facts.get(p)?.bucket ?? 'none') && Boolean(facts.get(p)?.notNew) === notNew);
    const BUCKETS = [['resolved'], ['partial'], ['unavailable', 'none']];
    // Rule 4 looks at the list as the groups below lay it out: when the
    // listing that would lead is not a verified store's new unit, the
    // first verified new listing of the searched item is lifted out.
    const laidOut = BUCKETS.flatMap((b) => [...of(regular, b, false), ...of(regular, b, true)]);
    const lifted = verifiedOnTop(laidOut, facts)[0];
    const top = lifted !== laidOut[0] ? lifted : undefined;
    const rest = top ? regular.filter((p) => p !== top) : regular;
    const pick = (bucket: string[], notNew: boolean) => of(rest, bucket, notNew);
    if (top) add('verified-top', [top]);
    add('total', pick(['resolved'], false));
    add('total-not-new', pick(['resolved'], true));
    add('partial', pick(['partial'], false));
    add('partial-not-new', pick(['partial'], true));
    add('no-total', byItemPrice(pick(['unavailable', 'none'], false)));
    add('no-total-not-new', byItemPrice(pick(['unavailable', 'none'], true)));
  } else {
    if (DEAL_ORDERS.has(sort)) regular = newUnitsFirst(regular, facts);
    if (regular.length > 0) sections.push({ key: 'all', heading: null, products: regular });
  }
  add('far-below', bait);
  add('possible-scam', scam);
  return sections;
}

/**
 * Whether a group's heading is worth showing: always, except on a lone
 * group that is the plain list ("Estimated total, low to high" over the
 * only group says nothing the sort menu does not).
 */
export function showSectionHeading<T>(section: ResultSection<T>, all: ResultSection<T>[]): boolean {
  if (!section.heading) return false;
  return all.length > 1 || section.key !== 'total';
}

export function orderForTrust<T extends EnhancedProduct>(products: T[], sort: string): T[] {
  return sectionsForTrust(products, sort).flatMap((section) => section.products);
}
