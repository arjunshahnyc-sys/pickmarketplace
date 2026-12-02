import { describe, expect, it } from 'vitest';
import type { Comparison, ComparisonRow } from '../comparisonPage';
import { getComparison } from '../comparisons';
import { EXACT_ITEM_CATEGORIES, exactRule } from '../exactItem';
import {
  getPriceCheckEvent,
  PRICE_CHECK_CATEGORIES,
  priceCheckProducts,
  priceCheckRow,
  realDeals,
  summarize,
  typicalPosition,
} from '../priceCheck';

describe('typicalPosition', () => {
  it("places a price against Google's typical range, ends included", () => {
    expect(typicalPosition(198, [278, 348])).toBe('below');
    expect(typicalPosition(278, [278, 348])).toBe('within');
    expect(typicalPosition(300, [278, 348])).toBe('within');
    expect(typicalPosition(348, [278, 348])).toBe('within');
    expect(typicalPosition(360, [278, 348])).toBe('above');
  });

  it('does not make a verdict out of a cent', () => {
    // 2026-11-12: the Ninja air fryer at $89.99 against "$90 to $130".
    expect(typicalPosition(89.99, [90, 130])).toBe('within');
    expect(typicalPosition(199.99, [200, 280])).toBe('within');
    expect(typicalPosition(130.5, [90, 130])).toBe('within');
    expect(typicalPosition(88, [90, 130])).toBe('below');
    expect(typicalPosition(132, [90, 130])).toBe('above');
  });

  it('says nothing without a range', () => {
    expect(typicalPosition(198, null)).toBeNull();
  });
});

const row = (over: Partial<ComparisonRow> = {}): ComparisonRow => ({
  name: 'Sony - WH-1000XM5 Wireless Noise Cancelling Over-the-Ear Headphones - Black',
  store: 'Best Buy',
  url: 'https://www.bestbuy.com/site/p/1',
  image: '',
  price: 198,
  currency: 'USD',
  originalPrice: 398,
  rating: null,
  reviewCount: null,
  trustLevel: 'verified',
  trustLabel: 'Verified retailer',
  conditionLabel: null,
  shippingMinor: 0,
  shippingLabel: 'Shipping',
  preTaxMinor: 19800,
  ...over,
});

const comparison = (top: ComparisonRow | null, topIsVerifiedNew: boolean, range: [number, number] | null = [278, 348]): Comparison =>
  ({
    checkedAt: '2026-11-27T12:00:00Z',
    item: { top, topIsVerifiedNew, referencePrice: 298, googleTypicalRange: range },
  }) as unknown as Comparison;

describe('priceCheckRow', () => {
  const entry = getComparison('sony-wh-1000xm5')!;

  it("sets today's price, the crossed-out price and Google's range side by side", () => {
    // 2026-11-12: $198 at Best Buy, crossed out from $398, typical $278 to $348.
    const r = priceCheckRow(entry, comparison(row(), true));
    expect(r.today?.price).toBe(198);
    expect(r.crossedOut).toBe(398);
    expect(r.googleTypicalRange).toEqual([278, 348]);
    expect(r.position).toBe('below');
    // The "was $398" is above anything Google calls typical.
    expect(r.crossedOutAboveTypical).toBe(true);
  });

  it('does not flag a crossed-out price inside the typical range', () => {
    const r = priceCheckRow(entry, comparison(row({ price: 209.99, originalPrice: 229 }), true, [190, 230]));
    expect(r.position).toBe('within');
    expect(r.crossedOutAboveTypical).toBe(false);
  });

  it('ignores a crossed-out price that is not above the price', () => {
    expect(priceCheckRow(entry, comparison(row({ originalPrice: 198 }), true)).crossedOut).toBeNull();
    expect(priceCheckRow(entry, comparison(row({ originalPrice: null }), true)).crossedOut).toBeNull();
  });

  it('does not treat an unverified or failed result as a price', () => {
    const unverified = priceCheckRow(entry, comparison(row({ store: 'eBay', price: 90 }), false));
    expect(unverified.today).toBeNull();
    expect(unverified.position).toBeNull();
    expect(unverified.crossedOutAboveTypical).toBe(false);
    const failed = priceCheckRow(entry, null);
    expect(failed).toMatchObject({ today: null, crossedOut: null, googleTypicalRange: null, position: null });
  });

  it('has no position when Google gives no range', () => {
    const r = priceCheckRow(entry, comparison(row(), true, null));
    expect(r.today?.price).toBe(198);
    expect(r.position).toBeNull();
    expect(r.crossedOutAboveTypical).toBe(false);
  });
});

