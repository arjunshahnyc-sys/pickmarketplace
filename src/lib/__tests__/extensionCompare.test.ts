// The extension popup's answer (lib/extensionCompare.ts) and the route
// that serves it. The popup announces `best` as a saving against the page
// the shopper is on, so what may become `best` is the thing to pin: only a
// verified store's new listing of the searched item.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { buildExtensionCompare, searchPageUrl, UNUSUALLY_LOW_LABEL } from '../extensionCompare';
import type { Product } from '../types';

// The route counts a search in the database after it answers; neither the
// database nor Next's request scope exists here.
vi.mock('../dailyStats', () => ({ bumpStat: vi.fn(async () => {}) }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: vi.fn() }));

const ORIGIN = 'https://pickmarketplace.app';
const NOW = '2026-12-02T19:00:00.000Z';

function listing(retailer: string, price: number, extra: Partial<Product> = {}): Product {
  return {
    name: 'Sony WH-1000XM5 Wireless Noise Canceling Headphones',
    price,
    image: 'https://img.example/x.jpg',
    retailer,
    url: `https://www.${retailer.toLowerCase().replace(/[^a-z]/g, '')}.com/p/1`,
    rating: 4.7,
    reviewCount: 1200,
    currency: 'USD',
    sourceMarket: 'US',
    ...extra,
  };
}

const QUERY = 'sony wh-1000xm5';

