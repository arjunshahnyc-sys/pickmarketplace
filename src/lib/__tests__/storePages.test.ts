// "Also sold at" (lib/storePages.ts): which web results may be listed in
// the extension's popup as a trusted store's own page for the product. No
// price ever comes from here, so what is pinned is the store, the kind of
// page and the product.

import { describe, expect, it } from 'vitest';
import { looksLikeProductPage, MAX_STORE_PAGES, storeForUrl, storePagesFrom } from '../storePages';

const result = (link: string, title: string) => ({ link, title, snippet: '', position: 1 });

// The first page of a web search for the slipper, 2026-12-29.
const UGG = [
  result('https://www.ugg.com/women-slippers/tasman-ii/1174470.html', 'Tasman II Slipper for Women'),
  result('https://www.nordstrom.com/s/ugg-tasman-ii-slipper-women/8083472?srsltid=AY6E962Ff9', 'UGG® Tasman II Slipper (Women)'),
  result('https://www.dickssportinggoods.com/p/ugg-womens-tasman-ii-slippers-25uggwcasuwtsmnblcbbd/25uggwcasuwtsmnblcbbd?srsltid=AY6', "UGG Women's Tasman II Slippers"),
  result('https://www.amazon.com/clp/B0DPJH8ZRQ', "UGG Women's Tasman II Slipper"),
  result('https://www.journeys.com/product/womens-ugg-tasman-2-slipper-chestnut-582252?srsltid=AY6', 'Womens UGG® Tasman II Slipper - Chestnut'),
  result('https://www.footlocker.com/product/model/ugg-tasman-ii-womens/449887.html?srsltid=AY6', "UGG Tasman II - Women's"),
  result('https://www.ebay.com/b/UGG-Tasman-Slippers-for-Women/11632/bn_7116745791', '25+ UGG Tasman Slippers for Women for sale'),
];

describe('storeForUrl', () => {
  it("names a registered store on its own site", () => {
    expect(storeForUrl('https://www.nordstrom.com/s/x/1')?.displayName).toBe('Nordstrom');
    expect(storeForUrl('https://www.bestbuy.com/product/x/sku/1')?.displayName).toBe('Best Buy');
  });

  it('is nobody on a lookalike, a stray subdomain, a marketplace or plain http', () => {
    expect(storeForUrl('https://nordstrom-outlet.com/s/x/1')).toBeNull();
    expect(storeForUrl('https://deals.nordstrom.com.evil.example/s/x/1')).toBeNull();
    expect(storeForUrl('https://evil.nordstrom.com/s/x/1')).toBeNull();
    expect(storeForUrl('https://www.amazon.com/dp/B0DPJH8ZRQ')).toBeNull();
    expect(storeForUrl('https://www.ebay.com/itm/1')).toBeNull();
    expect(storeForUrl('http://www.nordstrom.com/s/x/1')).toBeNull();
    expect(storeForUrl('not a link')).toBeNull();
  });
});

describe('looksLikeProductPage', () => {
  it.each([
    'https://www.nordstrom.com/s/ugg-tasman-ii-slipper-women/8083472',
    'https://www.target.com/p/stanley-40-oz-stainless-steel-h2-0-flowstate-quencher-tumbler/-/A-88429520',
    'https://www.sephora.com/product/the-ordinary-deciem-niacinamide-10-zinc-1-P427417',
    'https://www.newbalance.com/pd/sport-essentials-fleece-jogger/MP41503.html',
    'https://www.bhphotovideo.com/c/product/1899532-REG/sony_wh1000xm6_b_wh_1000xm6_wireless_noise_canceling.html',
    'https://www.sweetwater.com/store/detail/WH1KXM6Blk--sony-wh-1000xm6-headphones-with-bluetooth-black',
    'https://www.macys.com/shop/product/levis-mens-501-original-fit-jeans?ID=2484',
    'https://www.stanley1913.com/products/adventure-quencher-travel-tumbler-40-oz',
    'https://www.stanley1913.com/collections/tumblers/products/the-quencher-tumbler',
    'https://www.walmart.com/ip/Ninja-4-Qt-Air-Fryer/123456',
  ])('takes one product: %s', (url) => {
    expect(looksLikeProductPage(url)).toBe(true);
  });

  it.each([
    'https://www.target.com/s/ordinary+niacinamide+zinc',
    'https://www.champssports.com/category/clothing/new-balance/joggers.html',
    'https://www.newbalance.com/sport-essentials-collection/',
    'https://www.zappos.com/product/review/10005859',
    'https://theordinary.com/en-us/blog/niacinamide-benefits-uses.html',
    'https://www.allbirds.com/blogs/news/tree-runner-nz-press-release',
    'https://www.apple.com/airpods/',
    'https://www.apple.com/airpods/compare/?modelList=airpods-2nd-gen,airpods-pro',
    'https://www.amazon.com/clp/B0DPJH8ZRQ',
    'https://www.stanley1913.com/collections/tumblers',
    'https://www.bestbuy.com/',
    'https://www.bestbuy.com/site/searchpage.jsp?st=airpods',
  ])('leaves out a page that is not one product: %s', (url) => {
    expect(looksLikeProductPage(url)).toBe(false);
  });
});

