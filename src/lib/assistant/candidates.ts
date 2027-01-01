// From real searches to the short list the model may choose from, and
// from its choice to the cards a shopper sees.
//
// The server decides everything that can be decided by rule:
//   - what a named product typically costs (the site's own anchor,
//     lib/productGrouping.ts pickAnchor: the price verified stores charge);
//   - which listings are even eligible: a verified store, a new unit, one
//     item (no bundle, multipack or custom-printed edition), and inside
//     the price window of the job at hand (schema.ts MODES):
//       cheaper  another maker's product, really cheaper, item plus known
//                shipping, than the named product's typical price;
//       similar  another maker's product in the named product's price
//                class, from well below it to a little above;
//       find     anything the search for the described product returned,
//                minus what is priced like an accessory;
//     and, in every job, within the shopper's own budget when they named
//     one.
// The model only picks among those (prompts.ts), and what it picks is
// looked up here by id. A card is built from the search row and nothing
// else: the name, the price, the store and the link are the search's.
//
// Every link is checked before it leaves (allowedLink): Pick's own signed
// click link, a page on the verified store's registered domain, or a
// Google Shopping page of the shape the search returns for a row.
//
// Pure apart from the signing secret in the environment.

import { multipackPhrase, promotionalPhrase } from '../../../eval/lib/rules';
import { isAffiliateUrl } from '../affiliate';
import { listingCondition } from '../condition';
import { notNewOffers, type OfferList } from '../exactItem';
import { addListed, namesTheSearch, notTheItemAlone as siteNotTheItemAlone, otherAudience, siblingModelPhrase as siteSiblingModelPhrase, type Listed } from '../extensionCompare';
import { withLandedCosts } from '../landedCost/enrich';
import { buildClickUrl, onMerchantDomain, verifyClickParams } from '../outbound';
import { enhanceProductsWithGroupInfo, pickAnchor } from '../productGrouping';
import { getRetailerTrust } from '../retailerTrust';
import { registrableDomain } from '../trust/identity';
import type { Product } from '../types';
import { CHEAPER_SHARE, MAX_CANDIDATES, SIMILAR_MAX_SHARE, SIMILAR_MIN_SHARE, TOO_CHEAP_SHARE } from './config';
import { addressesAssistant, carriesLinkOrMarkup, cleanText, looksLikeInstructions, namesGoodsNeverShown } from './input';
import type { CandidateForModel } from './prompts';
import { isGiftRequest, ownNameWords, type Mode, type Pick as ModelPick, type ReasonContext, type Understanding } from './schema';

/** 'Buds + True Wireless' reads as 'Buds+ True Wireless' when the shopper's phrase says 'buds+'. */
function plusJoined(product: string, title: string): string {
  let out = title;
  for (const [, word] of product.matchAll(/([a-z0-9]+)\+(?=\s|$)/gi)) out = out.replace(new RegExp(`\\b(${word})\\s+\\+(?=\\s|$)`, 'gi'), '$1+');
  return out;
}
const notTheItemAlone = (product: string, title: string) => siteNotTheItemAlone(product, plusJoined(product, title));
const siblingModelPhrase = (product: string, title: string) => siteSiblingModelPhrase(product, plusJoined(product, title));

const isUsd = (p: Product) => (p.currency ?? 'USD') === 'USD';
const validPrice = (p: Product) => Number.isFinite(p.price) && p.price > 0;

const isVerified = (p: Product) => getRetailerTrust(p.retailer, { market: p.sourceMarket, url: p.url }).level === 'verified';

function isVerifiedNew(p: Product): boolean {
  return isVerified(p) && listingCondition(p, 'verified') === 'new';
}

/**
 * A title is third-party text. One that carries a link, markup, the shape
 * of an order, or words addressed to an assistant is never shown, never
 * handed to the model and never taken as proof of anything.
 */
const cleanTitle = (raw: string) =>
  [raw, cleanText(raw)].every((title) => !carriesLinkOrMarkup(title) && !looksLikeInstructions(title) && !addressesAssistant(title));

/**
 * Whether a title is one unit of the product by itself: not a pack, a
 * bundle or a custom-printed run, unless the shopper's own product phrase
 * asks for one.
 */
const soldAlone = (product: string, title: string) =>
  [multipackPhrase, promotionalPhrase].every((find) => find(title) === null || find(product) !== null);

// A gift set is one gift, and so is a thing made for one person. The prompt
// itself gives "spa gift set" as a second gift search (prompts.ts), and
// every title that said Gift Set used to be dropped as a pack.
const ONE_GIFT = /^(?:(?:gift|starter|travel|trial)\s+(?:set|kit)|custom(?:ized|izable)?|personali[sz]ed|engraved|monogram(?:med)?)$/i;
const oneGift = (title: string) => [multipackPhrase, promotionalPhrase].every((find) => find(title) === null || ONE_GIFT.test(find(title) ?? ''));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// "pro 3": a word of the product's name, then the lone digit of a generation (lib/extensionCompare.ts).
const GENERATION = /^([a-z]+) ([2-9])$/;

