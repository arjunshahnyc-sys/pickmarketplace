import type { Metadata } from 'next';
import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { CompareCategoryBrowser } from '@/components/CompareCategoryBrowser';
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
  return (
    <div className="relative z-10 texture-bg min-h-screen">
      <Header />
      <main id="main-content" className="max-w-5xl mx-auto px-6 pt-12 pb-24">
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-900 mb-3">
          Cheaper alternatives to popular products
        </h1>
        <p className="text-neutral-600 mb-10 max-w-2xl">
          Pick a kind of product, then a product, to see its cheaper alternatives: different products with the same key specs for much
          less, when Pick&apos;s engine found one, next to the lowest real price for the original across verified
          stores. Each page says when its prices were checked.
        </p>
        <p className="-mt-6 mb-10 text-sm">
          {/* No prefetch: rendering that page runs paid searches. */}
          <Link href="/price-check/holiday-deals" prefetch={false} className="font-medium text-[#1F7A6F] hover:text-[#2A9D8F]">
            Holiday Deals with Pick Marketplace: are the deals actually lower?
          </Link>
        </p>
        <CompareCategoryBrowser
          groups={comparisonsByCategory().map((group) => ({
            category: group.category,
            label: group.label,
            entries: group.entries.map((entry) => ({ slug: entry.slug, name: entry.name })),
          }))}
        />
      </main>
      <Footer />
    </div>
  );
}
