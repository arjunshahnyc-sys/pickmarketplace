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
// A verified store's listing can still be a refurbished unit under a title
// that does not say so: on 2026-12-02 Google listed Target's "Certified
// Refurbished" Sony WH-1000XM5 ($189.99) as "Sony WH-1000XM5 Wireless Noise
// Cancelling Headphones", and the popup announced "$210.00 less at Target"
// while Target sold the new pair from $199.99 to $399.99. The feed has no
// condition field, so the price is the evidence: a would-be best price is
// held back (holdsBack) when no other verified store is near it and it
// sits at or under the cheapest refurbished or used unit of the same item,
// or far under every other verified store. A price two verified stores
// agree on is the going price and is never held (the WH-1000XM6 at $348
// at Best Buy, Adorama and Macy's the same day). A held listing stays in
// the list, labeled, and is never the saving.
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
/** A best price under this share of the next verified store's is held back... */
export const UNUSUALLY_LOW_SHARE = 0.75;
/** ...when at least this many other verified stores list the item new. */
export const UNUSUALLY_LOW_MIN_STORES = 2;
/** Another verified store within this share above a price confirms it. */
export const CONFIRMING_PRICE_SHARE = 1.1;
/** What a held listing is labeled with, in place of a condition. */
export const UNUSUALLY_LOW_LABEL = 'Unusually low price. Check it is new';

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
const storeKey = (j: Judged) => j.offer.store.toLowerCase().trim();

/** Conditions a seller states in the title for a unit that has been owned or opened. */
const SECONDHAND = new Set<string | null>([CONDITION_LABELS.refurbished, CONDITION_LABELS.used, CONDITION_LABELS['open-box']]);

/**
 * Whether the cheapest credible listing is priced like a unit that is not
 * new. `credible` is the verified stores' new listings, cheapest first;
 * `sameItem` is every listing of the searched item.
 */
function holdsBack(candidate: Judged, credible: Judged[], sameItem: Judged[]): boolean {
  const price = candidate.offer.price;
  const others = onePerStore(credible.filter((j) => storeKey(j) !== storeKey(candidate)));
  // Another verified store sells it new for about the same: the going price.
  if (others.length > 0 && others[0].offer.price <= price * CONFIRMING_PRICE_SHARE) return false;
  // At or under the cheapest refurbished, used or open-box unit of the same item.
  const secondhand = sameItem.filter((j) => SECONDHAND.has(j.offer.condition)).map((j) => j.offer.price);
  if (secondhand.length > 0 && price <= Math.min(...secondhand)) return true;
  // Far under every other verified store.
  return others.length >= UNUSUALLY_LOW_MIN_STORES && price < others[0].offer.price * UNUSUALLY_LOW_SHARE;
}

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
    // Listings priced like a unit that is not new are held back, cheapest
    // first, until one is not; the held ones keep their place in the list
    // under a label the popup never treats as a saving.
    while (credible.length > 0 && holdsBack(credible[0], credible, sameItem)) {
      const held = credible.shift()!;
      held.offer = { ...held.offer, condition: UNUSUALLY_LOW_LABEL };
    }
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
