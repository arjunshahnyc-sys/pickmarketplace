import { after, NextRequest, NextResponse } from 'next/server';
import { MAX_TURNS, SESSION_SECONDS, assistantEnabled, standInModel } from '@/lib/assistant/config';
import { assistantStores, sweepAssistantTables } from '@/lib/assistant/counters';
import { askStandIn } from '@/lib/assistant/devModel';
import { allowedOrigins, isOwnOrigin, verifyTurnstile } from '@/lib/assistant/gate';
import { checkInput } from '@/lib/assistant/input';
import { admit, hashIp, openGlobal, recordVisitorCredits } from '@/lib/assistant/limits';
import { replyText, type ReplyCode } from '@/lib/assistant/messages';
import { askClaude } from '@/lib/assistant/model';
import { answerMessage, loggableQuery, type AssistantReply, type PipelineTrace } from '@/lib/assistant/pipeline';
import { RequestBody } from '@/lib/assistant/schema';
import { SESSION_COOKIE, SESSION_PATH, decodeSession, encodeSession, newSession, productToken, verifiedPrevious, type Session } from '@/lib/assistant/session';
import { bumpStat } from '@/lib/dailyStats';
import { fetchOfferListJson } from '@/lib/exactOffers';
import { checkRateLimit, getClientIp, RATE_LIMITS } from '@/lib/rateLimit';
import { refreshSearchBudget } from '@/lib/searchBudget';
import { performLiveSearch } from '@/lib/searchService';

// PickBot, the shopping assistant on /compare. One POST per message; the work is in
// lib/assistant/pipeline.ts, and this file is the door in front of it.
//
// In order, and each one stops the request before anything behind it runs:
//
//   1. Switched on?          every secret present and ASSISTANT_ENABLED=1
//   2. Our own page?         Origin must be this site (gate.ts). No CORS
//                            headers are ever sent.
//   3. Not a flood?          the in-memory per-IP limit, which costs nothing
//   4. A readable request?   JSON, small, exactly the expected fields
//   5. A usable message?     length and emptiness (input.ts), still free
//   6. A person's browser?   a signed session cookie, or a Turnstile token
//                            that Cloudflare confirms (then a cookie is set)
//   7. Within their limits?  10 a minute, 50 a day, 10 a conversation,
//                            counted in the database (limits.ts)
//   8. Is the assistant open? the global daily caps (limits.ts)
//   9. Answer                (pipeline.ts)
//
// Nothing here is paid for before step 9. A database error at 7 or 8
// answers "unavailable": the assistant fails closed.
//
// The log line per message is: time, a daily-rotating hash of the IP, the
// message (one line, 300 characters at most), the result code and
// counters. Never a key, a prompt, a model response, a cookie or an IP.

export const dynamic = 'force-dynamic';
// Room for the slowest honest answer: two model calls that may each wait
// 12 seconds and try once more, three searches and two store lists. At 30
// seconds that chain could be cut off mid-answer. A limit, not a cost.
export const maxDuration = 60;

const MAX_BODY_BYTES = 8 * 1024;

const STATUS: Partial<Record<ReplyCode, number>> = {
  rate_minute: 429,
  rate_day: 429,
  verify: 401,
  forbidden: 403,
  bad_request: 400,
  capped: 503,
  paused: 503,
  search_down: 503,
  unavailable: 503,
  disabled: 503,
};

function respond(
  reply: AssistantReply & { productToken?: string },
  extra: { turnsLeft?: number; retryAfter?: number; session?: Session | 'clear' } = {}
): NextResponse {
  const res = NextResponse.json(
    { ...reply, ...(extra.turnsLeft !== undefined ? { turnsLeft: extra.turnsLeft } : {}) },
    { status: STATUS[reply.code] ?? 200 }
  );
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (extra.retryAfter) res.headers.set('Retry-After', String(extra.retryAfter));
  const cookie = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: process.env.NODE_ENV === 'production',
    path: SESSION_PATH,
  };
  if (extra.session === 'clear') {
    res.cookies.set(SESSION_COOKIE, '', { ...cookie, maxAge: 0 });
  } else if (extra.session) {
    res.cookies.set(SESSION_COOKIE, encodeSession(extra.session, process.env.AUTH_SECRET!), { ...cookie, maxAge: SESSION_SECONDS });
  }
  return res;
}

const fixed = (code: ReplyCode): AssistantReply => ({ code, text: replyText(code), cards: [] });

