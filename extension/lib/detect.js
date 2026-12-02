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
  const heading = first(['h1']);
  const result = {
    isProduct: false,
    source: 'none',
    name: '',
    brand: '',
    priceText: '',
    currency: '',
    siteName: meta('og:site_name'),
    host,
  };
  const done = (source, fields) => Object.assign(result, fields, { isProduct: true, source });

  // ── 1. JSON-LD ──────────────────────────────────────────────────────────
  const isType = (node, wanted) => {
    const types = [].concat(node['@type'] || []);
    return types.some((t) => typeof t === 'string' && wanted.includes(t.replace(/^https?:\/\/schema\.org\//i, '')));
  };
  const products = [];
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) {
      node.forEach((child) => walk(child, depth + 1));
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
      const price = offer.price ?? offer.lowPrice ?? spec.price;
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
  const fromNode = (node) => {
    const variant = [].concat(node.hasVariant || [])[0];
    const price =
      offerPrice(node.offers, 0) || (variant && typeof variant === 'object' ? offerPrice(variant.offers, 0) : null) || {};
    return {
      name: named(node.name),
      brand: named(node.brand),
      priceText: price.priceText || '',
      currency: price.currency || '',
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
      price: ['[data-test="product-price"]'],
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

  if (fromLd) {
    // On the big four, the price on screen wins (it follows the selected
    // option); currency is then whatever the store shows, which is dollars.
    const visible = /\d/.test(sitePrice);
    return done('jsonld', {
      name: fromLd.name,
      brand: fromLd.brand,
      priceText: visible ? sitePrice : fromLd.priceText,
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
    const name = first(['[itemprop="name"]'], scope);
    if (name) {
      return done('microdata', {
        name,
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
