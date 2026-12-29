// The extension's pure half (lib/query.js): reading a price, turning a
// store's title into a search, and deciding what the popup may claim.
// Run with the site's tests: npm test.

import { describe, expect, it } from 'vitest';
import {
  buildQuery,
  formatUsd,
  hostLabel,
  isDollarPrice,
  namesOneVariant,
  normalizeQuery,
  notNewPhrase,
  parsePrice,
  sameStore,
  storePagesElsewhere,
  stripSiteName,
  verdict,
} from '../lib/query.js';

describe('parsePrice', () => {
  it('reads what stores publish and what they show', () => {
    expect(parsePrice('1299.99')).toBe(1299.99);
    expect(parsePrice(1299.99)).toBe(1299.99);
    expect(parsePrice('$1,299.99')).toBe(1299.99);
    expect(parsePrice('Now $17.97')).toBe(17.97);
    expect(parsePrice('$249')).toBe(249);
    expect(parsePrice('$1,299')).toBe(1299);
    expect(parsePrice('$1,299,000')).toBe(1299000);
    expect(parsePrice('USD 24.5')).toBe(24.5);
  });

  it('reads European formats', () => {
    expect(parsePrice('17,97 €')).toBe(17.97);
    expect(parsePrice('1.299,99 €')).toBe(1299.99);
    expect(parsePrice('1.299.000')).toBe(1299000);
  });

  it('takes the first price when the text holds two', () => {
    expect(parsePrice('$10.00 $12.00')).toBe(10);
    expect(parsePrice('$17.97$17.97')).toBe(17.97);
    expect(parsePrice('Sale $8.50 was $12')).toBe(8.5);
  });

  it('does not mistake sentence punctuation for part of the number', () => {
    expect(parsePrice('Only $17.97.')).toBe(17.97);
    expect(parsePrice('$20, shipped')).toBe(20);
  });

  it('never guesses', () => {
    for (const bad of ['', 'Free', 'See price in cart', '$0.00', 0, -5, NaN, Infinity, null, undefined, {}, []]) {
      expect(parsePrice(bad)).toBeNull();
    }
  });
});

describe('isDollarPrice', () => {
  it('trusts a stated currency', () => {
    expect(isDollarPrice('24.99', 'USD', 'shop.example.co.uk')).toBe(true);
    expect(isDollarPrice('24.99', 'usd')).toBe(true);
    expect(isDollarPrice('$24.99', 'CAD', 'www.example.com')).toBe(false);
    expect(isDollarPrice('24.99', 'GBP')).toBe(false);
  });

  it('rules out other currencies by their sign or the site', () => {
    expect(isDollarPrice('£24.99', '')).toBe(false);
    expect(isDollarPrice('24,99 €', '')).toBe(false);
    expect(isDollarPrice('CA$24.99', '', 'www.example.com')).toBe(false);
    expect(isDollarPrice('$24.99', '', 'www.example.ca')).toBe(false);
    expect(isDollarPrice('$24.99', '', 'www.example.com.au')).toBe(false);
    expect(isDollarPrice('24.99', '', 'www.example.de')).toBe(false);
  });

  it('takes a dollar sign or a bare number on a .com as dollars', () => {
    expect(isDollarPrice('$24.99', '', 'www.amazon.com')).toBe(true);
    expect(isDollarPrice('$24.99', '', 'shop.example.io')).toBe(true);
    expect(isDollarPrice('24.99', '', 'www.example.com')).toBe(true);
  });
});

