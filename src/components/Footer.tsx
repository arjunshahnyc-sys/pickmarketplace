import Link from 'next/link';
import { affiliateLinksEnabled } from '@/lib/affiliate';

export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-[#0F3D37] mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Navigation - Simplified to 3 columns max */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-8 mb-8">
          <div>
            <h3 className="text-sm font-semibold text-white mb-3">Company</h3>
            <ul className="space-y-0.5 md:space-y-2 text-sm [&_a]:inline-block [&_a]:py-2 md:[&_a]:inline md:[&_a]:py-0">
              <li>
                <a href="/about" className="text-white/70 hover:text-white transition-colors">
                  About us
                </a>
              </li>
              <li>
                <a href="/how-it-works" className="text-white/70 hover:text-white transition-colors">
                  How it works
                </a>
              </li>
              <li>
                <a href="/supported-retailers" className="text-white/70 hover:text-white transition-colors">
                  Supported retailers
                </a>
              </li>
              <li>
                <Link href="/compare" className="text-white/70 hover:text-white transition-colors">
                  Cheaper twins
                </Link>
              </li>
              <li>
                {/* No prefetch: rendering this page runs paid searches (see the page's cost model). */}
                <Link href="/price-check/holiday-deals" prefetch={false} className="text-white/70 hover:text-white transition-colors">
                  Holiday deals
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white mb-3">Support</h3>
            <ul className="space-y-0.5 md:space-y-2 text-sm [&_a]:inline-block [&_a]:py-2 md:[&_a]:inline md:[&_a]:py-0">
              <li>
                <a href="/help" className="text-white/70 hover:text-white transition-colors">
                  Help center
                </a>
              </li>
              <li>
                <a href="/faq" className="text-white/70 hover:text-white transition-colors">
                  FAQ
                </a>
              </li>
              <li>
                <a href="/contact" className="text-white/70 hover:text-white transition-colors">
                  Contact
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white mb-3">Legal</h3>
            <ul className="space-y-0.5 md:space-y-2 text-sm [&_a]:inline-block [&_a]:py-2 md:[&_a]:inline md:[&_a]:py-0">
              <li>
                <a href="/privacy" className="text-white/70 hover:text-white transition-colors">
                  Privacy policy
                </a>
              </li>
              <li>
                <a href="/terms" className="text-white/70 hover:text-white transition-colors">
                  Terms of service
                </a>
              </li>
              <li>
                <a href="/cookie-policy" className="text-white/70 hover:text-white transition-colors">
                  Cookie policy
                </a>
              </li>
              <li>
                <a href="/compliance" className="text-white/70 hover:text-white transition-colors">
                  Compliance
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 border-t border-white/10 pt-6">
          <div className="flex flex-col gap-2 md:flex-row md:items-baseline md:justify-between">
            <p className="font-heading text-lg font-bold text-white">Don&apos;t waste your money.</p>
            <p className="text-xs text-white/60">© {currentYear} Pick Marketplace. All rights reserved.</p>
          </div>
          {/* The affiliate disclosure, as plain text (it used to sit in a box
              at the top of the footer). */}
          <p className="mt-4 max-w-3xl text-xs leading-relaxed text-white/60">
            <span className="font-semibold text-white/80">Disclosure:</span>{' '}
            {affiliateLinksEnabled()
              ? 'Pick earns a commission from the retailer when you buy through our links, never by ranking results.'
              : "Pick doesn't currently earn commissions from retailer links; we'll disclose it here before any commission-earning links go live."}{' '}
            Prices shift, so always double-check at checkout.
          </p>
        </div>
      </div>
    </footer>
  );
}
