import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// Pragmatic CSP: inline scripts/styles stay allowed (Next hydration, JSON-LD,
// and motion need them), but external script sources, framing, and cross-site
// form posts are blocked. Product images come from arbitrary retailer CDNs,
// hence img-src https:. Dev additions cover HMR (eval + websocket).
const contentSecurityPolicy = [
  "default-src 'self'",
  // Dev additions: eval for HMR, va.vercel-scripts.com for the Vercel
  // Analytics DEBUG script (production analytics is same-origin under
  // /_vercel/insights and needs no exception).
  // challenges.cloudflare.com: the Turnstile bot check in front of the
  // shopping assistant on /compare (script here, its frame in frame-src).
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com${isDev ? " 'unsafe-eval' https://va.vercel-scripts.com" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "font-src 'self' data:",
  "frame-src https://challenges.cloudflare.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  images: {
    // No wildcard here: with one, /_next/image acts as an open proxy for any
    // https URL on the internet. Nothing currently renders through
    // next/image (product images are plain <img>), so this list only
    // matters if that changes — extend it per host when it does.
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'm.media-amazon.com',
      },
      {
        protocol: 'https',
        hostname: 'i5.walmartimages.com',
      },
      {
        protocol: 'https',
        hostname: 'static.nike.com',
      },
      {
        protocol: 'https',
        hostname: 'dyson-h.assetsadobe2.com',
      },
      {
        protocol: 'https',
        hostname: 'images.lululemon.com',
      },
    ],
  },
  // One canonical host. www.pickmarketplace.app is attached to the Vercel
  // project so the address works, and everything on it is sent permanently
  // to the bare domain (path and query preserved), so search engines index
  // one copy of each page.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.pickmarketplace.app" }],
        destination: "https://pickmarketplace.app/:path*",
        permanent: true,
      },
      // The price check lived at /price-check/black-friday through Cyber
      // Monday 2026 and has been Holiday Deals since 2026-12-02. The old
      // address is shared and indexed, so it is sent on permanently.
      {
        source: "/price-check/black-friday",
        destination: "/price-check/holiday-deals",
        permanent: true,
      },
      // Short addresses people type or share. Temporary on purpose:
      // /black-friday can point at next year's page, and /price-check can
      // become a real index later, without browsers having memorized the
      // old target.
      {
        source: "/holiday-deals",
        destination: "/price-check/holiday-deals",
        permanent: false,
      },
      {
        source: "/cyber-monday",
        destination: "/price-check/holiday-deals",
        permanent: false,
      },
      {
        source: "/black-friday",
        destination: "/price-check/holiday-deals",
        permanent: false,
      },
      {
        source: "/price-check",
        destination: "/price-check/holiday-deals",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
};

export default nextConfig;