describe('hostLabel and sameStore', () => {
  it('finds the store word in a host name', () => {
    expect(hostLabel('www.bestbuy.com')).toBe('bestbuy');
    expect(hostLabel('shop.lululemon.co.uk')).toBe('lululemon');
    expect(hostLabel('www.example.com.au')).toBe('example');
    expect(hostLabel('localhost')).toBe('localhost');
    expect(hostLabel('')).toBe('');
  });

  it('recognizes the site the shopper is on', () => {
    expect(sameStore('Best Buy', 'www.bestbuy.com')).toBe(true);
    expect(sameStore('Walmart', 'www.walmart.com')).toBe(true);
    expect(sameStore('Walmart - Seller Co', 'www.walmart.com')).toBe(true);
    expect(sameStore('Amazon.com', 'www.amazon.com')).toBe(true);
    expect(sameStore("Kohl's", 'www.kohls.com')).toBe(true);
    expect(sameStore('Target', 'www.walmart.com')).toBe(false);
    expect(sameStore('Best Buy', '')).toBe(false);
    expect(sameStore('', 'www.bestbuy.com')).toBe(false);
  });
});

describe('sameStore across the ways stores write their addresses', () => {
  it.each([
    ['H&M', 'www2.hm.com'],
    ['Old Navy', 'oldnavy.gap.com'],
    ['Barnes & Noble', 'www.barnesandnoble.com'],
    ['Crate & Barrel', 'www.crateandbarrel.com'],
    ['LG', 'www.lg.com'],
    ['HP', 'www.hp.com'],
    ['Zappos.com', 'www.zappos.com'],
    ['lululemon', 'shop.lululemon.com'],
    ['John Lewis', 'www.johnlewis.co.uk'],
  ])('%s is %s', (store, host) => {
    expect(sameStore(store, host)).toBe(true);
  });

  it.each([
    ['HP', 'www.shop.com'],
    ['LG', 'www.lego.com'],
    ['Gap', 'www.target.com'],
    ['Walmart', 'shop.app'],
    ['Walmart - OneCall', 'www.bestbuy.com'],
  ])('%s is not %s', (store, host) => {
    expect(sameStore(store, host)).toBe(false);
  });
});

describe('stripSiteName', () => {
  it('drops the store around a title', () => {
    expect(stripSiteName('CeraVe Moisturizing Cream 16 oz | Walmart.com', 'Walmart.com', 'www.walmart.com')).toBe(
      'CeraVe Moisturizing Cream 16 oz'
    );
    expect(stripSiteName('Amazon.com: Apple AirPods Pro 2', '', 'www.amazon.com')).toBe('Apple AirPods Pro 2');
    expect(stripSiteName('Stanley Quencher 40 oz - Target', 'Target', 'www.target.com')).toBe('Stanley Quencher 40 oz');
    expect(stripSiteName('Nike Dunk Low : Nike', 'Nike', 'www.nike.com')).toBe('Nike Dunk Low');
  });

  it('leaves a title alone when the edge is not the store', () => {
    expect(stripSiteName('Sony - WH-1000XM5 Headphones - Black', 'Best Buy', 'www.bestbuy.com')).toBe(
      'Sony - WH-1000XM5 Headphones - Black'
    );
    expect(stripSiteName('Anker 737 Power Bank', '', '')).toBe('Anker 737 Power Bank');
    expect(stripSiteName('Star Wars: Outlaws', '', 'www.gamestop.com')).toBe('Star Wars: Outlaws');
  });
});