describe('the price check catalog', () => {
  it('covers clothing and the electronics and appliance categories, every product with an exact-item rule', () => {
    expect([...PRICE_CHECK_CATEGORIES]).toEqual(['clothing', 'headphones', 'earbuds', 'dorm appliances']);
    expect(PRICE_CHECK_CATEGORIES.filter((c) => !EXACT_ITEM_CATEGORIES.includes(c))).toEqual(['clothing']);
    // 8 clothing (joined 2026-11-30), 9 earbuds, 8 headphones, 10 dorm appliances.
    expect(priceCheckProducts()).toHaveLength(35);
    expect(priceCheckProducts().every((p) => exactRule(p) !== undefined)).toBe(true);
    expect(priceCheckProducts().every((p) => PRICE_CHECK_CATEGORIES.includes(p.category))).toBe(true);
  });

  it('knows the 2026 event, under the address it was first shared at, and nothing made up', () => {
    expect(getPriceCheckEvent('holiday-deals')).toMatchObject({ name: 'Holiday Deals', endsOn: '2027-01-04' });
    expect(getPriceCheckEvent('black-friday')).toBeUndefined();
    expect(getPriceCheckEvent('prime-day')).toBeUndefined();
  });
});

describe('summarize', () => {
  it('counts confirmed prices, positions and inflated crossed-out prices', () => {
    const entry = getComparison('sony-wh-1000xm5')!;
    const rows = [
      priceCheckRow(entry, comparison(row({ price: 198, originalPrice: 398 }), true)),
      priceCheckRow(entry, comparison(row({ price: 300, originalPrice: 320 }), true)),
      priceCheckRow(entry, comparison(row({ price: 360, originalPrice: null }), true)),
      priceCheckRow(entry, comparison(row({ price: 150, originalPrice: null }), true, null)),
      priceCheckRow(entry, null),
    ];
    expect(summarize(rows)).toEqual({ confirmed: 4, ranged: 3, below: 1, within: 1, above: 1, inflatedCrossedOut: 1 });
  });
});

describe('priceCheckRow photo', () => {
  const entry = getComparison('sony-wh-1000xm5')!;
  const withTop = (top: ComparisonRow, rows: ComparisonRow[] = [top]) =>
    ({ item: { top, topIsVerifiedNew: true, googleTypicalRange: null, rows } }) as unknown as Comparison;

  it("uses the confirmed listing's photo", () => {
    const top = row({ image: 'https://img.example/a.jpg' });
    expect(priceCheckRow(entry, withTop(top)).image).toBe('https://img.example/a.jpg');
  });

  it("prefers Google's own large photo of the product over a listing thumbnail", () => {
    const top = row({ image: 'https://img.example/a.jpg' });
    const c = withTop(top);
    c.item.googlePhoto = 'https://img.example/large.jpg';
    expect(priceCheckRow(entry, c).image).toBe('https://img.example/large.jpg');
    c.item.googlePhoto = null;
    expect(priceCheckRow(entry, c).image).toBe('https://img.example/a.jpg');
  });

  it('falls back to another listing, and to none', () => {
    const top = row();
    expect(priceCheckRow(entry, withTop(top, [top, row({ image: 'https://img.example/b.jpg' })])).image).toBe(
      'https://img.example/b.jpg'
    );
    expect(priceCheckRow(entry, withTop(top)).image).toBeNull();
    expect(priceCheckRow(entry, null).image).toBeNull();
  });

  it('refuses a photo that is not https', () => {
    expect(priceCheckRow(entry, withTop(row({ image: 'http://img.example/a.jpg' }))).image).toBeNull();
  });
});

describe('realDeals', () => {
  const entry = getComparison('sony-wh-1000xm5')!;
  const at = (price: number, range: [number, number] | null) =>
    priceCheckRow(entry, {
      item: { top: row({ price, originalPrice: null }), topIsVerifiedNew: true, googleTypicalRange: range, rows: [] },
    } as unknown as Comparison);

  it('keeps only prices below the usual range, deepest first', () => {
    const rows = [at(190, [198, 400]), at(300, [198, 400]), at(99, [198, 400]), at(50, null), priceCheckRow(entry, null)];
    expect(realDeals(rows).map((r) => r.today!.price)).toEqual([99, 190]);
  });
});
