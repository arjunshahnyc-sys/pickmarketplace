'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { checkedLabel, type HomeDeal, type HomeDeals } from '@/lib/holidayDeal';
import { isHolidayDealsWindow } from '@/lib/season';

// The first fold's deal card on the landing page: real deals from the
// price check page, one at a time, from 2026-11-20 through 2027-01-04 on
// the visitor's own clock (lib/season.ts). Outside those dates it is the
// standing example. The deals come from /api/holiday-deals, which reads the
// price check page's own day-long data and runs no searches of its own.
//
// The pill above the headline and the dark band under the hero that also
// lived here were removed on 2026-12-30 at the owner's request.
//
// The link never prefetches: rendering /price-check/holiday-deals runs about
// a hundred paid searches.
const HREF = '/price-check/holiday-deals';

// One request per page view.
// Null for anything that is not a usable answer.
let homeDeals: Promise<HomeDeals | null> | null = null;
function loadHomeDeals(): Promise<HomeDeals | null> {
  homeDeals ??= fetch('/api/holiday-deals')
    .then((r) => (r.ok ? (r.json() as Promise<HomeDeals>) : null))
    .then((d) => (d && Array.isArray(d.deals) ? d : null))
    .catch(() => null);
  return homeDeals;
}

const money = (n: number) => `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(2)}`;

/**
 * The first fold's proof card. While Holiday Deals runs it is the real
 * deals from today's price check, one at a time (2026-11-27, owner: a Black
 * Friday deal in place of the Sony example; 2026-11-28, owner: the deals
 * rotate, a new one about every five seconds). The rest of the year, or when
 * there is no deal to show, it is `fallback`, the standing example.
 *
 * The server always renders the fallback (the window is the visitor's
 * clock). In the window, CSS keeps that fallback invisible but in place
 * (.holiday-deals-waits, globals.css) until the deals have answered, so the
 * example is not seen flashing by before the deal replaces it. No answer
 * within a few seconds (the day's first visitor waits on the searches)
 * shows the example after all.
 *
 * The rotation is the first-fold deal and then the band's, the same request.
 * Every deal is laid out in the same grid cell and only the current one is
 * shown, so the card is as tall as its tallest deal and the page under it
 * never moves. It holds still while the mouse is over the card or the
 * keyboard is inside it, and does not turn by itself for visitors who ask
 * for reduced motion: the dots still work.
 */
const HERO_WAIT_MS = 4000;
const ROTATE_MS = 5000;

