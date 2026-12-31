'use client';

// The homepage's photographs around the search: the hero photo behind the
// example card, and the "Try anything" tiles. The files, their sizes and
// their alt text live in lib/homePhotos.ts; until the owner supplies the
// photographs they are marked placeholders.
//
// Images go through next/image: each sits in a box with a fixed aspect
// ratio (`fill`), so nothing moves when it loads; only the hero photo is
// preloaded, the rest load lazily as they come near the screen.

import type { ReactNode } from 'react';
import Image from 'next/image';
import { HERO_PHOTO, TRY_PHOTOS } from '@/lib/homePhotos';

/** Pick sells and ships nothing: said wherever a photo shows a parcel. */
export const SHIPS_FROM_STORE = 'Orders ship from the store you buy from. Pick does not sell or ship anything.';

/** The hero photo, with the example card laid over its lower edge. */
export function HeroPhoto({ children }: { children: ReactNode }) {
  return (
    <div>
      <div className="relative aspect-[3/2] overflow-hidden rounded-2xl bg-gray-100">
        <Image
          src={HERO_PHOTO.src}
          alt={HERO_PHOTO.alt}
          fill
          preload
          sizes="(min-width: 1024px) 480px, calc(100vw - 48px)"
          className="object-cover"
        />
      </div>
      {/* The card is a solid panel, so its text never sits on the photo. */}
      <div className="relative z-10 -mt-12 px-3 sm:-mt-16 sm:px-5">{children}</div>
      <p className="mt-3 px-3 text-xs text-neutral-500 sm:px-5">{SHIPS_FROM_STORE}</p>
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
