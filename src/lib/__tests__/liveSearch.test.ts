// Live search keeps every real offer it is handed. A 2026-09-22 capture of
// 50 queries (eval/runs) lost real listings in two places before ranking:
// the relevance filter (a title that abbreviates, or a query with filler
// words) and the dedup step (keyed on the title alone, so a second store
// selling under the same title vanished). Target's internal endpoint was
// removed the same week; Google Shopping is the only source.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isRelevantResult,
  isResaleAnswer,
  isResaleSource,
  MAX_RESALE_RETRIES,
  NEW_ITEMS_FILTER,
  resaleShare,
  trustedStoreCount,
} from '../scrapers';
import { performLiveSearch } from '../searchService';

describe('relevance filter', () => {
  it('keeps titles that abbreviate what the query spells out', () => {
    expect(isRelevantResult('Apple Airpods 4 Anc Bluetooth Earbuds W/ Charging Case White', 'airpods 4 with active noise cancellation')).toBe(true);
    expect(isRelevantResult('Galanz Retro Compact Refrigerator', 'galanz retro mini fridge 3.1 cu ft')).toBe(true);
  });

  it('keeps a title carrying the query model number', () => {
    expect(isRelevantResult('K87 Tee - Navy - S', 'carhartt k87 pocket t-shirt')).toBe(true);
    expect(isRelevantResult('Sony WH1000XM5/B Wireless Headphones', 'sony wh-1000xm5')).toBe(true);
  });

  it('does not let filler words such as "edition" sink a title', () => {
    expect(isRelevantResult('Principles of Economics', 'mankiw principles of economics 10th edition')).toBe(true);
  });

  it('still drops unrelated titles', () => {
    expect(isRelevantResult('Stanley Quencher H2.0 Tumbler 40 oz', 'sony wh-1000xm5')).toBe(false);
    expect(isRelevantResult('Bluetooth Speaker Waterproof Portable', 'airpods 4 with active noise cancellation')).toBe(false);
  });

  it('does not treat a size or an ordinal as a model number', () => {
    // "16oz" and "4th" are not model numbers: a title must still share words.
    expect(isRelevantResult('Insulated Water Bottle 16oz', 'cerave moisturizing cream 16oz')).toBe(false);
  });
});

