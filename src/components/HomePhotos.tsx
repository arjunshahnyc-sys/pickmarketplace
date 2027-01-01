'use client';

// The homepage's pictures around the search: the hero video behind the
// headline and the search (with its price cards), and the "Try anything" tiles. The files, their sizes and
// their alt text live in lib/homePhotos.ts; they are stand-in stock
// photographs until the owner supplies his own.
//
// Images go through next/image: each sits in a box with a fixed aspect
// ratio (`fill`), so nothing moves when it loads; only the hero photo is
// preloaded, the rest load lazily as they come near the screen.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useReducedMotion } from 'motion/react';
import { Pause, Play } from 'lucide-react';
import { HERO_PHOTO, HERO_VIDEO, TRY_PHOTOS } from '@/lib/homePhotos';
import { HERO_PAIRS, HERO_PAIRS_CHECKED, heroPairAt, heroPairPrice, heroPairSaving } from '@/lib/heroPairs';

/** Pick sells and ships nothing: said wherever a photo shows a parcel (DoorstepStory.tsx). */
export const SHIPS_FROM_STORE = 'Orders ship from the store you buy from. Pick does not sell or ship anything.';

/**
 * The card over the hero video: the product people know with its price,
 * then a cheaper one like it (lib/heroPairs.ts). It is what makes the
 * video say "cheaper" and not only "shopping". Both states have the same
 * rows, so the card never changes size; the one-line name is cut short
 * with an ellipsis for the same reason.
 *
 * The card changes about every second and a half, so it is hidden from
 * screen readers; they get the same pairs once, as a plain list.
 */
