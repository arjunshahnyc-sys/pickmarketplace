'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { HomeDeal, HomeDeals } from '@/lib/holidayDeal';
import { isHolidayDealsWindow } from '@/lib/season';

// Holiday Deals with Pick Marketplace (the price check page), featured on
// the landing page: a pill above
// the headline (in the first fold on every screen) and a dark band right
// under the hero, in the look of the page they link to
// (PriceCheckView.tsx). The headline is the owner's, the same one that page
// carries.
//
// Both are in the markup all year and hidden by CSS (.holiday-deals-only,
// globals.css) unless HolidayTheme.tsx has marked
// <html data-sale="holiday-deals">, which it does from 2026-11-20 through
// 2027-01-04 on the visitor's own clock (lib/season.ts). Nothing to remove
// on January 5.
//
// The band leads with the real deals (2026-11-27, owner: real deals, not
// more cheaper alternatives): up to four products from the price
// check page that are below their usual price today, with photos. They come
// from /api/holiday-deals, which reads the page's own day-long data and
// runs no searches of its own. Until they arrive, or if there are none, the
// band is the plain headline and button.
//
// The links never prefetch: rendering /price-check/holiday-deals runs about a
// hundred paid searches. The page is cached for a day, so more visitors from
// here do not mean more searches.
//
// The event's name is written out here and not read from lib/priceCheck.ts,
// which would pull the whole exact-item rule set into the landing page's
// bundle. Next year's event is a new decision anyway (the dates are pinned).
// Built for Black Friday, renamed Cyber Monday on 2026-11-29, and Holiday
// Deals with Pick Marketplace since 2026-12-02 (owner).
const EVENT_NAME = 'Holiday Deals with Pick Marketplace';
const HREF = '/price-check/holiday-deals';

export function HolidayDealsPill() {
  return (
    <p className="holiday-deals-only mb-4">
      <Link
        href={HREF}
        prefetch={false}
        className="group inline-flex min-h-11 items-center gap-2 rounded-full bg-[#07110F] py-2 pl-4 pr-3.5 text-sm font-semibold text-white transition hover:bg-[#14524B] md:min-h-0"
      >
        <span className="h-2 w-2 rounded-full bg-[#8DEBDD]" aria-hidden="true" />
        Holiday Deals with Pick Marketplace
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
    </p>
  );
}

// One request per page view, shared by the first fold's card and the band.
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

function DealTile({ deal }: { deal: HomeDeal }) {
  return (
    <li>
      <a
        href={deal.href}
        target="_blank"
        rel={deal.sponsored ? 'noopener noreferrer sponsored' : 'noopener noreferrer'}
        className="group flex h-full flex-col rounded-2xl bg-white p-3 text-neutral-900 transition hover:-translate-y-0.5 hover:shadow-lg"
      >
        <span className="block aspect-square overflow-hidden rounded-xl bg-gray-100 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={deal.image}
            alt=""
            loading="lazy"
            decoding="async"
            width={240}
            height={240}
            className="h-full w-full object-contain mix-blend-multiply transition-transform duration-200 group-hover:scale-[1.04]"
          />
        </span>
        <span className="mt-3 block text-2xl font-black leading-none tracking-tight md:text-3xl">{money(deal.price)}</span>
        <span className="mt-1 block text-xs text-neutral-500">Usually {money(deal.usualLow)} and up</span>
        <span className="mt-2 block text-sm font-medium leading-snug line-clamp-2">{deal.name}</span>
        <span className="mt-auto block pt-1 text-sm text-[#1F7A6F]">at {deal.store} ↗</span>
      </a>
    </li>
  );
}

export function HolidayDealsBand() {
  const [data, setData] = useState<HomeDeals | null>(null);
  useEffect(() => {
    // Nothing is asked for outside the window: the band is hidden then.
    if (!isHolidayDealsWindow(new Date())) return;
    let live = true;
    loadHomeDeals().then((d) => {
      if (live && d && (d.deals.length > 0 || d.hero)) setData(d);
    });
    return () => {
      live = false;
    };
  }, []);
  const deals = data?.deals ?? [];

  return (
    <section aria-labelledby="holiday-deals-band" className="holiday-deals-only relative overflow-hidden bg-[#07110F] text-white">
      {/* Two soft lights behind the type; decoration only. */}
      <div aria-hidden="true" className="pointer-events-none absolute -left-32 -top-40 h-[28rem] w-[28rem] rounded-full bg-[#2A9D8F]/25 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-48 right-[-8rem] h-[26rem] w-[26rem] rounded-full bg-[#8DEBDD]/10 blur-3xl" />
      <div className="relative mx-auto max-w-5xl px-6 py-12 md:py-16">
        {deals.length > 0 ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#8DEBDD] md:text-base">Real deals today</p>
            <h2
              id="holiday-deals-band"
              className="mt-4 max-w-4xl text-[2.5rem] font-black uppercase leading-[0.95] tracking-tight sm:text-6xl md:text-7xl"
            >
              Holiday deals with Pick Marketplace
            </h2>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/75">
              Priced below what they usually sell for. Checked today.
            </p>
            <ul className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {deals.map((deal) => (
                <DealTile key={deal.slug} deal={deal} />
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#8DEBDD] md:text-base">{EVENT_NAME}</p>
            <h2
              id="holiday-deals-band"
              className="mt-4 max-w-4xl text-[2.5rem] font-black uppercase leading-[0.95] tracking-tight sm:text-6xl md:text-7xl"
            >
              The true cheapest price
            </h2>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/75">
              Find it below: today&apos;s price next to what it usually sells for.
            </p>
          </>
        )}
        <Link
          href={HREF}
          prefetch={false}
          className="group mt-8 inline-flex min-h-12 items-center gap-2 rounded-xl bg-white px-6 py-3 text-base font-semibold text-[#07110F] transition hover:bg-[#8DEBDD]"
        >
          {data && data.total > deals.length ? `See all ${data.total} deals` : 'Check the prices'}
          <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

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
          {rotation[index]?.inRange ? 'Lowest price today' : 'Holiday deal'}
        </span>
        <span className="text-xs text-neutral-500">Checked today</span>
      </div>

      <div className="grid">
        {rotation.map((deal, i) => (
          <HeroDeal key={deal.slug} deal={deal} shown={i === index} />
        ))}
      </div>

      {(state.total > 1 || rotation.length > 1) && (
        <div className="mt-3 flex min-h-6 items-center justify-between gap-3">
          {state.total > 1 ? (
            <Link
              href={HREF}
              prefetch={false}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1F7A6F] hover:text-[#14524B]"
            >
              See all {state.total} deals
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : (
            <span />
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
