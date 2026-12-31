import { describe, expect, it } from 'vitest';
import { storeButton, storeLinkKind } from '../storeLink';

// 2026-12-30: Target and Best Buy results carried store search links and
// Mercari and Whatnot results a Google Shopping search link, and the
// product page's button said "Go to <store>" for all of them.
describe('storeLinkKind', () => {
  it('reads the store search pages Pick builds as searches', () => {
    for (const url of [
      'https://www.target.com/s?searchTerm=Acme%20X100',
      'https://www.bestbuy.com/site/searchpage.jsp?st=Acme%20X100',
      'https://www.walmart.com/search?q=Acme%20X100',
      'https://www.amazon.com/s?k=Acme%20X100',
      'https://www.lowes.com/search?searchTerm=Acme',
      'https://www.ebay.com/sch/i.html?_nkw=Acme',
      'https://www.nordstrom.com/sr?origin=keywordsearch&keyword=Acme',
      'https://www.homedepot.com/s/Acme%20X100',
      'https://www.costco.com/CatalogSearch?keyword=Acme',
      'https://www.macys.com/shop/search?keyword=Acme',
      'https://www.kohls.com/search.jsp?submit-search=web-regular&search=Acme',
      'https://www.wayfair.com/keyword.php?keyword=Acme',
      'https://www.nike.com/w?q=Acme',
      'https://www.etsy.com/search?q=Acme',
    ]) {
      expect(storeLinkKind(url), url).toBe('store-search');
    }
  });

  it('tells a Google Shopping search from Google\'s page for one product', () => {
    expect(storeLinkKind('https://www.google.com/search?tbm=shop&q=acme%20x100')).toBe('google-search');
    expect(storeLinkKind('https://www.google.com/search?ibp=oshop&q=acme&prds=pid:123')).toBe('google-page');
    expect(storeLinkKind('https://www.google.com/shopping/product/123')).toBe('google-page');
  });

  it('a product page, or anything it cannot read, is a page', () => {
    expect(storeLinkKind('https://www.target.com/p/acme-x100/-/A-123')).toBe('page');
    expect(storeLinkKind('https://www.bestbuy.com/site/acme-x100/6500000.p?skuId=6500000')).toBe('page');
    expect(storeLinkKind('https://www.mercari.com/us/item/m123/')).toBe('page');
    expect(storeLinkKind('not a link')).toBe('page');
  });
});

describe('storeButton', () => {
  it('names the store\'s site only when the lookup found the listing there', () => {
    expect(storeButton({ retailer: 'Target', sellerHost: 'target.com', fallbackKind: 'store-search' })).toEqual({ label: 'Go to target.com', note: null });
  });

  it('says it is a search when it is one', () => {
    const target = storeButton({ retailer: 'Target', sellerHost: null, fallbackKind: 'store-search' });
    expect(target.label).toBe('Search on Target');
    expect(target.note).toMatch(/search/);
    const mercari = storeButton({ retailer: 'Mercari', fallbackKind: 'google-search' });
    expect(mercari.label).toBe('Search Google Shopping');
    expect(mercari.note).toMatch(/Google Shopping search/);
    expect(storeButton({ retailer: 'Whatnot', fallbackKind: 'google-page' }).label).toBe('See it on Google Shopping');
  });

  it('keeps "Go to <store>" for a link that is a page', () => {
    expect(storeButton({ retailer: 'Adorama', fallbackKind: 'page' })).toEqual({ label: 'Go to Adorama', note: null });
  });
});