describe('performLiveSearch', () => {
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    (globalThis as { __pickSearchCache?: Map<string, unknown> }).__pickSearchCache?.clear();
    vi.stubEnv('SERPER_API_KEY', 'test-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        calls.push(url);
        const item = (source: string, price: string) => ({
          title: 'CeraVe Moisturizing Cream with Pump',
          source,
          price,
          link: 'https://www.google.com/search?ibp=oshop&q=cerave',
          imageUrl: '',
        });
        return new Response(
          JSON.stringify({
            shopping: [item('Walmart', '$17.97'), item('T.J.Maxx', '$12.99'), item('Walmart', '$17.97')],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('keeps two stores that share a title and drops only exact repeats', async () => {
    const data = await performLiveSearch('cerave moisturizing cream');
    const offers = data.results.map((p) => `${p.retailer} ${p.price}`).sort();
    expect(offers).toEqual(['T.J.Maxx 12.99', 'Walmart 17.97']);
  });

  it('asks Google Shopping only: no request goes to a retailer site', async () => {
    await performLiveSearch('cerave moisturizing cream');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe('https://google.serper.dev/shopping');
  });
});

// Google answers one search either with stores or with its resale page
// (eBay and Mercari sellers, often of other products). Seen on 2026-12-17:
// "Nintendo Switch OLED" came back as 32 resale rows out of 40 on about
// every second call.
describe('resale answers', () => {
  const Q = 'nintendo switch oled';
  const row = (source: string, title = 'Nintendo Switch OLED Console') => ({
    title,
    source,
    price: '$319.99',
    link: 'https://www.google.com/search?ibp=oshop&q=switch',
    imageUrl: '',
  });
  const STORES = ['Best Buy', 'Target', 'Walmart', 'GameStop', "Kohl's"];
  /** `n` rows spread over the first `kinds` trusted stores. */
  const stores = (n: number, kinds = STORES.length) =>
    Array.from({ length: n }, (_, i) => row(STORES[i % kinds], `Nintendo Switch OLED Console ${i}`));
  const resale = (n: number) =>
    Array.from({ length: n }, (_, i) => row(i % 2 ? 'Mercari' : `eBay - seller${i}`, `Nintendo Switch OLED used lot ${i}`));

  let answers: unknown[][] = [];
  const bodies: Array<Record<string, unknown>> = [];
  const clearCache = () => (globalThis as { __pickSearchCache?: Map<string, unknown> }).__pickSearchCache?.clear();

  beforeEach(() => {
    bodies.length = 0;
    clearCache();
    vi.stubEnv('SERPER_API_KEY', 'test-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body ?? '{}')));
        const shopping = answers.length > 1 ? answers.shift() : answers[0];
        return new Response(JSON.stringify({ shopping }), { status: 200, headers: { 'content-type': 'application/json' } });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('knows a second-hand marketplace by the seller name Google gives', () => {
    for (const name of ['eBay', 'eBay - thegodofgaming', 'Mercari', 'mercari.com', 'Poshmark', 'Whatnot', ' Depop ']) {
      expect(isResaleSource(name), name).toBe(true);
    }
    for (const name of ['GameStop', 'Best Buy', 'Walmart - Console Replay', 'eBags', 'Mercari Coffee Co', 'StockX', '', undefined, 7]) {
      expect(isResaleSource(name), String(name)).toBe(false);
    }
  });

  it('counts the trusted stores an answer names for the search', () => {
    expect(trustedStoreCount(stores(10), Q)).toBe(5);
    expect(trustedStoreCount(stores(10, 2), Q)).toBe(2);
    expect(trustedStoreCount(resale(10), Q)).toBe(0);
    // A trusted store selling something else is not a store for this search.
    expect(trustedStoreCount([row('Best Buy', 'Nintendo Wii Console Bundle'), row('Target', 'Sony PlayStation 5')], Q)).toBe(0);
    // A seller on a marketplace is not the marketplace.
    expect(trustedStoreCount([row('Walmart - Console Replay')], Q)).toBe(0);
    expect(trustedStoreCount(null, Q)).toBe(0);
  });

  it('calls an answer a resale answer only when it is mostly resale and short of trusted stores', () => {
    expect(resaleShare([...resale(30), ...stores(10)])).toBe(0.75);
    expect(resaleShare([])).toBe(0);
    expect(resaleShare(null)).toBe(0);
    expect(isResaleAnswer([...resale(36), ...stores(4, 2)], Q)).toBe(true);
    expect(isResaleAnswer(resale(40), Q)).toBe(true);
    // Mostly resale rows under three real stores is that product's ordinary
    // answer ("Instant Pot Duo 6 Quart"): asking again buys nothing.
    expect(isResaleAnswer([...resale(30), ...stores(10, 3)], Q)).toBe(false);
    // A third of the rows from eBay is an ordinary answer.
    expect(isResaleAnswer([...resale(13), ...stores(27, 1)], Q)).toBe(false);
    // A rare product with three sellers, two of them on eBay, is not asked for again.
    expect(isResaleAnswer([...resale(2), ...stores(1)], Q)).toBe(false);
  });

  it('asks for new items only', async () => {
    answers = [stores(40)];
    await performLiveSearch(Q);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ q: Q, gl: 'us', tbs: NEW_ITEMS_FILTER });
  });

  it('asks again after a resale answer and uses the answer with stores', async () => {
    answers = [[...resale(36), ...stores(4, 2)], stores(40)];
    const data = await performLiveSearch(Q);
    expect(bodies).toHaveLength(2);
    expect(data.results).toHaveLength(40);
    expect(data.results.some((p) => /ebay|mercari/i.test(p.retailer))).toBe(false);
  });

  it('gives up after two more calls and keeps the answer with the most trusted stores', async () => {
    answers = [resale(40), [...resale(30), ...stores(10, 2)], [...resale(36), ...stores(4, 1)]];
    const data = await performLiveSearch(Q);
    expect(bodies).toHaveLength(1 + MAX_RESALE_RETRIES);
    expect(data.results.filter((p) => !/ebay|mercari/i.test(p.retailer))).toHaveLength(10);
  });

  it('does not ask again for an ordinary answer, a short one, or one with enough stores', async () => {
    for (const answer of [[...resale(10), ...stores(30)], resale(5), [...resale(30), ...stores(10, 3)]]) {
      clearCache();
      bodies.length = 0;
      answers = [answer];
      await performLiveSearch(Q);
      expect(bodies).toHaveLength(1);
    }
  });

  it('keeps the first answer when the repeat fails', async () => {
    answers = [[...resale(36), ...stores(4, 2)]];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body ?? '{}')));
        if (bodies.length > 1) return new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 });
        return new Response(JSON.stringify({ shopping: answers[0] }), { status: 200 });
      })
    );
    const data = await performLiveSearch(Q);
    expect(bodies).toHaveLength(2);
    expect(data.allSourcesFailed).toBe(false);
    expect(data.results).toHaveLength(40);
  });
});