/**
 * The generations of the named product that verified stores sell new,
 * newest first, each as the product's phrase with the generation added:
 * "apple airpods pro 3" for "apple airpods pro". Empty when the phrase
 * names its generation already, or no verified row adds one.
 *
 * A shopper who says "AirPods Pro" means the one in the shops today. On
 * 2026-12-31 every verified row for that search was the AirPods Pro 3 and
 * every row without the 3 was a resale listing: held to the phrase alone
 * there was no price, and held to nothing the price was whichever
 * generation Google put first. So the phrase is tried first, as typed,
 * and a generation only when that prices nothing, and the answer then
 * names the generation it priced.
 */
export function soldGenerations(product: string, results: Product[]): string[] {
  const found = new Map<string, number>();
  for (const p of results) {
    if (p.isFallback || !isUsd(p) || !validPrice(p) || !isVerifiedNew(p) || marketplaceSeller(p)) continue;
    const match = GENERATION.exec(siblingModelPhrase(product, p.name) ?? '');
    if (!match) continue;
    const [, word, digit] = match;
    // The phrase names a generation of its own there: the title is another one.
    if (new RegExp(`\\b${word}\\s+\\d`).test(product)) continue;
    // The digit stands alone in the title as written: 'Paperwhite 7" Waterproof' and "Core 3-in-1" name a size, not a generation.
    if (!new RegExp(`\\b${word}\\s+${digit}(?=$|[\\s,)])`, 'i').test(p.name)) continue;
    const named = product.replace(new RegExp(`\\b${word}\\b`), `${word} ${digit}`);
    // The words the phrase puts after the generation follow it in the title too: "Space 2 1 with ..." is not a "space 2 one".
    if (!titleWords(p.name).join(' ').includes(titleWords(named.slice(named.indexOf(`${word} ${digit}`))).join(' '))) continue;
    // With its generation named, the title has to be that product and no other model of it.
    if (named === product || siblingModelPhrase(named, p.name) !== null) continue;
    found.set(named, Number(digit));
  }
  return [...found.entries()].sort((a, b) => b[1] - a[1]).map(([named]) => named);
}

/**
 * What the named product typically costs at verified stores, in dollars,
 * or null when the search gives no price to stand on. Null means the
 * assistant says so; it never guesses a price to be "cheaper than".
 *
 * `ownName` is the product's own name (schema.ts ownNameWords). A row
 * prices the product only when its title carries those words: the site's
 * title rule forgives one missing word and leaves the maker out, so for
 * "ninja creami ice cream maker" any ice cream maker would do.
 */
export function typicalPrice(product: string, results: Product[], ownName: string[] = []): number | null {
  // Bundles and packs are left out before anything is priced. On
  // 2026-12-31 the only verified row for "sony wh-1000xm5" was Macy's
  // "... with Truly Wireless Earbuds Bundle" at $399.99, and that became
  // what the headphones "typically cost": every card's saving was
  // overstated by half. No price is better than a bundle's price.
  //
  // The same goes for the product with an add-on and for its sibling
  // models: "Bose QuietComfort Headphones" was priced at $368, the price
  // of the same headphones "With Power Bank" and of the QuietComfort
  // Ultra, while four verified stores sold the plain ones for $189 to
  // $210 (2026-12-31). Three of the "cheaper" alternatives then cost
  // more than the product itself.
  const rows = results.filter(
    (p) =>
      !p.isFallback && isUsd(p) && validPrice(p) && soldAlone(product, p.name) && notTheItemAlone(product, p.name) === null && !madeForTheProduct(product, p.name) && !(isVerified(p) && !isVerifiedNew(p))
  );
  const isTheProduct = (title: string) => {
    if (!namesTheSearch(product, title)) return false;
    const named = titleWords(title).join('');
    return ownName.every((w) => named.includes(w));
  };
  const anchor = pickAnchor(rows, { query: product });
  if (anchor && anchor.currency === 'USD' && anchor.priceBasis === 'verified' && anchor.price > 0 && isTheProduct(anchor.name)) {
    // The group's price is the price of one of its rows, and the site's
    // grouping is forgiving: that row can be another size or another model
    // ("Galanz 3.3 Cu ft" for the 3.1 cu ft retro fridge). It stands only
    // when a row at that price is the product itself, numbers and all;
    // otherwise the middle of the rows that are.
    const own = rows.filter((p) => isVerifiedNew(p) && !marketplaceSeller(p) && isTheProduct(p.name) && carriesTheNumbers(product, p.name));
    // Rows of the product that are more than double one another are not
    // one price: a phone's monthly payment beside its full price.
    const agree = own.length > 0 && Math.max(...own.map((p) => p.price)) <= Math.min(...own.map((p) => p.price)) * 2;
    if (agree && own.some((p) => Math.abs(p.price - anchor.price) < 0.005)) return anchor.price;
    if (agree) return Math.round(median(own.map((p) => p.price)) * 100) / 100;
  }
  // No verified cluster: the verified stores whose title names the product
  // outright, when at least two agree there is such a thing.
  const perStore = new Map<string, number>();
  for (const p of rows) {
    if (!isVerifiedNew(p) || !isTheProduct(p.name)) continue;
    const store = p.retailer.trim().toLowerCase();
    perStore.set(store, Math.min(perStore.get(store) ?? Infinity, p.price));
  }
  const prices = [...perStore.values()];
  if (prices.length < 2 || Math.max(...prices) > Math.min(...prices) * 2) return null;
  return Math.round(median(prices) * 100) / 100;
}

