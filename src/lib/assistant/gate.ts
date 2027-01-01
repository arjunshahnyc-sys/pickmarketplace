// The two checks on where a request comes from: the page that sent it
// (origin) and whether a person's browser is behind it (Turnstile).
//
// SERVER ONLY.

/**
 * Whether a request was sent by Pick's own page.
 *
 * A browser attaches Origin to every POST, and page scripts cannot forge
 * it. So a request whose Origin is not one of ours came from another site
 * (or from a script that did not bother), and is refused. Sec-Fetch-Site,
 * where the browser sends it, must agree. The route also sends no CORS
 * headers at all, so even a site that got a response could not read it.
 *
 * This stops other websites from using the assistant through their
 * visitors' browsers. It does not stop a program that sets its own
 * headers: Turnstile, the rate limits and the daily caps are for that.
 */
export function isOwnOrigin(headers: Headers, allowed: readonly string[]): boolean {
  const origin = headers.get('origin');
  if (!origin || !allowed.includes(origin)) return false;
  const site = headers.get('sec-fetch-site');
  return site === null || site === 'same-origin';
}

/**
 * The origins allowed to call the assistant: the site itself in
 * production; on a Vercel preview, that preview's own addresses; in local
 * development, the address the dev server is being reached at.
 */
export function allowedOrigins(requestOrigin: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const site = 'https://pickmarketplace.app';
  if (env.VERCEL_ENV === 'production') return [site];
  if (env.VERCEL_ENV === 'preview') {
    return [env.VERCEL_URL, env.VERCEL_BRANCH_URL].filter(Boolean).map((host) => `https://${host}`);
  }
  if (env.NODE_ENV !== 'production') return [requestOrigin];
  // A production build running somewhere other than Vercel (a local
  // `next start`): the site, plus one address named for the test.
  return env.ASSISTANT_TEST_ORIGIN ? [site, env.ASSISTANT_TEST_ORIGIN] : [site];
}

export type VerifyTurnstile = (token: string, ip: string | null) => Promise<boolean>;

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Asks Cloudflare whether a Turnstile token is real, unused and for this
 * site. Any failure (bad token, used token, Cloudflare unreachable, no
 * secret configured) is a "no": the check fails closed.
 */
export const verifyTurnstile: VerifyTurnstile = async (token, ip) => {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !token) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip && ip !== 'unknown') body.set('remoteip', ip);
  try {
    const res = await fetch(SITEVERIFY, { method: 'POST', body, signal: AbortSignal.timeout(5000), cache: 'no-store' });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: unknown };
    return data.success === true;
  } catch {
    return false;
  }
};