function HeroPairCard({ pair, cheaper }: { pair: number; cheaper: boolean }) {
  const entry = HERO_PAIRS[pair];
  const offer = cheaper ? entry.cheaper : entry.known;
  return (
    <div className="w-full max-w-sm lg:w-[21.5rem] lg:max-w-none">
      <div
        aria-hidden="true"
        className={`rounded-2xl border bg-[rgba(12,18,17,0.86)] px-4 py-3 text-white lg:px-5 lg:py-4 ${cheaper ? 'border-[#2A9D8F]' : 'border-white/15'}`}
      >
        {/* Keyed, so each change of card plays the short rise again. */}
        <div key={`${pair}-${cheaper ? 'cheaper' : 'known'}`} className="hero-pair-in">
          <p className={`text-xs font-semibold lg:text-sm ${cheaper ? 'text-[#5CC4B6]' : 'text-white/65'}`}>
            {cheaper ? 'A cheaper one like it' : 'The one you know'}
          </p>
          <p className="mt-1 truncate text-base font-semibold leading-snug lg:text-xl">{offer.name}</p>
          <p className="mt-1 flex items-baseline gap-3 lg:mt-2">
            <span className={`font-heading text-3xl font-bold tabular-nums lg:text-5xl ${cheaper ? 'text-[#5CC4B6]' : 'text-white'}`}>
              {heroPairPrice(offer.price)}
            </span>
            {cheaper && <span className="text-sm text-white/65 line-through tabular-nums lg:text-lg">{heroPairPrice(entry.known.price)}</span>}
          </p>
          <p className="mt-1 flex items-center gap-2 text-xs text-white/65 lg:text-sm">
            <span>at {offer.store}</span>
            {cheaper && (
              <span className="rounded-full bg-[#12332F] px-2.5 py-0.5 font-bold text-[#63DBB7]">{heroPairSaving(entry)}% less</span>
            )}
          </p>
        </div>
      </div>
      <ul className="sr-only">
        {HERO_PAIRS.map((p) => (
          <li key={p.slug}>
            {p.known.name}, {heroPairPrice(p.known.price)} at {p.known.store}. A cheaper one like it: {p.cheaper.name},{' '}
            {heroPairPrice(p.cheaper.price)} at {p.cheaper.store}, {heroPairSaving(p)}% less.
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-white/80">
        Prices Pick found {HERO_PAIRS_CHECKED}. Clips are stock footage.{' '}
        {/* prefetch off: the compare pages are paid for on first visit. */}
        <Link href="/compare" prefetch={false} className="font-medium text-white underline underline-offset-2 hover:text-[#5CC4B6]">
          See today&apos;s prices
        </Link>
      </p>
    </div>
  );
}

/**
 * The hero: a short, silent video as the backdrop of the headline and the
 * search (owner, 2026-12-30: "put the big video on top of the search ...
 * or make it a background"). Since 2026-12-31 it is "Pairs": quick shots
 * of the same kind of thing two at a time, with a price card over each
 * (HeroPairCard above), because the delivery clip it replaced "makes it
 * look like a shipping company" (owner). The card follows the video's
 * clock, so it changes on the cuts and stops when the video is paused.
 *
 * A dark wash lies over the video so white type reads on any frame. The
 * first frame is an image, so the panel is never empty; the video itself
 * is fetched only once the page has loaded, and not at all for a visitor
 * who asked for no motion, who sees the first frame and the first pair's
 * cheaper card. It loops, so it has a pause button.
 *
 * The panel runs edge to edge and fills the first screen under the header.
 * The picture is clipped on its own layer; the content is not clipped, so
 * the search box's list of recent searches can hang below the panel.
 */
export function HeroBackdrop({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  // Once it has played, the video stays in view when paused.
  const [started, setStarted] = useState(false);
  const [card, setCard] = useState({ pair: 0, cheaper: false });

  useEffect(() => {
    const el = video.current;
    if (!el || reduced) return;
    el.play().catch(() => {});
  }, [reduced]);

  // While the video plays, read its clock every frame and change the card
  // only when the shot changes.
  useEffect(() => {
    const el = video.current;
    if (!el || !playing) return;
    let frame = 0;
    const tick = () => {
      const next = heroPairAt(el.currentTime);
      setCard((now) => (now.pair === next.pair && now.cheaper === next.cheaper ? now : next));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };

  return (
    <div className="hero-backdrop relative flex items-end md:items-center">
      <div className="absolute inset-0 overflow-hidden bg-[#0C1917]">
        <Image
          src={HERO_PHOTO.src}
          alt={HERO_PHOTO.alt}
          fill
          preload
          sizes="100vw"
          className="object-cover"
        />
        {!reduced && (
          <video
            ref={video}
            muted
            loop
            playsInline
            preload="none"
            aria-hidden="true"
            tabIndex={-1}
            width={HERO_VIDEO.width}
            height={HERO_VIDEO.height}
            onPlaying={() => {
              setPlaying(true);
              setStarted(true);
            }}
            onPause={() => setPlaying(false)}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${started ? 'opacity-100' : 'opacity-0'}`}
          >
            <source src={HERO_VIDEO.srcWide} type="video/mp4" media="(min-width: 1024px)" />
            <source src={HERO_VIDEO.src} type="video/mp4" />
          </video>
        )}
        <div className="hero-backdrop-shade absolute inset-0" aria-hidden="true" />
      </div>

      {/* Phones and tablets: the card above the headline. Wide screens:
          beside it, level with the headline, clear of the corner notice. */}
      <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6 lg:flex-row-reverse lg:items-center lg:justify-between lg:gap-10 lg:px-8">
        <HeroPairCard pair={reduced ? 0 : card.pair} cheaper={reduced ? true : card.cheaper} />
        <div className="min-w-0 lg:flex-1">{children}</div>
      </div>

      {!reduced && (
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? 'Pause the video' : 'Play the video'}
          className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-[rgba(0,0,0,0.6)] text-white hover:bg-[rgba(0,0,0,0.8)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}

/** "Try anything": photo tiles that run the searches the text links ran. */
export function TryAnythingTiles({ onSearch }: { onSearch: (term: string) => void }) {
  return (
    <section aria-labelledby="try-anything">
      <h2 id="try-anything" className="mb-3 text-sm font-medium text-neutral-600">
        Try anything
      </h2>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {TRY_PHOTOS.map(({ term, photo }) => (
          <li key={term}>
            <button
              type="button"
              onClick={() => onSearch(term)}
              aria-label={`Search for ${term}`}
              className="group block w-full rounded-xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2A9D8F]"
            >
              <span className="relative block aspect-square overflow-hidden rounded-xl bg-gray-100">
                <Image
                  src={photo.src}
                  alt={photo.alt}
                  fill
                  sizes="(min-width: 1024px) 170px, (min-width: 640px) 22vw, 30vw"
                  className="object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                />
              </span>
              <span className="mt-2 block text-sm font-medium leading-snug text-neutral-800 group-hover:text-[#1F7A6F]">{term}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
