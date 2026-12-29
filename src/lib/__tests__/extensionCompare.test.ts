// The extension popup's answer (lib/extensionCompare.ts) and the route
// that serves it. The popup announces `best` as a saving against the page
// the shopper is on, so what may become `best` is the thing to pin: only a
// verified store's new listing of the searched item.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  buildConfirmedExtensionCompare,
  buildExtensionCompare,
  audiences,
  listConfirms,
  namesTheSearch,
  namesTheSearchInFull,
  notTheItemAlone,
  otherAudience,
  searchPageUrl,
  siblingModelPhrase,
  UNCONFIRMED_LABEL,
  UNUSUALLY_LOW_LABEL,
} from '../extensionCompare';
import { parseOfferList } from '../exactItem';
import type { Product } from '../types';

// The route counts a search in the database after it answers; neither the
// database nor Next's request scope exists here.
vi.mock('../dailyStats', () => ({ bumpStat: vi.fn(async () => {}) }));
// The paid lookup behind the route's confirmation step. Each test says what
// Google's list of stores answers.
const lookup = vi.hoisted(() => ({ answer: null as unknown, calls: 0 }));
vi.mock('../exactOffers', () => ({
  fetchOfferListJson: vi.fn(async () => {
    lookup.calls += 1;
    return lookup.answer;
  }),
}));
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

// Google's list of stores for a product, as Serper /product answers.
function offerList(title: string, offers: Array<[source: string, price: string, extra?: Record<string, unknown>]>) {
  return {
    product: { title },
    offers: offers.map(([source, price, extra]) => ({
      source,
      price,
      title,
      link: `https://www.${source.toLowerCase().replace(/[^a-z]/g, '')}.com/p/1`,
      details: ['In stock online'],
      ...extra,
    })),
  };
}

describe('notTheItemAlone', () => {
  // Every title here was announced as the best price of the searched item on 2026-12-03.
  it.each([
    ['sony wh-1000xm5', 'Sony WH 1000XM5 Noise Canceling Wireless Over Ear Headphones Silver 2 Year Repair and Replace Protection Plan'],
    ['sony wf-1000xm5', 'Sony WF-1000XM5 Truly Wireless Noise Canceling Earbuds Bundle'],
    ['bose quietcomfort ultra headphones 2nd gen', 'Bose QuietComfort Ultra 2nd Gen Noise Cancelling Headphones with AirTag 2nd Gen'],
    ['apple ipad 11-inch a16 128gb', 'Package - Apple - 11-inch iPad A16 chip with Wi-Fi - 128GB - Blue and Pencil (USB-C)'],
    ['keurig k-mini', 'Keurig K-Mini Mate Single Serve K-Cup Pod Coffee Maker'],
    ['keurig k-mini', 'Keurig K-Mini Go Single Serve K-Cup Pod Coffee Maker'],
    ['samsung galaxy buds3 pro', 'Samsung Galaxy Buds3 FE'],
    ['samsung galaxy buds3 pro', 'Samsung Galaxy Buds3'],
    ['ninja air fryer pro 4-in-1 af141', 'Ninja Air Fryer Pro XL 5-Qt 3-in-1'],
    ['apple airpods max usb-c', 'Apple AirPods Max 2'],
    ['apple airpods max', 'Custom Apple AirPods Max Headphones'],
  ])('%s is not "%s"', (query, title) => {
    expect(notTheItemAlone(query, title)).not.toBeNull();
  });

  it.each([
    ['sony wh-1000xm5', 'Sony WH-1000XM5 Wireless Noise Canceling Headphones'],
    ['samsung galaxy buds3 pro', 'Samsung Galaxy Buds 3 Pro AI True Wireless Bluetooth Earbuds'],
    ['samsung galaxy buds3 pro', 'Samsung Galaxy Buds3 Pro Bluetooth Earbuds with Charging Case'],
    ['ninja air fryer pro 4-in-1 af141', 'Ninja 5 qt Pro 4-in-1 AF141SD Air Fryer'],
    ['keurig k-mini', 'Keurig K-Mini Single Serve Coffee Maker - Black, Size: 1 Count (Pack of 1)'],
    ['google pixel buds pro 2', 'Google Pixel Buds Pro 2 - Wireless Earbuds with Active Noise Cancellation - Hazel'],
    ['beats studio pro', 'BEATS STUDIO PRO WIRELESS HEADPHONES'],
    ['oral-b io series 5', 'Oral-B iO Series 5 Rechargeable Electric Toothbrush w/Brush Head - Black'],
    ['jbl flip 6', 'JBL FLIP 6 Bluetooth Portable Waterproof Speaker'],
    ['beats studio buds +', 'Beats Studio Buds+ True Wireless Noise Cancelling Earbuds'],
  ])('%s is "%s"', (query, title) => {
    expect(notTheItemAlone(query, title)).toBeNull();
  });

  it('lets a search for a bundle or another model be answered with one', () => {
    expect(notTheItemAlone('sony wf-1000xm5 bundle', 'Sony WF-1000XM5 Truly Wireless Noise Canceling Earbuds Bundle')).toBeNull();
    expect(siblingModelPhrase('keurig k-mini mate', 'Keurig K-Mini Mate Single Serve K-Cup Pod Coffee Maker')).toBeNull();
    expect(siblingModelPhrase('apple airpods max 2', 'Apple AirPods Max 2')).toBeNull();
  });
});

