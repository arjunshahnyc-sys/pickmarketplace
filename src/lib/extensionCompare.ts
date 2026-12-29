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
// Two more checks stand between a search row and the word "best". Both
// come from 2026-12-03, when six of the best prices this module announced
// were checked on the stores' own pages and were wrong:
//
//   1. The title has to be the item alone (notTheItemAlone). "Sony WH
//      1000XM5 ... 2 Year Repair and Replace Protection Plan" and "Sony
//      WF-1000XM5 ... Earbuds Bundle" were announced as the headphones'
//      price, and a Keurig K-Mini Mate as the K-Mini's.
//   2. The best price comes from Google's own list of stores for the
//      product, not from the search row (buildConfirmedExtensionCompare).
//      A search row's price is not reliable on its own: "Target $97.99"
//      for the Sony WF-1000XM5 was Target's refurbished listing, "Walmart
//      $76" for the JBL Flip 6 was another seller's colour option while
//      Walmart sold it for $89.95, and Best Buy's rows for the AirPods
//      Max, the Galaxy Buds3 Pro and the WH-1000XM5 were in none of the
//      lists. A list names each store's own page and price and says when
//      a unit is refurbished, so the best price is the cheapest verified
//      store in the lists, linked to that page. A search row from a store
//      no list names stays in the answer, labeled, and is never best; when
//      such a row is cheaper than every listed price, nothing is called
//      best, because Pick does not know which is true. On the twelve
//      products checked that day this named a best price for six (all six
//      what the store charged) and none for the other six.
//
// Prices are item prices in US dollars, before shipping and tax; the popup
// says so. Pure apart from the lookup the caller passes in: the route does
// the paid search and supplies the paid lookup.

import { multipackPhrase, promotionalPhrase } from '../../eval/lib/rules';
import { CONDITION_LABELS, isNotNew, listingCondition } from './condition';
import { extraItemPhrase, notNewOffers, parseOfferList, type OfferList } from './exactItem';
import { confirmsListing } from './holidayDeal';
import { stripTrackingParams } from './outbound';
import { enhanceProductsWithGroupInfo, type EnhancedProduct } from './productGrouping';
import { collapse, getRetailerTrust, VERIFIED_RETAILERS, type TrustLevel } from './retailerTrust';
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
/** What a row is labeled with when Google's list of stores does not show that store at that price. */
export const UNCONFIRMED_LABEL = 'Price not confirmed. Check the store';
/** Paid lookups (2 credits each) one answer may spend confirming its best price. */
export const MAX_EXTENSION_LOOKUPS = 2;
/** An unchecked search row this far under the cheapest listed price leaves the best price unknown. */
const UNCHECKED_TOLERANCE = 0.01;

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
  /** True on a verified store's new unit whose price Google's lists did not back (its condition is UNCONFIRMED_LABEL). */
  unconfirmed?: boolean;
}

export interface ExtensionTwin extends ExtensionOffer {
  /** How much cheaper than the searched item's typical price, in percent. */
  savingsPercent: number;
  /** What it shares with the searched item, as short chip text. */
  shared: string[];
}

/** A registered store's own page for the product, found by a web search: a place to check, with no price. */
export interface ExtensionStorePage {
  store: string;
  title: string;
  link: string;
}

export interface ExtensionCompare {
  query: string;
  match: 'same-item' | 'closest' | 'none';
  best: ExtensionOffer | null;
  offers: ExtensionOffer[];
  twins: ExtensionTwin[];
  /**
   * Trusted stores that sell the product but whose price Pick does not
   * have (lib/storePages.ts). Filled only when the answer names fewer than
   * STORES_ENOUGH trusted stores at a confirmed price. Popups before 2.0.3
   * do not read it.
   */
  alsoAt: ExtensionStorePage[];
  /** The full results on Pick. */
  searchUrl: string;
  checkedAt: string;
}

/** With this many trusted stores at a confirmed price, the answer needs no "also sold at" list. */
export const STORES_ENOUGH = 2;

