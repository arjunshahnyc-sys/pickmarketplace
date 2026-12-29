// From what the page says to what Pick is asked, and back to what the
// popup says. Pure functions: no chrome.*, no DOM.

const MAX_QUERY_WORDS = 10;
const MAX_QUERY_CHARS = 120;
/** A query has said enough once it has this many words. */
const ENOUGH_WORDS = 3;

const AUDIENCE_WORDS = { men: "Men's", women: "Women's", kids: "Kids'" };
const NAMES_AUDIENCE = /\b(?:men|mens|men's|women|womens|women's|wmns|ladies|kids|kids'|kid's|boys|boys'|girls|girls'|youth|toddler|unisex)\b/i;

const TRAILING_CONNECTORS = new Set(['for', 'with', 'and', 'or', 'to', 'the', 'of', 'in', 'by', 'a', 'an', 'w/']);

const collapse = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const tidy = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * A price as a number, or null. Accepts what stores publish ("1299.99",
 * 1299.99) and what they show ("$1,299.99", "Now $17.97", "17,97 €").
 * Takes the first price in the text. Never guesses: text with no digits,
 * zero, or a negative amount is null.
 */
export function parsePrice(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== 'string') return null;
  const match = value.match(/\d[\d.,]*/);
  if (!match) return null;
  // "$17.97." ends a sentence, not a number.
  let digits = match[0].replace(/[.,]+$/, '');
  const lastDot = digits.lastIndexOf('.');
  const lastComma = digits.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // Both: the later one is the decimal mark.
    const decimal = lastDot > lastComma ? '.' : ',';
    const thousands = decimal === '.' ? ',' : '.';
    digits = digits.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma >= 0) {
    // Only commas: "17,97" is a decimal, "1,299" and "1,299,000" are not.
    digits = /^\d+,\d{1,2}$/.test(digits) ? digits.replace(',', '.') : digits.split(',').join('');
  } else if ((digits.match(/\./g) || []).length > 1) {
    // Several dots: thousands ("1.299.000").
    digits = digits.split('.').join('');
  }
  const amount = Number(digits);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/**
 * Whether a page price can be compared with Pick's, which are US dollars.
 * A stated currency decides; without one, any other currency's sign in the
 * text rules it out, and a bare number counts as dollars only on a .com
 * (or unknown) site.
 */
export function isDollarPrice(priceText, currency, host = '') {
  const stated = tidy(currency).toUpperCase();
  if (stated) return stated === 'USD' || stated === '$' || stated === 'US$';
  const text = String(priceText ?? '');
  if (/[€£¥₹₩₽₺₫฿₪₴]|\b(?:EUR|GBP|CAD|AUD|JPY|INR|CHF|MXN)\b|(?:CA|C|A|AU|NZ|HK|S|MX|R)\$/i.test(text)) return false;
  if (/\$/.test(text)) return !/\.(ca|com\.au|co\.nz|com\.mx|sg|hk)$/i.test(host);
  return host === '' || /\.com$/i.test(host);
}

/** The store's own word in a host name: "www.bestbuy.com" → "bestbuy", "shop.lululemon.co.uk" → "lululemon". */
export function hostLabel(host) {
  const parts = String(host ?? '').toLowerCase().split('.').filter(Boolean);
  if (parts.length < 2) return parts[0] ?? '';
  const twoPartSuffix = parts.length >= 3 && parts[parts.length - 2].length <= 3 && parts[parts.length - 1].length === 2;
  return parts[parts.length - (twoPartSuffix ? 3 : 2)] ?? '';
}

/**
 * Whether a store name from Pick is the site the shopper is already on.
 * The store's name is looked for in every part of the address, so that
 * "Old Navy" is oldnavy.gap.com; "&" is also read as "and" ("Crate &
 * Barrel" is crateandbarrel.com); and a two-letter name has to be a whole
 * part of the address ("H&M" is www2.hm.com, "LG" is lg.com). Before
 * 2026-12-08 names under three letters never matched, and an H&M page was
 * told "$5.00 less at H&M".
 */
export function sameStore(store, host) {
  const raw = String(store ?? '').replace(/\.com\b/i, '');
  const names = [...new Set([collapse(raw), collapse(raw.replace(/&/g, ' and '))])].filter((n) => n.length >= 2);
  const parts = String(host ?? '').toLowerCase().split('.').filter(Boolean);
  // Not the ending ("com", "co.uk") and not "www".
  const twoPartSuffix = parts.length >= 3 && parts[parts.length - 2].length <= 3 && parts[parts.length - 1].length === 2;
  const labels = parts
    .slice(0, parts.length - (twoPartSuffix ? 2 : 1))
    .map(collapse)
    .filter((label) => label.length >= 2 && !/^www\d*$/.test(label));
  return names.some((name) =>
    labels.some((label) => name === label || (name.length >= 3 && label.length >= 3 && (name.includes(label) || label.includes(name))))
  );
}

