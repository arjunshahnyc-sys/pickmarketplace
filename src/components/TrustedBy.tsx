'use client';

import { motion } from 'motion/react';
import { useReveal } from '@/lib/motion/useReveal';
import { extendedRetailerLogos } from './RetailerLogos';

// The landing page's ONE retailer list and ONE sourcing sentence. Every other
// copy of both was merged into this strip on 2026-09-01; don't add another
// list elsewhere on the page. Every name in the strip must be a store that
// actually appears in US Google Shopping results (Amazon and Costco do not,
// so they are not listed); that is what makes the strip an honest claim.
//
// A still row between two rules, not a scrolling carousel (owner,
// 2026-12-30: the page looked "vibe coded").
export function TrustedBy() {
  const reveal = useReveal();
  return (
    <motion.section {...reveal()} className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-2 pb-4">
      <div className="border-y border-gray-200 py-7">
        {/* Sentence case, not an all-caps eyebrow: this is the page's one
            sourcing disclaimer and it has to be readable. */}
        <p className="mb-5 text-sm text-neutral-600">
          Pick gets its prices from Google Shopping listings across retailers including
        </p>
        {/* One row from lg up; wraps on narrower screens. */}
        <ul className="logo-strip -mx-5 -my-2 flex flex-wrap items-center lg:mx-0 lg:flex-nowrap lg:justify-between">
          {extendedRetailerLogos.map((retailer) => (
            <li key={retailer.name} className="logo-strip-item mx-5 my-2 flex h-8 items-center opacity-60 grayscale lg:mx-0">
              <img
                src={retailer.src}
                alt={retailer.name}
                className="h-6 w-auto max-w-[104px] object-contain lg:h-5 lg:max-w-[84px]"
                loading="lazy"
              />
            </li>
          ))}
        </ul>
      </div>
    </motion.section>
  );
}
