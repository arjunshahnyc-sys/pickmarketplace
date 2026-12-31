'use client';

// "Cheaper ones like it": above the results of a search that names one of
// the catalog's products, the cheaper products of other brands Pick found
// for it, with what they share and how much less they cost.
//
// The picks are the comparison page's own (/api/alternatives), so the two
// can never disagree. A search that names no catalog product, a product
// with no pick that passed Pick's bar, or a failed lookup shows nothing at
// all: no placeholder, no example, no made-up product.
//
// The page mounts this with key={query}, so a new search starts clean.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { isAffiliateUrl } from '@/lib/affiliate';
import type { CheaperAlternatives } from '@/lib/cheaperAlternatives';
import { comparisonForQuery, getAlternativeSearch } from '@/lib/comparisons';
import type { ComparisonTwin } from '@/lib/comparisonPage';
import { currencySymbol, formatPrice } from '@/lib/formatters';

type Found = Extract<CheaperAlternatives, { match: true }>;

const money = (amount: number, currency: string) => `${currencySymbol(currency)}${formatPrice(amount, currency)}`;

const checkedFormat = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

function Pick({ pick, against }: { pick: ComparisonTwin; against: string }) {
  const href = pick.clickUrl ?? pick.url;
  const rel = isAffiliateUrl(pick.url) ? 'noopener noreferrer sponsored' : 'noopener noreferrer';
  return (
    <li className="flex gap-4 rounded-xl border border-black/10 bg-white p-4">
      {pick.image && (
        <a href={href} target="_blank" rel={rel} className="block h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-gray-100 p-2" tabIndex={-1} aria-hidden="true">
          {/* A store's own thumbnail from the search feed: remote, small and
              already sized, like the product cards'. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pick.image} alt="" width={96} height={96} loading="lazy" decoding="async" className="h-full w-full object-contain mix-blend-multiply" />
        </a>
      )}
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold leading-snug text-neutral-900 line-clamp-2">{pick.name}</h3>
        <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
          <span className="text-xl font-bold text-neutral-900">{money(pick.price, pick.currency)}</span>
          <span className="text-sm font-semibold text-[#1F7A6F]">{pick.savingsPercent}% less</span>
        </p>
        <p className="mt-0.5 text-xs text-neutral-600">
          at {pick.store} · {pick.trustLabel}
          {pick.conditionLabel ? ` · ${pick.conditionLabel}` : ''}
        </p>
        {pick.sharedSpecs.length > 0 && (
          <p className="mt-2 text-xs leading-relaxed text-neutral-700">
            <span className="font-medium text-neutral-900">Shares with the {against}:</span> {pick.sharedSpecs.join(', ')}
          </p>
        )}
        <a
          href={href}
          target="_blank"
          rel={rel}
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-[#2A9D8F] px-3 text-sm font-medium text-[#1F7A6F] transition hover:bg-[#2A9D8F] hover:text-white"
        >
          See it at {pick.store}
        </a>
      </div>
    </li>
  );
}

export default function CheaperOnesLikeIt({ query }: { query: string }) {
  const [found, setFound] = useState<Found | null>(null);
  // Decided without a request: most searches name no catalog product.
  const entry = comparisonForQuery(query);
  const lookFor = entry && getAlternativeSearch(entry.slug) ? query : null;

  useEffect(() => {
    if (!lookFor) return;
    let live = true;
    fetch(`/api/alternatives?q=${encodeURIComponent(lookFor)}`)
      .then((r) => (r.ok ? r.json() : { match: false }))
      .then((data: CheaperAlternatives) => {
        if (live && data.match) setFound(data);
      })
      .catch(() => {
        // No section is the honest answer to a failed lookup.
      });
    return () => {
      live = false;
    };
  }, [lookFor]);

  if (!found) return null;
  const reference = money(found.referencePrice, found.referenceCurrency);

  return (
    <section aria-labelledby="cheaper-ones-like-it" className="mb-8 rounded-2xl border border-black/10 bg-gray-50 p-4 sm:p-6">
      <h2 id="cheaper-ones-like-it" className="text-lg font-semibold text-neutral-900">
        Cheaper ones like it
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-neutral-600">
        {found.picks.length === 1 ? 'A different product from another brand' : 'Different products from other brands'}, with key
        specs the {found.name} also states and at least 25% less than {reference}, the price Pick compares against.
        {found.search ? <> Pick searched for &ldquo;{found.search}&rdquo;.</> : null} Prices checked{' '}
        {checkedFormat.format(new Date(found.checkedAt))}.
      </p>
      <ul className={`mt-4 grid gap-3 ${found.picks.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {found.picks.map((pick) => (
          <Pick key={`${pick.store}|${pick.name}`} pick={pick} against={found.name} />
        ))}
      </ul>
      <p className="mt-4 text-sm">
        {/* prefetch off: a comparison page can spend paid searches when it renders. */}
        <Link href={`/compare/${found.slug}`} prefetch={false} className="font-medium text-[#1F7A6F] underline underline-offset-2 hover:text-[#14524B]">
          How Pick chose {found.picks.length === 1 ? 'it' : 'these'}
        </Link>
      </p>
    </section>
  );
}
