// The popup: everything the extension does happens here, and only after
// the shopper clicks the Pick icon.
//
//   1. Read the product from the tab the shopper clicked on (lib/detect.js).
//   2. If the page is a product page, ask Pick about it, once. Any other
//      page gets a search box and nothing is asked until the shopper
//      searches.
//   3. Draw the answer.
//
// Every question to Pick is a paid search on Pick's side, so an answer is
// kept for 30 minutes (the same time Pick itself keeps one) and reopening
// the popup on the same product asks nothing.
//
// Everything from the page or from Pick is drawn as text (textContent),
// never as markup, and links are checked to be http(s) before they are
// used.

import { PICK_ORIGIN } from './config.js';
import { addItem, countItems, groupByStore, inBag, makeItem, MAX_ITEMS, readBag, removeItem, setQty, totalOf } from './lib/bag.js';
import { detectProduct } from './lib/detect.js';
import {
  buildQuery,
  formatUsd,
  isDollarPrice,
  namesOneVariant,
  normalizeQuery,
  notNewPhrase,
  parsePrice,
  sameStore,
  storePagesElsewhere,
  verdict,
} from './lib/query.js';

const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_PREFIX = 'answer:';
const MAX_CACHED = 30;
const REQUEST_TIMEOUT_MS = 15000;
/** Pick's page on the Chrome Web Store, where a rating is left. */
const STORE_REVIEWS_URL = 'https://chromewebstore.google.com/detail/keopadkegodofmiafojbhpnegibkdeog/reviews';

const $ = (id) => document.getElementById(id);
const els = {
  page: $('page'),
  pageName: $('page-name'),
  pagePrice: $('page-price'),
  form: $('search'),
  queryLabel: $('query-label'),
  query: $('query'),
  go: $('go'),
  status: $('status'),
  verdict: $('verdict'),
  verdictHead: $('verdict-head'),
  verdictSub: $('verdict-sub'),
  verdictLink: $('verdict-link'),
  verdictImage: $('verdict-image'),
  verdictBadge: $('verdict-badge'),
  verdictBadgeText: $('verdict-badge-text'),
  verdictCompare: $('verdict-compare'),
  loading: $('loading'),
  ticker: $('ticker'),
  lead: $('lead'),
  leadTitle: $('lead-title'),
  leadList: $('lead-list'),
  more: $('more'),
  moreSummary: $('more-summary'),
  offers: $('offers'),
  offersTitle: $('offers-title'),
  offersList: $('offers-list'),
  twins: $('twins'),
  twinsList: $('twins-list'),
  foot: $('foot'),
  footNote: $('foot-note'),
  footLink: $('foot-link'),
  footSay: $('foot-say'),
  openPick: $('open-pick'),
  main: $('main'),
  bag: $('bag'),
  bagOpen: $('bag-open'),
  bagCount: $('bag-count'),
  bagTitle: $('bag-title'),
  bagTitleText: $('bag-title-text'),
  bagLive: $('bag-live'),
  bagClose: $('bag-close'),
  bagEmpty: $('bag-empty'),
  bagStores: $('bag-stores'),
  bagEnd: $('bag-end'),
  bagTotal: $('bag-total'),
  bagNote: $('bag-note'),
  bagGo: $('bag-go'),
  bagAdd: $('bag-add'),
};

/** What the page told us; filled by start(). */
const page = { price: null, host: '', query: '', variants: false, notNew: null };
/** Only the newest search may draw. */
let searchSerial = 0;

