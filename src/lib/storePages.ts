// Where else a product is sold, for the extension's popup, when the
// shopping search names too few trusted stores to compare with.
//
// Google's shopping answer often leaves the big stores out. On 2026-12-29 a
// search for "UGG Women's Tasman II Slipper" came back with 40 rows and not
// one store in the registry (boutiques, resale, sellers abroad), and
// Google's own list of stores for the product named three more boutiques.
// The popup then said "No trusted store has it for less" about a slipper
// that UGG, Nordstrom, DICK'S, Journeys and Foot Locker all sell. An
// ordinary web search for the same words puts exactly those stores' product
// pages on its first page.
//
// So one web search (Serper /search, 1 credit) is read for product pages on
// registered stores' own sites. A web result carries no price, and Pick
// does not read store pages, so nothing here is ever a price or a saving:
// the popup lists the stores under "Also sold at" with a link to each
// store's page, for the shopper to check.
//
// A result counts when all of this holds:
//   - its address is on a registered store's own site (brand stores and
//     national retailers; not a marketplace, where the page is whoever
//     sells there that day);
//   - the address looks like one product's page, not a search, a category,
//     a review or a blog page;
//   - its title names the searched product by the same rule the popup's
//     prices are held to (extensionCompare.namesTheSearch), and is the item
//     alone, not a bundle or another model.

import { namesTheSearch, notTheItemAlone } from './extensionCompare';
import { stripTrackingParams } from './outbound';
import { spendingPaused } from './searchBudget';
import { serperFetch } from './serperReplay';
import { domainSignal, REGISTRY, resolveMerchant, type MerchantEntry } from './trust/registry';
import { registrableDomain } from './trust/identity';

export const MAX_STORE_PAGES = 4;
const WEB_SEARCH_TIMEOUT_MS = 5000;

export interface StorePage {
  /** The store's name as the registry shows it. */
  store: string;
  /** The page's title in Google's result. */
  title: string;
  /** The store's own page, without tracking. */
  link: string;
}

const STORES_BY_DOMAIN: ReadonlyMap<string, MerchantEntry> = (() => {
  const map = new Map<string, MerchantEntry>();
  for (const entry of REGISTRY) {
    if (!entry.markets.includes('us')) continue;
    if (entry.tier !== 'brand-direct' && entry.tier !== 'national-retailer') continue;
    if (!map.has(entry.domains.canonical)) map.set(entry.domains.canonical, entry);
  }
  return map;
})();

/** The registered US store whose own site an address is on, or null. */
export function storeForUrl(url: string): MerchantEntry | null {
  let host: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    host = parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
  const entry = STORES_BY_DOMAIN.get(registrableDomain(host) ?? '');
  return entry && domainSignal(url, entry) === 'match' ? entry : null;
}

// Pages that discuss or search for products, wherever they sit.
const NEVER_ONE_PRODUCT = /\/(?:search|reviews?|blogs?|news|compare|help|support|clp|store-locator|guides?|ideas|articles?)(?:\/|\.|$)|\+/i;
// A folder stores keep single products under. B&H's is "/c/product/",
// Sweetwater's "/store/detail/", Macy's "/shop/product/".
const ONE_PRODUCT = /\/(?:products?|p|pd|dp|ip|sku|item|detail|t)\//i;
// Pages that list many products. "/s/" is not here: it is Target's search
// ("/s/ordinary+niacinamide+zinc", caught by the "+" above) and
// Nordstrom's product page ("/s/ugg-tasman-ii-slipper-women/8083472").
const MANY_PRODUCTS = /\/(?:category|categories|c|b|browse|brands?|collections?|sale|deals)(?:\/|\.|$)/i;

/** Whether an address reads as one product's page on a store. */
export function looksLikeProductPage(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const path = parsed.pathname;
  if (path.length <= 1 || NEVER_ONE_PRODUCT.test(path)) return false;
  if (ONE_PRODUCT.test(path)) return true;
  if (MANY_PRODUCTS.test(path)) return false;
  // A product page names the product by a number; "/airpods/" and
  // "/sport-essentials-collection/" do not.
  return /\d/.test(path);
}

/**
 * The stores to list from one web search's results, in Google's order, one
 * page per store. `taken` holds the names of stores the answer already
 * shows with a price.
 */
export function storePagesFrom(query: string, organic: unknown, taken: Iterable<string> = []): StorePage[] {
  if (!Array.isArray(organic)) return [];
  const seen = new Set<string>();
  for (const name of taken) {
    const id = resolveMerchant(name, 'us')?.id;
    if (id) seen.add(id);
  }
  const pages: StorePage[] = [];
  for (const item of organic) {
    if (pages.length >= MAX_STORE_PAGES) break;
    const { link, title } = (item ?? {}) as { link?: unknown; title?: unknown };
    if (typeof link !== 'string' || typeof title !== 'string' || !title.trim()) continue;
    const entry = storeForUrl(link);
    if (!entry || seen.has(entry.id)) continue;
    if (!looksLikeProductPage(link)) continue;
    // A brand's own site leaves its name off its titles ("Tasman II
    // Slipper for Women" on ugg.com), so the store's name counts as said.
    const said = `${title} ${entry.displayName}`;
    if (!namesTheSearch(query, said) || notTheItemAlone(query, title) !== null) continue;
    seen.add(entry.id);
    pages.push({ store: entry.displayName, title: title.trim(), link: stripTrackingParams(link) });
  }
  return pages;
}

/**
 * One web search for the product's pages at registered stores. Resolves to
 * an empty list when the search could not be made (no key, spending paused,
 * an error, a timeout): the popup's answer stands without it.
 */
export async function findStorePages(query: string, taken: Iterable<string> = []): Promise<StorePage[]> {
  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEB_SEARCH_TIMEOUT_MS);
  try {
    if (await spendingPaused()) return [];
    const response = await serperFetch('search', { q: query, gl: 'us', hl: 'en', num: 20 }, apiKey, controller.signal);
    if (!response.ok) {
      console.error(`[Serper] store page search returned ${response.status}`);
      return [];
    }
    const data = (await response.json()) as { organic?: unknown };
    return storePagesFrom(query, data.organic, taken);
  } catch (error) {
    console.error('[Serper] store page search failed:', error instanceof Error ? error.message : String(error));
    return [];
  } finally {
    clearTimeout(timer);
  }
}
