import { describe, expect, it } from 'vitest';
import { COMPARISONS } from '../comparisons';
import { HERO_PAIRS, HERO_PAIR_SECONDS, heroPairAt, heroPairPrice, heroPairSaving } from '../heroPairs';

// The cards over the hero video must change on the video's cuts, and must
// only ever show a cheaper product as cheaper.

describe('hero price pairs', () => {
  it('shows the known product first, then the cheaper one, for each pair in turn', () => {
    expect(heroPairAt(0)).toEqual({ pair: 0, cheaper: false });
    expect(heroPairAt(1.39)).toEqual({ pair: 0, cheaper: false });
    expect(heroPairAt(1.4)).toEqual({ pair: 0, cheaper: true });
    expect(heroPairAt(3.19)).toEqual({ pair: 0, cheaper: true });
    expect(heroPairAt(3.2)).toEqual({ pair: 1, cheaper: false });
    expect(heroPairAt(4.6)).toEqual({ pair: 1, cheaper: true });
    expect(heroPairAt(6.4)).toEqual({ pair: 2, cheaper: false });
    expect(heroPairAt(9.59)).toEqual({ pair: 2, cheaper: true });
  });

  it('starts again when the video loops, and survives a bad time', () => {
    const loop = HERO_PAIRS.length * (HERO_PAIR_SECONDS.known + HERO_PAIR_SECONDS.cheaper);
    expect(heroPairAt(loop)).toEqual({ pair: 0, cheaper: false });
    expect(heroPairAt(loop + 1.5)).toEqual({ pair: 0, cheaper: true });
    expect(heroPairAt(Number.NaN)).toEqual({ pair: 0, cheaper: false });
    expect(heroPairAt(-0.5).pair).toBe(HERO_PAIRS.length - 1);
  });

  it('every pair is a real compare page and a real saving', () => {
    const slugs = new Set(COMPARISONS.map((c) => c.slug));
    for (const pair of HERO_PAIRS) {
      expect(slugs.has(pair.slug)).toBe(true);
      expect(pair.cheaper.price).toBeLessThan(pair.known.price);
      expect(heroPairSaving(pair)).toBeGreaterThanOrEqual(25);
      expect(pair.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('says the saving and the price the way the compare pages do', () => {
    expect(HERO_PAIRS.map(heroPairSaving)).toEqual([66, 64, 58]);
    expect(heroPairPrice(378)).toBe('$378.00');
    expect(heroPairPrice(1299.5)).toBe('$1,299.50');
  });
});
