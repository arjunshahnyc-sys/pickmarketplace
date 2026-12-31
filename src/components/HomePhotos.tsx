'use client';

// The homepage's pictures around the search: the hero video above the
// example card, and the "Try anything" tiles. The files, their sizes and
// their alt text live in lib/homePhotos.ts; they are stand-in stock
// photographs until the owner supplies his own.
//
// Images go through next/image: each sits in a box with a fixed aspect
// ratio (`fill`), so nothing moves when it loads; only the hero photo is
// preloaded, the rest load lazily as they come near the screen.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image from 'next/image';
import { useReducedMotion } from 'motion/react';
import { Pause, Play } from 'lucide-react';
import { HERO_PHOTO, HERO_VIDEO, TRY_PHOTOS } from '@/lib/homePhotos';

/** Pick sells and ships nothing: said wherever a photo shows a parcel. */
export const SHIPS_FROM_STORE = 'Orders ship from the store you buy from. Pick does not sell or ship anything.';

/**
 * The hero: a short, silent delivery video over the example card (owner,
 * 2026-12-30: the photo with the card laid over it "looks chopped", use a
 * delivery video). The first frame is an image, so the box is never empty;
 * the video itself is fetched only once the page has loaded, and not at
 * all for a visitor who asked for no motion. It loops, so it has a pause
 * button.
 */
export function HeroPhoto({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  // Once it has played, the video stays in view when paused.
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const el = video.current;
    if (!el || reduced) return;
    el.play().catch(() => {});
  }, [reduced]);

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };

  return (
    <div>
      <div className="relative aspect-video overflow-hidden rounded-2xl bg-gray-100">
        <Image
          src={HERO_PHOTO.src}
          alt={HERO_PHOTO.alt}
          fill
          preload
          sizes="(min-width: 1024px) 480px, calc(100vw - 48px)"
          className="object-cover"
        />
        {!reduced && (
          <>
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
              <source src={HERO_VIDEO.src} type="video/mp4" />
            </video>
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? 'Pause the video' : 'Play the video'}
              className="absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
            </button>
          </>
        )}
      </div>
      <p className="mt-2 text-xs text-neutral-500">{SHIPS_FROM_STORE}</p>
      <div className="mt-4">{children}</div>
    </div>
  );
}

/** "Try anything": photo tiles that run the searches the text links ran. */
export function TryAnythingTiles({ onSearch }: { onSearch: (term: string) => void }) {
  return (
    <section aria-labelledby="try-anything" className="max-w-5xl mx-auto px-6 pb-8">
      <h2 id="try-anything" className="mb-3 text-sm font-medium text-neutral-600">
        Try anything
      </h2>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-7">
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
                  sizes="(min-width: 1024px) 124px, (min-width: 640px) 22vw, 30vw"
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