/** A page title without the store's name around it ("... | Walmart.com", "Amazon.com: ..."). */
export function stripSiteName(title, siteName = '', host = '') {
  let out = tidy(title);
  const names = [collapse(siteName), collapse(hostLabel(host)), collapse(String(host).replace(/^www\./, ''))].filter(
    (n) => n.length >= 3
  );
  const isSite = (part) => {
    const p = collapse(part).replace(/(com|net|org|couk)$/, '');
    return p.length >= 3 && names.some((n) => n === p || n.replace(/(com|net|org|couk)$/, '') === p);
  };
  for (let i = 0; i < 2; i += 1) {
    const tail = out.match(/^(.*\S)\s*[|–—:-]\s+([^|–—:]+)$/);
    if (tail && isSite(tail[2])) out = tail[1];
    const head = out.match(/^([^|–—:]+?)\s*[|–—:]\s+(\S.*)$/);
    if (head && isSite(head[1])) out = head[2];
  }
  return out;
}

/**
 * The search text for a detected product: the product's own name, short.
 *
 * Store titles run long ("Apple AirPods Pro 2 Wireless Earbuds, Active
 * Noise Cancellation, Hearing Aid Feature, ...") and a search for all of
 * it finds nothing. The name comes first in every store's title and the
 * selling points follow a comma or a dash, so the title is read in those
 * pieces and stops once it has said enough.
 */
