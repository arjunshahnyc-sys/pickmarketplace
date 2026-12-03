// End-to-end check of the browser extension (extension/): the real
// extension, loaded into a real Chromium, reading sample store pages and
// asking a real local Pick server.
//
//   node scripts/extension-e2e.mjs            run the checks
//   node scripts/extension-e2e.mjs --shots D  also save popup screenshots to D
//
// Needs Playwright with its Chromium (`npx playwright install chromium`);
// it is not one of the site's dependencies, so this is not part of
// `npm test`. Costs no Serper credits: the server runs with SERPER_REPLAY
// set to strict and only ever reads the answers this script writes for it
// (lib/serperReplay.ts).
//
// What is real: the extension's own files, Chrome's extension APIs, the
// page reading, the popup, the cache, the /api/extension/compare route and
// everything behind it down to the Serper call. What is not: the store
// pages (served from this file under the stores' real addresses) and the
// Serper answers. One thing differs from a shopper's browser: the popup is
// opened as a tab and told which tab to read, with the permission to read
// it granted in the test's copy of the manifest, because a script cannot
// click the toolbar icon. The shipped manifest's activeTab grant is
// Chrome's own behaviour.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildQuery } from '../extension/lib/query.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PICK_E2E_PORT ?? 3917);
const ORIGIN = `http://localhost:${PORT}`;
const shotsAt = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;

// ── Sample store pages ────────────────────────────────────────────────────

const SONY = 'Sony - WH-1000XM5 Wireless Noise-Canceling Over-the-Ear Headphones - Black';
const AIRPODS =
  'Apple AirPods Pro 2 Wireless Earbuds, Active Noise Cancellation, Hearing Aid Feature, Bluetooth Headphones, USB-C Charging';
const TUMBLER = 'Stanley Quencher H2.0 FlowState Tumbler 40 oz';
const GADGET = 'Zzyzx Quantum Widget 9000 Deluxe';
const HOSTILE = 'Owala FreeSip Bottle <img src=x onerror="document.title=\'pwned\'"> 24 oz';