describe('buildQuery', () => {
  it('keeps the product name and drops the selling points', () => {
    expect(
      buildQuery({
        name: 'Apple AirPods Pro 2 Wireless Earbuds, Active Noise Cancellation, Hearing Aid Feature, Bluetooth Headphones, USB-C Charging',
        host: 'www.amazon.com',
      })
    ).toBe('Apple AirPods Pro 2 Wireless Earbuds');
    expect(
      buildQuery({ name: 'Sony - WH-1000XM5 Wireless Noise-Canceling Over-the-Ear Headphones - Black', host: 'www.bestbuy.com' })
    ).toBe('Sony WH-1000XM5 Wireless Noise-Canceling Over-the-Ear Headphones');
    expect(buildQuery({ name: 'CeraVe Moisturizing Cream, Body and Face Moisturizer for Dry Skin, 16 oz' })).toBe(
      'CeraVe Moisturizing Cream'
    );
    expect(buildQuery({ name: 'Hydro Flask, 32 oz Wide Mouth' })).toBe('Hydro Flask 32 oz Wide Mouth');
    // Walmart's live title for this product, 2026-12-02.
    expect(
      buildQuery({ name: 'CeraVe Moisturizing Cream Face Moisturizer & Body Lotion for Normal to Very Dry Skin, 16 oz', host: 'www.walmart.com' })
    ).toBe('CeraVe Moisturizing Cream Face Moisturizer Body Lotion');
    expect(buildQuery({ name: 'OtterBox Commuter Case for iPhone 15 Pro, Black' })).toBe('OtterBox Commuter Case for iPhone 15 Pro');
    // Target's and Best Buy's, the same day.
    expect(buildQuery({ name: 'Owala 24 fl oz Stainless Steel FreeSip Water Bottle - Blue Steel', host: 'www.target.com' })).toBe(
      'Owala 24 fl oz Stainless Steel FreeSip Water Bottle'
    );
    expect(buildQuery({ name: 'Sony - WH-CH730N Wireless Noise Cancelling Headphones - Blue', brand: 'Sony' })).toBe(
      'Sony WH-CH730N Wireless Noise Cancelling Headphones'
    );
  });

  it('handles brackets, marks and numbers with commas', () => {
    expect(buildQuery({ name: 'Stanley Quencher H2.0 FlowState™ Tumbler (40 oz, Rose Quartz)' })).toBe(
      'Stanley Quencher H2.0 FlowState Tumbler 40 oz'
    );
    expect(buildQuery({ name: 'Anker 20,000 mAh Power Bank, Portable Charger with USB-C' })).toBe('Anker 20,000 mAh Power Bank');
    expect(buildQuery({ name: 'LG 65" Class OLED evo C4 Series TV' })).toBe('LG 65 Class OLED evo C4 Series TV');
  });

  it('adds a brand the title leaves out, once', () => {
    expect(buildQuery({ name: 'WH-1000XM5 Wireless Headphones', brand: 'Sony' })).toBe('Sony WH-1000XM5 Wireless Headphones');
    expect(buildQuery({ name: 'Sony WH-1000XM5 Wireless Headphones', brand: 'SONY' })).toBe('Sony WH-1000XM5 Wireless Headphones');
    expect(buildQuery({ name: "Levi's 501 Original Jeans", brand: 'Levi’s' })).toBe("Levi's 501 Original Jeans");
  });

  it('strips the store from a page title', () => {
    expect(buildQuery({ name: 'Owala FreeSip Water Bottle 24 oz | Target', siteName: 'Target', host: 'www.target.com' })).toBe(
      'Owala FreeSip Water Bottle 24 oz'
    );
  });

  it('stays within the limits the API accepts', () => {
    const long = buildQuery({ name: Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ') });
    expect(long.split(' ').length).toBeLessThanOrEqual(10);
    const fat = buildQuery({ name: `${'x'.repeat(150)} ${'y'.repeat(150)}` });
    expect(fat.length).toBeLessThanOrEqual(120);
    expect(fat.length).toBeGreaterThan(0);
  });

  it('answers nothing for nothing', () => {
    expect(buildQuery({ name: '' })).toBe('');
    expect(buildQuery({ name: '   ' })).toBe('');
    expect(buildQuery({ name: '()' })).toBe('');
    expect(buildQuery({ name: 'a' })).toBe('');
    expect(buildQuery({})).toBe('');
    expect(buildQuery()).toBe('');
    expect(buildQuery({ name: null, brand: undefined })).toBe('');
  });
});

describe('buildQuery with who the product is for', () => {
  const nb = { brand: 'New Balance', siteName: 'New Balance United States of America', host: 'www.newbalance.com' };

  it('adds it after the brand when the name does not say', () => {
    expect(buildQuery({ ...nb, name: 'Fresh Foam X 880v15', audience: 'men' })).toBe("New Balance Men's Fresh Foam X 880v15");
    expect(buildQuery({ ...nb, name: '574 Core', audience: 'women' })).toBe("New Balance Women's 574 Core");
    expect(buildQuery({ name: 'Dri-FIT Running Shorts', audience: 'kids' })).toBe("Kids' Dri-FIT Running Shorts");
  });

  it('leaves a name alone that already says, and a product for anyone', () => {
    expect(buildQuery({ ...nb, name: "Men's Sport Essentials Fleece Jogger", audience: 'men' })).toBe("New Balance Men's Sport Essentials Fleece Jogger");
    expect(buildQuery({ ...nb, name: 'Unisex 530', audience: 'men' })).toBe('New Balance Unisex 530');
    expect(buildQuery({ ...nb, name: '530', audience: '' })).toBe('New Balance 530');
    expect(buildQuery({ ...nb, name: '530', audience: 'everyone' })).toBe('New Balance 530');
    expect(buildQuery({ name: 'Sony WH-1000XM5 Wireless Headphones' })).toBe('Sony WH-1000XM5 Wireless Headphones');
  });
});

describe('normalizeQuery and formatUsd', () => {
  it('gives one spelling per search', () => {
    expect(normalizeQuery('  Sony   WH-1000XM5 ')).toBe('sony wh-1000xm5');
  });
  it('formats dollars', () => {
    expect(formatUsd(1299.9)).toBe('$1,299.90');
    expect(formatUsd(5)).toBe('$5.00');
  });
});

describe('verdict', () => {
  const offer = (store, price, extra = {}) => ({
    store,
    title: 'Sony WH-1000XM5',
    price,
    image: '',
    link: 'https://pickmarketplace.app/item?x=1',
    trust: 'verified',
    trustLabel: 'Verified retailer',
    condition: null,
    ...extra,
  });
  const answer = (best, offers = [], match = 'same-item') => ({ match, best, offers, twins: [] });

  it('announces a saving at another trusted store', () => {
    const v = verdict(answer(offer('Walmart', 298), [offer('Target', 349.99)]), { pagePrice: 329.99, host: 'www.bestbuy.com' });
    expect(v.kind).toBe('cheaper');
    expect(v.top.store).toBe('Walmart');
    expect(v.saving).toBe(31.99);
  });

  it('never offers the site the shopper is on as the cheaper store', () => {
    const v = verdict(answer(offer('Best Buy', 299.99), [offer('Target', 319.99)]), { pagePrice: 329.99, host: 'www.bestbuy.com' });
    expect(v.kind).toBe('cheaper');
    expect(v.top.store).toBe('Target');
    expect(v.saving).toBe(10);
  });

  it('never builds a saving on a refurbished or marketplace listing', () => {
    const v = verdict(
      answer(offer('Walmart', 325), [
        offer('Target', 200, { condition: 'Refurbished' }),
        offer('eBay', 150, { trust: 'marketplace', trustLabel: 'Marketplace', condition: 'Condition not stated' }),
        offer('Shady', 90, { trust: 'unknown', trustLabel: 'Unverified seller' }),
      ]),
      { pagePrice: 329.99, host: 'www.bestbuy.com' }
    );
    expect(v.top.store).toBe('Walmart');
    expect(v.kind).toBe('good-price');
  });

  it('calls it a good price when the page is the cheapest, equal, or within a dollar or 2%', () => {
    const at = (pagePrice, other) => verdict(answer(offer('Walmart', other)), { pagePrice, host: 'www.bestbuy.com' }).kind;
    expect(at(298, 329.99)).toBe('good-price');
    expect(at(298, 298)).toBe('good-price');
    expect(at(10.5, 10)).toBe('good-price'); // 50 cents
    expect(at(300, 295)).toBe('good-price'); // $5 is under 2%
    expect(at(300, 294)).toBe('cheaper');
    expect(at(10, 8.99)).toBe('cheaper');
  });

  it('shows the price alone when the page price is unknown', () => {
    const v = verdict(answer(offer('Walmart', 298)), { pagePrice: null, host: 'www.bestbuy.com' });
    expect(v).toMatchObject({ kind: 'price-only', saving: null });
    expect(v.top.store).toBe('Walmart');
  });

  it('says so when no other trusted store has it', () => {
    expect(verdict(answer(offer('Best Buy', 300)), { pagePrice: 329.99, host: 'www.bestbuy.com' }).kind).toBe('no-other-store');
    expect(verdict(answer(null, [offer('eBay', 150, { trust: 'marketplace' })]), { pagePrice: 329.99, host: 'x.com' }).kind).toBe(
      'no-other-store'
    );
  });

  it('names what it found when nothing is confirmed elsewhere, and never as a saving', () => {
    // New Balance 880v15 on newbalance.com, 2026-12-08: New Balance was the
    // only confirmed store; REI's price was unconfirmed; two small shops.
    const rei = offer('REI', 115.73, { condition: 'Price not confirmed. Check the store', unconfirmed: true });
    const v = verdict(answer(offer('New Balance', 114.99), [rei, offer('Fleet Feet', 114.95, { trust: 'unknown' })]), {
      pagePrice: 114.99,
      host: 'www.newbalance.com',
    });
    expect(v).toMatchObject({ kind: 'no-other-store', top: null, saving: null, others: 2 });
    expect(v.unconfirmed).toBe(rei);
    // Only unverified sellers elsewhere: a count, no store named.
    const none = verdict(answer(offer('New Balance', 114.99), [offer('Fleet Feet', 114.95, { trust: 'unknown' })]), {
      pagePrice: 114.99,
      host: 'www.newbalance.com',
    });
    expect(none).toMatchObject({ kind: 'no-other-store', unconfirmed: null, others: 1 });
    // Nothing but the page's own store.
    expect(verdict(answer(offer('New Balance', 114.99)), { pagePrice: 114.99, host: 'www.newbalance.com' })).toMatchObject({
      kind: 'no-other-store',
      unconfirmed: null,
      others: 0,
    });
  });

  it('claims nothing for closest matches or empty answers', () => {
    expect(verdict(answer(null, [offer('Walmart', 100)], 'closest'), { pagePrice: 329.99 })).toEqual({
      kind: 'closest',
      top: null,
      saving: null,
    });
    expect(verdict(answer(null, [], 'none'), { pagePrice: 329.99 }).kind).toBe('none');
    expect(verdict(null).kind).toBe('none');
    expect(verdict(undefined, undefined).kind).toBe('none');
  });

  it('ignores malformed offers', () => {
    const v = verdict(answer({ store: 'Walmart', price: '298', trust: 'verified' }, [null, offer('Target', NaN), offer('Costco', 310)]), {
      pagePrice: 329.99,
      host: 'www.bestbuy.com',
    });
    expect(v.top.store).toBe('Costco');
  });
});

describe('namesOneVariant', () => {
  it('sees a size or an audience in a listing title', () => {
    expect(namesOneVariant("adidas Women's Samba OG Shoes, Size 7.5, Blue/Indigo")).toBe(true);
    expect(namesOneVariant('H&M Relaxed-fit Half-zip Polo Shirt in Gray at Nordstrom, Size X-Large')).toBe(true);
    expect(namesOneVariant("UGG Men's Tasman Slipper in Black/amphora at Nordstrom, Size 14")).toBe(true);
    expect(namesOneVariant('UNIQLO Ultra Light Down Jacket, Brown, Size: XS')).toBe(true);
    expect(namesOneVariant('adidas Mens Samba OG')).toBe(true);
  });

  it('leaves titles of one-version products alone', () => {
    expect(namesOneVariant('Apple AirPods Pro 3 Wireless Earbuds with Active Noise Cancellation')).toBe(false);
    expect(namesOneVariant('Sony WH-1000XM6 Wireless Noise Canceling Headphones, Black')).toBe(false);
    expect(namesOneVariant('Ninja 4-Qt Air Fryer AF101')).toBe(false);
    expect(namesOneVariant('Unisex Ultra Light Down Jacket')).toBe(false);
    expect(namesOneVariant('Full Size Keyboard with 104 keys')).toBe(false);
    expect(namesOneVariant(undefined)).toBe(false);
  });
});

describe('buildQuery with a brand and its slogan', () => {
  it('keeps the brand and drops the slogan', () => {
    expect(buildQuery({ name: 'Cosy Luxe Hoodie', brand: 'Gymshark | We Do Gym', host: 'www.gymshark.com', siteName: 'Gymshark' })).toBe(
      'Gymshark Cosy Luxe Hoodie'
    );
  });
});

describe('buildQuery with a brand that carries a mark', () => {
  it('leaves the mark out of the search', () => {
    // Nordstrom publishes the brand as "UGG®"; the search went out with the mark in it (2026-12-19).
    expect(buildQuery({ name: "Women's Tasman II Slipper", brand: 'UGG®', host: 'www.nordstrom.com' })).toBe("UGG Women's Tasman II Slipper");
    expect(buildQuery({ name: 'Flowstate™ Quencher', brand: 'Stanley™' })).toBe('Stanley Flowstate Quencher');
  });
});

describe('storePagesElsewhere', () => {
  const page = (store, link = `https://www.${store.toLowerCase().replace(/[^a-z]/g, '')}.com/p/1`) => ({ store, title: 'UGG Tasman II', link });

  it('lists the trusted stores Pick sent, in order', () => {
    const out = storePagesElsewhere({ alsoAt: [page('Nordstrom'), page('Zappos')] }, 'www.ugg.com');
    expect(out.map((p) => p.store)).toEqual(['Nordstrom', 'Zappos']);
  });

  it('leaves out the store the shopper is on', () => {
    const out = storePagesElsewhere({ alsoAt: [page('Nordstrom'), page('Zappos')] }, 'www.nordstrom.com');
    expect(out.map((p) => p.store)).toEqual(['Zappos']);
  });

  it('is empty for an answer from before Pick sent the list', () => {
    expect(storePagesElsewhere({ match: 'same-item', offers: [] }, 'www.nordstrom.com')).toEqual([]);
    expect(storePagesElsewhere(null)).toEqual([]);
  });

  it('drops anything that is not a store with a secure link, and a store named twice', () => {
    const out = storePagesElsewhere(
      {
        alsoAt: [
          null,
          'Nordstrom',
          { store: '', link: 'https://www.nordstrom.com/s/1' },
          { store: 'Kohl\'s', link: 'javascript:alert(1)' },
          { store: 'Macy\'s', link: 'http://www.macys.com/shop/product/1' },
          page('Zappos'),
          page('zappos '),
        ],
      },
      ''
    );
    expect(out.map((p) => p.store)).toEqual(['Zappos']);
  });
});

describe('a page that sells a unit that is not new', () => {
  it('says how the name marks it', () => {
    expect(notNewPhrase('Sony WH-1000XM5/B Wireless Industry Leading Noise Canceling Bluetooth Headphones (Renewed)')).toBe('Renewed');
    expect(notNewPhrase('Refurbished Apple iPad Air 11-inch')).toBe('Refurbished');
    expect(notNewPhrase('Dyson V8 Cordless Vacuum - Certified Refurbished')).toBe('Certified Refurbished');
    expect(notNewPhrase('Bose QuietComfort Headphones, Open-Box')).toBe('Open-Box');
    expect(notNewPhrase('Nintendo Switch OLED Pre-Owned')).toBe('Pre-Owned');
  });

  it('is null for a new product, and for names that only use the words', () => {
    expect(notNewPhrase('Sony WH-1000XM5 Wireless Noise Canceling Headphones')).toBeNull();
    expect(notNewPhrase("Levi's Men's 501 Used Look Jeans")).toBeNull();
    expect(notNewPhrase('Renew Life Probiotic')).toBeNull();
    expect(notNewPhrase('')).toBeNull();
    expect(notNewPhrase(undefined)).toBeNull();
  });

  it('is searched for as the product itself', () => {
    expect(buildQuery({ name: 'Sony WH-1000XM5/B Wireless Headphones (Renewed)' })).toBe('Sony WH-1000XM5/B Wireless Headphones');
    expect(buildQuery({ name: 'Refurbished Apple iPad Air 11-inch', brand: 'Apple' })).toBe('Apple iPad Air 11-inch');
  });
});
