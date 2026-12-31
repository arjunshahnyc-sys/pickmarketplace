// What the store button on Pick's product page (/item) may honestly say.
//
// The search feed never gives a product's address on the store's site (see
// outbound.ts): each result carries a FALLBACK link, which is a search on
// the store's own site (Target, Best Buy and the other stores scrapers.ts
// can build one for), Google's page for the product, or a Google Shopping
// search. The real address is looked up when the product page opens. When
// that lookup finds the store's own listing the button goes there and says
// "Go to target.com". When it does not, the button used to say "Go to
// Target" all the same and open a search page. The label now says what the
// link is. Pick never makes up a product address.
//
// Pure and DOM-free: used by the server page, the details endpoint's
// shapes and the client view, and unit-tested.

export type StoreLinkKind =
  /** A page on the store's site (or a link Pick cannot tell from one). */
  | 'page'
  /** A search on the store's own site for the listing's name. */
  | 'store-search'
  /** Google's page for the product. */
  | 'google-page'
  /** A Google Shopping search for what the shopper typed. */
  | 'google-search';

const GOOGLE_HOST = /(^|\.)google\.[a-z.]+$/;

/** Path shapes of the store search pages scrapers.ts and retailerUrls.ts build. */
const SEARCH_PATH = /(^|\/)(s|sr|w|sch|search|searchpage\.jsp|search\.jsp|catalogsearch|keyword\.php|shop\/search)(\/|$)/i;
const SEARCH_PARAMS = ['q', 'k', 'st', 'searchTerm', 'keyword', '_nkw', 'search', 'query', 'text'];

export function storeLinkKind(url: string): StoreLinkKind {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'page';
  }
  const host = parsed.hostname.toLowerCase();
  if (GOOGLE_HOST.test(host)) {
    // A product viewer link names a product (ibp=oshop with a product id,
    // or /shopping/product/...); a bare q= is a search.
    const namesProduct =
      /\/shopping\/product\//.test(parsed.pathname) ||
      parsed.searchParams.has('prds') ||
      (parsed.searchParams.get('ibp') ?? '').startsWith('oshop');
    return namesProduct ? 'google-page' : 'google-search';
  }
  const path = parsed.pathname;
  const hasTerm = SEARCH_PARAMS.some((name) => parsed.searchParams.has(name));
  // Home Depot's search is a path with no query (/s/<words>).
  if (SEARCH_PATH.test(path) && (hasTerm || /^\/s\/[^/]+$/i.test(path))) return 'store-search';
  return 'page';
}

export interface StoreButton {
  /** The button's words. */
  label: string;
  /** A line under the button when the link is not the product's own page; null when it is. */
  note: string | null;
}

/**
 * `sellerHost` is the host of the store's own listing when the lookup
 * found it (the only case where Pick knows the button opens the product).
 */
export function storeButton(args: { retailer: string; sellerHost?: string | null; fallbackKind: StoreLinkKind }): StoreButton {
  const { retailer, sellerHost, fallbackKind } = args;
  if (sellerHost) return { label: `Go to ${sellerHost}`, note: null };
  switch (fallbackKind) {
    case 'store-search':
      return {
        label: `Search on ${retailer}`,
        note: `Pick could not find this listing's own page, so this opens a search for it on ${retailer}'s site.`,
      };
    case 'google-page':
      return {
        label: 'See it on Google Shopping',
        note: `Pick could not find this listing's page on ${retailer}'s site, so this opens Google's page for the product.`,
      };
    case 'google-search':
      return {
        label: 'Search Google Shopping',
        note: `Pick could not find this listing's page on ${retailer}'s site, so this opens a Google Shopping search for it.`,
      };
    default:
      return { label: `Go to ${retailer}`, note: null };
  }
}
