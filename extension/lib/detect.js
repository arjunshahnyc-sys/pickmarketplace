// Reads the product on the page the shopper is looking at.
//
// This function is handed to chrome.scripting.executeScript, which copies
// its source text into the page and runs it there. So it must stand alone:
// no imports, no names from outside its own body. It only reads the page,
// changes nothing on it, and returns plain data.
//
// It runs once, when the shopper opens the popup. Nothing runs on a page
// the shopper has not asked Pick about.
//
// Where the product comes from, most reliable first:
//   1. schema.org Product data (JSON-LD), which stores publish for search
//      engines, so it survives their redesigns.
//   2. schema.org microdata on the page's elements.
//   3. Product meta tags (Open Graph).
//   4. The page's own elements on the four biggest US stores, whose pages
//      do not always carry the above (Amazon carries none).
//   5. The page heading, as a suggestion only: `isProduct` stays false and
//      the popup offers a search box instead of searching by itself.
//
// Prices are returned as the text found (`priceText`); the popup parses
// them (lib/query.js), so there is one price parser and it is unit tested.
//
// Three things were added on 2026-12-08, after New Balance pages (one
// ProductGroup with 256 size and colour variants, named "Fresh Foam X
// 880v15" with no word about who it is for) were answered badly:
//   - `audience`: who the product is for (men, women, kids) when the page
//     says so outside the name, so a men's page is not answered with the
//     women's shoe.
//   - A product with variants at several prices: the price of the variant
//     the address names, else no price. The first variant's price was shown
//     as "this page" whatever colour the shopper had picked.
//   - Published data left over from another product (stores that change
//     pages without reloading) is not read as this page's product.
// `ready` and `ageMs` tell the popup whether the page may still be drawing
// itself, so it can look once more before giving up.