// ── The second chance at a price ──
//
// A search for a popular product is often mostly resale listings, with
// one verified store's row beside a bundle or two (2026-12-30: "apple
// airpods pro 3" had one plain verified row and two bundles), so
// typicalPrice above has nothing two stores agree on. Google keeps a list of the
// stores that sell each product, with every store's own page and price,
// and a search row carries the id of its list. Quick Pick already takes
// its best price from those lists (lib/extensionCompare.ts); this is the
// same reading of them.

// A seller on a store's marketplace ("Walmart - OneCall") is not the store.
const marketplaceSeller = (p: Product) => / - /.test(p.retailer);
// The product sold with something else that the bundle rule does not know:
// Apple's own "AirPods Pro 3 with Wrist Strap" costs $20 more than the
// earbuds (2026-12-30). Such a row is asked about last, not first.
const SOLD_WITH_EXTRA = /\b(?:with|w\/|plus|and|&|\+)\s+(?:[\w.'-]+\s+){0,3}(?:straps?|lanyards?|keychains?|chargers?|cables?|organizers?|stands?|sleeves?|covers?|skins?|engraving)\b/i;

/** The product phrase's own words: no sizes, numbers or two-letter units. */
const nameWords = (text: string) => titleWords(text).filter((w) => w.length >= 3 && !/\d/.test(w));

/** Whether a title carries most of the product's own words, without having to state its size or model. */
function sharesTheName(product: string, title: string): boolean {
  const asked = nameWords(product);
  if (asked.length === 0) return false;
  const named = titleWords(title).join('');
  return asked.filter((w) => named.includes(w)).length / asked.length >= 0.6;
}

/**
 * Whether a title carries every number in the product phrase: the "40" of
 * 40 oz, the "3" of a third generation. A list of stores for the 30 oz
 * tumbler says nothing about what the 40 oz one costs.
 */
export function carriesTheNumbers(product: string, title: string): boolean {
  const numbers = product.match(/\d+(?:\.\d+)?/g) ?? [];
  return numbers.every((n) => new RegExp(`(?<![\\d.])${n.replace('.', '\\.')}(?!\\d)`).test(title));
}

/**
 * The rows of the named product's own search whose list of stores is worth
 * asking for, best first; one row per list. Only a new unit at a verified
 * store, as the item alone. Resale listings are never asked about: Google
 * keeps no list of stores for a one-off listing (2026-12-30: every eBay,
 * Whatnot and Mercari row for "apple airpods pro 2" answered "no list"),
 * so a product sold only second-hand stays unpriced, which is the truth
 * about it.
 *
 * First the rows whose title names the product: the store's own plain
 * listing before a marketplace seller's or one sold with an extra. Then
 * the rows that carry the product's name but not its size or model, the
 * search's own anchor first. Stores often leave the size off ("Stanley
 * Flowstate Quencher Tumbler" for a search that says 40 oz), and Google's
 * title for the list states it; storeListPrice holds the list to it.
 *
 * Last, when verified stores list the product only with something added
 * (2026-12-31: every verified row for "sony wh-1000xm5" was a bundle or
 * carried a protection plan), those rows.
 *
 * Within each group the row with the most reviews goes first: reviews
 * belong to Google's entry for the product, so the entry everybody
 * reviews is the product itself, and its list names the most stores.
 */
export function priceLookupRows(product: string, results: Product[]): Product[] {
  const rows = results.filter((p) => !p.isFallback && isUsd(p) && validPrice(p));
  const anchorName = pickAnchor(rows, { query: product })?.name;
  const rank = (p: Product): number | null => {
    if (!p.googleProductId || !isVerifiedNew(p) || otherAudience(product, p.name)) return null;
    if (notTheItemAlone(product, p.name) !== null) {
      // Sold with something (a bundle, a protection plan), and the last
      // thing to ask about: Google files a store's "... with 2 Year
      // Protection Plan" row under the plain product more often than not,
      // and then its list names the stores that sell the product alone.
      // Never another model. storeListPrice holds the list to the item
      // alone, so a bundle's own list prices nothing.
      const named = namesTheSearch(product, p.name) || sharesTheName(product, p.name);
      return named && siblingModelPhrase(product, p.name) === null && !marketplaceSeller(p) ? 4 : null;
    }
    const plain = !marketplaceSeller(p) && !SOLD_WITH_EXTRA.test(p.name);
    if (namesTheSearch(product, p.name)) return plain ? 0 : 1;
    if (!plain || !sharesTheName(product, p.name)) return null;
    return p.name === anchorName ? 2 : 3;
  };
  const seen = new Set<string>();
  return rows
    .map((row, at) => ({ row, at, rank: rank(row), reviews: row.reviewCount ?? 0 }))
    .filter((r): r is typeof r & { rank: number } => r.rank !== null)
    .sort((a, b) => a.rank - b.rank || b.reviews - a.reviews || a.at - b.at)
    .map(({ row }) => row)
    .filter((row) => !seen.has(row.googleProductId!) && Boolean(seen.add(row.googleProductId!)));
}

const OUT_OF_STOCK = /\b(?:out of stock|sold out|unavailable|back[\s-]?ordered|pre[\s-]?order|contact for (?:online )?availability|in[\s-]store only)\b/i;
/** "Case for Apple AirPods Pro 2", "Filter for Dyson V8": the product's name comes after "for", so the listing is a thing for it. */
function madeForTheProduct(product: string, title: string): boolean {
  if (/\b(?:for|fits|compatible with)\b/i.test(product)) return false;
  const lower = title.toLowerCase();
  const starts = nameWords(product)
    .map((word) => lower.indexOf(word))
    .filter((at) => at >= 0);
  return starts.length > 0 && /\b(?:for|fits|compatible with)\b/.test(lower.slice(0, Math.min(...starts)));
}

const NOT_NEW_WORDING = /\b(?:re-?certified|certified|restored|grade [abc]\b|(?:excellent|good|fair|very good) condition|scratch (?:and|&) dent|display model|floor model)\b/i;

/** Whether a store's own page title is the named product: its name, its numbers, the item alone, no other model. */
function storeTitleIsTheProduct(product: string, title: string): boolean {
  return (
    carriesTheNumbers(product, title) &&
    (namesTheSearch(product, title) || sharesTheName(product, title)) &&
    notTheItemAlone(product, title) === null &&
    !otherAudience(product, title) &&
    siblingModelPhrase(product, title) === null &&
    !SOLD_WITH_EXTRA.test(title) &&
    !madeForTheProduct(product, title)
  );
}

/**
 * What the named product costs at verified stores according to Google's
 * lists of stores, in dollars: the middle of the verified stores' own
 * prices for a new unit, in stock, as the item alone, one price a store.
 * Null when no list is about the product, with its size and model, or none
 * names a verified store.
 * A marketplace seller's price is not the store's.
 */
export function storeListPrice(product: string, answers: Array<{ row: Product; list: OfferList | null }>): number | null {
  const listed: Listed = { rows: [], stores: new Set() };
  for (const { row, list: answer } of answers) {
    // A list Google titles as a bundle or a pack is a list of stores for
    // the bundle, whatever each store calls its own page.
    if (!answer || notTheItemAlone(product, answer.title) !== null || !soldAlone(product, answer.title) || madeForTheProduct(product, answer.title)) continue;
    // Offers a store words as not new, or as not for sale online, count nowhere below.
    const list = { ...answer, offers: answer.offers.filter((o) => !NOT_NEW_WORDING.test(o.title) && !o.details.some((d) => OUT_OF_STOCK.test(d) || NOT_NEW_WORDING.test(d))) };
    // Google's own title for the list names the product, size and all:
    // every store in it sells that product (Quick Pick's reading).
    if (carriesTheNumbers(product, list.title)) addListed(listed, product, row, list);
    // Or it leaves the size off ("Stanley Flowstate Quencher Tumbler" for
    // the 40 oz one, 2026-12-30). Then a store counts only when its own
    // page title names the product with its numbers.
    const notNew = notNewOffers(list);
    for (const o of list.offers) {
      if (notNew.some((n) => n.store === o.store && n.price === o.price)) continue;
      if (!storeTitleIsTheProduct(product, o.title)) continue;
      listed.rows.push({ ...row, retailer: o.store, name: o.title, price: o.price, url: o.link, itemUrl: undefined, clickUrl: undefined });
    }
  }
  const perStore = new Map<string, number>();
  for (const row of listed.rows) {
    if (!isUsd(row) || !validPrice(row) || !isVerifiedNew(row) || marketplaceSeller(row)) continue;
    const store = row.retailer.trim().toLowerCase();
    perStore.set(store, Math.min(perStore.get(store) ?? Infinity, row.price));
  }
  // To the cent: the middle of two stores is a half cent often enough ($31.115).
  return perStore.size > 0 ? Math.round(median([...perStore.values()]) * 100) / 100 : null;
}

/** A listing the model may choose, with the search row it stands for. */
export interface Candidate {
  id: string;
  row: Product;
  /** Item plus shipping when Pick knows the shipping, else the item price. Dollars. */
  comparePrice: number;
}

function shippingDollars(p: Product): number | null {
  const line = p.landedCost?.lines.find((l) => l.kind === 'shipping');
  return line?.amountMinor == null ? null : line.amountMinor / 100;
}

function titleWords(text: string): string[] {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean);
}

/**
 * The price window a listing must sit in, in dollars: `cap` is compared
 * with item plus known shipping, `floor` with the item price. The
 * shopper's budget lowers the cap in every job.
 */
function priceWindow(mode: Mode, typical: number | null, maxPrice: number | null, prices: number[], minPrice = 0): { floor: number; cap: number } {
  // The least the shopper said they want to pay holds in every job:
  // "earbuds over $50" used to show four cards under $50 (2026-12-31).
  const window = classWindow(mode, typical, maxPrice, prices);
  return { floor: Math.max(window.floor, minPrice), cap: window.cap };
}

function classWindow(mode: Mode, typical: number | null, maxPrice: number | null, prices: number[]): { floor: number; cap: number } {
  const budget = maxPrice ?? Infinity;
  if (mode === 'find' || typical === null) {
    // No product to compare against: what is priced far below the middle
    // of the results is an accessory or a part.
    return { floor: prices.length > 0 ? median(prices) * TOO_CHEAP_SHARE : 0, cap: budget };
  }
  if (mode === 'similar') {
    const floorShare = budget < typical * SIMILAR_MIN_SHARE ? TOO_CHEAP_SHARE : SIMILAR_MIN_SHARE;
    return { floor: typical * floorShare, cap: Math.min(typical * SIMILAR_MAX_SHARE, budget) };
  }
  return { floor: typical * TOO_CHEAP_SHARE, cap: Math.min(typical * CHEAPER_SHARE, budget) };
}

/**
 * Whether a title is the named product itself, sold without its maker's
 * name (stores often leave it off: "AirPods Pro 2 with USB-C Case").
 *
 * The title must carry the product's own name, not only read like it. The
 * site's title rule (namesTheSearch) leaves the maker out and forgives one
 * missing word, which is right for matching a product to its own
 * listings. Here it made every rival "the product itself": for "ninja
 * creami ice cream maker" the forgiven word was "creami", so all 31
 * verified ice cream makers in the search were thrown out (2026-12-31).
 * A phrase that is only a maker and a kind ("dyson hair dryer") has no
 * name to look for, and the maker rule in buildCandidates is the test.
 */
function isTheProductItself(asked: Understanding, title: string): boolean {
  const own = ownNameWords(asked);
  if (own.length === 0) return asked.brand === '' && namesTheSearch(asked.product, title);
  const named = titleWords(title).join('');
  if (!own.every((w) => named.includes(w))) return false;
  // Held to the phrase without its maker as well: the site's title rule
  // leaves a maker out only when a registered store carries its name, so
  // "The Quencher H2.0 Flowstate Tumbler" was not "stanley quencher" and
  // came back as an alternative to itself (2026-12-31).
  const makerWords = new Set(titleWords(asked.brand));
  const withoutMaker = titleWords(asked.product)
    .filter((w) => !makerWords.has(w))
    .join(' ');
  return namesTheSearch(asked.product, title) || (withoutMaker !== '' && namesTheSearch(withoutMaker, title));
}

// Stores that sell everybody's products and also put their own name on
// some. For these the store's name says nothing about who made a listing.
const GENERAL_STORES = new Set(['amazon', 'walmart', 'target', 'costco', 'bestbuy', 'kohls', 'macys', 'nordstrom', 'rei', 'sephora', 'ulta', 'wayfair', 'ikea']);

/**
 * Whether a listing is the named maker's: the maker is in the title, in
 * the row's brand, or the store is the maker's own ("Jordan Men's Luka 77"
 * sold by nike.com is Nike's, and no alternative to a Nike shoe).
 */
function madeBy(brandWords: string[], row: Product): boolean {
  if (brandWords.length === 0) return false;
  const words = new Set([...titleWords(row.name), ...titleWords(row.brand ?? '')]);
  if (brandWords.every((w) => words.has(w))) return true;
  const maker = brandWords.join('');
  const store = titleWords(row.retailer.replace(/\.(?:com|net|org|co)\s*$/i, '')).join('');
  return store === maker && !GENERAL_STORES.has(maker);
}

/** Earbuds offered for headphones, or headphones for earbuds: the title names the other kind and not the shopper's. */
function otherKindOfAudio(kind: string, title: string): boolean {
  const buds = /\b(?:ear\s?buds?|in[\s-]ear)\b/i;
  const cans = /\bhead(?:phones?|sets?)\b/i;
  if (/\bheadphones?\b/i.test(kind)) return buds.test(title) && !cans.test(title);
  if (/\bearbuds?\b/i.test(kind)) return cans.test(title) && !buds.test(title);
  return false;
}

/** A title somebody can read: at least one word of three Latin letters. A search for a kind of thing sometimes returns another country's listing. */
const READABLE = /[a-z]{3}/i;

/**
 * The eligible listings of the search, best-reviewed first, at most
 * MAX_CANDIDATES. `typical` is the named product's price, or null when the
 * job is to find a product. Ids are positions in this list ("c1"...); they
 * mean nothing outside the one answer they were made for.
 */
export function buildCandidates(asked: Understanding, typical: number | null, results: Product[], now: Date): Candidate[] {
  const comparing = asked.mode !== 'find';
  const gift = isGiftRequest(asked);
  const brandWords = titleWords(asked.brand);
  const rows = results.filter((p) => {
    if (p.isFallback || !isUsd(p) || !validPrice(p)) return false;
    if (!isVerifiedNew(p)) return false;
    // What is checked is what is shown: the title as the card prints it
    // (input.ts cleanText). Read raw, a hidden character inside "crossbow"
    // or inside a web address got the title past every rule below and was
    // then shown whole (2026-12-31).
    const title = cleanText(p.name);
    if (!cleanTitle(title)) return false;
    // Whatever the model made of the message, a listing for something
    // Pick does not help anyone buy is never offered (input.ts).
    if (namesGoodsNeverShown(title)) return false;
    if (!soldAlone(asked.product, title) && !(gift && oneGift(title))) return false;
    if (!READABLE.test(title)) return false;
    if (comparing) {
      // The product itself, or anything else by its maker, is not an alternative.
      if (madeBy(brandWords, p)) return false;
      if (isTheProductItself(asked, title)) return false;
      // Nor is a children's version of an adult's product, or the other
      // way round ("Kids Grade School" shoes for the men's Air Force 1).
      if (otherAudience(asked.product, title)) return false;
      if (otherKindOfAudio(asked.kind, title)) return false;
    }
    return true;
  });

  const enriched = withLandedCosts(rows, { country: 'US', currency: 'USD' }, now);
  const grouped = enhanceProductsWithGroupInfo(enriched, enriched, { query: comparing ? asked.alternativeSearch : asked.product });
  const window = priceWindow(asked.mode, typical, asked.maxPrice, grouped.map((p) => p.price), asked.minPrice ?? 0);

  let fitting = grouped
    .filter((p) => !(p as { priceFlag?: unknown }).priceFlag)
    .map((row) => ({ row, comparePrice: row.price + (shippingDollars(row) ?? 0) }))
    .filter(({ row, comparePrice }) => comparePrice <= window.cap && row.price >= window.floor);

  // "Sony earbuds under $100" means Sony's: when the shopper named a
  // maker and listings of that maker fit, only those are offered. The
  // maker may be in the title, in the row's brand, or be the store itself.
  // When none fits, the rest stay: "iphone 15 case" names Apple, and the
  // cases are made by everyone else. The sentence above the cards never
  // claims the maker then, because no card prints it (describedName).
  if (!comparing && brandWords.length > 0) {
    const byMaker = fitting.filter(({ row }) => {
      const words = new Set([...titleWords(row.name), ...titleWords(row.brand ?? ''), ...titleWords(row.retailer)]);
      return brandWords.every((w) => words.has(w));
    });
    if (byMaker.length > 0) fitting = byMaker;
  }

  // One listing per product: the cheapest verified store selling it.
  const cheapest = new Map<string, { row: Product; comparePrice: number }>();
  for (const candidate of fitting) {
    const key = candidate.row.groupId ?? titleWords(candidate.row.name).slice(0, 8).join(' ');
    const held = cheapest.get(key);
    if (!held || candidate.comparePrice < held.comparePrice) cheapest.set(key, candidate);
  }

  return Array.from(cheapest.values())
    .sort((a, b) => (b.row.reviewCount ?? 0) - (a.row.reviewCount ?? 0) || a.comparePrice - b.comparePrice)
    .slice(0, MAX_CANDIDATES)
    .map((c, i) => ({ id: `c${i + 1}`, ...c }));
}

/**
 * Gift ideas from two searches as one list: every listing of the first
 * idea, then the second idea's, each product once. The first idea's are
 * the ones that fit the person (a school's own things) and usually have
 * few reviews; sorted together with a general search's well-reviewed
 * listings they were cut before the model saw them (2026-12-31).
 */
export function mergeCandidates(first: Candidate[], second: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  const merged: Candidate[] = [];
  for (const candidate of [...first, ...second]) {
    const keys = [`id:${candidate.row.id}`, `title:${titleWords(candidate.row.name).slice(0, 8).join(' ')}`];
    if (keys.some((key) => seen.has(key))) continue;
    for (const key of keys) seen.add(key);
    merged.push(candidate);
  }
  return merged.slice(0, MAX_CANDIDATES).map((candidate, i) => ({ ...candidate, id: `c${i + 1}` }));
}

const dollars = (amount: number) => `$${amount.toFixed(2)}`;

/** What the model is shown for one candidate: text and numbers from the row, no link, no image. */
export function forModel(candidate: Candidate): CandidateForModel {
  return {
    id: candidate.id,
    title: cleanText(candidate.row.name).slice(0, 110),
    store: cleanText(candidate.row.retailer).slice(0, 40),
    price: dollars(candidate.row.price),
    rating: candidate.row.rating ?? null,
    reviews: candidate.row.reviewCount ?? null,
  };
}

/** What a reason about this candidate is checked against (schema.ts checkReason). */
export function reasonContext(candidate: Candidate): ReasonContext {
  return { title: candidate.row.name, rating: candidate.row.rating, reviewCount: candidate.row.reviewCount };
}

// ─── What the answer may call the product ──────────────────────────────────
//
// The sentence above the cards names what was asked for ("Cheaper
// alternatives to Sony WH-1000XM5"). That name is the model's reading of
// the shopper's message, so it is the one place where words from outside
// could ride into Pick's own sentence: "a t-shirt that says ..." came
// back as "I found nothing for T-Shirt That Says ..." (2026-12-31). So a
// name is printed only when verified stores' own listings print it. What
// no listing backs is called "that product", or not named at all.

const CONNECTIVES = new Set(['the', 'a', 'an', 'and', 'or', 'for', 'with', 'of', 'in', 'by', 'to']);
const APOSTROPHES = /['’‘]/g;
const LETTERS_AND_DIGITS = /[^\p{L}\p{N}]+/gu;
/** A word with its punctuation squeezed out: "WH-1000XM5" is "wh1000xm5", "a.s.s" is "ass", "Men's" is "mens". */
const squeezed = (token: string) => token.toLowerCase().replace(LETTERS_AND_DIGITS, '');
/** The pieces of a joined word: "Noise-Canceling" is "noise" and "canceling". An apostrophe joins nothing. */
const pieces = (token: string) => token.toLowerCase().replace(APOSTROPHES, '').split(LETTERS_AND_DIGITS).filter(Boolean);

/** The words one listing prints. `plain` leaves out possessives, which are not plurals ("DICK'S", "Men's"). */
interface Printed {
  words: Set<string>;
  plain: Set<string>;
}

function addPrinted(into: Printed, text: string): void {
  for (const token of text.split(/\s+/)) {
    const whole = squeezed(token);
    if (!whole) continue;
    // A joined word prints its pieces too, when they are words and not
    // stray letters: the "s" of "Macy's" is not a word anybody printed.
    const all = [whole, ...pieces(token).filter((piece) => piece.length >= 2)];
    const possessive = /['’‘]/.test(token);
    for (const word of all) {
      into.words.add(word);
      if (!possessive) into.plain.add(word);
    }
  }
}

/** A store's name as words, without a web ending ("nike.com" is "nike"). */
const storeWords = (store: string) =>
  store
    .replace(/\.(?:com|net|org|co)\s*$/i, '')
    .split(/\s+/)
    .map(squeezed)
    .filter(Boolean);

/**
 * Whether one listing prints every word of a phrase, small connecting
 * words aside. This is the only way a phrase from outside gets into
 * Pick's own sentence, so it is strict on purpose (2026-12-31, after an
 * independent check got "Sony A.s.s Earbuds" and "Famous Men's Dick Low
 * Basketball Sneakers" printed by the looser rule):
 *
 *   - one listing must carry the whole phrase. Words gathered from
 *     several listings describe nothing any store sells;
 *   - a word is compared whole, with its punctuation squeezed out, so
 *     letters spelled out with dots are the word they spell;
 *   - a single letter is never a word;
 *   - "earbud" is printed by "earbuds", for words of four letters or
 *     more. Not the other way round, and never by a possessive;
 *   - the store's name counts only when the phrase names that store in
 *     full ("lululemon align leggings" sold by lululemon): a store is not
 *     a source of loose words.
 */
export function printedOnListings(phrase: string, listings: Array<{ name: string; retailer?: string }>): boolean {
  const typed = phrase.split(/\s+/).filter(Boolean);
  // A token that is only punctuation, or has punctuation on its edges, is said back only when a listing prints that very token.
  const odd = typed.filter((token) => squeezed(token) === '' || !/^[\p{L}\p{N}](?:.*[\p{L}\p{N}])?\+?$/u.test(token));
  if (odd.length > 0) {
    const verbatim = (listing: { name: string }) => new Set(listing.name.toLowerCase().split(/\s+/));
    if (!listings.some((listing) => odd.every((token) => verbatim(listing).has(token.toLowerCase())))) return false;
  }
  const tokens = typed.filter((token) => squeezed(token) !== '');
  const asked = tokens.filter((token) => !CONNECTIVES.has(squeezed(token)));
  if (asked.length === 0) return false;
  const LETTER = /^\p{L}$/u;
  const lone = (token: string) => LETTER.test(squeezed(token));
  // A single letter is a word only as the title prints it: on its own, right after the word the phrase puts before it ("Series X").
  const letterPairs = asked.flatMap((token, at) => (lone(token) ? [[at > 0 ? squeezed(asked[at - 1]) : '', squeezed(token)]] : []));
  if (letterPairs.some(([lead]) => lead === '' || LETTER.test(lead))) return false;
  const wanted = new Set(tokens.map(squeezed));

  const carries = (printed: Printed, word: string) =>
    printed.words.has(word) || (word.length >= 4 && ((!word.endsWith('s') && printed.plain.has(`${word}s`)) || printed.plain.has(`${word}es`)));
  return listings.some((listing) => {
    if (!cleanTitle(listing.name)) return false;
    const printed: Printed = { words: new Set(), plain: new Set() };
    addPrinted(printed, listing.name);
    const store = storeWords(listing.retailer ?? '');
    if (store.length > 0 && store.every((word) => wanted.has(word))) for (const word of store) printed.words.add(word);
    const plainWords = listing.name.toLowerCase().split(/\s+/);
    if (!letterPairs.every(([lead, letter]) => plainWords.some((word, at) => word === letter && at > 0 && plainWords[at - 1] === lead))) return false;
    return asked.every((token) => {
      if (lone(token)) return true;
      if (carries(printed, squeezed(token))) return true;
      // "noise-canceling" for a title's "Noise Canceling": every piece a
      // word of its own (three letters or more), every piece printed.
      const parts = pieces(token);
      return parts.length > 1 && parts.every((part) => part.length >= 3 && carries(printed, part));
    });
  });
}

/**
 * The name a named product may be given in the answer: its phrase, when a
 * verified store's listing in the product's own search (or Google's title
 * for its list of stores) prints every word of it. Otherwise undefined.
 */
export function backedProductName(product: string, results: Product[], listTitles: string[] = []): string | undefined {
  const listings = [...results.filter((p) => !p.isFallback && isVerified(p)), ...listTitles.map((name) => ({ name }))];
  return printedOnListings(product, listings) ? product : undefined;
}

/**
 * What the find job may say it found: the shopper's description when one
 * of the cards shown prints it, else the kind of thing when one prints
 * that, else nothing ("Here is what I found at verified stores.").
 */
export function describedName(asked: Pick<Understanding, 'product' | 'kind'>, cards: AssistantCard[]): string | undefined {
  const shown = cards.map((card) => ({ name: card.listing.name, retailer: card.listing.retailer }));
  if (printedOnListings(asked.product, shown)) return asked.product;
  if (printedOnListings(asked.kind, shown)) return asked.kind;
  return undefined;
}

// ─── Cards ─────────────────────────────────────────────────────────────────

/** The part of a search row the page needs, and no more. */
export interface CardListing {
  name: string;
  price: number;
  currency: 'USD';
  retailer: string;
  /** The row's own link (its identity for landed cost and trust); not the link the button uses. */
  url: string;
  image: string;
  sourceMarket: string;
  rating: number | null;
  reviewCount: number | null;
  category?: string;
  brand?: string;
}

export interface AssistantCard {
  id: string;
  listing: CardListing;
  /** The model's one line, already checked (schema.ts). Rendered as plain text. */
  reason: string;
  /**
   * How far under the named product's typical price, item plus known
   * shipping, in whole percent. Negative when a similar product costs
   * more. Null when the shopper named no product to compare against.
   */
  savingsPercent: number | null;
  /** Where the button goes. Always passes allowedLink. */
  href: string;
  /** True when the link carries commission tracking (rel="sponsored"). */
  sponsored: boolean;
}

/**
 * The Google Shopping pages the search hands back for a row, and the
 * shopping search Pick builds when a row has no link: www.google.com, on
 * the default port, at /search as a shopping view or search, or at
 * /shopping/product/. Nothing else on google.com: the same domain serves
 * redirects (/url, /goto, /amp) and pages anyone can publish
 * (sites.google.com, docs.google.com).
 */
function googleShoppingPage(url: URL): boolean {
  if (url.hostname.toLowerCase() !== 'www.google.com' || url.port !== '') return false;
  if (url.pathname.startsWith('/shopping/product/')) return true;
  if (url.pathname !== '/search') return false;
  return url.searchParams.has('prds') || (url.searchParams.get('ibp') ?? '').startsWith('oshop') || url.searchParams.get('tbm') === 'shop';
}

/**
 * Whether a link may leave the server on a card:
 *  - Pick's own click link, with a valid signature; or
 *  - an https page on the store's registered domain; or
 *  - an https Google Shopping page (googleShoppingPage above).
 * An affiliate wrapper is judged by the address it wraps.
 */
export function allowedLink(href: string, row: Pick<Product, 'retailer' | 'sourceMarket'>): boolean {
  if (href.startsWith('/api/out?')) {
    // Signed by Pick, marked store-domain-only, and falling back to a link
    // that is itself allowed.
    const params = verifyClickParams(new URLSearchParams(href.slice('/api/out?'.length)));
    return params !== null && params.strict === true && allowedLink(params.fallback, row);
  }
  let target = href;
  const wrapper = process.env.NEXT_PUBLIC_AFFILIATE_LINK_WRAPPER;
  if (wrapper && href.startsWith(wrapper)) {
    try {
      target = decodeURIComponent(href.slice(wrapper.length));
    } catch {
      return false;
    }
  }
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  if (registrableDomain(url.hostname.toLowerCase()) === 'google.com') return googleShoppingPage(url);
  return onMerchantDomain(target, row.retailer, row.sourceMarket ?? 'US');
}

/**
 * The cards for the model's picks, in its order. A pick whose link cannot
 * be allowed is dropped: no card is better than a card that goes somewhere
 * Pick did not choose.
 */
export function buildCards(picks: ModelPick[], candidates: Candidate[], typical: number | null, mode: Mode): AssistantCard[] {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const cards: AssistantCard[] = [];
  for (const pick of picks) {
    const candidate = byId.get(pick.id);
    if (!candidate) continue;
    const { row } = candidate;
    // A strict click link: its redirect goes only to the store's own
    // domain (lib/outbound.ts). Stores Pick never tags keep the row's link.
    const href = buildClickUrl({ ...row, url: rawUrl(row) }, { strict: true }) ?? row.url;
    if (!allowedLink(href, row)) continue;
    const image = /^https:\/\//i.test(row.image ?? '') ? row.image : '';
    cards.push({
      id: candidate.id,
      listing: {
        name: cleanText(row.name).slice(0, 160),
        price: row.price,
        currency: 'USD',
        retailer: cleanText(row.retailer).slice(0, 60),
        url: row.url,
        image,
        sourceMarket: row.sourceMarket ?? 'US',
        rating: row.rating ?? null,
        reviewCount: row.reviewCount ?? null,
        ...(row.category ? { category: row.category } : {}),
        ...(row.brand ? { brand: row.brand } : {}),
      },
      reason: pick.reason,
      savingsPercent: savingsPercent(candidate.comparePrice, typical, mode),
      href,
      sponsored: isAffiliateUrl(row.url),
    });
  }
  return cards;
}

function savingsPercent(comparePrice: number, typical: number | null, mode: Mode): number | null {
  if (typical === null || mode === 'find') return null;
  const percent = Math.round((1 - comparePrice / typical) * 100);
  // A cheaper alternative is always at least a little cheaper (the window
  // guarantees 15%); a similar product may cost the same or more.
  return mode === 'cheaper' ? Math.min(99, Math.max(1, percent)) : Math.min(99, Math.max(-99, percent));
}

/** The row's link before affiliate wrapping, which is what a click link's fallback is signed over. */
function rawUrl(row: Product): string {
  const wrapper = process.env.NEXT_PUBLIC_AFFILIATE_LINK_WRAPPER;
  if (wrapper && row.url.startsWith(wrapper)) {
    try {
      return decodeURIComponent(row.url.slice(wrapper.length));
    } catch {
      return row.url;
    }
  }
  return row.url;
}