function HeroDeal({ deal, shown }: { deal: HomeDeal; shown: boolean }) {
  const below = deal.usualLow - deal.price;
  return (
    <div
      inert={!shown}
      // The old deal is gone before the new one comes up, so the two are
      // never read through each other.
      className={`col-start-1 row-start-1 flex flex-col transition ease-out motion-reduce:transition-none ${
        shown ? 'opacity-100 delay-200 duration-500' : 'pointer-events-none translate-y-2 scale-[0.98] opacity-0 duration-200'
      }`}
    >
      <a
        href={deal.href}
        target="_blank"
        rel={deal.sponsored ? 'noopener noreferrer sponsored' : 'noopener noreferrer'}
        className="group block"
      >
        <span className="block aspect-[2/1] overflow-hidden rounded-xl bg-gray-100 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={deal.image}
            alt=""
            width={480}
            height={240}
            className="h-full w-full object-contain mix-blend-multiply transition-transform duration-200 group-hover:scale-[1.03]"
          />
        </span>
        <span className="mt-4 block text-lg font-semibold leading-snug text-neutral-900">{deal.name}</span>
        <span className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-5xl font-bold tracking-tight tabular-nums text-[#14524B]">{money(deal.price)}</span>
          {deal.crossedOut !== null && (
            <span className="text-xl text-neutral-400 line-through decoration-neutral-400">{money(deal.crossedOut)}</span>
          )}
          <span className="text-sm font-medium text-[#1F7A6F]">at {deal.store} ↗</span>
        </span>
      </a>

      <div className="mt-auto pt-4">
        <div className="border-t border-black/10 pt-3">
          {deal.inRange ? (
            <p className="text-sm text-neutral-700">
              <span className="text-2xl font-bold text-[#14524B]">Lowest price</span> Pick confirmed today
            </p>
          ) : (
            <p className="text-sm text-neutral-700">
              <span className="text-2xl font-bold tabular-nums text-[#14524B]">{money(below)} below</span>{' '}
              what it usually sells for
            </p>
          )}
          <p className="mt-1 text-xs text-neutral-500">
            Usually {money(deal.usualLow)} to {money(deal.usualHigh)}, per Google.
            {deal.crossedOut !== null && ` The store crossed out ${money(deal.crossedOut)}.`}
          </p>
        </div>
      </div>
    </div>
  );
}

export function HolidayDealsHero({ fallback }: { fallback: ReactNode }) {
  // null: not answered yet (and, outside the window, never asked).
  const [state, setState] = useState<HomeDeals | 'none' | null>(null);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!isHolidayDealsWindow(new Date())) return;
    let live = true;
    const giveUp = new Promise<null>((resolve) => setTimeout(() => resolve(null), HERO_WAIT_MS));
    Promise.race([loadHomeDeals(), giveUp]).then((d) => {
      if (live) setState(d && (d.hero || (d.more?.length ?? 0) > 0) ? d : 'none');
    });
    return () => {
      live = false;
    };
  }, []);

  const rotation: HomeDeal[] =
    state && state !== 'none' ? [...(state.hero ? [state.hero] : []), ...state.deals, ...(state.more ?? [])] : [];
  const count = rotation.length;
  useEffect(() => {
    if (count < 2 || held) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Restarts with every change of deal, so a dot pressed by hand gets its
    // full five seconds too.
    const turn = setTimeout(() => setIndex((i) => (i + 1) % count), ROTATE_MS);
    return () => clearTimeout(turn);
  }, [count, held, index]);

  if (state === null) return <div className="holiday-deals-waits">{fallback}</div>;
  if (state === 'none') return <>{fallback}</>;
  return (
    <div
      className="rounded-2xl border border-black/10 bg-white/80 p-4 shadow-[0_2px_12px_rgba(0,0,0,0.06)] backdrop-blur-sm md:p-5"
      // A finger has no "leave", so only a mouse holds the rotation.
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHeld(false)}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#07110F] px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-white">
          <span className="h-1.5 w-1.5 rounded-full bg-[#8DEBDD]" aria-hidden="true" />
          {rotation[index]?.inRange ? 'Lowest price today' : 'Deal today'}
        </span>
        <span className="text-xs text-neutral-500">{checkedLabel(state.checkedAt, new Date())}</span>
      </div>

      <div className="grid">
        {rotation.map((deal, i) => (
          <HeroDeal key={deal.slug} deal={deal} shown={i === index} />
        ))}
      </div>

      {(
        <div className="mt-3 flex min-h-6 items-center justify-between gap-3">
          {(
            <Link
              href={HREF}
              prefetch={false}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1F7A6F] hover:text-[#14524B]"
            >
              See all deals
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
          {rotation.length > 1 && (
            <div className="-mr-2 flex items-center">
              {rotation.map((deal, i) => (
                <button
                  key={deal.slug}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Deal ${i + 1} of ${rotation.length}: ${deal.name}`}
                  aria-current={i === index ? 'true' : undefined}
                  className="group flex h-6 w-6 items-center justify-center"
                >
                  <span
                    className={`h-2 rounded-full transition-all duration-300 motion-reduce:transition-none ${
                      i === index ? 'w-5 bg-[#14524B]' : 'w-2 bg-black/20 group-hover:bg-black/40'
                    }`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
