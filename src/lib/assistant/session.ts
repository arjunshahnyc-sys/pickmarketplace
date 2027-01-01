// The assistant's session: a signed cookie that says "this browser passed
// the bot check", and nothing else.
//
// It holds a random id and an expiry, signed with AUTH_SECRET. No account,
// no name, no message. The id keys the per-session counters (limits.ts),
// which is how a conversation is capped at ten messages. A cookie that is
// missing, expired, edited or signed with another secret is no session, and
// the next message has to pass Turnstile again.
//
// httpOnly (page scripts cannot read it), SameSite=Strict (it is never
// sent on a request another site starts) and scoped to /api/assistant.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { SESSION_SECONDS } from './config';

export const SESSION_COOKIE = 'pick_assistant';
export const SESSION_PATH = '/api/assistant';

export interface Session {
  id: string;
  /** Unix seconds. */
  expires: number;
}

function sign(id: string, expires: number, secret: string): string {
  return createHmac('sha256', secret).update(`assistant-session\n${id}\n${expires}`).digest('base64url').slice(0, 32);
}

export function newSession(now: Date): Session {
  return { id: randomBytes(16).toString('base64url'), expires: Math.floor(now.getTime() / 1000) + SESSION_SECONDS };
}

export function encodeSession(session: Session, secret: string): string {
  return `${session.id}.${session.expires}.${sign(session.id, session.expires, secret)}`;
}

/** The session a cookie value carries, or null for anything missing, malformed, expired or not signed by us. */
export function decodeSession(value: string | undefined, secret: string | undefined, now: Date): Session | null {
  if (!value || !secret) return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  const [id, expiresText, signature] = parts;
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(id) || !/^\d{9,11}$/.test(expiresText)) return null;
  const expires = Number(expiresText);
  const expected = Buffer.from(sign(id, expires, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (expires * 1000 <= now.getTime()) return null;
  return { id, expires };
}

// ── The product of the previous turn ──
//
// "A cheaper one" needs to know what the last answer was about, and the
// server keeps no conversation. The browser echoes the product back, and
// with it this signature, which only the server can make. A `previous`
// without a valid signature is dropped: the browser can repeat what
// PickBot said, never put words in its mouth (2026-12-31: the model
// copied a made-up previous product word for word in 10 of 25 runs).
// Signed for the one session, so it cannot be carried to another.

function signProduct(product: string, sessionId: string, secret: string): string {
  return createHmac('sha256', secret).update(`assistant-previous\n${sessionId}\n${product}`).digest('base64url').slice(0, 32);
}

/** The signature the browser must send back with this product name. */
export function productToken(product: string, session: Session, secret: string): string {
  return signProduct(product, session.id, secret);
}

/** The previous product, if this server printed it in this session; otherwise nothing. */
export function verifiedPrevious(
  previous: string | undefined,
  token: string | undefined,
  session: Session,
  secret: string
): string | undefined {
  if (!previous || !token) return undefined;
  const expected = Buffer.from(signProduct(previous, session.id, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given) ? previous : undefined;
}
