import type { Metadata, Viewport } from "next";
import { DM_Sans, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import VisitBeacon from "@/components/VisitBeacon";
import { AuthProvider } from "@/contexts/AuthContext";
import { SavedListProvider } from "@/contexts/SavedListContext";
import { DestinationProvider } from "@/contexts/DestinationContext";
import SavedListDrawer from "@/components/SavedListDrawer";
import { SkipToContent } from "@/components/SkipToContent";
import { HolidayTheme } from "@/components/HolidayTheme";
import { OrganizationSchema, WebsiteSchema } from "@/components/StructuredData";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans",
  display: "swap",
});

const ibmPlex = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ibm-plex",
  display: "swap",
});

const SITE_URL = "https://pickmarketplace.app";
// One source for the page title and description: the <title>, OpenGraph,
// Twitter card, and both JSON-LD blocks all read these, so they cannot drift.
// The full name leads the title: until 2026-11-12 the homepage never said
// "Pick Marketplace" anywhere, so a Google search for the name returned
// /how-it-works, /about and /help (whose titles do) and not the homepage.
const SITE_NAME = "Pick Marketplace";
const SITE_SHORT_NAME = "Pick";
const SITE_TITLE = "Pick Marketplace - Find a cheaper product with the same key specs.";
const SITE_DESCRIPTION =
  "Type in what you want. Pick looks for a different product with the same key specs, reviews about as good, and a lower price, and shows why they compare. Free.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Every page names its own address as the official one. "./" resolves
  // against the current pathname (Next's resolveRelativeUrl), so this single
  // default gives /about, /faq, the homepage and the rest a self-canonical
  // with the query string dropped. Without it Google filed a homepage search
  // address (/?q=...) as a duplicate with no chosen original (Search Console,
  // 2026-11-09). Pages that set their own alternates (compare, category) are
  // unaffected: a child's alternates replaces this one.
  alternates: { canonical: "./" },
  verification: {
    google: "0RU8rMwul--pZJv97ilC5UBOsETNmJByI5sV-pOoziA",
  },
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    type: "website",
    siteName: SITE_NAME,
    images: ["/og-image.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/og-image.png"],
  },
};

// The browser bar on phones matches the header, light or dark, by the
// device's setting. The web app manifest
// (app/manifest.ts) is what lets a phone add the site to its home screen.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#171C1B" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the script below sets data-theme on this
    // element before React loads, so its attributes differ from the server's.
    <html lang="en" className={`${dmSans.variable} ${ibmPlex.variable}`} suppressHydrationWarning>
      <head>
        {/* Light or dark, decided before the first paint (lib/theme.ts). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-pick-bg">
        <HolidayTheme />
        <SkipToContent />
        <OrganizationSchema
          name={SITE_NAME}
          alternateName={SITE_SHORT_NAME}
          url={SITE_URL}
          logo={`${SITE_URL}/logo.svg`}
          description={SITE_DESCRIPTION}
        />
        <WebsiteSchema
          name={SITE_NAME}
          alternateName={SITE_SHORT_NAME}
          url={SITE_URL}
          description={SITE_DESCRIPTION}
        />
        <AuthProvider>
          <SavedListProvider>
            <DestinationProvider>
              {children}
            </DestinationProvider>
            <SavedListDrawer />
          </SavedListProvider>
        </AuthProvider>
        {/* Same-origin script + beacon (/_vercel/insights/*), so the strict
            CSP's 'self' policy covers it without changes. */}
        <Analytics />
        {/* Pick's own daily counts of new and returning visits (see
            lib/dailyStats.shared.ts for exactly what is stored). */}
        <VisitBeacon />
      </body>
    </html>
  );
}
