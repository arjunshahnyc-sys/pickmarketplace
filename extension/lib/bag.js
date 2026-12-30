// The bag: products the shopper put aside from any site, kept in this
// browser only. Pure functions: no chrome.*, no DOM.
//
// A bag is a list of items, newest first. An item's link is its identity:
//   { link, name, host, price (US dollars, or null), image, icon, qty, addedAt }

export const MAX_ITEMS = 50;
export const MAX_QTY = 99;
const MAX_NAME_CHARS = 200;

// Added by ads and newsletters; the page is the same without them. Anything
// else in the address stays, since stores keep the colour and size there.
const TRACKING = /^(?:utm_.+|gclid|gbraid|wbraid|fbclid|msclkid|ttclid|dclid|mc_cid|mc_eid)$/i;

/** The page's address without tracking, or null when it is not a web page. */
export function cleanLink(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  // An address can carry a sign-in ("https://name:password@..."): never kept.
  parsed.username = '';
  parsed.password = '';
  const tracked = [...new Set(parsed.searchParams.keys())].filter((key) => TRACKING.test(key));
  // Only touched when needed: deleting rewrites the whole query's encoding.
  for (const key of tracked) parsed.searchParams.delete(key);
  return parsed.href;
}

const isPrice = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const clampQty = (value) => Math.min(MAX_QTY, Math.max(1, Math.round(Number(value)) || 1));

/** An item in good order, or null when it has no usable link or name. */
export function makeItem({ link, name, price = null, image = '', icon = '', qty = 1, addedAt = 0 } = {}) {
  const href = cleanLink(link);
  const title = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_CHARS);
  if (!href || !title) return null;
  return {
    link: href,
    name: title,
    host: new URL(href).hostname.toLowerCase().replace(/^www\./, ''),
    price: isPrice(price) ? price : null,
    image: typeof image === 'string' && /^https:\/\//i.test(image) ? image : '',
    // The store's own site icon, for the cart's store line.
    icon: typeof icon === 'string' && /^https:\/\//i.test(icon) ? icon : '',
    qty: clampQty(qty),
    addedAt: Number.isFinite(addedAt) ? addedAt : 0,
  };
}

/** What was stored, with anything malformed dropped. */
export function readBag(stored) {
  if (!Array.isArray(stored)) return [];
  const seen = new Set();
  return stored
    .map((entry) => (entry && typeof entry === 'object' ? makeItem(entry) : null))
    .filter((item) => item && !seen.has(item.link) && seen.add(item.link))
    .slice(0, MAX_ITEMS);
}

export function inBag(bag, link) {
  const href = cleanLink(link);
  return href !== null && bag.some((item) => item.link === href);
}

/** The bag with the item first. Unchanged when it is already there or the bag is full. */
export function addItem(bag, item) {
  if (!item || inBag(bag, item.link) || bag.length >= MAX_ITEMS) return bag;
  return [item, ...bag];
}

export function removeItem(bag, link) {
  return bag.filter((item) => item.link !== link);
}

export function setQty(bag, link, qty) {
  return bag.map((item) => (item.link === link ? { ...item, qty: clampQty(qty) } : item));
}

/** How many things are in the bag, counting quantities. */
export function countItems(bag) {
  return bag.reduce((sum, item) => sum + item.qty, 0);
}

/** Dollars for the items with a price, and how many products have none. */
export function totalOf(bag) {
  const cents = bag.reduce((sum, item) => sum + (item.price === null ? 0 : Math.round(item.price * 100) * item.qty), 0);
  return { dollars: cents / 100, unpriced: bag.filter((item) => item.price === null).length };
}

/** One group per store, in the order the stores first appear. */
export function groupByStore(bag) {
  const groups = new Map();
  for (const item of bag) {
    if (!groups.has(item.host)) groups.set(item.host, []);
    groups.get(item.host).push(item);
  }
  return [...groups].map(([host, items]) => ({ host, items, ...totalOf(items) }));
}
