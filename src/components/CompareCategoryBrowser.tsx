'use client';

// The category menu on /compare. The page used to open on Earbuds and list
// every product; the owner asked (2026-12-02) for a menu of the kinds of
// product first, two to a row, with the products shown once one is picked.
//
// Every product link stays in the page's HTML whether or not its category
// is open (closed ones are `hidden`), so search engines still find all of
// them here. A hidden tile's photo is lazy and does not load, so a closed
// category costs nothing.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Brush,
  ChevronDown,
  CupSoda,
  Ear,
  Headphones,
  Refrigerator,
  Shirt,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

export interface CompareGroup {
  category: string;
  label: string;
  entries: Array<{ slug: string; name: string }>;
}

const ICONS: Record<string, LucideIcon> = {
  earbuds: Ear,
  headphones: Headphones,
  skincare: Sparkles,
  'dorm appliances': Refrigerator,
  textbooks: BookOpen,
  clothing: Shirt,
  drinkware: CupSoda,
  beauty: Brush,
};

const idOf = (category: string) => category.replace(/\s+/g, '-');

export function CompareCategoryBrowser({ groups }: { groups: CompareGroup[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const picked = useRef(false);

  // A link such as /compare#headphones opens that category.
  useEffect(() => {
    const fromHash = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1));
      const match = groups.find((g) => idOf(g.category) === hash);
      if (match) setOpen(match.category);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [groups]);

  // After a pick, bring the products into view (they can be below the fold
  // on a phone).
  useEffect(() => {
    if (!open || !picked.current) return;
    picked.current = false;
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [open]);

  const pick = (category: string) => {
    const next = open === category ? null : category;
    picked.current = next !== null;
    setOpen(next);
    window.history.replaceState(null, '', next ? `#${idOf(next)}` : window.location.pathname);
  };

  return (
    <div>
      <ul className="grid grid-cols-2 gap-3" aria-label="Kinds of product">
        {groups.map((group) => {
          const Icon = ICONS[group.category] ?? Sparkles;
          const isOpen = open === group.category;
          return (
            <li key={group.category}>
              <button
                type="button"
                onClick={() => pick(group.category)}
                aria-expanded={isOpen}
                aria-controls={`cat-${idOf(group.category)}`}
                className={`tap-grow group flex w-full items-center gap-3 rounded-2xl border p-4 text-left transition md:p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2A9D8F] ${
                  isOpen
                    ? 'border-[#2A9D8F] bg-[#E8F5F3] shadow-sm'
                    : 'border-black/10 bg-white hover:-translate-y-0.5 hover:border-[#2A9D8F] hover:shadow-md'
                }`}
              >
                <span
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors ${
                    isOpen ? 'bg-[#2A9D8F] text-white' : 'bg-[#2A9D8F]/15 text-[#14524B]'
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-snug text-neutral-900">{group.label}</span>
                  <span className="block text-xs text-neutral-600">{group.entries.length} products</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-neutral-600 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </li>
          );
        })}
      </ul>

      <div ref={panelRef} className="scroll-mt-24">
        {open === null && (
          <p className="mt-6 text-sm text-neutral-600">Choose a kind of product to see what Pick has checked.</p>
        )}
        {groups.map((group) => (
          <section
            key={group.category}
            id={`cat-${idOf(group.category)}`}
            aria-label={group.label}
            hidden={open !== group.category}
            className="mt-8"
          >
            <h2 className="mb-3 text-xl font-semibold text-neutral-900">{group.label}</h2>
            {/* Picture tiles. The photo comes from /api/compare-thumb, which
                looks it up only when a tile comes into view (see that route
                for the cost model); the name under it is static. */}
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {group.entries.map((entry) => (
                <li key={entry.slug}>
                  <Link
                    href={`/compare/${entry.slug}`}
                    // A prefetch would render the target, and a render is a
                    // paid search (see the cost model on the page itself).
                    prefetch={false}
                    className="group block h-full rounded-2xl border border-black/10 bg-white p-3 transition hover:border-[#2A9D8F] hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2A9D8F]"
                  >
                    <span className="block aspect-square overflow-hidden rounded-xl bg-gray-100 p-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/compare-thumb/${entry.slug}`}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        width={240}
                        height={240}
                        className="h-full w-full object-contain mix-blend-multiply transition-transform duration-200 group-hover:scale-[1.04]"
                      />
                    </span>
                    <span className="mt-2 block text-sm font-medium leading-snug text-neutral-900 group-hover:text-[#1F7A6F]">
                      {entry.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-[#1F7A6F]">See cheaper alternatives</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