/** The trusted stores an answer names at a price the popup may compare with: verified, new, confirmed. */
export function comparableStores(compare: Pick<ExtensionCompare, 'match' | 'best' | 'offers'>): string[] {
  if (compare.match !== 'same-item') return [];
  const stores = [compare.best, ...compare.offers]
    .filter((o): o is ExtensionOffer => o !== null && o.trust === 'verified' && !o.condition)
    .map((o) => o.store);
  return [...new Set(stores)];
}

/** Every store an answer shows with a price, whatever its label. */
export function pricedStores(compare: Pick<ExtensionCompare, 'best' | 'offers'>): string[] {
  return [compare.best, ...compare.offers].filter((o): o is ExtensionOffer => o !== null).map((o) => o.store);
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

// ─── Is the title the searched item, alone? ───────────────────────────────

// Words that make a model name a different model: the Keurig K-Mini Mate
// and K-Mini Go are not the K-Mini, the Galaxy Buds3 FE is not the Buds3
// Pro, the Ninja Air Fryer Pro XL is not the Air Fryer Pro.
const SIBLING_WORDS = new Set([
  'pro', 'plus', 'max', 'mini', 'ultra', 'lite', 'fe', 'se', 'xl', 'mate', 'go',
  'elite', 'slim', 'deluxe', 'signature', 'extra', 'absolute', 'premier',
]);
// A lone digit after the model name is a generation ("AirPods Max 2"),
// unless what follows makes it a measure ("2 Year", "5 Qt", "4 in 1").
const MEASURE_WORDS = new Set([
  'year', 'years', 'yr', 'month', 'months', 'pack', 'pk', 'count', 'ct', 'pc', 'pcs', 'piece', 'pieces',
  'qt', 'quart', 'oz', 'ounce', 'cup', 'cups', 'inch', 'in', 'ft', 'mm', 'cm', 'gb', 'tb', 'l', 'ml',
  'lb', 'lbs', 'w', 'watt', 'hour', 'hours', 'hr', 'speed', 'speeds', 'port', 'ports', 'x',
]);

const words = (text: string): string[] =>
  text
    .toLowerCase()
    // "Studio Buds+" is the Plus; a spaced " + " joins two things and is the bundle rule's.
    .replace(/([a-z0-9])\+(?=\s|$)/g, '$1 plus')
    // A "+" with nothing after it joins nothing: "beats studio buds +".
    .replace(/\s\+\s*$/, ' plus')
    .match(/[a-z0-9]+/g) ?? [];

/**
 * The words that make a title another model of the searched product, or
 * null. Two ways: the title adds a model word (or a generation digit)
 * right after a word of the query, or it lacks a model word the query has.
 */
export function siblingModelPhrase(query: string, title: string): string | null {
  const asked = words(query);
  const askedSet = new Set(asked);
  const named = words(title);
  const namedSet = new Set(named);
  for (const word of asked) {
    // "Buds3Pro" written as one word still names the Pro.
    if (SIBLING_WORDS.has(word) && !namedSet.has(word) && !named.some((t) => t.length > word.length && t.endsWith(word))) {
      return `no "${word}"`;
    }
  }
  for (let i = 0; i + 1 < named.length; i++) {
    if (!askedSet.has(named[i])) continue;
    const next = named[i + 1];
    if (askedSet.has(next)) continue;
    if (SIBLING_WORDS.has(next)) return `${named[i]} ${next}`;
    const generation = /^[2-9]$/.test(next) && /^[a-z]+$/.test(named[i]) && !askedSet.has(named[i] + next);
    if (generation && !MEASURE_WORDS.has(named[i + 2] ?? '')) return `${named[i]} ${next}`;
  }
  return null;
}

// Add-ons a title can join on that exactItem's list does not name, seen on
// 2026-12-03: "... Headphones with AirTag 2nd Gen", "Package - Apple -
// 11-inch iPad ... and Pencil".
const EXTRA_THING = /\bpackage\s+-\s|(?:\bwith\b|\+|&|\band\b)\s+(?:[\w.'-]+\s+){0,4}(?:air\s?tags?|trackers?|pencil|case kit|ear\s?pads|cleaning kit)\b/i;

/**
 * Why a title is not one unit of the searched item by itself, or null when
 * nothing says so: a pack or bundle, an add-on, a custom run, or another
 * model. A phrase the shopper's own search uses is theirs to ask for (a
 * search for a bundle may be answered with one).
 */
export function notTheItemAlone(query: string, title: string): string | null {
  const extra = (text: string) => extraItemPhrase(text) ?? EXTRA_THING.exec(text)?.[0] ?? null;
  for (const find of [multipackPhrase, extra, promotionalPhrase]) {
    const phrase = find(title);
    if (phrase && !find(query)) return phrase.trim();
  }
  return siblingModelPhrase(query, title);
}

// ─── Is the title the searched product at all? ────────────────────────────
//
// Added 2026-12-08, after a New Balance "Athletics Crafted Fleece Hoodie"
// page was told "$28.00 less at Zappos" for a "Sport Essentials Fleece
// Hoodie", and a men's shoe page was answered with women's listings. Names
// with a model number ("WH-1000XM5", "880v15") are held to that number by
// the rules above; clothing and most shoes have none, so their names are
// held to their words and to who they are made for.

const AUDIENCES: Array<[string, RegExp]> = [
  ['women', /\b(?:women'?s?|womens|wmns|ladies|ladies')\b/i],
  ['men', /\b(?:men'?s?|mens)\b/i],
  ['kids', /\b(?:kids'?|kid's|boys'?|boy's|girls'?|girl's|youth|toddlers?|infants?|juniors?|grade school|little kids?|big kids?)\b/i],
];
const UNISEX = /\bunisex\b/i;

/** Who a title says the product is for: any of 'women', 'men', 'kids'. Empty when it does not say, or says unisex. */
export function audiences(text: string): string[] {
  const plain = text.replace(/[’‘]/g, "'");
  if (UNISEX.test(plain)) return [];
  return AUDIENCES.filter(([, pattern]) => pattern.test(plain)).map(([name]) => name);
}

/**
 * Whether a title is for somebody else than the search asked for: the
 * search names men's, women's or kids', and the title names another of
 * them and not that one. A title that names nobody passes (most stores'
 * titles for unisex shoes do not). A search that names nobody takes men's
 * and women's titles alike, and no title that is for children only.
 */
export function otherAudience(query: string, title: string): boolean {
  const asked = audiences(query);
  const named = audiences(title);
  // A search that names nobody is for an adult's product: a title for
  // children alone is another product at another price. "New Balance 530"
  // was answered "$75.00 less at Zappos" with the toddler shoe (2026-12-08).
  if (asked.length === 0) return named.length === 1 && named[0] === 'kids';
  return named.length > 0 && !named.some((a) => asked.includes(a));
}

const FILLER_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'with', 'of', 'in', 'by', 'to', 's',
  'men', 'mens', 'women', 'womens', 'wmns', 'kids', 'unisex', 'new',
]);
const isModel = (w: string) => /\d/.test(w) && w.length >= 3;

/** The search's words without a leading brand a registered store is named after ("New Balance", "Sony"). */
function productWords(query: string): string[] {
  const all = words(query);
  let brand = 0;
  for (let n = Math.min(3, all.length - 1); n >= 1; n--) {
    if (VERIFIED_RETAILERS.has(collapse(all.slice(0, n).join(' ')))) {
      brand = n;
      break;
    }
  }
  return all.slice(brand).filter((w) => !FILLER_WORDS.has(w));
}

/**
 * Whether a title names the searched product. A search with a model number
 * is answered by a title carrying it. A search without one (clothing,
 * "Athletics Crafted Fleece Hoodie") is answered only by a title with
 * nearly all of its words: one may be missing from a name of four or five
 * words, and from a shorter one only its last word. The brand is left out of the count,
 * because small stores often leave it off ("Men's Fresh Foam X 880v15").
 * Either way the title must not be for another audience.
 */
export function namesTheSearch(query: string, title: string): boolean {
  if (otherAudience(query, title)) return false;
  const asked = productWords(query);
  if (asked.length === 0) return true;
  const named = words(title).join('');
  const models = asked.filter(isModel);
  if (models.length > 0) return models.some((w) => named.includes(w));
  const missing = asked.filter((w) => !named.includes(w));
  // In a short name every word but the last is the name itself ("Stanley
  // Quencher Tumbler" is not the "Stanley IceFlow Tumbler"); the last is
  // often the kind of thing, which stores leave off.
  if (asked.length <= 3) return missing.length === 0 || (asked.length === 3 && missing.length === 1 && missing[0] === asked[2]);
  return missing.length <= (asked.length <= 5 ? 1 : Math.floor(asked.length * 0.3));
}

/**
 * Whether a title is the searched product by its full name: a search with
 * no model number and at least three words of its own, every one of them
 * in the title. Used only when the grouping singled out nothing that names
 * the search: on "New Balance Men's Athletics Crafted Fleece Hoodie" it
 * filed the search under the Sport Essentials hoodies and left out the one
 * row with exactly that title.
 */
export function namesTheSearchInFull(query: string, title: string): boolean {
  const asked = productWords(query);
  if (asked.length < 3 || asked.some(isModel) || otherAudience(query, title)) return false;
  const named = words(title).join('');
  return asked.every((w) => named.includes(w));
}

/**
 * Whether a lookup's product is the searched one. A lookup answers with
 * another product about one time in three (holidayDeal.ts), and a title
 * with no model number ("JBL Flip 6") gives confirmsListing nothing to
 * catch that with. So most of the search's words have to be in Google's
 * title for the product, and it must not be a bundle or another model.
 */
function aboutTheSearch(query: string, listTitle: string): boolean {
  const asked = words(query);
  if (asked.length === 0) return false;
  const titleWords = words(listTitle);
  const named = titleWords.join('');
  // Model numbers on both sides have to agree: "WH-CH520" is not "WH-1000XM5".
  const model = (w: string) => /\d/.test(w) && w.length >= 3;
  const askedModels = asked.filter(model);
  if (askedModels.length > 0 && titleWords.some(model) && !askedModels.some((w) => named.includes(w))) return false;
  const found = asked.filter((w) => named.includes(w)).length;
  return found / asked.length >= 0.6 && siblingModelPhrase(query, listTitle) === null && namesTheSearch(query, listTitle);
}

/** The same search row across two passes over one result set. */
const rowKey = (p: Product) => `${p.retailer}|${p.name}|${p.price}`;

/**
 * Whether Google's list of stores for a row's product backs the row: the
 * row's own store is in the list, new, as the item alone, at the row's
 * price. Best Buy's marketplace sellers are already renamed by
 * parseOfferList, so they never count as Best Buy.
 */
export function listConfirms(query: string, row: Product, list: OfferList | null): boolean {
  if (!list || !aboutTheSearch(query, list.title)) return false;
  const store = row.retailer.trim().toLowerCase();
  const notNew = notNewOffers(list);
  return list.offers.some(
    (o) =>
      o.store.trim().toLowerCase() === store &&
      !notNew.some((n) => n.store === o.store && n.price === o.price) &&
      notTheItemAlone(query, o.title) === null &&
      !otherAudience(query, o.title) &&
      confirmsListing(row.price, row.name, o.price, list.title)
  );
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

/** The answer on search titles alone, with no paid confirmation. */
export function buildExtensionCompare(
  query: string,
  results: Product[],
  origin: string,
  checkedAt: string
): ExtensionCompare {
  return choose(query, results, origin, checkedAt, null).compare;
}

/** Fetches the raw offer list for a search row's product id; null when there is none or it could not be asked. */
export type ExtensionOfferListFetcher = (productId: string) => Promise<unknown | null>;

const OUT_OF_STOCK = /\bout of stock\b/i;

// A store as a list or a search row names it. "Walmart - OneCall" and "Best
// Buy - Marketplace seller" are sellers on the store's site and say nothing
// about the store's own price: Best Buy sold the Galaxy Buds3 Pro for
// $149.99 while the list showed only a marketplace seller's $132.95.
const platformKey = (store: string) => store.trim().toLowerCase();

/** What Google's lists of stores say about the searched item. */
export interface Listed {
  /** One row per store's own page for the product: in stock, new, the item alone. */
  rows: Product[];
  /** Every store site the lists name, whether or not its offer made a row. */
  stores: Set<string>;
}

/** Adds what one list says to `into`. A list about another product adds nothing. */
export function addListed(into: Listed, query: string, source: Product, list: OfferList | null): void {
  if (!list || !aboutTheSearch(query, list.title)) return;
  const notNew = notNewOffers(list);
  for (const o of list.offers) {
    into.stores.add(platformKey(o.store));
    if (o.details.some((d) => OUT_OF_STOCK.test(d))) continue;
    if (notNew.some((n) => n.store === o.store && n.price === o.price)) continue;
    if (notTheItemAlone(query, o.title) !== null) continue;
    if (otherAudience(query, o.title)) continue;
    const row: Product = {
      ...source,
      retailer: o.store,
      name: o.title,
      price: o.price,
      // The store's own page, not Pick's page for the search row.
      url: stripTrackingParams(o.link),
      itemUrl: undefined,
      clickUrl: undefined,
    };
    if (!into.rows.some((r) => rowKey(r) === rowKey(row))) into.rows.push(row);
  }
}

/** How many verified stores the lists name at a usable price (new, in stock, the item alone). */
function verifiedStoresListed(listed: Listed): number {
  const stores = new Set<string>();
  for (const row of listed.rows) {
    if (getRetailerTrust(row.retailer, { market: row.sourceMarket, url: row.url }).level === 'verified') stores.add(platformKey(row.retailer));
  }
  return stores.size;
}

/**
 * The answer the popup gets. A search row's price is not trusted to be the
 * best price: on 2026-12-03 the cheapest verified row was wrong for six of
 * twelve products (another color's price, a marketplace seller's, a
 * refurbished unit's, one no store charged). The best price comes from
 * Google's list of stores for the product, which names each store's own
 * page and price. The lists of the cheapest rows are asked for, at most
 * `maxLookups` paid lookups, stopping early when the cheapest row is backed.
 *
 * A list covers one color of the product and a handful of stores. So a
 * search row from a store no list names keeps its place under a label, and
 * when such a row is cheaper than every listed price nothing is called the
 * best price: Pick does not know which is true. A row from a store a list
 * does name is dropped for the list's price. With no usable list, nothing
 * is called best.
 */
export async function buildConfirmedExtensionCompare(
  query: string,
  results: Product[],
  origin: string,
  checkedAt: string,
  fetcher: ExtensionOfferListFetcher,
  maxLookups = MAX_EXTENSION_LOOKUPS
): Promise<ExtensionCompare> {
  const asked = new Set<string>();
  const listed: Listed = { rows: [], stores: new Set() };
  const first = choose(query, results, origin, checkedAt, null);
  let cheapestConfirmed = false;
  for (const row of first.candidates) {
    if (asked.size >= maxLookups) break;
    const id = row.googleProductId;
    if (!id || asked.has(id)) continue;
    // Once the cheapest row is what its store charges there is nothing
    // cheaper to look for. What is left to find is a second store: the
    // shopper may be standing on the first one's own site (a New Balance
    // page answered with New Balance alone read "No other trusted store
    // found" while REI and Zappos sold the shoe, 2026-12-08). So the next
    // lookup goes to a store no list has named yet.
    if (cheapestConfirmed && listed.stores.has(platformKey(row.retailer))) continue;
    asked.add(id);
    const list = parseOfferList(await fetcher(id));
    addListed(listed, query, row, list);
    if (row === first.candidates[0] && listConfirms(query, row, list)) cheapestConfirmed = true;
    if (cheapestConfirmed && verifiedStoresListed(listed) >= 2) break;
  }
  return choose(query, results, origin, checkedAt, listed).compare;
}

function choose(
  query: string,
  results: Product[],
  origin: string,
  checkedAt: string,
  /** What Google's lists of stores say; null to answer on search rows alone. */
  listed: Listed | null
): { compare: ExtensionCompare; candidates: Product[] } {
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

  const itemAlone = (j: Judged) => j.product.matchType !== 'similar' && notTheItemAlone(query, j.offer.title) === null;
  let fromSearch = judged.filter((j) => j.product.inSearchedItem && itemAlone(j) && namesTheSearch(query, j.offer.title));
  if (fromSearch.length === 0) fromSearch = judged.filter((j) => itemAlone(j) && namesTheSearchInFull(query, j.offer.title));
  const verifiedNew = (j: Judged) => j.offer.trust === 'verified' && !j.notNew;
  const candidates = fromSearch.filter(verifiedNew).sort(byPrice).map((j) => j.product);
  const fromLists = (listed?.rows ?? []).map((p) => judge(origin, p as EnhancedProduct)).filter((j): j is Judged => j !== null);
  // A store a list names is shown at the list's price, not the search row's.
  const unlisted = listed ? fromSearch.filter((j) => !listed.stores.has(platformKey(j.offer.store))) : fromSearch;
  const sameItem = [...fromLists, ...unlisted];
  if (sameItem.length > 0) {
    let credible: Judged[];
    if (listed) {
      // Google states the condition of a listed offer, so the priced-like-
      // a-used-unit rule below has nothing to guess at.
      credible = fromLists.filter(verifiedNew).sort(byPrice);
      const unchecked = unlisted.filter(verifiedNew);
      for (const j of unchecked) j.offer = { ...j.offer, condition: UNCONFIRMED_LABEL, unconfirmed: true };
      const floor = credible[0]?.offer.price ?? 0;
      if (unchecked.some((j) => j.offer.price < floor * (1 - UNCHECKED_TOLERANCE))) credible = [];
    } else {
      credible = sameItem.filter(verifiedNew).sort(byPrice);
      // Listings priced like a unit that is not new are held back, cheapest
      // first, until one is not; the held ones keep their place in the list
      // under a label the popup never treats as a saving.
      while (credible.length > 0 && holdsBack(credible[0], credible, sameItem)) {
        const held = credible.shift()!;
        held.offer = { ...held.offer, condition: UNUSUALLY_LOW_LABEL };
      }
    }
    const best = credible[0] ?? null;
    // New (or unstated) units cheapest first, then units known not to be
    // new: the same order rule the results page applies inside one item.
    const others = onePerStore(
      [...sameItem.filter((j) => !j.notNew).sort(byPrice), ...sameItem.filter((j) => j.notNew).sort(byPrice)].filter(
        (j) => j !== best && j.offer.store.toLowerCase().trim() !== best?.offer.store.toLowerCase().trim()
      )
    );
    // The list is short, and the popup can only name a verified store as
    // the alternative. So verified stores' new units take their places
    // first; five cheaper unverified sellers used to push REI off the end.
    const trustedFirst = others.filter((j) => verifiedNew(j));
    const rest = [...trustedFirst, ...others.filter((j) => !verifiedNew(j))].slice(0, MAX_EXTENSION_OFFERS);
    return {
      compare: { ...base, match: 'same-item', best: best?.offer ?? null, offers: rest.map((j) => j.offer), twins, alsoAt: [] },
      candidates,
    };
  }

  // Pick could not single out the searched item: verified stores' new
  // listings, in the search's own relevance order, as closest matches.
  const closest = onePerStore(
    judged.filter(
      (j) => j.offer.trust === 'verified' && !j.notNew && j.product.matchType !== 'similar' && !otherAudience(query, j.offer.title)
    )
  ).slice(
    0,
    MAX_EXTENSION_OFFERS
  );
  return {
    compare: {
      ...base,
      match: closest.length > 0 ? 'closest' : 'none',
      best: null,
      offers: closest.map((j) => j.offer),
      twins,
      alsoAt: [],
    },
    candidates: [],
  };
}