describe('namesTheSearch', () => {
  it('holds a name with no model number to its words', () => {
    // 2026-12-08: this pair was announced as "$28.00 less at Zappos".
    const q = 'New Balance Athletics Crafted Fleece Hoodie';
    expect(namesTheSearch(q, "New Balance Sport Essentials Fleece Hoodie Women's Clothing")).toBe(false);
    expect(namesTheSearch(q, "New Balance Men's Athletics Crafted Fleece Hoodie - Black")).toBe(true);
    // One word of four may differ, and the brand may be left off.
    expect(namesTheSearch(q, 'Athletics Crafted Fleece Hoody')).toBe(true);
    expect(namesTheSearch('Stanley Quencher Tumbler', 'Stanley IceFlow Tumbler')).toBe(false);
    expect(namesTheSearch('Stanley Quencher Tumbler', 'Stanley Quencher H2.0 FlowState 40 oz')).toBe(true);
  });

  it('holds a name with a model number to the number, not to the selling points', () => {
    const q = 'Sony WH-1000XM6 Wireless Noise Canceling Over-the-Ear Headphones';
    expect(namesTheSearch(q, 'Sony WH-1000XM6 Noise Cancelling Headphones, Black')).toBe(true);
    expect(namesTheSearch(q, 'Sony WH-CH720N Wireless Noise Canceling Headphones')).toBe(false);
    expect(namesTheSearch('New Balance Fresh Foam X 880v15', "Men's Fresh Foam X 880 v15")).toBe(true);
    expect(namesTheSearch('New Balance 530', 'New Balance Unisex 530 Sneakers')).toBe(true);
    expect(namesTheSearch('New Balance 530', 'New Balance 574 Core')).toBe(false);
  });

  it('takes a full-name title only for a name with no model number', () => {
    const q = "New Balance Men's Athletics Crafted Fleece Hoodie";
    expect(namesTheSearchInFull(q, "New Balance Men's Athletics Crafted Fleece Hoodie")).toBe(true);
    expect(namesTheSearchInFull(q, 'New Balance Athletics Crafted Fleece Full Zip men')).toBe(false);
    expect(namesTheSearchInFull(q, "New Balance Women's Athletics Crafted Fleece Hoodie")).toBe(false);
    // A model number alone would let an accessory in; the grouping decides those.
    expect(namesTheSearchInFull('sony wh-1000xm5', 'Sony WH-1000XM5 Replacement Ear Pads')).toBe(false);
    expect(namesTheSearchInFull('Stanley Quencher', 'Stanley Quencher Lid')).toBe(false);
  });

  it('answers with the full-name row when the grouping singled out another product', () => {
    const rows = [
      listing('Zappos', 41.99, { name: "New Balance Men's Sport Essentials Fleece Hoodie" }),
      listing('Nordstrom', 45, { name: "New Balance Men's Sport Essentials Fleece Hoodie" }),
      listing('JD Sports', 44, { name: "New Balance Men's Sport Essentials Fleece Hoodie" }),
      listing('New Balance', 69.99, { name: "New Balance Men's Athletics Crafted Fleece Hoodie" }),
    ];
    const out = buildExtensionCompare("New Balance Men's Athletics Crafted Fleece Hoodie", rows, ORIGIN, NOW);
    expect(out.match).toBe('same-item');
    expect(out.best).toMatchObject({ store: 'New Balance', price: 69.99 });
    expect(out.offers).toEqual([]);
  });

  it('reads who a title is for', () => {
    expect(audiences("New Balance Men's 574")).toEqual(['men']);
    expect(audiences('New Balance Wmns 574 Core')).toEqual(['women']);
    expect(audiences('Womens New Balance 574')).toEqual(['women']);
    expect(audiences('New Balance 574 Big Kids')).toEqual(['kids']);
    expect(audiences('New Balance Unisex 530')).toEqual([]);
    expect(audiences('Samsung Galaxy Buds3 Pro')).toEqual([]);
    // "Women" contains "men" and must not count as men's.
    expect(otherAudience("New Balance Men's 574", "New Balance Women's 574")).toBe(true);
    expect(otherAudience("New Balance Women's 574", "New Balance Women's 574")).toBe(false);
    // A title that names nobody, or both, passes; a search that names nobody accepts all.
    expect(otherAudience("New Balance Men's 574", 'New Balance 574 Core')).toBe(false);
    expect(otherAudience("New Balance Men's 574", "New Balance 574 Men's / Women's")).toBe(false);
    expect(otherAudience('New Balance 574', "New Balance Women's 574")).toBe(false);
    // ...but not a title for children only.
    expect(otherAudience('New Balance 530', 'New Balance Kids 530 Bungee (Infant/Toddler)')).toBe(true);
    expect(otherAudience("New Balance Kids' 530", 'New Balance Kids 530 Bungee (Infant/Toddler)')).toBe(false);
    expect(otherAudience('New Balance 530', "New Balance 530 Men's / Big Kids")).toBe(false);
  });
});