describe('storePagesFrom', () => {
  it("lists registered stores' own product pages, in Google's order, without tracking", () => {
    const pages = storePagesFrom("UGG Women's Tasman II Slipper", UGG);
    expect(pages.map((p) => p.store)).toEqual(['Nordstrom', "Dick's Sporting Goods", 'Journeys', 'Foot Locker']);
    expect(pages[0]).toEqual({
      store: 'Nordstrom',
      title: 'UGG® Tasman II Slipper (Women)',
      link: 'https://www.nordstrom.com/s/ugg-tasman-ii-slipper-women/8083472',
    });
    expect(pages.every((p) => !p.link.includes('srsltid'))).toBe(true);
  });

  it('never lists more than the popup has room for', () => {
    expect(storePagesFrom("UGG Women's Tasman II Slipper", [...UGG, ...UGG]).length).toBeLessThanOrEqual(MAX_STORE_PAGES);
  });

  it('skips a store the answer already shows with a price, however the feed spells it', () => {
    const pages = storePagesFrom("UGG Women's Tasman II Slipper", UGG, ['Nordstrom', "DICK'S Sporting Goods"]);
    expect(pages.map((p) => p.store)).toEqual(['Journeys', 'Foot Locker']);
  });

  it('lists a store once', () => {
    const twice = [
      result('https://www.stanley1913.com/products/adventure-quencher-travel-tumbler-40-oz', 'The Quencher® H2.0 Flowstate™ Tumbler | 40 OZ'),
      result('https://www.stanley1913.com/products/quencher-h2-0-flowstate-tumbler-40-oz-summer-nights', 'The Quencher® H2.0 Flowstate™ Tumbler | 40 OZ'),
    ];
    expect(storePagesFrom('Stanley Quencher H2.0 Flowstate Tumbler 40 oz', twice)).toHaveLength(1);
  });

  it('holds a title to the searched product: another product, another model or another audience is left out', () => {
    const others = [
      result('https://www.zappos.com/p/new-balance-athletics-fleece-jogger/product/9925984', "Men's New Balance Athletics French Terry Jogger"),
      result('https://www.zappos.com/p/new-balance-sport-essentials-fleece-joggers/product/9925983', "Women's New Balance Sport Essentials Fleece Joggers"),
      result('https://www.newbalance.com/pd/sport-essentials-fleece-jogger/MP41503.html', 'Sport Essentials Fleece Jogger - New Balance'),
    ];
    expect(storePagesFrom("New Balance Men's Sport Essentials Fleece Jogger", others).map((p) => p.store)).toEqual(['New Balance']);

    const models = [
      result('https://www.bestbuy.com/product/sony-wh-ch720n/JJ1/sku/1', 'Sony WH-CH720N Wireless Noise Canceling Headphones'),
      result('https://www.target.com/p/sony-wh-1000xm6-bundle/-/A-1', 'Sony WH-1000XM6 Headphones Bundle with Case'),
      result('https://www.walmart.com/ip/Sony-WH-1000XM6/55', 'Sony WH-1000XM6 Wireless Noise Canceling Headphones'),
    ];
    expect(storePagesFrom('Sony WH-1000XM6', models).map((p) => p.store)).toEqual(['Walmart']);
  });

  it('answers a malformed result list with nothing', () => {
    expect(storePagesFrom('Sony WH-1000XM6', undefined)).toEqual([]);
    expect(storePagesFrom('Sony WH-1000XM6', [null, 4, { link: 5 }, { link: 'https://www.walmart.com/ip/x/1' }])).toEqual([]);
  });
});
