import { describe, expect, it } from 'vitest';
import { COMPARISONS, comparisonForQuery } from '../comparisons';

// The results page shows a product's cheaper alternatives only when the
// search names that catalog product (CheaperOnesLikeIt, 2026-12-30).
describe('comparisonForQuery', () => {
  it('matches the entry\'s own search and its name, whatever the case or punctuation', () => {
    for (const typed of ['sony wh-1000xm6', 'Sony WH-1000XM6', ' sony  wh 1000xm6 ', 'SONY WH-1000XM6!']) {
      expect(comparisonForQuery(typed)?.slug, typed).toBe('sony-wh-1000xm6');
    }
    expect(comparisonForQuery('Apple AirPods Pro 3')?.slug).toBe('airpods-pro-3');
    expect(comparisonForQuery('airpods pro 3')?.slug).toBe('airpods-pro-3');
  });

  it('matches nothing for another product, an accessory, a broader search or no search', () => {
    for (const typed of ['sony wh-1000xm6 case', 'sony headphones', 'wh-1000xm6', 'sony wh-1000xm7', '', '   ']) {
      expect(comparisonForQuery(typed), typed).toBeUndefined();
    }
  });

  it('every catalog entry is found by its own search', () => {
    for (const entry of COMPARISONS) {
      expect(comparisonForQuery(entry.query)?.query, entry.slug).toBe(entry.query);
    }
  });
});