describe('buildExtensionCompare', () => {
  it('best is the cheapest new listing at a verified store', () => {
    const out = buildExtensionCompare(
      QUERY,
      [listing('Best Buy', 329.99), listing('Walmart', 298), listing('Target', 349.99)],
      ORIGIN,
      NOW
    );
    expect(out.match).toBe('same-item');
    expect(out.best?.store).toBe('Walmart');
    expect(out.best?.price).toBe(298);
    expect(out.best?.trust).toBe('verified');
    expect(out.best?.condition).toBeNull();
    expect(out.offers.map((o) => o.store)).toEqual(['Best Buy', 'Target']);
  });

  it('never calls a refurbished or marketplace listing the best price, however cheap', () => {
    const out = buildExtensionCompare(
      QUERY,
      [
        listing('Best Buy', 329.99),
        listing('Walmart', 319),
        listing('Target', 249, { name: 'Sony WH-1000XM5 Wireless Noise Canceling Headphones Refurbished' }),
        listing('eBay', 240, { url: 'https://www.ebay.com/itm/1' }),
      ],
      ORIGIN,
      NOW
    );
    expect(out.best?.store).toBe('Walmart');
    const target = out.offers.find((o) => o.store === 'Target');
    expect(target?.condition).toBe('Refurbished');
    const ebay = out.offers.find((o) => o.store === 'eBay');
    expect(ebay?.trust).toBe('marketplace');
    expect(ebay?.condition).toBe('Condition not stated');
    // Units known not to be new come after every other listing.
    expect(out.offers[out.offers.length - 1].store).toBe('Target');
  });

  // 2026-12-02: Google listed Target's Certified Refurbished pair ($189.99)
  // under a title that did not say so, and the popup announced it as
  // "$210.00 less at Target". These are that search's prices.
  it('holds back a verified store price that sits under the refurbished units', () => {
    const out = buildExtensionCompare(
      QUERY,
      [
        listing('Walmart', 399.99),
        listing('Best Buy', 349),
        listing('Target', 189.99),
        listing("Lowe's", 287.99),
        listing('JCPenney', 298.99),
        listing('Techable', 199.99, {
          name: 'Refurbished Sony WH-1000XM5 Noise Cancelling Over Ear Headphones',
          url: 'https://techable.com/p/1',
        }),
      ],
      ORIGIN,
      NOW
    );
    expect(out.best).toMatchObject({ store: "Lowe's", price: 287.99, condition: null });
    const target = out.offers.find((o) => o.store === 'Target');
    expect(target).toMatchObject({ price: 189.99, condition: UNUSUALLY_LOW_LABEL });
  });

  it('holds back a price far under every other verified store, with no refurbished unit in sight', () => {
    const out = buildExtensionCompare(
      QUERY,
      [listing('Walmart', 399.99), listing('Best Buy', 349), listing('Target', 189.99), listing("Lowe's", 287.99)],
      ORIGIN,
      NOW
    );
    expect(out.best?.store).toBe("Lowe's");
    expect(out.offers.find((o) => o.store === 'Target')?.condition).toBe(UNUSUALLY_LOW_LABEL);
  });

  it('keeps an ordinary sale price as the best price', () => {
    // 20% under the next store, and above the refurbished unit.
    const out = buildExtensionCompare(
      QUERY,
      [
        listing('Walmart', 399.99),
        listing('Best Buy', 349),
        listing('Target', 279.99),
        listing('Techable', 199.99, { name: 'Refurbished Sony WH-1000XM5 Headphones', url: 'https://techable.com/p/1' }),
      ],
      ORIGIN,
      NOW
    );
    expect(out.best).toMatchObject({ store: 'Target', price: 279.99, condition: null });
  });

  // 2026-12-02: the WH-1000XM6 was $348 at Best Buy, Adorama and Macy's,
  // with dearer open-box and bundle listings around it.
  it('never holds back a price that verified stores agree on', () => {
    const out = buildExtensionCompare(
      QUERY,
      [
        listing('Best Buy', 348),
        listing('Adorama', 348),
        listing("Macy's", 348),
        listing("Lowe's", 399.99),
        listing('Walmart', 458),
        listing('Techable', 379, { name: 'Sony WH-1000XM5 Headphones Open Box', url: 'https://techable.com/p/1' }),
      ],
      ORIGIN,
      NOW
    );
    expect(out.best).toMatchObject({ price: 348, condition: null });
    expect([out.best, ...out.offers].filter((o) => o?.condition === UNUSUALLY_LOW_LABEL)).toEqual([]);
  });

  it('does not hold back a low price when only one other verified store lists the item', () => {
    const out = buildExtensionCompare(QUERY, [listing('Best Buy', 349), listing('Target', 229.99)], ORIGIN, NOW);
    expect(out.best?.store).toBe('Target');
  });

  it('drops possible-scam sellers and prices flagged as far below verified stores', () => {
    const out = buildExtensionCompare(
      QUERY,
      [
        listing('Best Buy', 329.99),
        listing('Walmart', 319),
        listing('Temu', 45, { url: 'https://www.temu.com/x' }),
        listing('Bobs Bargain Bin', 60, { url: 'https://bobsbargainbin.example/x' }),
      ],
      ORIGIN,
      NOW
    );
    const stores = [out.best?.store, ...out.offers.map((o) => o.store)];
    expect(stores).not.toContain('Temu');
    expect(stores).not.toContain('Bobs Bargain Bin');
    expect(out.best?.store).toBe('Walmart');
  });

  it('shows one listing per store and caps the list', () => {
    const many = ['Best Buy', 'Walmart', 'Target', 'Amazon', 'Costco', "Kohl's", 'Staples', 'Newegg'].map((s, i) =>
      listing(s, 300 + i)
    );
    const out = buildExtensionCompare(QUERY, [...many, listing('Best Buy', 350)], ORIGIN, NOW);
    const stores = [out.best!.store, ...out.offers.map((o) => o.store)];
    expect(new Set(stores).size).toBe(stores.length);
    expect(out.offers.length).toBeLessThanOrEqual(5);
  });

  it('links to Pick for signed links and keeps only http(s) store links', () => {
    const out = buildExtensionCompare(
      QUERY,
      [
        listing('Best Buy', 329.99, { itemUrl: '/item?pid=1&s=abc' }),
        listing('Walmart', 335, { clickUrl: '/api/out?pid=2' }),
        listing('Target', 340, { url: 'javascript:alert(1)' }),
        listing('Staples', 345, { itemUrl: '//evil.example/x' }),
      ],
      ORIGIN,
      NOW
    );
    expect(out.best?.link).toBe('https://pickmarketplace.app/item?pid=1&s=abc');
    const links = Object.fromEntries(out.offers.map((o) => [o.store, o.link]));
    expect(links.Walmart).toBe('https://pickmarketplace.app/api/out?pid=2');
    expect(links.Target).toBeUndefined();
    expect(links.Staples).toBe('https://www.staples.com/p/1');
  });

  it('leaves out other currencies, fallback cards and non-https images', () => {
    const out = buildExtensionCompare(
      QUERY,
      [
        listing('Best Buy', 329.99, { image: 'http://img.example/x.jpg' }),
        listing('Walmart', 100, { currency: 'GBP' }),
        listing('Target', 90, { isFallback: true }),
      ],
      ORIGIN,
      NOW
    );
    const all = [out.best, ...out.offers].filter(Boolean);
    expect(all.map((o) => o!.store)).toEqual(['Best Buy']);
    expect(all[0]!.image).toBe('');
  });

  it('claims no best price when it cannot tell which listings are the item', () => {
    // No listing is well reviewed, so no cluster can be the searched item.
    const out = buildExtensionCompare(
      QUERY,
      [listing('Best Buy', 329.99, { reviewCount: 0, rating: undefined }), listing('eBay', 100, { reviewCount: 0, rating: undefined, url: 'https://www.ebay.com/itm/1' })],
      ORIGIN,
      NOW
    );
    expect(out.match).toBe('closest');
    expect(out.best).toBeNull();
    expect(out.offers.map((o) => o.store)).toEqual(['Best Buy']);
  });

  it('answers none for an empty result set', () => {
    const out = buildExtensionCompare(QUERY, [], ORIGIN, NOW);
    expect(out).toMatchObject({ match: 'none', best: null, offers: [], twins: [] });
    expect(out.searchUrl).toBe('https://pickmarketplace.app/?q=sony%20wh-1000xm5');
    expect(out.checkedAt).toBe(NOW);
  });

  it('builds the search link safely', () => {
    expect(searchPageUrl(ORIGIN, ' a&b=c #d ')).toBe('https://pickmarketplace.app/?q=a%26b%3Dc%20%23d');
  });
});

