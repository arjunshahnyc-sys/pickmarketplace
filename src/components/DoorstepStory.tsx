'use client';

// "The price on the tag isn't the price at your door", told in three
// photographs: the store's warehouse, the parcel in transit, the front
// door. Over them an example order adds up line by line: item price, then
// shipping, then import duty and tax, then the total. It replaces the
// drawn globe film (owner, 2026-12-30: real photography of products,
// packages and delivery).
//
// Honesty rules: the numbers are made up and the panel says "Example".
// They are not an estimate for any real order or country, so they do not
// change with the country picked below; real estimates are on every
// result card. Pick ships nothing, and the caption says so.
//
// It changes by itself, so it has a pause button and three step buttons;
// under prefers-reduced-motion it does not play and rests on the last
// shot, with the whole sum showing.

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useReducedMotion } from 'motion/react';
import { Pause, Play } from 'lucide-react';
import { DOORSTEP_PHOTOS } from '@/lib/homePhotos';
import { SHIPS_FROM_STORE } from './HomePhotos';

// Made-up figures, in dollars. The total is their sum (tested).
export const EXAMPLE_LINES = [
  { label: 'Item price', amount: 120 },
  { label: 'Shipping', amount: 14 },
  { label: 'Import duty', amount: 9 },
  { label: 'Tax', amount: 11 },
] as const;
export const EXAMPLE_TOTAL = EXAMPLE_LINES.reduce((sum, line) => sum + line.amount, 0);

/** Each shot, and how many of the lines above it has added so far. */
const SHOTS = [
  { photo: DOORSTEP_PHOTOS.warehouse, name: 'At the store', lines: 1 },
  { photo: DOORSTEP_PHOTOS.transit, name: 'On the way', lines: 2 },
  { photo: DOORSTEP_PHOTOS.door, name: 'At your door', lines: 4 },
] as const;

const SHOT_MS = 3600;
const usd = (value: number) => `$${value.toFixed(2)}`;

export default function DoorstepStory() {
  const reduced = useReducedMotion();
  const [shot, setShot] = useState(0);
  const [playing, setPlaying] = useState(true);
  // A visitor who asked for no motion gets the last shot, still.
  const [picked, setPicked] = useState(false);
  const current = reduced && !picked ? SHOTS.length - 1 : shot;
  const shown = SHOTS[current].lines;
  const atDoor = current === SHOTS.length - 1;

  useEffect(() => {
    if (reduced || !playing) return;
    const next = setTimeout(() => setShot((n) => (n + 1) % SHOTS.length), SHOT_MS);
    return () => clearTimeout(next);
  }, [shot, playing, reduced]);

  return (
    <div>
      <div className="relative aspect-[4/5] overflow-hidden bg-[#0C1917] sm:aspect-[16/10] lg:aspect-[2/1]">
        {SHOTS.map((s, i) => (
          <Image
            key={s.photo.src}
            src={s.photo.src}
            alt={i === current ? s.photo.alt : ''}
            aria-hidden={i === current ? undefined : true}
            fill
            sizes="(min-width: 1280px) 1216px, calc(100vw - 32px)"
            className={`object-cover transition-opacity duration-700 motion-reduce:transition-none ${i === current ? 'opacity-100' : 'opacity-0'}`}
          />
        ))}

        {/* The example order. A solid dark panel, so it reads on any photo. */}
        <div className="absolute inset-x-3 bottom-3 rounded-xl bg-[#07110F]/90 p-4 text-white ring-1 ring-white/15 sm:inset-x-auto sm:left-5 sm:bottom-5 sm:w-[300px]">
          <p className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold text-[#8DEBDD]">{SHOTS[current].name}</span>
            <span className="rounded bg-white/15 px-1.5 py-0.5 font-medium text-white">Example</span>
          </p>
          {/* Read out as one sentence; the rows are the picture of it. */}
          <p className="sr-only">
            Example order with made-up numbers: {EXAMPLE_LINES.map((line) => `${line.label} ${usd(line.amount)}`).join(', ')}, total at your door{' '}
            {usd(EXAMPLE_TOTAL)}.
          </p>
          <dl aria-hidden="true" className="space-y-1 text-sm">
            {EXAMPLE_LINES.map((line, i) => (
              <div
                key={line.label}
                className={`flex justify-between transition-opacity duration-500 motion-reduce:transition-none ${i < shown ? 'opacity-100' : 'opacity-25'}`}
              >
                <dt>{line.label}</dt>
                <dd className="tabular-nums">{i < shown ? usd(line.amount) : 'to come'}</dd>
              </div>
            ))}
            <div className="mt-2 flex justify-between border-t border-white/20 pt-2 font-semibold">
              <dt>{atDoor ? 'Total at your door' : 'So far'}</dt>
              <dd className="tabular-nums">{usd(EXAMPLE_LINES.slice(0, shown).reduce((sum, line) => sum + line.amount, 0))}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3 sm:px-6">
        {!reduced && (
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause the photos' : 'Play the photos'}
            className="flex h-11 w-11 items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8DEBDD]"
          >
            {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
          </button>
        )}
        {SHOTS.map((s, i) => (
          <button
            key={s.name}
            type="button"
            onClick={() => {
              setShot(i);
              setPicked(true);
              setPlaying(false);
            }}
            aria-pressed={i === current}
            className={`min-h-11 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8DEBDD] ${
              i === current ? 'bg-[#8DEBDD] text-[#07110F]' : 'bg-white/10 text-white/85 hover:bg-white/20'
            }`}
          >
            {i + 1}. {s.name}
          </button>
        ))}
        <p className="basis-full text-xs text-white/60 sm:ml-auto sm:basis-auto">{SHIPS_FROM_STORE}</p>
      </div>
    </div>
  );
}
