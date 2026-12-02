// What the browser extension's popup shows for one product: the answer to
// "is this page's price a good one?", built from the same search and the
// same rules as the site's results page.
//
// The earlier extension (removed 2026-07-31) fetched the raw search and
// ranked it by price in the browser, so a marketplace bait listing or a
// refurbished unit could be announced as the saving. This module does the
// choosing on the server instead, with the site's own grouping
// (productGrouping.ts), seller trust (retailerTrust.ts) and condition
// (condition.ts) rules, and hands the popup a short list it only has to
// draw:
//
//   best    the cheapest new listing of the searched item at a verified
//           store. The only listing the popup may call a saving.
//   offers  other listings of the searched item, cheapest first, each
//           labeled with its seller's trust and its condition. Never a
//           Possible scam seller, and never a listing Pick flagged as
//           priced far below what verified stores charge.
//   twins   cheaper lookalikes (the site's "similar picks").
//
// When Pick cannot tell which listings are the searched item (no cluster
// passes pickAnchor's bar), `match` is 'closest': the popup shows verified
// stores' listings as closest matches and claims no saving.
//
// Prices are item prices in US dollars, before shipping and tax; the popup
// says so. Pure: the route does the paid search.

import { CONDITION_LABELS, isNotNew, listingCondition } from './condition';
import { enhanceProductsWithGroupInfo, type EnhancedProduct } from './productGrouping';
import { getRetailerTrust, type TrustLevel } from './retailerTrust';
import type { Product } from './types';

export const MAX_EXTENSION_OFFERS = 5;
export const MAX_EXTENSION_TWINS = 3;

export interface ExtensionOffer {
  store: string;
  title: string;
  /** Item price in US dollars. */
  price: number;
  /** https image, or '' when the listing has none. */
  image: string;
  /** Absolute link: Pick's page for the listing when it has one, else the store. */
  link: string;
  trust: TrustLevel;
  trustLabel: string;
  /** "Refurbished", "Used", "Condition not stated"...; null for a new unit. */
  condition: string | null;
}

export interface ExtensionTwin extends ExtensionOffer {
  /** How much cheaper than the searched item's typical price, in percent. */
  savingsPercent: number;
  /** What it shares with the searched item, as short chip text. */
  shared: string[];
}

export interface ExtensionCompare {
  query: string;
  match: 'same-item' | 'closest' | 'none';
  best: ExtensionOffer | null;
  offers: ExtensionOffer[];
  twins: ExtensionTwin[];
  /** The full results on Pick. */
  searchUrl: string;
  checkedAt: string;
}

/** Pick's results for a query, as an absolute link (search lives on the homepage as /?q=). */
export function searchPageUrl(origin: string, query: string): string {
  return `${origin}/?q=${encodeURIComponent(query.trim())}`;
}

function absoluteLink(origin: string, product: Product): string | null {
  // Pick's own page for the listing, then the click redirect, then the
  // store link. The first two are site-relative and signed by Pick.
  for (const relative of [product.itemUrl, product.clickUrl]) {
    if (relative && relative.startsWith('/') && !relative.startsWith('//')) return `${origin}${relative}`;
  }
  try {
    const parsed = new URL(product.url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

interface Judged {
  product: EnhancedProduct;
  offer: ExtensionOffer;
  notNew: boolean;
}

function judge(origin: string, product: EnhancedProduct): Judged | null {
  if (product.isFallback) return null;
  if ((product.currency ?? 'USD') !== 'USD') return null;
  if (!Number.isFinite(product.price) || product.price <= 0) return null;
  const link = absoluteLink(origin, product);
  if (!link) return null;
  const trust = getRetailerTrust(product.retailer, { market: product.sourceMarket, url: product.url });
  if (trust.level === 'flagged' || product.priceFlag) return null;
  const condition = listingCondition(product, trust.level);
  return {
    product,
    notNew: isNotNew(condition),
    offer: {
      store: product.retailer,
      title: product.name,
      price: product.price,
      image: /^https:\/\//i.test(product.image ?? '') ? product.image : '',
      link,
      trust: trust.level,
      trustLabel: trust.label,
      condition: CONDITION_LABELS[condition],
    },
  };
}

const byPrice = (a: Judged, b: Judged) => a.offer.price - b.offer.price;

/** One store appears once: its cheapest listing in the given order. */
function onePerStore(list: Judged[]): Judged[] {
  const seen = new Set<string>();
  return list.filter((j) => {
    const key = j.offer.store.toLowerCase().trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildExtensionCompare(
  query: string,
  results: Product[],
  origin: string,
  checkedAt: string
): ExtensionCompare {
  const base = { query, searchUrl: searchPageUrl(origin, query), checkedAt };
  const enhanced = enhanceProductsWithGroupInfo(results, results, { query });
  const judged = enhanced.map((p) => judge(origin, p)).filter((j): j is Judged => j !== null);

  const twins: ExtensionTwin[] = onePerStore(
    judged
      .filter((j) => j.product.matchType === 'similar' && j.product.similarTo && !j.notNew && j.offer.trust === 'verified')
      .sort((a, b) => (b.product.similarTo?.savingsPercent ?? 0) - (a.product.similarTo?.savingsPercent ?? 0))
  )
    .slice(0, MAX_EXTENSION_TWINS)
    .map((j) => ({
      ...j.offer,
      savingsPercent: j.product.similarTo?.savingsPercent ?? 0,
      shared: (j.product.similarTo?.sharedSpecs ?? []).slice(0, 3),
    }));

  const sameItem = judged.filter((j) => j.product.inSearchedItem && j.product.matchType !== 'similar');
  if (sameItem.length > 0) {
    const credible = sameItem.filter((j) => j.offer.trust === 'verified' && !j.notNew).sort(byPrice);
    const best = credible[0] ?? null;
    // New (or unstated) units cheapest first, then units known not to be
    // new: the same order rule the results page applies inside one item.
    const rest = onePerStore(
      [...sameItem.filter((j) => !j.notNew).sort(byPrice), ...sameItem.filter((j) => j.notNew).sort(byPrice)].filter(
        (j) => j !== best && j.offer.store.toLowerCase().trim() !== best?.offer.store.toLowerCase().trim()
      )
    ).slice(0, MAX_EXTENSION_OFFERS);
    return { ...base, match: 'same-item', best: best?.offer ?? null, offers: rest.map((j) => j.offer), twins };
  }

  // Pick could not single out the searched item: verified stores' new
  // listings, in the search's own relevance order, as closest matches.
  const closest = onePerStore(judged.filter((j) => j.offer.trust === 'verified' && !j.notNew && j.product.matchType !== 'similar')).slice(
    0,
    MAX_EXTENSION_OFFERS
  );
  return {
    ...base,
    match: closest.length > 0 ? 'closest' : 'none',
    best: null,
    offers: closest.map((j) => j.offer),
    twins,
  };
}
