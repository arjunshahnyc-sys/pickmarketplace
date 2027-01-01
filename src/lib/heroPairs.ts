// The price pairs shown over the homepage hero video (HeroBackdrop in
// components/HomePhotos.tsx).
//
// Owner, 2026-12-31: the delivery clip "makes it look like a shipping
// company", and clips of people shopping do not by themselves show
// "finding a cheaper product". So each beat of the video is two quick
// shots of the same kind of thing, and the page lays a card over each:
// the product people know with its price, then a cheaper one like it.
//
// What is real: every pair is the top of a live compare page on
// pickmarketplace.app, read on the `checked` date: `known` is that page's
// lowest real price for the product, `cheaper` is the "Similar pick" under
// it. The prices are fixed here, not fetched, so the card says when they
// were found and links to the compare pages for today's.
//
// What is NOT claimed: that the clip shows the product. The clips are
// stock footage of the same kind of thing (homePhotoSources.md), which is
// why the card names the product and the caption says the clips are stock.
//
// The video is cut to HERO_PAIR_SECONDS by marketing/quick-pick-ad
// (src/HeroPairs.tsx). Changing the number of pairs or the timing here
// means rendering the video again.

export interface HeroPairOffer {
  name: string;
  price: number;
  store: string;
}

export interface HeroPair {
  /** The compare page the pair was read from. */
  slug: string;
  /** The date on that page when it was read. */
  checked: string;
  known: HeroPairOffer;
  cheaper: HeroPairOffer;
}

export const HERO_PAIRS: HeroPair[] = [
  {
    slug: 'sony-wh-1000xm6',
    checked: '2026-12-29',
    known: { name: 'Sony WH-1000XM6', price: 378.0, store: 'Sony' },
    cheaper: { name: 'JBL Live 780NC', price: 129.95, store: 'Nordstrom' },
  },
  {
    slug: 'dyson-airwrap-id',
    checked: '2026-12-31',
    known: { name: 'Dyson Airwrap i.d.', price: 519.99, store: 'Best Buy' },
    cheaper: { name: 'BaBylissPRO Style/Switch', price: 187.49, store: 'Sally Beauty' },
  },
  {
    slug: 'nike-club-fleece-hoodie',
    checked: '2026-12-30',
    known: { name: 'Nike Club Fleece Hoodie', price: 39.98, store: "DICK'S" },
    cheaper: { name: 'Athletic Works Pullover Hoodie', price: 16.98, store: 'Walmart' },
  },
];

/** When the prices above were found, as the caption says it. */
export const HERO_PAIRS_CHECKED = 'Dec 29 to 31, 2026';

/** How long each shot of a pair is on screen in the video, in seconds. */
export const HERO_PAIR_SECONDS = { known: 1.4, cheaper: 1.8 };

const BEAT = HERO_PAIR_SECONDS.known + HERO_PAIR_SECONDS.cheaper;

/** Which card belongs on screen at `seconds` into the (looping) video. */
export function heroPairAt(seconds: number, pairs: number = HERO_PAIRS.length): { pair: number; cheaper: boolean } {
  const loop = pairs * BEAT;
  if (!Number.isFinite(seconds) || loop <= 0) return { pair: 0, cheaper: false };
  // A hair forward, so a frame that lands exactly on a cut shows the new card.
  const t = (((seconds + 0.001) % loop) + loop) % loop;
  const pair = Math.min(pairs - 1, Math.floor(t / BEAT));
  return { pair, cheaper: t - pair * BEAT >= HERO_PAIR_SECONDS.known };
}

/** "66% less": the whole percent the cheaper one is below the known one. */
export function heroPairSaving(pair: HeroPair): number {
  return Math.round(((pair.known.price - pair.cheaper.price) / pair.known.price) * 100);
}

/** "$1,299.99": prices here are US dollars, as the compare pages show them. */
export function heroPairPrice(price: number): string {
  return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
