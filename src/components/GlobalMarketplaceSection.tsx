'use client';

// "One World, One Marketplace": the landed-cost value proposition.
//
// Rendered ONLY behind LANDED_COST_ENABLED (the caller gates it): this
// section claims the capability, so it must never render on a deployment
// that is not showing it. Copy stays inside the honesty rules: estimates
// are called estimates, nothing reads like a quote, and the shipping
// method (published parcel rates at typical weights) is said plainly.

import { motion } from 'motion/react';
import { useReveal } from '@/lib/motion/useReveal';
import { useDestination } from '@/contexts/DestinationContext';
import PriceFlight from './PriceFlight';
import WorldFilm from './WorldFilm';

// The picker's order (the header uses the same one).
const DESTINATIONS = ['US', 'CA', 'GB', 'DE', 'FR', 'AU', 'JP', 'IN'];
const NAME: Record<string, string> = {
  US: 'United States',
  CA: 'Canada',
  GB: 'United Kingdom',
  DE: 'Germany',
  FR: 'France',
  AU: 'Australia',
  JP: 'Japan',
  IN: 'India',
};

export function GlobalMarketplaceSection() {
  const reveal = useReveal();
  const { destination, setCountry } = useDestination();
  const home = NAME[destination.country] ? destination.country : 'US';
  return (
    <motion.section {...reveal()} className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-10 pb-4" aria-labelledby="one-world-title">
      {/* The drawn flight on top (PriceFlight.tsx: a plane picks up each
          cost on the way to the door; owner, 2026-12-31), the claim and
          the country picker under it, then the One World film
          (WorldFilm.tsx; owner, 2026-12-30: keep it), all on one dark card. */}
      <div className="overflow-hidden rounded-xl bg-[#07110F] text-white ring-1 ring-white/10">
        <PriceFlight />
        <div className="p-6 md:flex md:items-end md:justify-between md:gap-10 md:p-8">
          <div className="min-w-0">
            <h2 id="one-world-title" className="mb-2 max-w-xl text-2xl font-semibold tracking-tight md:text-3xl">
              The price on the tag isn&apos;t the price at your door.
            </h2>
            {/* Two short lines (2026-11-19, owner: fewer words on the homepage).
                "Estimates, never quotes" keeps the honesty rule in view; the
                method is spelled out on /how-it-works and in each breakdown. */}
            <p className="max-w-xl leading-relaxed text-white/75">
              Pick adds shipping, import duty and tax, in your currency, and ranks by the total.
              Estimates, never quotes.
            </p>
          </div>
          <div className="mt-5 shrink-0 md:mt-0">
            <p className="mb-2 text-xs text-white/60">
              Delivering to <span className="font-semibold text-white">{NAME[home]}</span>
            </p>
            {/* The same choice as the header's picker (owner, 2026-12-02:
                it should be clickable here too). It sets where every
                result's total is estimated for; the example above is made
                up and stays as it is. */}
            <div className="flex flex-wrap gap-1.5">
              {DESTINATIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCountry(c)}
                  aria-pressed={c === home}
                  aria-label={`Deliver to ${NAME[c]}`}
                  className={`tap-grow relative rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8DEBDD] ${
                    c === home ? 'bg-[#8DEBDD] text-[#07110F]' : 'bg-white/10 text-white/85 hover:bg-white/20'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="border-t border-white/10">
          <WorldFilm home={home} />
        </div>
      </div>
    </motion.section>
  );
}