describe('GET /api/extension/compare', () => {
  let calls = 0;

  beforeEach(() => {
    calls = 0;
    (globalThis as { __pickSearchCache?: Map<string, unknown> }).__pickSearchCache?.clear();
    (globalThis as { __pickRateLimitBuckets?: Map<string, unknown> }).__pickRateLimitBuckets?.clear();
    vi.stubEnv('SERPER_API_KEY', 'test-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        const item = (source: string, price: string) => ({
          title: 'Sony WH-1000XM5 Wireless Noise Canceling Headphones',
          source,
          price,
          link: 'https://www.google.com/search?ibp=oshop&q=sony',
          imageUrl: 'https://img.example/x.jpg',
          rating: 4.7,
          ratingCount: 900,
        });
        return new Response(JSON.stringify({ shopping: [item('Best Buy', '$329.99'), item('Walmart', '$298.00')] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function ask(q: string, ip = '1.2.3.4') {
    const { GET } = await import('../../app/api/extension/compare/route');
    return GET(
      new NextRequest(`http://localhost:3000/api/extension/compare?q=${encodeURIComponent(q)}`, {
        headers: { 'x-forwarded-for': ip },
      })
    );
  }

  it('answers with the best price, uncacheable and unindexed', async () => {
    const res = await ask('sony wh-1000xm5');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const body = await res.json();
    expect(body.best).toMatchObject({ store: 'Walmart', price: 298 });
    expect(body.searchUrl).toBe('http://localhost:3000/?q=sony%20wh-1000xm5');
  });

  it('pays for one search however the same product is asked for', async () => {
    await ask('sony wh-1000xm5');
    await ask('  Sony   WH-1000XM5 ');
    await ask('sony wh-1000xm5');
    expect(calls).toBe(1);
  });

  it('rejects an empty, one-letter or oversized query without searching', async () => {
    for (const q of ['', ' ', 'a', 'x'.repeat(201)]) {
      const res = await ask(q);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('bad-query');
    }
    expect(calls).toBe(0);
  });

  it('shares the search rate limit and says when to retry', async () => {
    let last: Response | undefined;
    for (let i = 0; i < 21; i += 1) last = await ask(`sony wh-1000xm5 ${i}`, '9.9.9.9');
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0);
    const body = await last!.json();
    expect(body.error).toBe('rate-limited');
    expect(body.searchUrl).toContain('/?q=');
    expect(calls).toBe(20);
  });

  it('reports an outage as unavailable, not as no results', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const res = await ask('sony wh-1000xm5');
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('unavailable');
  });
});