export function detectProduct() {
  const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
  const text = (el) => (el ? clean(el.getAttribute('content') || el.textContent || '') : '');
  const meta = (...names) => {
    for (const name of names) {
      const el = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
      const value = el ? clean(el.getAttribute('content') || '') : '';
      if (value) return value;
    }
    return '';
  };
  const first = (selectors, root) => {
    for (const selector of selectors) {
      let el = null;
      try {
        el = (root || document).querySelector(selector);
      } catch {
        el = null;
      }
      const value = text(el);
      if (value) return value;
    }
    return '';
  };

  const host = location.hostname.toLowerCase();
  // A heading built from several elements (Zappos: brand, name and "Men's"
  // each in its own element) reads "UGGTasman IIMen's" as plain text, and
  // then shares no word with the product's name. Its pieces are joined
  // with spaces.
  const spaced = (el) => {
    if (!el) return '';
    const parts = [];
    try {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) parts.push(walker.currentNode.nodeValue || '');
    } catch {
      return text(el);
    }
    return clean(parts.join(' '));
  };
  const heading = spaced(document.querySelector('h1'));
  // The product's picture as the page names it. Amazon has no meta tag for it.
  const pictureOf = () => {
    const shown = document.querySelector('#landingImage');
    const said = meta('og:image:secure_url', 'og:image', 'twitter:image') || (shown && shown.src) || '';
    try {
      return said ? new URL(said, location.href).href : '';
    } catch {
      return '';
    }
  };
  // The site's own icon, for the cart's store line: the big one made for
  // phone home screens when there is one.
  const iconOf = () => {
    const links = [...document.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i]')];
    const best = links.find((l) => /apple-touch-icon/i.test(l.rel)) || links.find((l) => /svg|png/i.test(l.type + l.href)) || links[0];
    try {
      return best && best.getAttribute('href') ? new URL(best.getAttribute('href'), location.href).href : '';
    } catch {
      return '';
    }
  };
  const result = {
    isProduct: false,
    source: 'none',
    name: '',
    brand: '',
    priceText: '',
    currency: '',
    audience: '',
    variants: false,
    siteName: meta('og:site_name'),
    host,
    // For the bag only (lib/bag.js): kept in the browser, never sent to Pick.
    url: location.href,
    image: pictureOf(),
    icon: iconOf(),
    ready: document.readyState,
    ageMs: Math.round(performance.now()),
  };
  const done = (source, fields) => Object.assign(result, fields, { isProduct: true, source });

  // ── 1. JSON-LD ──────────────────────────────────────────────────────────
  const isType = (node, wanted) => {
    const types = [].concat(node['@type'] || []);
    return types.some((t) => typeof t === 'string' && wanted.includes(t.replace(/^https?:\/\/schema\.org\//i, '')));
  };
  const products = [];
  const crumbs = [];
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) {
      node.forEach((child) => walk(child, depth + 1));
      return;
    }
    if (isType(node, ['BreadcrumbList'])) {
      for (const item of [].concat(node.itemListElement || [])) {
        const name = item && typeof item === 'object' ? item.name || (item.item && item.item.name) : '';
        if (typeof name === 'string' && name) crumbs.push(clean(name));
      }
      return;
    }
    if (isType(node, ['Product', 'ProductGroup', 'IndividualProduct'])) {
      products.push(node);
      return;
    }
    // Lists of products (category pages) are walked too, so that several
    // products are seen as several and not mistaken for one.
    for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
      if (node[key]) walk(node[key], depth + 1);
    }
  };
  document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
    try {
      walk(JSON.parse(script.textContent || ''), 0);
    } catch {
      // A store's malformed block is skipped; the others still count.
    }
  });

  const named = (value) => {
    if (typeof value === 'string') return clean(value);
    if (Array.isArray(value)) return named(value[0]);
    if (value && typeof value === 'object') return clean(value.name);
    return '';
  };
  const offerPrice = (offers, depth) => {
    for (const offer of [].concat(offers || [])) {
      if (!offer || typeof offer !== 'object') continue;
      const spec = [].concat(offer.priceSpecification || [])[0] || {};
      let price = offer.price ?? offer.lowPrice ?? spec.price;
      // A range is not this page's price: "77.96-129.95" (Nordstrom, one
      // price per colour) was read as $77.96, and a lowPrice under a
      // higher highPrice is the cheapest variant's.
      if (typeof price === 'string' && /\d\s*[-–]\s*\d/.test(price)) price = undefined;
      if (offer.price === undefined && offer.highPrice !== undefined && String(offer.highPrice) !== String(offer.lowPrice)) price = undefined;
      if ((typeof price === 'string' && clean(price)) || typeof price === 'number') {
        return { priceText: String(price), currency: clean(offer.priceCurrency || spec.priceCurrency || '') };
      }
      // An AggregateOffer can hold its offers one level down.
      if (offer.offers && depth < 2) {
        const inner = offerPrice(offer.offers, depth + 1);
        if (inner) return inner;
      }
    }
    return null;
  };
  const pathOf = (value) => {
    try {
      return new URL(String(value), location.href).pathname.replace(/\/+$/, '').toLowerCase();
    } catch {
      return '';
    }
  };
  const here = location.pathname.replace(/\/+$/, '').toLowerCase();
  // The price of a product published as a group of variants (every size
  // and colour): the variant this address names, else the one price they
  // all share. Variants at several prices and none named: no price, since
  // any of them could be the one on screen.
  const variantPrice = (node) => {
    const variants = [].concat(node.hasVariant || []).filter((v) => v && typeof v === 'object');
    if (variants.length === 0) return null;
    const mine = variants.find((v) => {
      const offer = [].concat(v.offers || [])[0];
      return [v.url, v['@id'], offer && offer.url].some((u) => u && pathOf(u) === here);
    });
    if (mine) return offerPrice(mine.offers, 0);
    const priced = variants.map((v) => offerPrice(v.offers, 0)).filter(Boolean);
    const distinct = new Set(priced.map((p) => `${p.priceText}|${p.currency}`));
    if (distinct.size === 1) return priced[0];
    // Several prices: the first price on screen that is one of them. A
    // price on screen that no variant carries (a "was" price, another
    // product's) is never taken.
    const amount = (value) => {
      const found = String(value).match(/\d[\d,]*(?:\.\d+)?/);
      return found ? Number(found[0].replace(/,/g, '')) : NaN;
    };
    let shown = [];
    try {
      shown = [...document.querySelectorAll('[itemprop="price"], [data-testid*="price" i], [data-test*="price" i], [class*="price" i]')].slice(0, 60);
    } catch {
      shown = [];
    }
    for (const el of shown) {
      const first = amount((el.getAttribute('content') || el.textContent || '').replace(/\s+/g, ' '));
      const match = Number.isFinite(first) ? priced.find((p) => amount(p.priceText) === first) : null;
      if (match) return match;
    }
    return null;
  };
  const audienceOf = (value) => {
    const said = (typeof value === 'string' ? value : '').toLowerCase().replace(/[’‘]/g, "'");
    if (/\bunisex\b/.test(said)) return '';
    if (/\b(women|womens|women's|female|ladies)\b/.test(said)) return 'women';
    if (/\b(men|mens|men's|male)\b/.test(said)) return 'men';
    if (/\b(kids|kids'|kid's|boys|girls|boys'|girls'|youth|toddler|toddlers|infant|children|children's)\b/.test(said)) return 'kids';
    return '';
  };
  const fromNode = (node) => {
    const price = offerPrice(node.offers, 0) || variantPrice(node) || {};
    const who = node.audience && typeof node.audience === 'object' ? node.audience.suggestedGender || node.audience.name : node.gender;
    return {
      name: named(node.name),
      brand: named(node.brand),
      priceText: price.priceText || '',
      currency: price.currency || '',
      audience: audienceOf(typeof who === 'string' ? who : ''),
      path: pathOf(node.url || node['@id'] || ''),
      // Sold in several colours or sizes, which stores price differently.
      variants: [].concat(node.hasVariant || []).length > 1 || Boolean(node.variesBy) || [].concat(node.offers || []).length > 1,
    };
  };
  const fold = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const candidates = products.map(fromNode).filter((p) => p.name);
  const distinct = [...new Set(candidates.map((p) => fold(p.name)))];
  let fromLd = null;
  if (distinct.length === 1) {
    // The same product may be described twice; prefer the block with a price.
    fromLd = candidates.find((p) => p.priceText) || candidates[0];
  } else if (distinct.length > 1) {
    // Several products on the page: only the one the page is headed with.
    // A category page, where the heading names none of them, is not a
    // product page.
    const title = fold(heading || meta('og:title'));
    const matches = title
      ? candidates.filter((p) => {
          const name = fold(p.name);
          return name === title || (name.length >= 8 && title.includes(name)) || (title.length >= 8 && name.includes(title));
        })
      : [];
    if (matches.length > 0 && new Set(matches.map((p) => fold(p.name))).size === 1) {
      fromLd = matches.find((p) => p.priceText) || matches[0];
    }
  }

  // Left over from another product: the data names another address, and
  // the page's own heading shares no word with its name. Stores that swap
  // products without reloading the page can leave the last one's data in
  // place; a wrong product is worse than none.
  if (fromLd && fromLd.path && fromLd.path !== here && heading) {
    const nameWords = fold(fromLd.name).split(' ').filter((w) => w.length >= 3);
    const headingWords = new Set(fold(heading).split(' '));
    if (nameWords.length > 0 && !nameWords.some((w) => headingWords.has(w))) fromLd = null;
  }

  // Who it is for, when the name does not say: the product's own data,
  // then the page's trail ("Men > Shoes > Running"), then its description
  // ("Find the Men's Fresh Foam X 880v15 at ..."), then the address.
  const audience = (name) => {
    if (audienceOf(name) || /\bunisex\b/i.test(name)) return '';
    const description = meta('description', 'og:description');
    const start = fold(name).split(' ')[0];
    // Only the words right before the product's name in the description.
    const lower = description.toLowerCase();
    const before = start && lower.includes(start) ? lower.split(start)[0].split(' ').slice(-3).join(' ') : '';
    if (/\bunisex\b/i.test(before)) return '';
    return (
      (fromLd && fromLd.audience) ||
      audienceOf(crumbs.slice(0, 2).join(' ')) ||
      audienceOf(before) ||
      audienceOf((location.pathname.match(/\/(men|mens|women|womens|kids|boys|girls)(?=[\/-])/i) || [])[1] || '')
    );
  };

  // ── 4 (read early). The big four's own elements ─────────────────────────
  // Their visible price is the one for the size or colour the shopper has
  // selected, so on these sites it is preferred over the published data.
  const path = location.pathname;
  const sites = [
    {
      match: /(^|\.)amazon\.com$/,
      page: /\/(dp|gp\/product|gp\/aw\/d)\//,
      name: ['#productTitle', '#title'],
      price: [
        '#corePriceDisplay_desktop_feature_div .a-price .a-offscreen',
        '#corePrice_feature_div .a-price .a-offscreen',
        '#corePrice_desktop .a-price .a-offscreen',
        '#apex_desktop .a-price .a-offscreen',
        '#price_inside_buybox',
        '#priceblock_ourprice',
        '#priceblock_dealprice',
        '#corePriceDisplay_desktop_feature_div .a-price',
        '#corePrice_feature_div .a-price',
      ],
      brand: [],
      // Amazon's colour, size and style pickers. With one, a lower price
      // elsewhere may be for another option, so no saving is claimed
      // (an Owala bottle in Denim was told "$10.00 less at Target", which
      // was another colour of another lid, 2026-12-29).
      options: ['[id^="inline-twister-row-"]', '#twister [id^="variation_"]'],
    },
    {
      match: /(^|\.)walmart\.com$/,
      page: /\/ip\//,
      name: ['h1[itemprop="name"]', '#main-title', 'h1'],
      price: ['[itemprop="price"]', '[data-testid="price-wrap"] [data-seo-id="hero-price"]', '[data-testid="price-wrap"]'],
      brand: [],
    },
    {
      match: /(^|\.)target\.com$/,
      page: /\/p\//,
      name: ['[data-test="product-title"]', 'h1'],
      // The second and third are Target's price block as of December 2026,
      // which no longer carries "product-price".
      price: [
        '[data-test="product-price"]',
        '[data-test="price-cdui-row"] [data-test="text-quill-insert-0"]',
        '[data-test="price-cdui"] [data-test="text-quill"]',
      ],
      brand: [],
    },
    {
      match: /(^|\.)bestbuy\.com$/,
      // Not /site/searchpage.jsp or a /site/ category page.
      page: /^\/site\/.+\.p$|^\/product\//,
      name: ['.sku-title h1', 'h1'],
      price: [
        '[data-testid="customer-price"] span',
        '.priceView-hero-price span',
        '.priceView-customer-price span',
        '[data-testid="price-block-customer-price"] span',
      ],
      brand: [],
    },
  ];
  const site = sites.find((s) => s.match.test(host));
  const onSitePage = Boolean(site && site.page.test(path));
  const sitePrice = onSitePage ? first(site.price) : '';
  const siteName = onSitePage ? first(site.name) : '';
  // A picker counts when it offers more than one option.
  const siteOptions =
    onSitePage &&
    (site.options || []).some((selector) => [...document.querySelectorAll(selector)].some((row) => row.querySelectorAll('li').length > 1));

  // A published price that the page itself shows crossed out, and shows
  // nowhere else, is the price before a sale: Brooklinen published $69.00
  // for a towel on sale at $35.19 (2026-12-30). No price is better.
  const crossedOut = (priceText) => {
    const amountIn = (value) => {
      const found = String(value).match(/^[^\d]*(\d[\d,]*(?:\.\d+)?)[^\d]*$/);
      return found ? Number(found[1].replace(/,/g, '')) : NaN;
    };
    const wanted = amountIn(priceText);
    if (!Number.isFinite(wanted)) return false;
    let struck = false;
    for (const el of [...document.querySelectorAll('s, del, strike, [class*="price" i], [class*="price" i] *')].slice(0, 400)) {
      if (el.textContent.length > 40 || amountIn(clean(el.textContent)) !== wanted || el.getClientRects().length === 0) continue;
      // Another product's price, on a card further down the page.
      if (el.closest('a, li, [class*="card" i], [class*="upsell" i], [class*="recommend" i], [class*="carousel" i]')) continue;
      // The line is drawn by the element, one it sits in, or one inside it.
      const lined = (node) => /^(S|DEL|STRIKE)$/.test(node.tagName) || getComputedStyle(node).textDecorationLine.includes('line-through');
      const around = [el, el.parentElement, el.parentElement && el.parentElement.parentElement].filter(Boolean);
      if (around.some(lined) || [...el.querySelectorAll('*')].some(lined)) struck = true;
      else return false;
    }
    return struck;
  };

  if (fromLd) {
    // On the big four, the price on screen wins (it follows the selected
    // option); currency is then whatever the store shows, which is dollars.
    const visible = /\d/.test(sitePrice);
    return done('jsonld', {
      name: fromLd.name,
      brand: fromLd.brand,
      audience: audience(fromLd.name),
      // Clothes and shoes come in colours and sizes whether or not the
      // page's data lists them.
      variants: fromLd.variants || siteOptions || Boolean(audienceOf(fromLd.name) || audience(fromLd.name)),
      priceText: visible ? sitePrice : crossedOut(fromLd.priceText) ? '' : fromLd.priceText,
      currency: visible ? 'USD' : fromLd.currency,
    });
  }

  // ── 2. Microdata ────────────────────────────────────────────────────────
  const scopes = [...document.querySelectorAll('[itemscope][itemtype]')].filter(
    (el) =>
      /schema\.org\/(Product|IndividualProduct|ProductGroup)\/?$/i.test(el.getAttribute('itemtype') || '') &&
      // Not a product nested in another (a "related products" entry).
      !(el.parentElement && el.parentElement.closest('[itemscope][itemtype*="schema.org/Product" i]'))
  );
  if (scopes.length === 1) {
    const scope = scopes[0];
    // The product's own name, not the name of something inside it: a
    // breadcrumb's "Home" came first on thomann.de.
    const own = [...scope.querySelectorAll('[itemprop="name"]')].find((el) => el.parentElement && el.parentElement.closest('[itemscope]') === scope);
    const name = text(own) || first(['[itemprop="name"]'], scope);
    if (name) {
      return done('microdata', {
        name,
        audience: audience(name),
        brand: first(['[itemprop="brand"] [itemprop="name"]', '[itemprop="brand"]'], scope),
        priceText: /\d/.test(sitePrice) ? sitePrice : first(['[itemprop="price"]', '[itemprop="lowPrice"]'], scope),
        currency: /\d/.test(sitePrice) ? 'USD' : first(['[itemprop="priceCurrency"]'], scope),
      });
    }
  }

  // ── 4. The big four's own elements ──────────────────────────────────────
  if (onSitePage && siteName) {
    return done('site', {
      name: siteName,
      brand: first(site.brand),
      variants: siteOptions,
      priceText: sitePrice,
      currency: sitePrice ? 'USD' : '',
    });
  }

  // ── 3. Product meta tags ────────────────────────────────────────────────
  const ogType = meta('og:type').toLowerCase();
  const metaPrice = meta('product:price:amount', 'og:price:amount', 'product:sale_price:amount');
  if (ogType === 'product' || ogType === 'og:product' || ogType === 'product.item' || metaPrice) {
    const name = meta('og:title', 'twitter:title') || heading;
    if (name) {
      return done('meta', {
        name,
        audience: audience(name),
        brand: meta('product:brand', 'og:brand'),
        priceText: metaPrice,
        currency: meta('product:price:currency', 'og:price:currency', 'product:sale_price:currency'),
      });
    }
  }

  // ── 5. A suggestion only ────────────────────────────────────────────────
  result.name = heading || meta('og:title') || clean(document.title);
  result.source = result.name ? 'heading' : 'none';
  return result;
}
