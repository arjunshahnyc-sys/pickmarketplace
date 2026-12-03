'use client';

// "Quick Pick": the announcement of the Chrome extension (extension/),
// under the "One World, One Marketplace" section on the landing page.
//
// The right-hand side is a small working model of the extension: a made-up
// store page with the Pick icon in its toolbar. Clicking the icon opens the
// popup the way the real one opens, and "Try another" walks through three
// examples, one of which is a page that already has the best price (the
// extension says so, and so does this).
//
// Honesty rules: the products, the store and the prices here are invented,
// so the model is labeled "Example" and names no real store or product.
// The date is the owner's (2026-12-02: "coming January 2027").

import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Headphones, MousePointerClick, CupSoda, Wind, type LucideIcon } from 'lucide-react';
import { useReveal } from '@/lib/motion/useReveal';
import { AnimatedAmount } from './AnimatedAmount';
import { PickLogo } from './PickLogo';

export const EXTENSION_NAME = 'Quick Pick';
export const EXTENSION_ARRIVES = 'January 2027';

interface Example {
  icon: LucideIcon;
  name: string;
  /** The made-up page's price. */
  here: number;
  /** The made-up trusted price elsewhere; null when this page is the best. */
  elsewhere: number | null;
}

const EXAMPLES: Example[] = [
  { icon: Headphones, name: 'Noise canceling headphones', here: 458, elsewhere: 348 },
  { icon: Wind, name: 'Cordless stick vacuum', here: 329.99, elsewhere: 249.99 },
  { icon: CupSoda, name: '40 oz insulated tumbler', here: 35, elsewhere: null },
];

const usd = (value: number) => `$${value.toFixed(2)}`;

const POINTS = ['One click on any product page', 'Only stores you can trust', 'Nothing runs until you click'];