export function buildQuery({ name, brand = '', audience = '', siteName = '', host = '' } = {}) {
  let title = stripSiteName(name, siteName, host)
    .replace(/[™®©]/g, '')
    // A renewed or used unit is searched for as the product itself: Pick
    // answers with new units, and the popup says the page's is not one.
    .replace(NOT_NEW_WORDS, ' ')
    .replace(/[()[\]{}"“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title) return '';

  // "... Body Lotion for Normal to Very Dry Skin": after a full name, "for"
  // starts who or what it is for. A short lead-in keeps it ("Case for
  // iPhone 15" is the product).
  const lead = title.match(/^((?:\S+\s+){3,}?\S+)\s+for\s/i);
  if (lead) title = lead[1];

  // A comma inside a number ("1,000 mAh") is not a break.
  const pieces = title
    .split(/\s+[|–—/-]\s+|,\s+(?!\d{3}\b)|:\s+|;\s+/)
    .map((piece) => piece.trim())
    .filter(Boolean);
  let words = [];
  for (const piece of pieces) {
    const next = piece.split(' ');
    if (words.length >= ENOUGH_WORDS) break;
    if (words.length > 0 && words.length + next.length > MAX_QUERY_WORDS) break;
    words.push(...next);
  }
  // "&" and "+" are not search words; a name cut short must not end on a
  // word that only leads somewhere ("... Body Lotion for").
  words = words.filter((word) => !/^[&+]+$/.test(word)).slice(0, MAX_QUERY_WORDS);
  while (words.length > 1 && TRAILING_CONNECTORS.has(words[words.length - 1].toLowerCase())) words.pop();

  // A brand published with its slogan ("Gymshark | We Do Gym") is the part
  // before the bar; the whole of it in a search finds nothing.
  // The marks stores print after a brand ("UGG®") are not search words.
  const brandName = tidy(tidy(String(brand ?? '').replace(/[™®©]/g, '')).split(/\s+[|–—]\s+/)[0]);
  if (brandName && brandName.length <= 30 && !collapse(words.join(' ')).includes(collapse(brandName))) {
    words = [...brandName.split(' '), ...words].slice(0, MAX_QUERY_WORDS);
  }

  // Who it is for, when the page says so and the name does not: "Fresh
  // Foam X 880v15" on a men's page is searched as "New Balance Men's Fresh
  // Foam X 880v15", or the answer mixes in the women's shoe.
  const who = AUDIENCE_WORDS[audience];
  if (who && !NAMES_AUDIENCE.test(words.join(' '))) {
    const lead = brandName && collapse(words.slice(0, brandName.split(' ').length).join(' ')) === collapse(brandName) ? brandName.split(' ').length : 0;
    words = [...words.slice(0, lead), who, ...words.slice(lead)].slice(0, MAX_QUERY_WORDS + 1);
  }

  let query = words.join(' ');
  while (query.length > MAX_QUERY_CHARS && query.includes(' ')) query = query.slice(0, query.lastIndexOf(' '));
  query = query.slice(0, MAX_QUERY_CHARS).replace(/[\s,;:|/-]+$/, '').trim();
  return query.length >= 2 ? query : '';
}

// How stores mark a unit that is not new, in the product's own name:
// "Sony WH-1000XM5 ... Headphones (Renewed)" on Amazon, "Refurbished
// Apple iPad", "Open Box", "Pre-Owned". "Used" alone is left out: it is
// also an ordinary word in names ("used look jeans").
const NOT_NEW_WORDS = /\(?\b(?:renewed(?:\s+premium)?|(?:certified\s+|manufacturer\s+|factory\s+)?refurbished|restored|pre[\s-]?owned|open[\s-]box)\b\)?/gi;

/** How the page's own name says the unit is not new ("Renewed", "Refurbished"), or null. */
export function notNewPhrase(name) {
  const found = String(name ?? '').match(NOT_NEW_WORDS);
  return found ? tidy(found[0].replace(/[()]/g, '')) : null;
}

const NAMES_A_SIZE = /\bsize:?\s+(?:\d{1,2}(?:\.5)?\b|(?:x{1,3}[\s-]?)?(?:small|medium|large)\b|(?:x{0,3}[sml]|[2-5]xl?)\b|one\s+size\b)/i;

/**
 * Whether a listing's title is for one size or one audience of something
 * sold in several ("adidas Women's Samba OG Shoes, Size 7.5, Blue/Indigo").
 * Its price is that variant's, so the popup names the price and claims no
 * saving, even when the page itself did not say it has variants (a white
 * Samba at $100 was told "$52.03 less at DICK'S", 2026-12-17).
 */
export function namesOneVariant(title) {
  const said = String(title ?? '').replace(/[’‘]/g, "'");
  return NAMES_A_SIZE.test(said) || (NAMES_AUDIENCE.test(said) && !/\bunisex\b/i.test(said));
}

/** One spelling per search, for the popup's cache key. */
export function normalizeQuery(query) {
  return tidy(query).toLowerCase();
}

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** "$1,299.99" */
export function formatUsd(amount) {
  return USD.format(amount);
}

// A difference smaller than this is not announced as a saving: the prices
// are before shipping and tax, and a few cents either way means nothing.
const MIN_SAVING_DOLLARS = 1;
const MIN_SAVING_SHARE = 0.02;

/**
 * What the popup says at the top, from Pick's answer and the page's price.
 *
 *   cheaper     a trusted store elsewhere sells the item for less
 *   good-price  this page is at or near the cheapest trusted price
 *   price-only  Pick has a trusted price, but the page's is unknown
 *   no-other-store  the item was found, but no other trusted store sells it new
 *   closest     Pick could not confirm the exact item; nothing is claimed
 *   none        nothing to show
 *
 * `pagePrice` is the page's price in dollars or null; `host` is the page's
 * site. Only Pick's `best` (a verified store's new unit) and other verified
 * new listings can be the saving; a listing from the site the shopper is
 * already on is never offered as the alternative to itself.
 */
export function verdict(result, { pagePrice = null, host = '' } = {}) {
  const usable = (offer) =>
    offer &&
    offer.trust === 'verified' &&
    !offer.condition &&
    typeof offer.price === 'number' &&
    Number.isFinite(offer.price) &&
    offer.price > 0;
  if (!result || result.match === 'none') return { kind: 'none', top: null, saving: null };
  if (result.match !== 'same-item') return { kind: 'closest', top: null, saving: null };

  const trusted = [result.best, ...(result.offers ?? [])].filter(usable);
  const elsewhere = trusted.filter((offer) => !sameStore(offer.store, host)).sort((a, b) => a.price - b.price);
  const top = elsewhere[0] ?? null;
  // Trusted listings exist only on this very site, or not at all. What is
  // left to show: another verified store whose price Pick could not confirm
  // (`unconfirmed`), and how many other sellers list the item (`others`).
  // Neither is ever a saving.
  if (!top) {
    const listed = [result.best, ...(result.offers ?? [])].filter(
      (offer) => offer && typeof offer.price === 'number' && offer.price > 0 && !sameStore(offer.store, host)
    );
    const unconfirmed = listed.filter((offer) => offer.trust === 'verified' && offer.unconfirmed === true).sort((a, b) => a.price - b.price)[0] ?? null;
    return { kind: 'no-other-store', top: null, saving: null, unconfirmed, others: listed.length };
  }
  if (pagePrice === null) return { kind: 'price-only', top, saving: null };
  const saving = Math.round((pagePrice - top.price) * 100) / 100;
  if (saving >= MIN_SAVING_DOLLARS && saving >= pagePrice * MIN_SAVING_SHARE) return { kind: 'cheaper', top, saving };
  return { kind: 'good-price', top, saving: null };
}

/**
 * Trusted stores that sell the item but whose price Pick does not have
 * (the answer's `alsoAt`), without the site the shopper is already on.
 * Each is a store's own page to open and check: never a price, never a
 * saving. Anything malformed is dropped.
 */
export function storePagesElsewhere(result, host = '') {
  const pages = Array.isArray(result?.alsoAt) ? result.alsoAt : [];
  const seen = new Set();
  return pages.filter((page) => {
    if (!page || typeof page !== 'object') return false;
    if (typeof page.store !== 'string' || page.store.trim() === '') return false;
    if (typeof page.link !== 'string' || !/^https:\/\//i.test(page.link)) return false;
    if (sameStore(page.store, host)) return false;
    const key = page.store.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