function safeUrl(url) {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function setLink(anchor, url) {
  const safe = safeUrl(url);
  if (safe) anchor.href = safe;
  else anchor.removeAttribute('href');
  return Boolean(safe);
}

function setStatus(text, isError = false, busy = false) {
  els.status.textContent = text;
  els.status.classList.toggle('busy', busy);
  els.status.classList.toggle('error', isError);
}

/** How long each store stays in the line under "Show more stores". */
const TICKER_MS = 2000;
let tickerTimer = null;

function stopTicker() {
  if (tickerTimer !== null) clearInterval(tickerTimer);
  tickerTimer = null;
  els.ticker.hidden = true;
  els.ticker.replaceChildren();
}

function clearAnswer() {
  stopTicker();
  for (const section of [els.verdict, els.lead, els.more, els.offers, els.twins, els.foot]) section.hidden = true;
  els.more.open = false;
  els.leadList.replaceChildren();
  els.offersList.replaceChildren();
  els.twinsList.replaceChildren();
}

// ── Cache ────────────────────────────────────────────────────────────────
// chrome.storage.session lives in memory and is cleared when the browser
// closes; nothing about what the shopper looked at is written to disk.

const store = () => globalThis.chrome?.storage?.session;

async function cacheGet(query) {
  try {
    const key = CACHE_PREFIX + normalizeQuery(query);
    const found = (await store().get(key))[key];
    if (found && typeof found.at === 'number' && Date.now() - found.at < CACHE_TTL_MS && found.data) return found.data;
  } catch {
    // No cache is only a slower popup.
  }
  return null;
}

async function cacheSet(query, data) {
  try {
    const area = store();
    const all = await area.get(null);
    const now = Date.now();
    const mine = Object.entries(all).filter(([key]) => key.startsWith(CACHE_PREFIX));
    const stale = mine.filter(([, value]) => !value || now - value.at >= CACHE_TTL_MS).map(([key]) => key);
    const fresh = mine.filter(([key]) => !stale.includes(key)).sort((a, b) => a[1].at - b[1].at);
    const overflow = fresh.slice(0, Math.max(0, fresh.length - (MAX_CACHED - 1))).map(([key]) => key);
    if (stale.length + overflow.length > 0) await area.remove([...stale, ...overflow]);
    await area.set({ [CACHE_PREFIX + normalizeQuery(query)]: { at: now, data } });
  } catch {
    // As above.
  }
}

// ── Asking Pick ──────────────────────────────────────────────────────────

const ERROR_TEXT = {
  'rate-limited': 'That was a lot of searches in a row. Give it a minute and try again.',
  paused: 'Pick has paused new price checks for today. Stores can still be searched on Pick.',
  unavailable: 'Pick could not reach its price sources just now. Try again in a moment.',
  'bad-query': 'Type a product name to search.',
  offline: 'Pick could not be reached. Check your connection and try again.',
};

function searchUrlFor(query) {
  return `${PICK_ORIGIN}/?q=${encodeURIComponent(query)}`;
}

function isAnswer(body) {
  return (
    body &&
    typeof body === 'object' &&
    ['same-item', 'closest', 'none'].includes(body.match) &&
    Array.isArray(body.offers) &&
    Array.isArray(body.twins)
  );
}

/** Resolves to { data } or { error: code }. Never throws. */
async function askPick(query) {
  const cached = await cacheGet(query);
  if (cached) return { data: cached };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${PICK_ORIGIN}/api/extension/compare?q=${encodeURIComponent(query)}`, {
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
    });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (!response.ok) {
      const code = body && typeof body.error === 'string' && ERROR_TEXT[body.error] ? body.error : 'unavailable';
      return { error: response.status === 429 ? 'rate-limited' : code };
    }
    if (!isAnswer(body)) return { error: 'unavailable' };
    await cacheSet(query, body);
    return { data: body };
  } catch {
    return { error: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

// ── Drawing ──────────────────────────────────────────────────────────────

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function validOffer(offer) {
  return (
    offer &&
    typeof offer === 'object' &&
    typeof offer.store === 'string' &&
    offer.store.trim() !== '' &&
    typeof offer.price === 'number' &&
    Number.isFinite(offer.price) &&
    offer.price > 0 &&
    safeUrl(offer.link) !== null
  );
}

// A store's initial on a tile of its own colour, so a list of stores can be
// told apart at a glance without anyone's logo.
function storeChip(store) {
  const name = String(store).trim();
  let hash = 0;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  const chip = node('span', 'chip', (name.match(/[a-z0-9]/i)?.[0] ?? '?').toUpperCase());
  chip.style.setProperty('--hue', String(hash));
  return chip;
}

// A logo tile that tries each picture in turn, then gives up to a lettered
// tile. Logos ship inside the extension (logos/, copied from the site's
// public/logos), so showing one asks nobody anything.
function logoTile(sources, name) {
  const tile = node('span', 'logo');
  const img = document.createElement('img');
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  let index = 0;
  const show = () => {
    tile.classList.toggle('icon', sources[index].icon === true);
    img.src = sources[index].src;
  };
  img.addEventListener('error', () => {
    index += 1;
    if (index < sources.length) show();
    else tile.replaceWith(storeChip(name));
  });
  if (sources.length === 0) return storeChip(name);
  show();
  tile.append(img);
  return tile;
}

/**
 * The store's logo, named by the store's letters and digits. A logo added
 * to the site after this version shipped comes from the site. A store Pick
 * has no logo for, or a seller on another store's site ("Walmart -
 * OneCall"), gets its lettered tile instead.
 */
function storeMark(store) {
  const name = String(store).trim();
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!slug || name.includes(' - ')) return storeChip(name);
  return logoTile([{ src: `logos/${slug}.svg` }, { src: `${PICK_ORIGIN}/logos/${slug}.svg` }], name);
}

/**
 * The logo for a store in the cart, from its address: "oldnavy.gap.com"
 * tries Old Navy, then Gap. A store Pick has no logo for shows its own
 * site icon, from the store itself (never from Pick: the cart is private).
 */
function hostMark(item) {
  const labels = item.host.split('.').slice(0, -1).filter((label) => /^[a-z0-9-]{2,}$/.test(label) && !/^(www\d*|shop|store|m|co|com)$/.test(label));
  const sources = labels.map((label) => ({ src: `logos/${label.replace(/-/g, '')}.svg` }));
  if (item.icon) sources.push({ src: item.icon, icon: true });
  try {
    sources.push({ src: `${new URL(item.link).origin}/favicon.ico`, icon: true });
  } catch {
    // No icon to ask for.
  }
  return logoTile(sources, item.host);
}

function verifiedMark() {
  const mark = node('span', 'verified', '\u2713');
  mark.title = 'Verified store';
  return mark;
}

/** Two bars: what this page charges and what the cheaper store charges. */
function drawCompare(pagePrice, top) {
  els.verdictCompare.replaceChildren();
  const row = (label, price, share, className) => {
    const line = node('div', `compare-row ${className}`);
    line.append(node('span', 'compare-label', label));
    const track = node('span', 'compare-track');
    const bar = node('span', 'compare-bar');
    bar.style.setProperty('--share', `${Math.max(8, Math.round(share * 100))}%`);
    track.append(bar);
    line.append(track, node('span', 'compare-price', formatUsd(price)));
    return line;
  };
  els.verdictCompare.append(row('This page', pagePrice, 1, 'here'), row(top.store, top.price, top.price / pagePrice, 'best'));
  els.verdictCompare.hidden = false;
}

/** One other store at a time under the fold's label, until the fold is opened. */
function startTicker(offers) {
  stopTicker();
  // Stores Pick can vouch for, at prices it confirmed, when there are any:
  // the line carries no room for a caution label.
  const named = offers.filter((offer) => typeof offer.store === 'string');
  const clean = named.filter((offer) => offer.trust === 'verified' && !offer.condition);
  const shown = clean.length > 0 ? clean : named;
  if (shown.length === 0) return;
  let index = 0;
  const show = () => {
    const offer = shown[index % shown.length];
    const item = node('span', 'ticker-item');
    item.append(storeMark(offer.store), node('span', 'ticker-store', offer.store), node('span', 'ticker-price', formatUsd(offer.price)));
    els.ticker.replaceChildren(item);
    index += 1;
  };
  show();
  els.ticker.hidden = false;
  if (shown.length > 1) tickerTimer = setInterval(show, TICKER_MS);
}

function offerRow(offer, extraTag) {
  const li = document.createElement('li');
  const link = node('a', 'offer');
  link.href = safeUrl(offer.link);
  link.target = '_blank';
  link.rel = 'noopener';

  const imageUrl = typeof offer.image === 'string' && /^https:\/\//i.test(offer.image) ? offer.image : null;
  if (imageUrl) {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => img.replaceWith(node('span', 'no-image')));
    img.src = imageUrl;
    link.append(img);
  } else {
    link.append(node('span', 'no-image'));
  }

  const body = node('span', 'offer-body');
  const storeLine = node('div', 'offer-store');
  storeLine.append(storeMark(offer.store), node('span', 'offer-store-name', offer.store));
  if (offer.trust === 'verified' && !offer.condition) storeLine.append(verifiedMark());
  body.append(storeLine);
  if (typeof offer.title === 'string' && offer.title) body.append(node('div', 'offer-title', offer.title));
  const tags = node('div', 'offer-tags');
  const parts = [];
  if (extraTag) parts.push({ text: extraTag });
  if (offer.trust !== 'verified' && typeof offer.trustLabel === 'string') parts.push({ text: offer.trustLabel, caution: true });
  if (typeof offer.condition === 'string' && offer.condition) parts.push({ text: offer.condition, caution: true });
  parts.forEach((part, i) => {
    if (i > 0) tags.append(' · ');
    tags.append(node('span', part.caution ? 'caution' : '', part.text));
  });
  if (parts.length > 0) body.append(tags);
  link.append(body);

  const price = node('span', 'offer-price', formatUsd(offer.price));
  link.append(price);
  li.append(link);
  return li;
}

/** A trusted store that sells the item, with no price: a page to open and check. */
function pageRow(page) {
  const li = document.createElement('li');
  const link = node('a', 'offer store-page');
  link.href = safeUrl(page.link);
  link.target = '_blank';
  link.rel = 'noopener';
  const body = node('span', 'offer-body');
  const storeLine = node('div', 'offer-store');
  storeLine.append(storeMark(page.store), node('span', 'offer-store-name', page.store), verifiedMark());
  body.append(storeLine);
  if (typeof page.title === 'string' && page.title) body.append(node('div', 'offer-title', page.title));
  link.append(body, node('span', 'offer-check', 'Check price'));
  li.append(link);
  return li;
}

function draw(data, query) {
  clearAnswer();
  setStatus('');

  const best = validOffer(data.best) ? data.best : null;
  const offers = data.offers.filter(validOffer);
  const twins = data.twins.filter(validOffer);
  const answer = { ...data, best, offers };
  const v = verdict(answer, { pagePrice: page.price, host: page.host });
  // Trusted stores that sell it, without a price (Pick sends these only
  // when it has fewer than two trusted prices to compare).
  const elsewhere = storePagesElsewhere(data, page.host);
  // The rows under the headline name them; the headline counts them.
  const where = elsewhere.length === 1 ? elsewhere[0]?.store : `${elsewhere.length} trusted stores`;
  const checkThem = `Pick does not have ${elsewhere.length === 1 ? 'its price' : 'their prices'}. Open ${elsewhere.length === 1 ? 'it' : 'one'} to compare${
    page.price !== null ? ` with ${formatUsd(page.price)} here` : ''
  }.`;
  const allUrl = safeUrl(data.searchUrl) ?? searchUrlFor(query);

  // Headline.
  els.verdict.hidden = false;
  els.verdict.classList.toggle('good', v.kind === 'cheaper');
  els.verdictLink.hidden = true;
  els.verdictSub.textContent = '';
  els.verdictCompare.hidden = true;
  // A check mark only where Pick confirmed something good.
  const badge = { cheaper: 'Cheaper at a trusted store', 'good-price': 'You are on a good price', 'price-only': 'Cheapest trusted price' }[v.kind];
  els.verdictBadge.hidden = !badge;
  els.verdictBadgeText.textContent = badge ?? '';
  els.verdict.dataset.kind = v.kind;
  // The product's picture: the headline's listing first, then any other
  // listing of the same item. Closest matches may be another product, so
  // no picture stands for them.
  const picture = (offer) => (offer && typeof offer.image === 'string' && /^https:\/\//i.test(offer.image) ? offer.image : null);
  const topImage = data.match === 'same-item' ? [v.top, best, ...offers].map(picture).find(Boolean) ?? null : null;
  els.verdictImage.hidden = !topImage;
  if (!els.verdictImage.hidden) els.verdictImage.src = topImage;
  else els.verdictImage.removeAttribute('src');
  if (v.kind === 'cheaper' && (page.variants || namesOneVariant(v.top.title))) {
    // Clothes, shoes and anything sold in several colours or sizes: the
    // lower price is real, but Pick cannot tell whether it is for the one
    // on this page (a Chestnut slipper at $129.95 was told "$51.96 less at
    // Nordstrom", which was a sale colour). So the price is named and the
    // saving is not claimed.
    els.verdictBadgeText.textContent = 'Lower price at a trusted store';
    els.verdictHead.textContent = `From ${formatUsd(v.top.price)} at ${v.top.store}`;
    els.verdictSub.textContent = `This page shows ${formatUsd(page.price)}. The lower price may be for another colour or size, so check it matches before you buy.`;
    els.verdict.classList.remove('good');
    els.verdictLink.textContent = `See it at ${v.top.store}`;
    els.verdictLink.hidden = !setLink(els.verdictLink, v.top.link);
  } else if (v.kind === 'cheaper') {
    els.verdictHead.textContent = `${formatUsd(v.saving)} less at ${v.top.store}`;
    const percent = Math.round((v.saving / page.price) * 100);
    els.verdictSub.textContent = `${v.top.store} has it ${page.notNew ? 'new ' : ''}for ${formatUsd(v.top.price)}${percent >= 1 ? `, ${percent}% under this page` : ''}.${
      page.notNew ? ` This page sells a ${page.notNew.toLowerCase()} unit.` : ''
    }`;
    drawCompare(page.price, v.top);
    els.verdictLink.textContent = `See it at ${v.top.store}`;
    els.verdictLink.hidden = !setLink(els.verdictLink, v.top.link);
  } else if (v.kind === 'good-price' && page.notNew) {
    // The page sells a renewed or used unit: costing less than a new one
    // does not make it a good price. The new price is named, nothing more.
    els.verdictBadgeText.textContent = 'Cheapest trusted price, new';
    els.verdictHead.textContent = `${formatUsd(v.top.price)} new at ${v.top.store}`;
    els.verdictSub.textContent = `This page sells a ${page.notNew.toLowerCase()} unit for ${formatUsd(page.price)}. Pick compares new ones only.`;
    els.verdictLink.textContent = `See it at ${v.top.store}`;
    els.verdictLink.hidden = !setLink(els.verdictLink, v.top.link);
  } else if (v.kind === 'good-price') {
    els.verdictHead.textContent = 'This is a good price';
    els.verdictSub.textContent = `The cheapest other trusted store Pick found is ${v.top.store} at ${formatUsd(v.top.price)}.`;
  } else if (v.kind === 'price-only') {
    els.verdictHead.textContent = `${formatUsd(v.top.price)} at ${v.top.store}`;
    els.verdictSub.textContent = 'New, at a store Pick trusts.';
    els.verdictLink.textContent = `See it at ${v.top.store}`;
    els.verdictLink.hidden = !setLink(els.verdictLink, v.top.link);
  } else if (v.kind === 'no-other-store') {
    // Say what was found, not only what was not: "No other trusted store
    // found" above a folded list of five stores read as "no alternatives".
    if (v.unconfirmed) {
      els.verdictHead.textContent = `${v.unconfirmed.store} lists it at ${formatUsd(v.unconfirmed.price)}`;
      els.verdictSub.textContent = 'Pick could not confirm that price. Check it on the store before you compare.';
    } else if (elsewhere.length > 0) {
      els.verdictHead.textContent = `Also sold at ${where}`;
      els.verdictSub.textContent = checkThem;
    } else if (v.others > 0) {
      els.verdictHead.textContent = 'No trusted store has it for less';
      els.verdictSub.textContent = `${v.others === 1 ? '1 other seller lists' : `${v.others} other sellers list`} this item, but none is a store Pick can vouch for at a confirmed price.`;
    } else {
      els.verdictHead.textContent = 'No other store found';
      els.verdictSub.textContent = best ? 'Pick found this item only at the store you are on.' : 'Pick found no other store selling this item.';
    }
  } else if (elsewhere.length > 0) {
    // No price Pick can stand behind (closest matches only, or nothing in
    // the shopping search), but trusted stores do sell it.
    els.verdictHead.textContent = `Sold at ${where}`;
    els.verdictSub.textContent = checkThem;
  } else if (v.kind === 'closest') {
    els.verdictHead.textContent = 'Pick could not confirm the exact item';
    els.verdictSub.textContent = 'These are the closest matches at trusted stores. Check the name before comparing prices.';
  } else {
    els.verdictHead.textContent = 'No prices found';
    els.verdictSub.textContent = 'Try a shorter name, such as the brand and model.';
  }

  // Listings: every listing except the one the headline already shows.
  const listed = [best, ...offers].filter((offer) => offer && offer !== (els.verdictLink.hidden ? null : v.top));
  // The popup opens on one answer. With no price to lead with, what leads
  // is where to look: the store whose price could not be confirmed, then
  // the trusted stores that sell the item, else the closest match. Every
  // other listing waits behind the "Show…" line.
  const cannotName = v.kind === 'no-other-store' || v.kind === 'closest' || v.kind === 'none';
  els.leadTitle.textContent = 'Closest match';
  if (v.kind === 'no-other-store' && v.unconfirmed && listed.includes(v.unconfirmed)) {
    listed.splice(listed.indexOf(v.unconfirmed), 1);
    els.leadList.append(offerRow(v.unconfirmed, ''));
    els.leadTitle.textContent = elsewhere.length > 0 ? 'Where to check' : 'Not confirmed';
    els.lead.hidden = false;
  }
  if (cannotName && elsewhere.length > 0) {
    for (const storePage of elsewhere) els.leadList.append(pageRow(storePage));
    if (!(v.kind === 'no-other-store' && v.unconfirmed)) els.leadTitle.textContent = 'Trusted stores that sell it';
    els.lead.hidden = false;
  } else if (v.kind === 'closest' && listed.length > 0) {
    els.leadList.append(offerRow(listed.shift(), ''));
    els.lead.hidden = false;
  }
  if (listed.length > 0) {
    els.offersTitle.textContent = data.match === 'closest' ? 'Closest matches' : 'Other stores';
    for (const offer of listed) {
      const here = sameStore(offer.store, page.host) ? 'This site' : '';
      els.offersList.append(offerRow(offer, here));
    }
    els.offers.hidden = false;
  }
  // An answer that did name a price lists them in the fold, after the
  // stores it has prices for.
  const foldPages = cannotName ? [] : elsewhere;
  if (foldPages.length > 0) {
    if (listed.length === 0) els.offersTitle.textContent = 'Also sold at';
    for (const storePage of foldPages) els.offersList.append(pageRow(storePage));
    els.offers.hidden = false;
  }

  if (twins.length > 0) {
    for (const twin of twins) {
      const shared = Array.isArray(twin.shared) ? twin.shared.filter((s) => typeof s === 'string' && s).slice(0, 2) : [];
      els.twinsList.append(offerRow(twin, shared.join(', ')));
    }
    els.twins.hidden = false;
  }

  const folded = listed.length + foldPages.length;
  if (folded > 0 || twins.length > 0) {
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const parts = [];
    if (folded > 0) {
      parts.push(data.match === 'closest' ? count(folded, 'more match', 'more matches') : count(folded, 'more store', 'more stores'));
    }
    if (twins.length > 0) parts.push(count(twins.length, 'cheaper lookalike', 'cheaper lookalikes'));
    els.moreSummary.textContent = `Show ${parts.join(' and ')}`;
    els.more.hidden = false;
    startTicker([...listed, ...twins]);
  }

  const checked = new Date(data.checkedAt);
  const time = Number.isNaN(checked.getTime())
    ? ''
    : ` Checked ${checked.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
  // Stores price colours and sizes differently, and Pick cannot see which
  // one the shopper picked on the page.
  els.footNote.textContent = `Item prices, before shipping and tax. Colour and size can change the price.${time}`;
  setLink(els.footLink, allUrl);
  // Where the shopper can answer back. After an answer that named a trusted
  // price, the store's rating page; after one that could not, Pick's contact
  // page, so a wrong or missing price reaches Pick.
  const helped = v.kind === 'cheaper' || v.kind === 'good-price' || v.kind === 'price-only';
  els.footSay.textContent = helped ? 'Did Pick help? Rate it' : 'Wrong or missing? Tell Pick';
  els.footSay.hidden = !setLink(els.footSay, helped ? STORE_REVIEWS_URL : `${PICK_ORIGIN}/contact`);
  els.foot.hidden = false;
}

async function search(rawQuery) {
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (query.length < 2) {
    clearAnswer();
    setStatus(ERROR_TEXT['bad-query'], true);
    return;
  }
  const serial = (searchSerial += 1);
  clearAnswer();
  setStatus('Checking prices at trusted stores…', false, true);
  els.loading.hidden = false;
  els.go.disabled = true;
  const outcome = await askPick(query);
  if (serial !== searchSerial) return;
  els.loading.hidden = true;
  els.go.disabled = false;
  if (outcome.error) {
    setStatus(ERROR_TEXT[outcome.error] ?? ERROR_TEXT.unavailable, true);
    els.footNote.textContent = '';
    els.footSay.hidden = true;
    setLink(els.footLink, searchUrlFor(query));
    els.foot.hidden = false;
    return;
  }
  draw(outcome.data, query);
}

// ── The bag ──────────────────────────────────────────────────────────────
// Kept in chrome.storage.local, so it outlasts the browser session. It is
// never sent anywhere, so its store logos come from inside the extension
// or from the store's own site, never from Pick's (see hostMark).

const BAG_KEY = 'bag';
let bag = [];
/** The page the popup was opened on, as a bag item; null when it cannot be added. */
let pageItem = null;

async function loadBag() {
  try {
    bag = readBag((await chrome.storage.local.get(BAG_KEY))[BAG_KEY]);
  } catch {
    bag = [];
  }
  drawBag();
}

async function saveBag(next) {
  const before = bag;
  bag = next;
  drawBag();
  try {
    await chrome.storage.local.set({ [BAG_KEY]: next });
  } catch {
    // Not saved, so not shown as saved.
    bag = before;
    drawBag();
    setStatus('Your cart could not be saved. Try again.', true);
  }
}

function openTabs(items) {
  // In the background, so the popup stays open until every page is.
  for (const item of items) chrome.tabs.create({ url: item.link, active: false });
}

function bagRow(item) {
  const li = node('li', 'bag-item');
  if (item.image) {
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => img.remove());
    img.src = item.image;
    li.append(img);
  }
  const body = node('div', 'bag-body');
  const name = node('a', 'bag-name', item.name);
  name.target = '_blank';
  name.rel = 'noopener';
  setLink(name, item.link);
  const tools = node('div', 'bag-tools');
  const step = (label, text, qty, disabled) => {
    const button = node('button', 'step', text);
    button.type = 'button';
    button.setAttribute('aria-label', `${label}: ${item.name}`);
    button.disabled = disabled;
    button.addEventListener('click', () => saveBag(setQty(bag, item.link, qty)));
    return button;
  };
  const remove = node('button', 'remove', 'Remove');
  remove.type = 'button';
  remove.setAttribute('aria-label', `Remove ${item.name}`);
  remove.addEventListener('click', () => {
    saveBag(removeItem(bag, item.link));
    els.bagLive.textContent = `Removed ${item.name}`;
    els.bagTitle.focus();
  });
  tools.append(step('One less', '\u2212', item.qty - 1, item.qty <= 1), node('span', 'qty', String(item.qty)), step('One more', '+', item.qty + 1, false), remove);
  body.append(name, tools);
  li.append(body, node('span', item.price === null ? 'bag-price none' : 'bag-price', item.price === null ? 'No price' : formatUsd(item.price * item.qty)));
  return li;
}

function drawBag() {
  els.bagCount.textContent = String(countItems(bag));
  const things = countItems(bag);
  const counted = `${things} ${things === 1 ? 'item' : 'items'}`;
  els.bagCount.toggleAttribute('data-empty', things === 0);
  els.bagOpen.setAttribute('aria-label', `Your cart, ${counted}`);
  els.bagOpen.title = 'Your cart';
  els.bagTitleText.textContent = counted;
  els.bagTitle.setAttribute('aria-label', `Your cart, ${counted}`);

  els.bagAdd.hidden = !pageItem;
  if (pageItem) {
    const added = inBag(bag, pageItem.link);
    const full = !added && bag.length >= MAX_ITEMS;
    els.bagAdd.textContent = added ? 'In your cart \u2713' : full ? 'Cart is full' : 'Add to cart';
    els.bagAdd.classList.toggle('added', added);
    els.bagAdd.disabled = full;
  }

  els.bagEmpty.hidden = bag.length > 0;
  els.bagEnd.hidden = bag.length === 0;
  els.bagStores.replaceChildren();
  const groups = groupByStore(bag);
  for (const group of groups) {
    const head = node('div', 'bag-store');
    head.append(hostMark(group.items.find((item) => item.icon) ?? group.items[0]), node('h2', 'bag-store-name', group.host));
    if (group.dollars > 0) head.append(node('span', 'bag-store-total', formatUsd(group.dollars)));
    const list = node('ul', 'list');
    for (const item of group.items) list.append(bagRow(item));
    els.bagStores.append(head, list);
  }
  const { dollars, unpriced } = totalOf(bag);
  els.bagTotal.textContent = dollars > 0 ? formatUsd(dollars) : 'No prices yet';
  els.bagNote.textContent = `Prices from when you added them, before shipping and tax.${
    unpriced > 0 ? ` ${unpriced === 1 ? '1 product has' : `${unpriced} products have`} no price and ${unpriced === 1 ? 'is' : 'are'} not counted.` : ''
  }`;
  els.bagGo.textContent =
    bag.length === 1 ? 'Open the product page' : `Open all ${bag.length} product pages`;
}

function showBag(open) {
  els.bag.hidden = !open;
  els.main.hidden = open;
  document.body.classList.toggle('bag-view', open);
  els.bagOpen.setAttribute('aria-expanded', String(open));
  if (open) els.bagTitle.focus();
  else els.bagOpen.focus();
}

els.bagOpen.addEventListener('click', () => showBag(els.bag.hidden));
els.bagClose.addEventListener('click', () => showBag(false));
els.bagGo.addEventListener('click', () => openTabs(bag));
els.bagAdd.addEventListener('click', () => {
  if (!pageItem) return;
  if (inBag(bag, pageItem.link)) showBag(true);
  else {
    saveBag(addItem(bag, { ...pageItem, addedAt: Date.now() }));
    els.bagLive.textContent = 'Added to your cart';
  }
});

/** Offers the page for the bag. Any web page with a name will do: a price is not needed. */
function offerPage(found, name, price) {
  pageItem = found ? makeItem({ link: found.url, name, price, image: found.image, icon: found.icon }) : null;
  drawBag();
}

// ── Start ────────────────────────────────────────────────────────────────

async function currentTabId() {
  // The end-to-end test opens this page in a tab of its own and names the
  // tab to read; a shopper's popup always reads the tab it was opened on.
  const asked = Number(new URLSearchParams(location.search).get('tab'));
  if (Number.isInteger(asked) && asked > 0) return asked;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

async function readPage() {
  try {
    const tabId = await currentTabId();
    if (tabId === null) return null;
    const [injection] = await chrome.scripting.executeScript({ target: { tabId }, func: detectProduct });
    const found = injection?.result;
    return found && typeof found === 'object' ? found : null;
  } catch {
    // Chrome's own pages, the Web Store and PDFs cannot be read.
    return null;
  }
}

const READ_RETRIES = 2;
const READ_RETRY_MS = 700;
/** The page has not finished loading, or opened only a few seconds ago. */
const stillLoading = (found) => found.ready !== 'complete' || (typeof found.ageMs === 'number' && found.ageMs < 4000);

async function start() {
  setLink(els.openPick, PICK_ORIGIN);
  els.form.addEventListener('submit', (event) => {
    event.preventDefault();
    // A search the shopper typed is for another product: the page's price
    // says nothing about it. ("usb c cable" typed on a $348 headphone page
    // was announced as "$268.00 less, 77% under this page".)
    if (normalizeQuery(els.query.value) !== normalizeQuery(page.query)) {
      page.price = null;
      page.variants = false;
      page.notNew = null;
      els.page.hidden = true;
    }
    search(els.query.value);
  });

  await loadBag();
  setStatus('Reading this page…', false, true);
  let found = await readPage();
  // A page that is still drawing itself (stores that build the product in
  // the browser publish its data a moment after the page opens) gets
  // another look, twice at most, before the popup settles for a search box.
  for (let again = 0; again < READ_RETRIES && found && !found.isProduct && stillLoading(found); again += 1) {
    await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
    found = (await readPage()) ?? found;
  }
  const name = typeof found?.name === 'string' ? found.name : '';
  const host = typeof found?.host === 'string' ? found.host : '';
  const query = found ? buildQuery({ name, brand: found.brand, audience: found.audience, siteName: found.siteName, host }) : '';
  page.host = host;

  if (found?.isProduct && query) {
    const amount = parsePrice(found.priceText);
    page.price = amount !== null && isDollarPrice(found.priceText, found.currency, host) ? amount : null;
    els.pageName.textContent = name;
    els.pagePrice.textContent =
      page.price !== null ? `${formatUsd(page.price)} on ${host.replace(/^www\./, '')}` : host.replace(/^www\./, '');
    els.page.hidden = false;
    offerPage(found, name, page.price);
    els.queryLabel.textContent = 'Pick searched for';
    els.query.value = query;
    page.query = query;
    page.variants = found.variants === true;
    page.notNew = notNewPhrase(name);
    await search(query);
    return;
  }

  // Not a product page (or one that cannot be read): nothing is asked, and
  // the box starts empty (a news headline is not a product to search for).
  els.query.value = '';
  // It can still go in the bag, by its heading and with no price: some
  // stores publish nothing Pick can read.
  offerPage(found, name, null);
  if (pageItem) {
    els.pageName.textContent = pageItem.name;
    els.pagePrice.textContent = `No price read on ${pageItem.host}`;
    els.page.hidden = false;
  }
  setStatus(
    found
      ? 'This does not look like a product page. Search Pick for any product:'
      : 'Pick cannot read this page. Search Pick for any product:'
  );
  els.query.focus();
}

// Opening the fold shows every store, so the one-at-a-time line stops.
els.more.addEventListener('toggle', () => {
  if (els.more.open) stopTicker();
});

els.verdictImage.addEventListener('error', () => {
  els.verdictImage.hidden = true;
});

start();