export function ExtensionTeaserSection() {
  const reveal = useReveal();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const example = EXAMPLES[index];
  const Icon = example.icon;
  const saving = example.elsewhere === null ? null : example.here - example.elsewhere;

  return (
    <motion.section {...reveal()} className="max-w-5xl mx-auto px-6 pt-6 pb-4" aria-labelledby="extension-teaser-title">
      <div
        className="relative overflow-clip border border-[#CFE9E5] p-8 md:p-10"
        style={{ borderRadius: '12px', background: 'linear-gradient(135deg, #FFFFFF 0%, #E8F5F3 100%)' }}
      >
        {/* A slow drifting glow, so the card is not a flat panel. */}
        {!reduced && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#2A9D8F]/15 blur-3xl"
            animate={{ x: [0, -40, 0], y: [0, 30, 0] }}
            transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}

        <div className="relative md:flex md:items-center md:gap-10">
          <div className="min-w-0 flex-1">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-[#14524B] px-3 py-1 text-xs font-semibold text-white">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#7ECEC2] opacity-75 motion-reduce:hidden" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#7ECEC2]" />
              </span>
              Coming {EXTENSION_ARRIVES}
            </p>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-[#2A9D8F]">
              Our Chrome extension
            </p>
            <h2 id="extension-teaser-title" className="mb-3 text-2xl font-semibold tracking-tight md:text-3xl">
              Meet {EXTENSION_NAME}.
            </h2>
            <p className="mb-6 max-w-md leading-relaxed text-black/70">
              Shopping on another site? Click once and Pick tells you if a store you can trust has it for less.
            </p>
            <ul className="space-y-2">
              {POINTS.map((point) => (
                <li key={point} className="flex items-center gap-2 text-sm text-black/80">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2A9D8F]/15">
                    <Check className="h-3 w-3 text-[#14524B]" strokeWidth={3} aria-hidden="true" />
                  </span>
                  {point}
                </li>
              ))}
            </ul>
          </div>

          {/* The working model. */}
          <div className="mt-8 shrink-0 md:mt-0 md:w-[380px]">
            <div className="relative rounded-xl bg-white shadow-[0_18px_50px_rgba(20,82,75,0.18)]">
              <div className="flex items-center gap-2 rounded-t-xl bg-[#EEEEEA] px-3 py-2">
                <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
                <span className="ml-1 flex-1 truncate rounded-full bg-white px-3 py-1 text-[11px] text-black/50">
                  anystore.example
                </span>
                <button
                  type="button"
                  onClick={() => setOpen((was) => !was)}
                  aria-expanded={open}
                  aria-label={open ? `Close the ${EXTENSION_NAME} example` : `Try ${EXTENSION_NAME}: open the example`}
                  className="tap-grow relative flex h-8 w-8 items-center justify-center rounded-lg bg-white ring-2 ring-[#2A9D8F] transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-4"
                >
                  {!open && (
                    <span className="absolute inset-0 animate-ping rounded-lg ring-2 ring-[#2A9D8F] motion-reduce:hidden" aria-hidden="true" />
                  )}
                  <PickLogo size={20} />
                </button>
              </div>

              <div className="min-h-[300px] p-5">
                <p className="mb-3 text-[10px] font-bold uppercase tracking-widest text-black/30">Any store</p>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={example.name}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: reduced ? 0 : 0.2 }}
                  >
                    <div className="mb-3 flex h-24 w-24 items-center justify-center rounded-lg bg-[#F0F0EC]">
                      <Icon className="h-10 w-10 text-black/30" strokeWidth={1.5} aria-hidden="true" />
                    </div>
                    <p className="max-w-[150px] text-sm font-semibold leading-snug">{example.name}</p>
                    <p className="mt-1 text-lg font-bold">{usd(example.here)}</p>
                  </motion.div>
                </AnimatePresence>

                {!open && (
                  <p className="absolute right-4 top-14 flex items-center gap-1.5 text-xs font-semibold text-[#14524B]">
                    <MousePointerClick className="h-4 w-4" aria-hidden="true" />
                    Click the Pick icon
                  </p>
                )}
              </div>

              <AnimatePresence>
                {open && (
                  <motion.div
                    key="popup"
                    initial={{ opacity: 0, scale: 0.85, y: -8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: -6 }}
                    transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 26 }}
                    style={{ transformOrigin: 'top right' }}
                    className="absolute right-2 top-12 w-[232px] max-w-[calc(100%-16px)] rounded-xl border border-black/10 bg-[#FAFAF8] p-3 shadow-[0_14px_40px_rgba(0,0,0,0.22)]"
                    role="status"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-sm font-bold">
                        <PickLogo size={18} />
                        {EXTENSION_NAME}
                      </span>
                      <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-black/50">
                        Example
                      </span>
                    </div>
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={example.name}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: reduced ? 0 : 0.15 }}
                      >
                        {saving !== null && example.elsewhere !== null ? (
                          <div className="rounded-lg border border-[#CFE9E5] bg-[#E8F5F3] p-3">
                            <p className="text-base font-bold leading-tight">
                              <AnimatedAmount to={saving} from={0} active format={usd} duration={0.9} reserve /> less
                            </p>
                            <p className="mt-1 text-xs leading-snug text-black/60">
                              A trusted store has it for {usd(example.elsewhere)}. This page: {usd(example.here)}.
                            </p>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-black/10 bg-white p-3">
                            <p className="text-base font-bold leading-tight">This is a good price</p>
                            <p className="mt-1 text-xs leading-snug text-black/60">
                              No trusted store has it for less. Buy it here.
                            </p>
                          </div>
                        )}
                      </motion.div>
                    </AnimatePresence>
                    <button
                      type="button"
                      onClick={() => setIndex((i) => (i + 1) % EXAMPLES.length)}
                      className="mt-2 w-full rounded-lg bg-[#2A9D8F] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#21867A]"
                    >
                      Try another product
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </motion.section>
  );
}
