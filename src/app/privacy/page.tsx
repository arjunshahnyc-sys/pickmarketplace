import type { Metadata } from 'next';
import { ShoppingBag } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Privacy Policy - Pick Marketplace',
  description: 'How Pick Marketplace collects, uses, and protects your data when you compare prices across retailers.',
};

export default function Privacy() {
  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="border-b border-black/10 bg-white sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-6 py-4">
          <a href="/" className="flex items-center gap-2.5 group">
            <ShoppingBag size={22} strokeWidth={1.5} className="text-[#2A9D8F]" />
            <span className="text-xl font-semibold tracking-tight">pick</span>
          </a>
        </div>
      </header>

      {/* Content */}
      <main id="main-content" className="max-w-4xl mx-auto px-6 py-16">
        <h1 className="text-5xl font-bold mb-8">Privacy Policy</h1>
        <p className="text-sm text-black/60 mb-12">Last updated: December 2, 2026</p>

        <div className="prose prose-lg max-w-none space-y-8">
          <section>
            <h2 className="text-2xl font-semibold mb-4">Introduction</h2>
            <p className="text-black/80 leading-relaxed">
              Pick ("we", "our", or "us") is committed to protecting your privacy. This Privacy Policy explains how we collect, use, and share information when you use our website.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Information We Collect</h2>
            <p className="text-black/80 leading-relaxed mb-4">
              We collect the following types of information:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-black/80">
              <li><strong>Search Queries:</strong> Product searches you make on our platform to provide relevant price comparisons</li>
              <li><strong>Usage Data:</strong> Information about how you interact with our service, including pages visited and features used</li>
              <li><strong>Technical Data:</strong> IP address, browser type, device information, and similar technical data for security and optimization</li>
              <li><strong>Delivery Location:</strong> an approximate country (and, for US visitors, state) that our hosting provider derives from your network connection to pick the default delivery destination for cost estimates. We do not store it. A delivery state or ZIP code you enter yourself stays in your browser&apos;s local storage and is never sent to us, so we cannot see it.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">How We Use Your Information</h2>
            <p className="text-black/80 leading-relaxed mb-4">
              We use the information we collect to:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-black/80">
              <li>Provide and improve our price comparison services</li>
              <li>Keep you signed in if you create an account</li>
              <li>Analyze usage patterns to enhance our platform</li>
              <li>Prevent fraud and ensure security</li>
              <li>Comply with legal obligations</li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Information Sharing</h2>
            <p className="text-black/80 leading-relaxed">
              We do not sell your personal information. We may share information with:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-black/80">
              <li><strong>Service Providers:</strong> Third-party vendors who help us operate our service</li>
              <li><strong>Retailers:</strong> When you click on product links, retailers may receive information about your visit</li>
              <li><strong>Legal Requirements:</strong> When required by law or to protect our rights</li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Cookies and Tracking</h2>
            <p className="text-black/80 leading-relaxed">
              We use a session cookie to keep you signed in if you create an account, and similar technologies to analyze usage patterns. Your delivery country, state, and ZIP code (if you enter one), your saved list, your clothing and shoe sizes (if you pick one), your light or dark choice (if you use the switch), and the list of your recent searches are kept in your browser's local storage rather than in cookies, and they never leave your device. (Each search is sent to our servers to get results; the list of past ones is not.) To learn whether people come back, your browser also keeps the dates of its first and latest visit, and tells us only whether a visit is new or returning; we add that to a daily count and keep nothing that identifies you. We do not do this for visitors in the EU, the UK or Switzerland. You can clear recent searches from the search box. You can control cookies and site data through your browser settings.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Price Drop Alerts</h2>
            <p className="text-black/80 leading-relaxed">
              If you ask for a price drop alert on a product page, we store the email address you enter, which product it is for, and the price on the day you asked. We send one email asking you to confirm, and after that only an email when that product&apos;s price falls. We do not use the address for anything else and we do not share it, other than with the email service that delivers the message. Every alert has a link that stops them, and you can ask us to delete the address at any time.
            </p>
          </section>

          <section id="extension">
            <h2 className="text-2xl font-semibold mb-4">Browser Extension</h2>
            <p className="text-black/80 leading-relaxed mb-4">
              The Pick browser extension does nothing until you click its icon. It does not run on the pages you visit, and it does not read or collect your browsing history.
            </p>
            <ul className="list-disc pl-6 space-y-2 text-black/80">
              <li><strong>What it reads:</strong> when you click the icon, the extension reads the product name, brand, price, picture and address of the tab you clicked it on. The price, picture and address stay in your browser. The price is used to show the comparison, and all three are saved only if you add the page to your cart.</li>
              <li><strong>What it sends us:</strong> the product name it searches for, and nothing else. It does not send the page address, the price, or anything about you. If you type in the extension&apos;s search box, what you type is sent the same way.</li>
              <li><strong>What we keep:</strong> the search is handled like a search on this website. We add one to a daily count of extension searches and keep nothing that identifies you. Your IP address is used briefly to limit how many searches one visitor can make, and is not stored for that.</li>
              <li><strong>What it stores:</strong> answers are kept in your browser&apos;s memory for up to 30 minutes so reopening the extension is instant. They are cleared when you close the browser and are never written to disk.</li>
              <li><strong>Your cart:</strong> when you click Add to cart, the extension saves that page&apos;s address, product name, price and picture link in your browser, so your cart is there next time. It is not sent to us. It stays until you remove the item or the extension. Product pictures in the cart load from the store&apos;s own site, and so does the store&apos;s icon when the extension has no logo for that store.</li>
              <li><strong>Links:</strong> a link in the extension opens Pick or the store in a new tab, like a link on this website.</li>
            </ul>
            <p className="text-black/80 leading-relaxed mt-4">
              We do not sell or share information from the extension, and we do not use it for advertising.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Data Security</h2>
            <p className="text-black/80 leading-relaxed">
              We implement appropriate technical and organizational measures to protect your information. However, no internet transmission is completely secure, and we cannot guarantee absolute security.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Your Rights</h2>
            <p className="text-black/80 leading-relaxed mb-4">
              You have the right to:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-black/80">
              <li>Ask for a copy of the personal information we hold about you (for an account, that is your name and email address)</li>
              <li>Ask us to correct information that is inaccurate</li>
              <li>Ask us to delete your account and its information</li>
              <li>Lodge a complaint with a supervisory authority</li>
            </ul>
            <p className="text-black/80 leading-relaxed mt-4">
              There is no settings page for these requests yet. Email support@pickmarketplace.app from the address on your account and we will take care of it. We do not send marketing email. The only email we send on request is a price drop alert, and each one has a link to stop them.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Children's Privacy</h2>
            <p className="text-black/80 leading-relaxed">
              Our service is not intended for children under 13. We do not knowingly collect information from children under 13.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Changes to This Policy</h2>
            <p className="text-black/80 leading-relaxed">
              We may update this Privacy Policy from time to time. We will notify you of significant changes by posting the new policy on this page and updating the "Last updated" date.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold mb-4">Contact Us</h2>
            <p className="text-black/80 leading-relaxed">
              If you have questions about this Privacy Policy or our privacy practices, please contact us at support@pickmarketplace.app
            </p>
          </section>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-black/10 mt-24">
        <div className="max-w-4xl mx-auto px-6 py-8">
          <div className="flex items-center justify-between text-sm text-black/60">
            <span className="font-semibold text-black">pick</span>
            <div className="flex gap-6">
              <a href="/privacy" className="hover:text-black transition-colors">Privacy</a>
              <a href="/terms" className="hover:text-black transition-colors">Terms</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