describe('the best price is the item alone', () => {
  it('never calls a bundle or a sibling model the best price', () => {
    const out = buildExtensionCompare(
      QUERY,
      [
        listing("Lowe's", 199.99, { name: 'Sony WH 1000XM5 Noise Canceling Wireless Headphones Silver 2 Year Repair and Replace Protection Plan' }),
        listing('Best Buy', 249.99),
        listing('Target', 279.99),
      ],
      ORIGIN,
      NOW
    );
    expect(out.best).toMatchObject({ store: 'Best Buy', price: 249.99 });
    expect(out.offers.map((o) => o.store)).not.toContain("Lowe's");
  });
});

describe('buildConfirmedExtensionCompare', () => {
  const row = (retailer: string, price: number, extra: Partial<Product> = {}) =>
    listing(retailer, price, { googleProductId: `pid-${retailer}-${price}`, ...extra });
  const TITLE = 'Sony WH-1000XM5 Wireless Noise Canceling Headphones';

  function fetcherOf(lists: Record<string, unknown>) {
    const asked: string[] = [];
    const fetcher = async (id: string) => {
      asked.push(id);
      return lists[id] ?? null;
    };
    return { asked, fetcher };
  }

  it('keeps a best price the store is listed at', async () => {
    const { asked, fetcher } = fetcherOf({ 'pid-Walmart-298': offerList(TITLE, [['Walmart', '$298.00'], ['Best Buy', '$329.99']]) });
    const out = await buildConfirmedExtensionCompare(QUERY, [row('Best Buy', 329.99), row('Walmart', 298)], ORIGIN, NOW, fetcher);
    expect(out.best).toMatchObject({ store: 'Walmart', price: 298, condition: null });
    expect(asked).toEqual(['pid-Walmart-298']);
  });

  it('takes the list\'s price for a store over the search row\'s, and links to the store\'s own page', async () => {
    // Pixel Buds Pro 2 on 2026-12-03: the row said Best Buy $169, the list $199.99.
    const { fetcher } = fetcherOf({
      'pid-Best Buy-234': offerList(TITLE, [['Best Buy', '$329.99'], ['Walmart', '$298.00']]),
    });
    const out = await buildConfirmedExtensionCompare(QUERY, [row('Best Buy', 234), row('Target', 310)], ORIGIN, NOW, fetcher);
    expect(out.best).toMatchObject({ store: 'Walmart', price: 298, condition: null, link: 'https://www.walmart.com/p/1' });
    expect(out.offers.map((o) => [o.store, o.price, o.condition])).toEqual([
      ['Target', 310, UNCONFIRMED_LABEL],
      ['Best Buy', 329.99, null],
    ]);
  });

  it('calls nothing best while a cheaper row is unchecked', async () => {
    // Sony WH-1000XM5 on 2026-12-03: Best Buy's $234 row, lists naming other
    // stores at $398. Best Buy sold one color at $249.99.
    const { asked, fetcher } = fetcherOf({
      'pid-Best Buy-234': offerList(TITLE, [["Macy's", '$398.00']]),
      'pid-Walmart-298': offerList(TITLE, [['Walmart', '$298.00']]),
    });
    const out = await buildConfirmedExtensionCompare(QUERY, [row('Best Buy', 234), row('Walmart', 298), row('Target', 310)], ORIGIN, NOW, fetcher);
    expect(out.best).toBeNull();
    expect(out.offers.find((o) => o.store === 'Best Buy')?.condition).toBe(UNCONFIRMED_LABEL);
    expect(out.offers.find((o) => o.store === 'Walmart')?.condition).toBeNull();
    expect(asked).toEqual(['pid-Best Buy-234', 'pid-Walmart-298']);
  });

  it('drops a row whose store the list names only refurbished or out of stock', async () => {
    // Sony WF-1000XM5: Target's $97.99 row was Target's refurbished unit.
    // JBL Flip 6: Walmart's $76 row was a marketplace seller's.
    const { fetcher } = fetcherOf({
      'pid-Target-97.99': offerList(TITLE, [
        ['Target', '$139.99', { details: ['Refurbished', 'In stock online'] }],
        ['Walmart - OneCall (Authorized Dealer)', '$289.95'],
        ['RC Willey', '$250.00', { details: ['Out of stock online'] }],
        ['Best Buy', '$299.99'],
      ]),
    });
    const rows = [row('Target', 97.99), row('RC Willey', 240), row('Walmart', 320)];
    const out = await buildConfirmedExtensionCompare(QUERY, rows, ORIGIN, NOW, fetcher, 1);
    expect(out.best).toMatchObject({ store: 'Best Buy', price: 299.99 });
    // A seller on Walmart's site says nothing about Walmart's own price.
    // Verified stores come first in the short list, whatever the price.
    expect(out.offers.map((o) => [o.store, o.condition])).toEqual([
      ['Walmart', UNCONFIRMED_LABEL],
      ['Walmart - OneCall (Authorized Dealer)', 'Condition not stated'],
    ]);
  });

  it('looks for a second store once the cheapest row is confirmed at one store only', async () => {
    // New Balance Fresh Foam X 880v15 on 2026-12-08: the first list named
    // New Balance alone, the shopper was on newbalance.com, and the popup
    // said "No other trusted store found" while REI sold the shoe.
    const NB = "New Balance Men's Fresh Foam X 880v15";
    const { asked, fetcher } = fetcherOf({
      'pid-New Balance-114.99': offerList(NB, [['New Balance', '$114.99']]),
      'pid-REI-115.73': offerList(NB, [['REI', '$115.73'], ['Zappos', '$121.79']]),
    });
    const rows = [row('New Balance', 114.99, { name: NB }), row('REI', 115.73, { name: NB }), row('Zappos', 121.79, { name: NB })];
    const out = await buildConfirmedExtensionCompare('New Balance Fresh Foam X 880v15', rows, ORIGIN, NOW, fetcher);
    expect(asked).toEqual(['pid-New Balance-114.99', 'pid-REI-115.73']);
    expect(out.best).toMatchObject({ store: 'New Balance', price: 114.99, condition: null });
    expect(out.offers.map((o) => [o.store, o.price, o.condition])).toEqual([
      ['REI', 115.73, null],
      ['Zappos', 121.79, null],
    ]);
  });

  it('does not spend the second lookup on a store the first list already named', async () => {
    const { asked, fetcher } = fetcherOf({
      'pid-Walmart-298': offerList(TITLE, [['Walmart', '$298.00']]),
      'pid-Target-310': offerList(TITLE, [['Target', '$310.00']]),
    });
    const rows = [row('Walmart', 298), row('Walmart', 305), row('Target', 310)];
    await buildConfirmedExtensionCompare(QUERY, rows, ORIGIN, NOW, fetcher);
    expect(asked).toEqual(['pid-Walmart-298', 'pid-Target-310']);
  });

  it('keeps verified stores in the short list when cheaper unverified sellers would fill it', async () => {
    const NB = "New Balance Men's Fresh Foam X 880v15";
    const cheapUnknown = ['Relay', 'Editorialist', 'Snagged', 'Sneakers.com', 'Fleet Feet', 'Gazelle Sports'].map((store, i) =>
      row(store, 88 + i, { name: NB })
    );
    const rows = [...cheapUnknown, row('New Balance', 114.99, { name: NB }), row('REI', 115.73, { name: NB })];
    const out = buildExtensionCompare('New Balance Fresh Foam X 880v15', rows, ORIGIN, NOW);
    expect(out.offers).toHaveLength(5);
    expect(out.offers[0]).toMatchObject({ store: 'REI', trust: 'verified' });
  });

  it('never answers a men\'s search with a women\'s listing, from a row or from a list', async () => {
    const MEN = "New Balance Men's Sport Essentials Fleece Jogger";
    const WOMEN = "New Balance Sport Essentials Fleece Joggers Women's Clothing";
    const { fetcher } = fetcherOf({
      'pid-Zappos-38.99': offerList(WOMEN, [['Zappos', '$38.99']]),
      'pid-Nordstrom-64.99': offerList(MEN, [['Nordstrom', '$64.99'], ["Macy's", '$60.00', { title: WOMEN }]]),
    });
    const rows = [row('Zappos', 38.99, { name: WOMEN }), row('Nordstrom', 64.99, { name: MEN })];
    const out = await buildConfirmedExtensionCompare("New Balance Men's Sport Essentials Fleece Jogger", rows, ORIGIN, NOW, fetcher);
    expect(out.best).toMatchObject({ store: 'Nordstrom', price: 64.99 });
    expect(out.offers.map((o) => o.store)).toEqual([]);
  });

  it('ignores a list about another product', async () => {
    const { fetcher } = fetcherOf({ 'pid-Walmart-298': offerList('Sony WH-CH520 Wireless Headphones', [['Walmart', '$298.00'], ['Best Buy', '$59.99']]) });
    const out = await buildConfirmedExtensionCompare(QUERY, [row('Walmart', 298)], ORIGIN, NOW, fetcher);
    expect(out.best).toBeNull();
    expect(out.offers.map((o) => [o.store, o.condition])).toEqual([['Walmart', UNCONFIRMED_LABEL]]);
  });

  it('does not count the store at another price, refurbished, or as a marketplace seller', () => {
    const target = row('Target', 97.99);
    const refurbished = parseOfferList(offerList(TITLE, [['Target', '$139.99', { details: ['Refurbished', 'In stock online'] }]]));
    const refurbishedAtPrice = parseOfferList(offerList(TITLE, [['Target', '$97.99', { title: `Refurbished ${TITLE}` }]]));
    const otherPrice = parseOfferList(offerList(TITLE, [['Target', '$129.99']]));
    expect(listConfirms(QUERY, target, refurbished)).toBe(false);
    expect(listConfirms(QUERY, target, refurbishedAtPrice)).toBe(false);
    expect(listConfirms(QUERY, target, otherPrice)).toBe(false);
    expect(listConfirms(QUERY, target, null)).toBe(false);

    const bestBuy = row('Best Buy', 349);
    const marketplace = parseOfferList(
      offerList(TITLE, [['Best Buy', '$349.00', { link: 'https://www.bestbuy.com/product/x/sku/13152300?ref=212&loc=marketplace' }]])
    );
    const bundle = parseOfferList(offerList(TITLE, [['Best Buy', '$349.00', { title: `${TITLE} Bundle` }]]));
    const own = parseOfferList(offerList(TITLE, [['Best Buy', '$349.00', { link: 'https://www.bestbuy.com/product/x/sku/6505727' }]]));
    expect(listConfirms(QUERY, bestBuy, marketplace)).toBe(false);
    expect(listConfirms(QUERY, bestBuy, bundle)).toBe(false);
    expect(listConfirms(QUERY, bestBuy, own)).toBe(true);
  });

  it('does not count a list that is about another product', () => {
    // The Flip 6 row's lookup on 2026-12-03 answered with a bundle at one other store.
    const walmart = row('Walmart', 76, { name: 'JBL FLIP 6 Bluetooth Portable Waterproof Speaker' });
    const other = parseOfferList(offerList('Sony WH-CH520 Wireless Headphones', [['Walmart', '$76.00']]));
    expect(listConfirms('jbl flip 6', walmart, other)).toBe(false);
  });

  it('claims no best price once the lookups are spent, and says which prices went unchecked', async () => {
    const { asked, fetcher } = fetcherOf({});
    const out = await buildConfirmedExtensionCompare(
      QUERY,
      [row('Best Buy', 234), row('Walmart', 298), row('Target', 310)],
      ORIGIN,
      NOW,
      fetcher
    );
    expect(out.match).toBe('same-item');
    expect(out.best).toBeNull();
    expect(asked).toHaveLength(2);
    expect(out.offers.map((o) => [o.store, o.condition])).toEqual([
      ['Best Buy', UNCONFIRMED_LABEL],
      ['Walmart', UNCONFIRMED_LABEL],
      ['Target', UNCONFIRMED_LABEL],
    ]);
  });

  it('never calls a row with no product id the best price, and spends nothing on it', async () => {
    const { asked, fetcher } = fetcherOf({});
    const out = await buildConfirmedExtensionCompare(QUERY, [listing('Walmart', 298), listing('Best Buy', 329.99)], ORIGIN, NOW, fetcher);
    expect(out.best).toBeNull();
    expect(asked).toEqual([]);
  });

  it('spends nothing when there is no best price to confirm', async () => {
    const { asked, fetcher } = fetcherOf({});
    const out = await buildConfirmedExtensionCompare(QUERY, [row('eBay', 240, { url: 'https://www.ebay.com/itm/1' })], ORIGIN, NOW, fetcher);
    expect(out.best).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe('GET /api/extension/compare', () => {
  let calls = 0;

  beforeEach(() => {
    calls = 0;
    lookup.calls = 0;
    lookup.answer = offerList('Sony WH-1000XM5 Wireless Noise Canceling Headphones', [['Walmart', '$298.00'], ['Best Buy', '$329.99']]);
    (globalThis as { __pickExtensionAnswers?: Map<string, unknown> }).__pickExtensionAnswers?.clear();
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
          productId: `pid-${source}`,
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

  it('pays for one search and one confirmation however the same product is asked for', async () => {
    await ask('sony wh-1000xm5');
    await ask('  Sony   WH-1000XM5 ');
    await ask('sony wh-1000xm5');
    expect(calls).toBe(1);
    expect(lookup.calls).toBe(1);
  });

  it('claims no best price when the list of stores does not back the search row', async () => {
    lookup.answer = offerList('Sony WH-1000XM5 Wireless Noise Canceling Headphones', [["Macy's", '$398.00']]);
    const body = await (await ask('sony wh-1000xm5')).json();
    expect(body.best).toBeNull();
    expect(body.offers.map((o: { store: string; condition: string | null }) => [o.store, o.condition])).toEqual([
      ['Walmart', UNCONFIRMED_LABEL],
      ['Best Buy', UNCONFIRMED_LABEL],
      ["Macy's", null],
    ]);
    expect(lookup.calls).toBe(2);
  });

  describe('also sold at', () => {
    const urls: string[] = [];
    const shopping = (rows: Array<[string, string]>) =>
      rows.map(([source, price]) => ({
        title: 'Sony WH-1000XM5 Wireless Noise Canceling Headphones',
        source,
        price,
        productId: `pid-${source}`,
        link: 'https://www.google.com/search?ibp=oshop&q=sony',
        imageUrl: 'https://img.example/x.jpg',
        rating: 4.7,
        ratingCount: 900,
      }));
    const organic = [
      { title: 'Sony WH-1000XM5 Wireless Headphones - Best Buy', link: 'https://www.bestbuy.com/product/sony-wh-1000xm5/J7/sku/6505727?srsltid=abc' },
      { title: 'Sony WH-1000XM5 Wireless Noise Canceling Headphones', link: 'https://www.target.com/p/sony-wh-1000xm5/-/A-86777236' },
      { title: 'Sony WH-1000XM5 review', link: 'https://www.rtings.com/headphones/reviews/sony/wh-1000xm5-wireless' },
      { title: "Sony WH-1000XM5 Wireless Headphones - Macy's", link: 'https://www.macys.com/shop/product/sony-wh-1000xm5?ID=14725318' },
    ];
    const ROWS: Array<[string, string]> = [['Best Buy', '$329.99'], ['Walmart', '$298.00']];
    // Google's list of stores backs Walmart alone: one trusted store at a confirmed price.
    const WALMART_ONLY = offerList('Sony WH-1000XM5 Wireless Noise Canceling Headphones', [['Walmart', '$298.00']]);

    function stub(rows: Array<[string, string]>) {
      urls.length = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown) => {
          const url = String(input);
          urls.push(url);
          const body = url.endsWith('/search') ? { organic } : { shopping: shopping(rows) };
          return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
        })
      );
    }
    const webSearches = () => urls.filter((u) => u.endsWith('/search')).length;

    it('looks for trusted stores on the web when the answer names fewer than two, and lists them without a price', async () => {
      stub(ROWS);
      lookup.answer = WALMART_ONLY;
      const body = await (await ask('sony wh-1000xm5')).json();
      expect(body.best).toMatchObject({ store: 'Walmart', price: 298 });
      expect(webSearches()).toBe(1);
      // Best Buy is already in the answer with its (unconfirmed) price.
      expect(body.offers.map((o: { store: string }) => o.store)).toContain('Best Buy');
      expect(body.alsoAt).toEqual([
        { store: 'Target', title: 'Sony WH-1000XM5 Wireless Noise Canceling Headphones', link: 'https://www.target.com/p/sony-wh-1000xm5/-/A-86777236' },
        { store: "Macy's", title: "Sony WH-1000XM5 Wireless Headphones - Macy's", link: 'https://www.macys.com/shop/product/sony-wh-1000xm5?ID=14725318' },
      ]);
    });

    it('asks nothing more when two trusted stores are already confirmed', async () => {
      stub(ROWS);
      const body = await (await ask('sony wh-1000xm5')).json();
      expect(body.alsoAt).toEqual([]);
      expect(webSearches()).toBe(0);
    });

    it('pays for the web search once per product', async () => {
      stub(ROWS);
      lookup.answer = WALMART_ONLY;
      await ask('sony wh-1000xm5');
      await ask('sony wh-1000xm5');
      expect(webSearches()).toBe(1);
    });

    it('answers without the list when the web search fails', async () => {
      stub(ROWS);
      lookup.answer = WALMART_ONLY;
      const inner = globalThis.fetch;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown, init?: RequestInit) => {
          if (String(input).endsWith('/search')) throw new Error('network down');
          return inner(input as RequestInfo, init);
        })
      );
      const res = await ask('sony wh-1000xm5');
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.best).toMatchObject({ store: 'Walmart' });
      expect(body.alsoAt).toEqual([]);
    });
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
