import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { CompareCategoryBrowser } from '@/components/CompareCategoryBrowser';
import { PickBot } from '@/components/PickBot';
import { affiliateLinksEnabled } from '@/lib/affiliate';
import { assistantEnabled, standInModel, turnstileSiteKey } from '@/lib/assistant/config';
import { comparisonsByCategory, COMPARISONS } from '@/lib/comparisons';

// The index of cheaper-twin pages (lib/comparisons.ts): a menu of the kinds
// of product, then a grid of product photos for the one picked. Static: it reads the catalog only, so building and
// serving it costs no search; the photos load one by one as tiles come
// into view (api/compare-thumb).
export const metadata: Metadata = {
  title: 'Cheaper alternatives and dupes for popular products, with real prices | Pick',
  description: `For ${COMPARISONS.length} popular products: the lowest real price across verified stores, item plus shipping, and a cheaper product with the same key specs when one passes Pick's bar.`,
  alternates: { canonical: '/compare' },
};

export default function CompareIndexPage() {
  // PickBot (lib/assistant) leads the page on a deployment that has every
  // key it needs and ASSISTANT_ENABLED=1. This page is static, so that is
  // decided when the site is built. Without it the page is the catalog
  // alone, as it was before PickBot.
  const pickBot = assistantEnabled();
  const groups = comparisonsByCategory().map((group) => ({
    category: group.category,
    label: group.label,
    entries: group.entries.map((entry) => ({ slug: entry.slug, name: entry.name })),
  }));
  const plainLink =
    'inline-flex min-h-11 items-center gap-1 font-medium text-neutral-900 underline decoration-neutral-400 underline-offset-[6px] transition-colors hover:decoration-[#2A9D8F]';
  const holidayLink = (
    <p className="text-sm">
      {/* No prefetch: rendering that page runs paid searches. */}
      <Link href="/price-check/holiday-deals" prefetch={false} className="font-medium text-[#1F7A6F] hover:text-[#2A9D8F]">
        Holiday Deals with Pick Marketplace: are the deals actually lower?
      </Link>
    </p>
  );

  return (
    <div className="relative z-10 texture-bg min-h-screen">
      <Header />
      {pickBot ? (
        <main id="main-content">
          {/* PickBot is the first screen, a framed picture, and carries the
              page's heading. Under it: two plain links, then the catalog,
              folded under one large line. Every product link is still in
              the HTML. */}
          <PickBot siteKey={turnstileSiteKey()} commission={affiliateLinksEnabled()} standIn={standInModel()} />
          <div className="mx-auto max-w-[1500px] px-6 pb-24 lg:px-10">
            <p className="mt-10 flex flex-col items-center justify-center gap-x-12 gap-y-2 text-base md:flex-row md:text-lg">
              <a href="#browse" className={plainLink}>
                Browse checked products
              </a>
              {/* No prefetch: rendering that page runs paid searches. */}
              <Link href="/price-check/holiday-deals" prefetch={false} className={plainLink}>
                Are holiday deals actually lower?
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </p>
            <div id="browse" className="mt-20 scroll-mt-24 md:mt-28">
              <CompareCategoryBrowser groups={groups} folded />
            </div>
          </div>
        </main>
      ) : (
        <main id="main-content" className="max-w-5xl mx-auto px-6 pt-12 pb-24">
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-900 mb-3">
            Cheaper alternatives to popular products
          </h1>
          <p className="text-neutral-600 mb-10 max-w-2xl">
            Pick a kind of product, then a product, to see its cheaper alternatives: different products with the same key specs for much
            less, when Pick&apos;s engine found one, next to the lowest real price for the original across verified
            stores. Each page says when its prices were checked.
          </p>
          <div className="-mt-6 mb-10">{holidayLink}</div>
          <CompareCategoryBrowser groups={groups} />
        </main>
      )}
      <Footer />
    </div>
  );
}