const html = (head, body) => `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;
const ld = (data) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

const PAGES = {
  // Best Buy: published product data, and a visible price that differs
  // from it (the selected colour); the visible one must win.
  'https://www.bestbuy.com/site/sony-wh1000xm5/6505727.p': html(
    `<title>${SONY} - Best Buy</title>` +
      ld({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'BreadcrumbList', itemListElement: [] },
          {
            '@type': 'Product',
            name: SONY,
            brand: { '@type': 'Brand', name: 'Sony' },
            offers: { '@type': 'Offer', price: '399.99', priceCurrency: 'USD' },
          },
        ],
      }),
    `<div class="sku-title"><h1>${SONY}</h1></div><div data-testid="customer-price"><span>$329.99</span></div>`
  ),
  // Amazon: no published data at all, only its own elements.
  'https://www.amazon.com/dp/B0D1XD1ZV3': html(
    '<title>Amazon.com: Apple AirPods Pro 2</title>',
    `<span id="productTitle">  ${AIRPODS}  </span>
     <div id="corePriceDisplay_desktop_feature_div"><span class="a-price"><span class="a-offscreen">$169.00</span><span aria-hidden="true">$169<sup>00</sup></span></span></div>
     <div id="sims"><span class="a-price"><span class="a-offscreen">$19.99</span></span></div>`
  ),
  // A small shop: Open Graph product tags only, priced in pounds.
  'https://shop.example.co.uk/products/stanley-quencher': html(
    `<title>${TUMBLER} | Example Shop</title>
     <meta property="og:type" content="product"><meta property="og:title" content="${TUMBLER} | Example Shop">
     <meta property="og:site_name" content="Example Shop">
     <meta property="product:price:amount" content="44.00"><meta property="product:price:currency" content="GBP">`,
    `<h1>${TUMBLER}</h1>`
  ),
  // A product Pick finds nothing for.
  'https://www.gadgets.example.com/p/widget-9000': html(
    `<title>${GADGET}</title>` + ld({ '@type': 'Product', name: GADGET, offers: [{ '@type': 'Offer', price: 19.5, priceCurrency: 'USD' }] }),
    `<h1>${GADGET}</h1>`
  ),
  // A product whose search has no saved answer: the server reports an outage.
  'https://www.gadgets.example.com/p/outage': html(
    '<title>Outage</title>' + ld({ '@type': 'Product', name: 'Unanswerable Product Name Here', offers: { price: '10', priceCurrency: 'USD' } }),
    '<h1>Unanswerable Product Name Here</h1>'
  ),
  // Microdata, with a name that tries to inject markup into the popup.
  'https://www.bottles.example.com/p/owala': html(
    '<title>Owala</title>',
    `<div itemscope itemtype="https://schema.org/Product">
       <h1 itemprop="name">${HOSTILE.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</h1>
       <div itemprop="offers" itemscope itemtype="https://schema.org/Offer">
         <meta itemprop="priceCurrency" content="USD"><span itemprop="price" content="29.99">$29.99</span>
       </div>
     </div>`
  ),
  // A category page: many products, none of them the page's subject.
  'https://www.walmart.com/browse/headphones': html(
    '<title>Headphones - Walmart.com</title>' +
      ld({
        '@type': 'ItemList',
        itemListElement: ['Alpha Headphones One', 'Beta Headphones Two', 'Gamma Headphones Three'].map((name, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          item: { '@type': 'Product', name, offers: { price: 20 + i, priceCurrency: 'USD' } },
        })),
      }),
    '<h1>Headphones</h1>'
  ),
  // Not a store at all.
  'https://news.example.com/2026/12/02/story': html('<title>Story - Example News</title>', '<h1>City council votes on parking</h1><p>$45 fines.</p>'),
  // Broken published data must not break the reader.
  'https://www.target.com/p/owala-freesip/-/A-123': html(
    '<title>Owala FreeSip : Target</title><script type="application/ld+json">{ not json </script>',
    '<h1 data-test="product-title">Owala FreeSip Insulated Stainless Steel Water Bottle 24 oz</h1><span data-test="product-price">$27.99 - $32.99</span>'
  ),
};

// ── Saved Serper answers ──────────────────────────────────────────────────

const row = (title, source, price, extra = {}) => ({
  title,
  source,
  price,
  link: 'https://www.google.com/search?ibp=oshop&q=x',
  imageUrl: 'https://images.pick-e2e.example/photo.png',
  rating: 4.7,
  ratingCount: 2400,
  productId: String(1000 + Math.floor(Math.random() * 9000)),
  ...extra,
});

const SONY_TITLE = 'Sony WH-1000XM5 Wireless Noise-Canceling Over-the-Ear Headphones';
const ANSWERS = [
  {
    name: SONY,
    host: 'www.bestbuy.com',
    brand: 'Sony',
    shopping: [
      row(`${SONY_TITLE} Black`, 'Best Buy', '$329.99'),
      row(SONY_TITLE, 'Walmart', '$298.00'),
      row(`${SONY_TITLE} - Silver`, 'Target', '$349.99'),
      row(`${SONY_TITLE} Refurbished`, 'Target', '$219.00'),
      row(SONY_TITLE, 'eBay', '$240.00'),
      row(SONY_TITLE, 'Temu', '$45.00'),
      row(`${SONY_TITLE} <b>bold</b>`, "Kohl's", '$339.00'),
      row('Soundcore Space One Wireless Noise-Canceling Over-the-Ear Headphones', 'Walmart', '$79.00', { ratingCount: 8100 }),
    ],
  },
  {
    name: AIRPODS,
    host: 'www.amazon.com',
    shopping: [
      row('Apple AirPods Pro 2 Wireless Earbuds with USB-C', 'Best Buy', '$199.99'),
      row('Apple AirPods Pro 2 Wireless Earbuds', 'Target', '$189.99'),
      row('Apple AirPods Pro 2 Wireless Earbuds', 'Amazon.com', '$169.00'),
    ],
  },
  {
    name: `${TUMBLER} | Example Shop`,
    siteName: 'Example Shop',
    host: 'shop.example.co.uk',
    shopping: [row(TUMBLER, 'Target', '$45.00'), row(TUMBLER, "DICK'S Sporting Goods", '$35.00')],
  },
  { name: GADGET, host: 'www.gadgets.example.com', shopping: [] },
  {
    name: HOSTILE,
    host: 'www.bottles.example.com',
    shopping: [row('Owala FreeSip Bottle 24 oz <script>document.title="pwned"</script>', 'Target', '$27.99')],
  },
  {
    name: 'Owala FreeSip Insulated Stainless Steel Water Bottle 24 oz',
    host: 'www.target.com',
    shopping: [
      row('Owala FreeSip Insulated Stainless Steel Water Bottle 24 oz', 'Target', '$27.99'),
      row('Owala FreeSip Insulated Stainless Steel Water Bottle 24 oz', 'Walmart', '$24.99'),
    ],
  },
  // What the shopper types by hand on the news page.
  { query: 'owala freesip 24 oz', shopping: [row('Owala FreeSip Water Bottle 24 oz', 'Target', '$27.99')] },
];

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])]));
  return value;
}

async function writeAnswers(dir) {
  for (const answer of ANSWERS) {
    // The route collapses whitespace; the query is otherwise sent as built.
    const q = (answer.query ?? buildQuery(answer)).replace(/\s+/g, ' ').trim();
    const body = { q, gl: 'us', hl: 'en', num: 30 };
    const hash = createHash('sha256').update(`shopping|${JSON.stringify(stable(body))}`).digest('hex').slice(0, 24);
    await writeFile(
      join(dir, `shopping-${hash}.json`),
      JSON.stringify({ endpoint: 'shopping', request: body, status: 200, recordedAt: new Date().toISOString(), body: { shopping: answer.shopping } })
    );
  }
}

// ── Harness ───────────────────────────────────────────────────────────────

const failures = [];
let passed = 0;
function check(label, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  ok    ${label}`);
  } else {
    failures.push(label);
    console.log(`  FAIL  ${label}${detail ? `\n        ${detail}` : ''}`);
  }
}
const same = (label, actual, expected) => check(label, actual === expected, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
const has = (label, actual, part) => check(label, String(actual).includes(part), `expected to contain ${JSON.stringify(part)}, got ${JSON.stringify(actual)}`);

async function waitForServer(server) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error('the local Pick server stopped while starting');
    try {
      const res = await fetch(`${ORIGIN}/api/extension/compare?q=`);
      if (res.status === 400) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('the local Pick server did not start in two minutes');
}

async function main() {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const work = await mkdtemp(join(tmpdir(), 'pick-ext-e2e-'));
  const replayDir = join(work, 'replay');
  const extDir = join(work, 'extension');
  await mkdir(replayDir);
  await writeAnswers(replayDir);

  // The test's copy of the extension: the same files, pointed at the local
  // server, allowed to read the sample pages without a toolbar click, and
  // with a do-nothing service worker so the test can find its id.
  await cp(join(root, 'extension'), extDir, { recursive: true, filter: (src) => !src.includes(`${join('extension', 'tests')}`) });
  await writeFile(join(extDir, 'config.js'), `export const PICK_ORIGIN = '${ORIGIN}';\n`);
  const manifest = JSON.parse(await readFile(join(extDir, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['<all_urls>'];
  manifest.background = { service_worker: 'sw-test.js' };
  await writeFile(join(extDir, 'manifest.json'), JSON.stringify(manifest));
  await writeFile(join(extDir, 'sw-test.js'), '');

  const serverLog = [];
  const server = spawn('npx', ['next', 'dev', '-p', String(PORT)], {
    cwd: root,
    detached: true,
    env: {
      ...process.env,
      SERPER_API_KEY: 'e2e-not-a-real-key',
      SERPER_REPLAY: 'strict',
      SERPER_REPLAY_DIR: replayDir,
      AUTH_SECRET: 'e2e-secret-e2e-secret-e2e-secret',
      // Nothing listens here: the usage counter fails quietly, as designed.
      DATABASE_URL: 'postgresql://e2e:e2e@127.0.0.1:1/e2e',
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => serverLog.push(String(d)));
  server.stderr.on('data', (d) => serverLog.push(String(d)));

  let context;
  try {
    await waitForServer(server);
    context = await chromium.launchPersistentContext(join(work, 'profile'), {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1000, height: 700 },
      deviceScaleFactor: shotsAt ? 2 : 1,
      args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
    });
    await context.route(
      (url) => url.protocol === 'https:',
      (route) => {
        const page = PAGES[route.request().url()];
        if (page) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: page });
        return route.abort();
      }
    );

    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(worker.url()).host;

    /** Opens a store page, then the popup on it. Returns what the popup shows. */
    async function popupOn(url, { shot } = {}) {
      const store = await context.newPage();
      if (url.startsWith('chrome:')) await store.goto(url);
      else await store.goto(url, { waitUntil: 'domcontentloaded' });
      const tabId = await worker.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, store.url());
      const popup = await context.newPage();
      await popup.setViewportSize({ width: 360, height: 600 });
      const asked = [];
      const errors = [];
      popup.on('request', (r) => r.url().includes('/api/extension/compare') && asked.push(r.url()));
      popup.on('pageerror', (e) => errors.push(e.message));
      if (process.env.PICK_E2E_DEBUG) {
        popup.on('response', async (r) => r.url().includes('/api/extension/compare') && console.log(JSON.stringify(await r.json().catch(() => null), null, 1)));
      }
      popup.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
      await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
      const settled = () =>
        popup.waitForFunction(() => {
          const status = document.getElementById('status').textContent;
          return status !== 'Reading this page…' && status !== 'Checking prices…';
        });
      await settled();
      const read = () =>
        popup.evaluate(() => {
          const shown = (id) => !document.getElementById(id).hidden;
          const text = (id) => document.getElementById(id).textContent.trim();
          const rows = (id) =>
            [...document.querySelectorAll(`#${id} li`)].map((li) => ({
              store: li.querySelector('.offer-store')?.textContent,
              title: li.querySelector('.offer-title')?.textContent ?? '',
              price: li.querySelector('.offer-price')?.textContent,
              tags: li.querySelector('.offer-tags')?.textContent ?? '',
              href: li.querySelector('a')?.href,
            }));
          return {
            pageShown: shown('page'),
            pageName: text('page-name'),
            pagePrice: text('page-price'),
            query: document.getElementById('query').value,
            status: text('status'),
            statusIsError: document.getElementById('status').classList.contains('error'),
            verdictShown: shown('verdict'),
            head: text('verdict-head'),
            sub: text('verdict-sub'),
            button: shown('verdict-link') ? { text: text('verdict-link'), href: document.getElementById('verdict-link').href } : null,
            offersTitle: shown('offers') ? text('offers-title') : null,
            offers: rows('offers-list'),
            twins: shown('twins') ? rows('twins-list') : [],
            foot: shown('foot') ? { note: text('foot-note'), href: document.getElementById('foot-link').href } : null,
            more: shown('more') ? { text: text('more-summary'), open: document.getElementById('more').open } : null,
            lead: shown('lead') ? rows('lead-list') : [],
            image: shown('verdict-image') ? document.getElementById('verdict-image').getAttribute('src') : null,
            injected: document.querySelectorAll('img[src="x"], script:not([src]), b').length,
            title: document.title,
          };
        });
      const view = await read();
      if (shot && shotsAt) {
        const height = await popup.evaluate(() => document.documentElement.scrollHeight);
        await popup.setViewportSize({ width: 360, height: Math.max(200, height) });
        await popup.screenshot({ path: join(shotsAt, `${shot}.png`) });
      }
      return { view, asked, errors, popup, store, read, settled, storeTitle: () => store.title() };
    }

    // 1. A cheaper trusted store exists.
    console.log('\nBest Buy product page (published data + visible price)');
    {
      const { view, asked, errors, popup, store } = await popupOn('https://www.bestbuy.com/site/sony-wh1000xm5/6505727.p', { shot: 'cheaper-elsewhere' });
      same('reads the product name', view.pageName, SONY);
      same('uses the visible price, not the published one', view.pagePrice, '$329.99 on bestbuy.com');
      same('searches for the short name', view.query, 'Sony WH-1000XM5 Wireless Noise-Canceling Over-the-Ear Headphones');
      same('asks Pick exactly once', asked.length, 1);
      same('headline is the saving at the cheapest trusted store', view.head, '$31.99 less at Walmart');
      has('explains both prices', view.sub, 'Walmart has it for $298.00. This page: $329.99.');
      same('button goes to the store through Pick', view.button?.text, 'See it at Walmart');
      has('button link is on Pick', view.button?.href ?? '', `${ORIGIN}/`);
      const stores = view.offers.map((o) => o.store);
      check('never lists the possible-scam seller', !stores.includes('Temu'), stores.join(', '));
      check('lists this site, marked as such', view.offers.some((o) => o.store === 'Best Buy' && o.tags.includes('This site')), JSON.stringify(view.offers));
      check('labels the marketplace listing', view.offers.some((o) => o.store === 'eBay' && /Marketplace/.test(o.tags) && /Condition not stated/.test(o.tags)), JSON.stringify(view.offers));
      check('every listing links out over http(s)', view.offers.every((o) => /^https?:\/\//.test(o.href ?? '')), JSON.stringify(view.offers));
      check('shows a cheaper lookalike', view.twins.some((t) => /Soundcore/.test(t.title) && t.price === '$79.00'), JSON.stringify(view.twins));
      same('folds the other listings behind one line', view.more?.text, 'Show 4 more stores and 1 cheaper lookalike');
      same('opens with that line closed', view.more?.open, false);
      await popup.click('#more-summary');
      check('one click shows the other stores', await popup.isVisible('#offers-list li'));
      check('and the lookalikes', await popup.isVisible('#twins-list li'));
      has('says prices are before shipping and tax', view.foot?.note ?? '', 'before shipping and tax');
      has('links to the full results on Pick', view.foot?.href ?? '', `${ORIGIN}/?q=Sony`);
      same('draws store text as text, never as markup', view.injected, 0);
      same('no errors in the popup', errors.join(' | '), '');
      await popup.close();
      await store.close();
    }

    // 2. Reopening costs nothing.
    console.log('\nSame page again (cache)');
    {
      const { view, asked, popup, store } = await popupOn('https://www.bestbuy.com/site/sony-wh1000xm5/6505727.p');
      same('asks Pick nothing the second time', asked.length, 0);
      same('still shows the answer', view.head, '$31.99 less at Walmart');
      await popup.close();
      await store.close();
    }

    // 3. The page already has the best price.
    console.log('\nAmazon product page (its own elements only)');
    {
      const { view, asked, errors, popup, store } = await popupOn('https://www.amazon.com/dp/B0D1XD1ZV3', { shot: 'good-price' });
      same('reads the trimmed product title', view.pageName, AIRPODS);
      same('reads the main price, not a recommendation strip', view.pagePrice, '$169.00 on amazon.com');
      same('searches for the name before the first comma', view.query, 'Apple AirPods Pro 2 Wireless Earbuds');
      same('asks once', asked.length, 1);
      same('says it is a good price', view.head, 'This is a good price');
      has('names the next trusted store', view.sub, 'Target at $189.99');
      same('offers no button to a dearer store', view.button, null);
      same('shows no picture of a dearer listing', view.image, null);
      same('no errors in the popup', errors.join(' | '), '');
      await popup.close();
      await store.close();
    }

    // 4. Another currency: a price is shown, no saving is claimed.
    console.log('\nUK shop (Open Graph tags, pounds)');
    {
      const { view, popup, store } = await popupOn('https://shop.example.co.uk/products/stanley-quencher', { shot: 'price-only' });
      same('strips the shop name from the search', view.query, TUMBLER);
      same('does not show a pound price as dollars', view.pagePrice, 'shop.example.co.uk');
      same('shows the cheapest trusted price', view.head, "$35.00 at DICK'S Sporting Goods");
      check('claims no saving', !/less at/.test(view.head));
      await popup.close();
      await store.close();
    }

    // 5. Nothing found.
    console.log('\nProduct Pick has nothing for');
    {
      const { view, asked, popup, store } = await popupOn('https://www.gadgets.example.com/p/widget-9000');
      same('reads a numeric published price', view.pagePrice, '$19.50 on gadgets.example.com');
      same('asks once', asked.length, 1);
      same('says no prices were found', view.head, 'No prices found');
      same('shows no fold line over nothing', view.more, null);
      same('lists nothing', view.offers.length, 0);
      await popup.close();
      await store.close();
    }

    // 6. Outage, then a retry by hand.
    console.log('\nPick is down for this search');
    {
      const { view, popup, store } = await popupOn('https://www.gadgets.example.com/p/outage', { shot: 'outage' });
      same('shows an error, not "no results"', view.statusIsError, true);
      has('explains the outage', view.status, 'could not reach its price sources');
      same('shows no verdict', view.verdictShown, false);
      has('still links to Pick', view.foot?.href ?? '', `${ORIGIN}/?q=`);
      await popup.close();
      await store.close();
    }

    // 7. Hostile text from the page and from the search results.
    console.log('\nMarkup in a product name');
    {
      const { view, errors, popup, store, storeTitle } = await popupOn('https://www.bottles.example.com/p/owala');
      same('shows the name as written', view.pageName, HOSTILE);
      same('injects nothing into the popup', view.injected, 0);
      same('runs nothing in the popup', view.title, 'Pick');
      same('changes nothing on the store page', await storeTitle(), 'Owala');
      check('drew the answer', view.verdictShown, JSON.stringify(view));
      same('no errors in the popup', errors.join(' | '), '');
      await popup.close();
      await store.close();
    }

    // 8. Pages that are not product pages: nothing is asked.
    console.log('\nPages that are not product pages');
    for (const [label, url] of [
      ['category page', 'https://www.walmart.com/browse/headphones'],
      ['news article', 'https://news.example.com/2026/12/02/story'],
    ]) {
      const { view, asked, popup, store } = await popupOn(url, { shot: label === 'news article' ? 'not-a-product' : null });
      same(`${label}: asks Pick nothing`, asked.length, 0);
      has(`${label}: says so`, view.status, 'does not look like a product page');
      same(`${label}: shows no verdict`, view.verdictShown, false);
      if (label === 'news article') {
        // The shopper can still search by hand, and Enter works.
        await popup.fill('#query', '  owala   freesip 24 oz ');
        await popup.press('#query', 'Enter');
        await popup.waitForFunction(() => !document.getElementById('verdict').hidden);
        same('a typed search asks once', asked.length, 1);
        has('a typed search is sent tidied', decodeURIComponent(asked[0]), 'q=owala freesip 24 oz');
        const after = await popup.evaluate(() => document.getElementById('verdict-head').textContent);
        same('a typed search shows a price', after, '$27.99 at Target');
        // An empty search asks nothing.
        await popup.fill('#query', ' ');
        await popup.press('#query', 'Enter');
        await popup.waitForFunction(() => document.getElementById('status').classList.contains('error'));
        same('an empty search asks nothing', asked.length, 1);
      }
      await popup.close();
      await store.close();
    }

    // 9. Broken published data, and a price range.
    console.log('\nTarget page with malformed data and a price range');
    {
      const { view, errors, popup, store } = await popupOn('https://www.target.com/p/owala-freesip/-/A-123');
      same('falls back to the page elements', view.pageName, 'Owala FreeSip Insulated Stainless Steel Water Bottle 24 oz');
      same('takes the low end of a range', view.pagePrice, '$27.99 on target.com');
      same('finds the cheaper store', view.head, '$3.00 less at Walmart');
      same('no errors in the popup', errors.join(' | '), '');
      await popup.close();
      await store.close();
    }

    // 10. A page Chrome will not let extensions read.
    console.log("\nChrome's own page");
    {
      const { view, asked, errors, popup, store } = await popupOn('chrome://version/');
      same('asks Pick nothing', asked.length, 0);
      has('says it cannot read the page', view.status, 'cannot read this page');
      same('no errors in the popup', errors.join(' | '), '');
      await popup.close();
      await store.close();
    }

    // 11. The shipped manifest asks for nothing it does not use.
    console.log('\nShipped manifest');
    {
      const shipped = JSON.parse(await readFile(join(root, 'extension', 'manifest.json'), 'utf8'));
      same('manifest version 3', shipped.manifest_version, 3);
      same('permissions', JSON.stringify(shipped.permissions), '["activeTab","scripting","storage"]');
      same('reaches only Pick', JSON.stringify(shipped.host_permissions), '["https://pickmarketplace.app/*"]');
      same('runs nothing on page load', shipped.content_scripts, undefined);
      same('runs nothing in the background', shipped.background, undefined);
      const config = await readFile(join(root, 'extension', 'config.js'), 'utf8');
      has('shipped config points at the real site', config, "'https://pickmarketplace.app'");
    }
  } catch (error) {
    failures.push(`crashed: ${error.stack ?? error}`);
    console.log(serverLog.join('').split('\n').slice(-40).join('\n'));
  } finally {
    await context?.close().catch(() => {});
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      server.kill('SIGTERM');
    }
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exitCode = 1;
  }
}

main();