function log(entry: { visitor: string; query: string; code: ReplyCode; ms: number; trace?: PipelineTrace }): void {
  console.log(
    `[assistant] ${JSON.stringify({
      t: new Date().toISOString(),
      v: entry.visitor,
      q: entry.query,
      code: entry.code,
      ms: entry.ms,
      ...(entry.trace
        ? {
            cached: entry.trace.cached,
            calls: entry.trace.modelCalls,
            searches: entry.trace.searches,
            rejected: entry.trace.rejectedPicks,
            ...(entry.trace.modelFailure ? { fail: entry.trace.modelFailure } : {}),
          }
        : {}),
    })}`
  );
}

export async function POST(req: NextRequest) {
  const started = Date.now();
  if (!assistantEnabled()) return respond(fixed('disabled'));
  if (!isOwnOrigin(req.headers, allowedOrigins(req.nextUrl.origin))) return respond(fixed('forbidden'));

  const flood = checkRateLimit(req, RATE_LIMITS.assistant);
  if (!flood.ok) return respond(fixed('rate_minute'), { retryAfter: flood.retryAfterSeconds });

  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return respond(fixed('bad_request'));
  if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) return respond(fixed('bad_request'));
  let body: RequestBody;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return respond(fixed('bad_request'));
    const parsed = RequestBody.safeParse(JSON.parse(text));
    if (!parsed.success) return respond(fixed('bad_request'));
    body = parsed.data;
  } catch {
    return respond(fixed('bad_request'));
  }

  // Too long or empty is answered here, uncounted: nothing was asked.
  const input = checkInput(body.message);
  if (!input.ok && (input.code === 'too_long' || input.code === 'empty')) return respond(fixed(input.code));

  const now = new Date();
  const secret = process.env.AUTH_SECRET!;
  const ip = getClientIp(req);
  const visitor = hashIp(ip, now, secret);
  const query = loggableQuery(body.message);

  // A session, or proof of a browser to start one.
  let session = decodeSession(req.cookies.get(SESSION_COOKIE)?.value, secret, now);
  let issued: Session | undefined;
  if (!session) {
    if (!body.token || !(await verifyTurnstile(body.token, ip))) {
      log({ visitor, query: '', code: 'verify', ms: Date.now() - started });
      return respond(fixed('verify'), { session: 'clear' });
    }
    session = issued = newSession(now);
  }

  try {
    const { counters, cache, memory } = assistantStores();

    const admission = await admit(counters, visitor, session.id, now);
    if (!admission.ok) {
      log({ visitor, query, code: admission.code, ms: Date.now() - started });
      // A full conversation: the cookie goes, and the next message starts
      // a new session through Turnstile.
      if (admission.code === 'reset') return respond(fixed('reset'), { session: 'clear' });
      return respond(fixed(admission.code), { retryAfter: admission.retryAfterSeconds, session: issued });
    }
    const turnsLeft = Math.max(0, MAX_TURNS - admission.turn);

    const global = await openGlobal(counters, now);
    if (!global.open) {
      log({ visitor, query, code: 'capped', ms: Date.now() - started });
      return respond(fixed('capped'), { retryAfter: 3600, session: issued, turnsLeft });
    }

    // The site's own spending guard reads its budget here, outside any
    // cache scope (see lib/searchBudget.ts).
    await refreshSearchBudget();
    // The previous product counts only when this server printed it in this
    // session (session.ts): anything else the browser sends is dropped.
    const previous = verifiedPrevious(body.previous, body.previousToken, session, secret);
    const { reply, trace } = await answerMessage(body.message, previous, {
      // Claude, always, on anything deployed. The stand-in exists only
      // under `next dev` with no key (config.ts standInModel).
      ask: standInModel() ? askStandIn : askClaude,
      search: (q, options) => performLiveSearch(q, [], undefined, options),
      // The second chance at a named product's price (pipeline.ts).
      offerList: fetchOfferListJson,
      cache,
      counters,
      now: () => new Date(),
    });

    await recordVisitorCredits(counters, visitor, now, (trace.searches + trace.lookups) * 2);
    log({ visitor, query, code: reply.code, ms: Date.now() - started, trace });
    after(async () => {
      await bumpStat('assistant_message');
      if (!memory && Math.random() < 0.005) await sweepAssistantTables();
    });
    // A product name leaves with its signature, so the next message can
    // refer back to it.
    // So does a gift phrase, which is never shown (pipeline.ts giftIdea).
    const carried = reply.product ?? reply.giftIdea;
    const signed = carried ? { ...reply, productToken: productToken(carried, session, secret) } : reply;
    return respond(signed, { session: issued, turnsLeft });
  } catch (error) {
    // The counters could not be read or written: closed, nothing spent.
    console.error('[assistant] store error:', error instanceof Error ? error.name : 'unknown error');
    log({ visitor, query, code: 'unavailable', ms: Date.now() - started });
    return respond(fixed('unavailable'), { session: issued });
  }
}
