'use client';

// PickBot: the shopping assistant that leads /compare. The owner asked for
// a chat on this page only (2026-12-08; the homepage keeps its search),
// then for it to have a name and to lead the page, answering three kinds
// of question (2026-12-30): what a shopper is looking for, cheaper
// alternatives to a product, and products similar to one.
//
// What this component is allowed to do is small on purpose:
//   - It sends the shopper's words to /api/assistant and draws what comes
//     back. Every product, price, store and link in the answer was put
//     there by the server from real search results (lib/assistant).
//   - Everything is drawn as plain text through React. There is no
//     dangerouslySetInnerHTML, no markdown and no HTML from the answer.
//   - A link is only drawn when it is Pick's own click link or https.
//   - The landed cost on a card is worked out here, in the browser, from
//     the shopper's own delivery choice in the header, exactly as the
//     homepage results do it. The ZIP never leaves the device.
//
// How it looks (owner, 2026-12-30, of a boxed chat panel: "looks mad
// vibecoded. instead flash different product pictures in the back covering
// the whole screen", then a reference page: "it should look more like
// this"): PickBot is the page's first screen, one large framed picture
// under the header. Product photographs change in it, behind a small
// label, a large heading and one pill to type in; what can be pressed is
// underlined words. Once a chat starts the photographs hold still and dim,
// the answers scroll inside the picture, and the pill stays at the bottom.
//
// Bot check: Cloudflare Turnstile. Its script loads only when the shopper
// first uses the box, and a token is asked for once per conversation.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { useReducedMotion } from 'motion/react';
import { ArrowUp, Pause, Play, ShieldCheck } from 'lucide-react';
import { headlineFor } from '@/components/LandedCostPanel';
import { useDestination } from '@/contexts/DestinationContext';
import type { AssistantCard } from '@/lib/assistant/candidates';
import { MAX_INPUT_CHARS } from '@/lib/assistant/config';
import { DISCLAIMER_BASE, DISCLAIMER_COMMISSION, DISCLAIMER_NO_COMMISSION, titleCase, type ReplyCode } from '@/lib/assistant/messages';
import { landedCostEnabled } from '@/lib/flags';
import { formatPrice } from '@/lib/formatters';
import { summarizeTotal, withLandedCosts } from '@/lib/landedCost/enrich';
import { useFxProvider } from '@/lib/landedCost/useFxProvider';
import { PICKBOT_PHOTO_MS, PICKBOT_PHOTOS } from '@/lib/pickbotPhotos';
import type { Product } from '@/lib/types';

interface Reply {
  code: ReplyCode;
  text: string;
  product?: string;
  /** The gift phrase a gift answer was searched for. Never shown; sent back as `previous` like a product. */
  giftIdea?: string;
  /** The server's signature for `product` or `giftIdea`, sent back with it as `previous` (lib/assistant/session.ts). */
  productToken?: string;
  /** Which of PickBot's jobs the answer was for (lib/assistant/schema.ts MODES). */
  mode?: 'find' | 'cheaper' | 'similar';
  typicalPrice?: number;
  cards: AssistantCard[];
  checkedAt?: string;
  turnsLeft?: number;
}

interface Turn {
  id: number;
  question: string;
  reply: Reply | null;
}

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  execute: (widget: string | HTMLElement) => void;
  reset: (widget: string | HTMLElement) => void;
}

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
// One example of each thing PickBot does: find a product, find a cheaper
// alternative, find something similar.
const EXAMPLES = ['Wireless earbuds under $50', 'Cheaper alternatives to AirPods Pro', 'Something like the Stanley Quencher'];
const OFFLINE: Reply = { code: 'unavailable', text: 'PickBot could not be reached. Check your connection and try again.', cards: [] };

function loadTurnstile(): Promise<TurnstileApi> {
  const w = window as unknown as { turnstile?: TurnstileApi; __pickTurnstile?: Promise<TurnstileApi> };
  if (w.turnstile) return Promise.resolve(w.turnstile);
  w.__pickTurnstile ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TURNSTILE_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error('turnstile missing')));
    script.onerror = () => {
      w.__pickTurnstile = undefined;
      reject(new Error('turnstile blocked'));
    };
    document.head.appendChild(script);
  });
  return w.__pickTurnstile;
}

/** Only Pick's own click link or an https address is ever drawn as a link. */
const safeHref = (href: string) => (href.startsWith('/api/out?') || /^https:\/\//i.test(href) ? href : null);

function checkedLabel(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `Prices checked ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

/** How the card's price sits against the product the shopper named. Nothing when they named none. */
function versusOriginal(percent: number | null): string {
  if (percent === null) return '';
  if (percent > 0) return `About ${percent}% less than the original.`;
  if (percent < 0) return `About ${-percent}% more than the original.`;
  return 'About the same price as the original.';
}

/**
 * The product photographs behind PickBot, one at a time, covering the whole
 * panel. A dark wash lies over them so white type reads on any of them.
 *
 * They change on a timer, so there is a pause button, and they do not
 * change at all for a visitor who asked for no motion or once a chat has
 * started (`still`), when the answers are what should be read. Each
 * photograph is fetched one ahead of its turn, never all at once, and the
 * change waits for a photograph that has not arrived yet.
 */
function Backdrop({ still }: { still: boolean }) {
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  // `index` is the photograph on show; `reach` is the furthest one shown so far.
  const [show, setShow] = useState({ index: 0, reach: 0 });
  const arrived = useRef(new Set<number>());
  const running = !reduced && !still && !paused;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setShow((now) => {
        const index = (now.index + 1) % PICKBOT_PHOTOS.length;
        if (!arrived.current.has(index)) return now;
        return { index, reach: Math.max(now.reach, index) };
      });
    }, PICKBOT_PHOTO_MS);
    return () => window.clearInterval(timer);
  }, [running]);

  const fetchAhead = reduced || still ? 0 : 1;

  return (
    <>
      <div className="absolute inset-0 overflow-hidden bg-[#0C1917]" aria-hidden="true">
        {PICKBOT_PHOTOS.map(
          (src, i) =>
            i <= show.reach + fetchAhead && (
              <Image
                key={src}
                src={src}
                alt=""
                fill
                sizes="100vw"
                preload={i === 0}
                loading={i === 0 ? undefined : 'eager'}
                onLoad={() => arrived.current.add(i)}
                className={`object-cover transition-opacity duration-300 ${i === show.index ? 'opacity-100' : 'opacity-0'}`}
              />
            )
        )}
        <div className={`absolute inset-0 ${still ? 'pickbot-shade-chat' : 'pickbot-shade'}`} />
      </div>

      {!reduced && !still && (
        <button
          type="button"
          onClick={() => setPaused((was) => !was)}
          aria-label={paused ? 'Play the pictures' : 'Pause the pictures'}
          className="absolute right-3 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-[rgba(0,0,0,0.6)] text-white hover:bg-[rgba(0,0,0,0.8)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          {paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
        </button>
      )}
    </>
  );
}

function Card({ card, landedLine }: { card: AssistantCard; landedLine: string | null }) {
  const { listing } = card;
  const href = safeHref(card.href);
  const image = /^https:\/\//i.test(listing.image) ? listing.image : null;
  return (
    <li className="flex h-full flex-col rounded-2xl border border-black/10 bg-white p-4 shadow-lg">
      <div className="flex gap-3">
        <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-100 p-1.5">
          {image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-contain" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-neutral-900">{listing.name}</p>
          <p className="mt-1 flex items-center gap-1 text-xs text-neutral-600">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#1F7A6F]" aria-hidden="true" />
            <span className="truncate">{listing.retailer}</span>
          </p>
        </div>
      </div>

      <div className="mt-3">
        <p className="text-base font-bold text-neutral-900">{landedLine ?? `$${formatPrice(listing.price, listing.currency)} item price`}</p>
        <p className="mt-0.5 text-xs text-neutral-600">
          {landedLine ? `Item price $${formatPrice(listing.price, listing.currency)}. ` : ''}
          {versusOriginal(card.savingsPercent)}
        </p>
      </div>

      <p className="mt-2 flex-1 text-sm text-neutral-700">{card.reason}</p>

      {href && (
        <a
          href={href}
          target="_blank"
          rel={`noopener noreferrer nofollow${card.sponsored ? ' sponsored' : ''}`}
          className="tap-grow relative mt-3 inline-flex min-h-11 items-center justify-center rounded-full bg-[#1F7A6F] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#14524B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2A9D8F]"
        >
          View at {listing.retailer}
        </a>
      )}
    </li>
  );
}

function Cards({ reply }: { reply: Reply }) {
  const { destination } = useDestination();
  const { provider: fxProvider, status: fxStatus } = useFxProvider();
  // The same enrichment the homepage results get: the shopper's delivery
  // choice stays in this browser.
  const landedLines = useMemo(() => {
    if (!landedCostEnabled()) return reply.cards.map(() => null);
    const rows: Product[] = reply.cards.map((card) => ({ ...card.listing, rating: card.listing.rating ?? undefined, reviewCount: card.listing.reviewCount ?? undefined }));
    return withLandedCosts(rows, destination, new Date(), fxProvider).map((row) => {
      if (!row.landedCost) return null;
      const summary = summarizeTotal(row.landedCost);
      if (summary.kind === 'unavailable') return null;
      return headlineFor(summary, row.landedCost.currency, fxStatus === 'loading');
    });
  }, [reply.cards, destination, fxProvider, fxStatus]);

  return (
    <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Products PickBot found">
      {reply.cards.map((card, i) => (
        <Card key={card.id} card={card} landedLine={landedLines[i]} />
      ))}
    </ul>
  );
}

export function PickBot({ siteKey, commission, standIn = false }: { siteKey: string; commission: boolean; standIn?: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [turnsLeft, setTurnsLeft] = useState<number | null>(null);

  const nextId = useRef(1);
  // What the last product answer was about, with the server's signature
  // for it. Sent back so "a cheaper one" has something to mean.
  const lastProduct = useRef<{ name: string; token: string } | undefined>(undefined);
  const hasSession = useRef(false);
  const widgetHost = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const waiting = useRef<{ resolve: (token: string) => void; reject: (error: Error) => void } | null>(null);
  const log = useRef<HTMLDivElement>(null);

  // A new question, and then its answer, start at the top of the log, so
  // the answer is read from its first line. Only the log scrolls, never
  // the page.
  useEffect(() => {
    const box = log.current;
    const latest = box?.lastElementChild as HTMLElement | null;
    if (box && latest) box.scrollTop = latest.offsetTop;
  }, [turns]);

  /** A fresh Turnstile token. Rejects when the check cannot run or does not pass. */
  const getToken = useCallback(async (): Promise<string> => {
    const turnstile = await loadTurnstile();
    if (!widgetHost.current) throw new Error('no widget host');
    const settle = (fn: 'resolve' | 'reject', value: string | Error) => {
      const pending = waiting.current;
      waiting.current = null;
      if (!pending) return;
      if (fn === 'resolve') pending.resolve(value as string);
      else pending.reject(value as Error);
    };
    if (widgetId.current === null) {
      widgetId.current = turnstile.render(widgetHost.current, {
        sitekey: siteKey,
        execution: 'execute',
        appearance: 'interaction-only',
        action: 'assistant',
        callback: (token: string) => settle('resolve', token),
        'error-callback': () => settle('reject', new Error('turnstile error')),
        'timeout-callback': () => settle('reject', new Error('turnstile timeout')),
      });
    } else {
      turnstile.reset(widgetId.current);
    }
    return new Promise<string>((resolve, reject) => {
      const mine = { resolve, reject };
      waiting.current = mine;
      turnstile.execute(widgetId.current!);
      // Only this request's own timer may end it.
      window.setTimeout(() => {
        if (waiting.current === mine) settle('reject', new Error('turnstile timeout'));
      }, 60_000);
    });
  }, [siteKey]);

  const post = useCallback(async (message: string, token?: string): Promise<Reply> => {
    const res = await fetch('/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        message,
        ...(token ? { token } : {}),
        ...(lastProduct.current ? { previous: lastProduct.current.name, previousToken: lastProduct.current.token } : {}),
      }),
    });
    const data = (await res.json()) as Reply;
    if (typeof data?.code !== 'string' || typeof data?.text !== 'string' || !Array.isArray(data?.cards)) throw new Error('bad reply');
    return data;
  }, []);

  const send = useCallback(
    async (raw: string) => {
      const message = raw.trim();
      if (!message || busy) return;
      setBusy(true);
      setNotice(null);
      setText('');
      const id = nextId.current++;
      setTurns((all) => [...all, { id, question: message, reply: null }]);

      let reply: Reply;
      try {
        reply = await post(message, hasSession.current ? undefined : await getToken());
        // The session ended (expired, or the conversation was full): start
        // a new one with a new token, once.
        if (reply.code === 'verify' || reply.code === 'reset') {
          hasSession.current = false;
          if (reply.code === 'reset') {
            lastProduct.current = undefined;
            setTurns([{ id, question: message, reply: null }]);
            setNotice('That chat was full, so this is a new one.');
          }
          reply = await post(message, await getToken());
        }
      } catch (error) {
        reply =
          error instanceof Error && /turnstile/.test(error.message)
            ? { code: 'verify', text: 'The robot check could not be completed. Reload the page and try again.', cards: [] }
            : OFFLINE;
      }

      hasSession.current = !['verify', 'reset', 'forbidden', 'disabled'].includes(reply.code);
      // Every answer about a product replaces what "it" refers to, also
      // one that names no product: after "coffee gift under $40",
      // "something cheaper" must not go back to the AirPods of two turns ago.
      if (['ok', 'nothing_found', 'no_price'].includes(reply.code)) {
        const carried = reply.product ?? reply.giftIdea;
        lastProduct.current = carried && reply.productToken ? { name: carried, token: reply.productToken } : undefined;
      }
      if (typeof reply.turnsLeft === 'number') setTurnsLeft(reply.turnsLeft);
      setTurns((all) => all.map((turn) => (turn.id === id ? { ...turn, reply } : turn)));
      setBusy(false);
    },
    [busy, getToken, post]
  );

  const tooLong = text.length > MAX_INPUT_CHARS;
  const started = turns.length > 0;
  // After an answer about a named product, the other job is one tap away.
  const last = turns[turns.length - 1]?.reply;
  const followUp =
    !busy && last?.code === 'ok' && last.product && last.mode !== 'find'
      ? last.mode === 'similar'
        ? { label: 'Show cheaper alternatives', message: `Cheaper alternatives to ${titleCase(last.product)}` }
        : { label: 'Show similar products', message: `Products similar to ${titleCase(last.product)}` }
      : null;

  // On the photographs everything is white type, in the light and the dark
  // theme alike; only the product cards are surfaces. The few things to
  // press are underlined words, not boxes (owner's reference, 2026-12-30).
  const link = 'pickbot-ink text-left text-sm font-medium text-white underline decoration-[rgba(255,255,255,0.55)] underline-offset-4 transition-colors hover:decoration-white';

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pt-3 sm:px-6 sm:pt-6 lg:px-10 lg:pt-8">
      {/* The photographs sit in a mat, like a framed picture on the page
          (owner's reference, 2026-12-30), with the heading and the box to
          type in on them. */}
      <div className="pickbot-mat">
        <section
          aria-labelledby="pickbot-heading"
          className={`pickbot-hero relative isolate flex flex-col overflow-hidden ${started ? 'pickbot-hero-chat' : 'justify-end md:justify-center'}`}
        >
          <Backdrop still={started} />

          <div className={`relative z-10 flex w-full flex-col px-5 sm:px-10 lg:px-20 ${started ? 'min-h-0 flex-1 py-5' : 'py-8 md:py-14'}`}>
            <p className="pickbot-ink text-xs font-semibold uppercase tracking-[0.24em] text-[#8FE3D6] md:text-sm">PickBot</p>

            {/* The page's heading. It steps back once a conversation is under way. */}
            <h1
              id="pickbot-heading"
              className={
                started
                  ? 'sr-only'
                  : 'pickbot-ink mt-5 max-w-[11ch] text-4xl font-medium leading-[1.04] tracking-tight text-white min-[360px]:text-5xl md:text-7xl lg:text-8xl'
              }
            >
              What are you looking for<span className="text-[#5EC4B6]">?</span>
            </h1>
            {!started && (
              <p className="pickbot-ink mt-5 text-base text-white md:text-xl">
                Your AI shopping helper, from <span className="font-semibold">pick</span>.
              </p>
            )}

            {started && (
              <div ref={log} className="relative mt-4 min-h-0 flex-1 space-y-6 overflow-y-auto pr-1" role="log" aria-live="polite" aria-label="Conversation">
                {turns.map((turn) => (
                  <div key={turn.id}>
                    <p className="ml-auto w-fit max-w-[85%] break-words rounded-2xl rounded-br-md bg-[rgba(255,255,255,0.16)] px-3.5 py-2 text-sm text-white">
                      {turn.question}
                    </p>
                    {turn.reply === null ? (
                      <p className="mt-3 flex items-center gap-2 text-sm text-white/85">
                        Checking real store prices
                        <span className="flex gap-1" aria-hidden="true">
                          {[0, 150, 300].map((delay) => (
                            <span
                              key={delay}
                              className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#5EC4B6] motion-reduce:animate-none"
                              style={{ animationDelay: `${delay}ms` }}
                            />
                          ))}
                        </span>
                      </p>
                    ) : (
                      <div className="mt-3">
                        <p className="max-w-3xl text-base font-medium text-white md:text-lg">{turn.reply.text}</p>
                        {turn.reply.cards.length > 0 && <Cards reply={turn.reply} />}
                        {turn.reply.cards.length > 0 && checkedLabel(turn.reply.checkedAt) && (
                          <p className="mt-2 text-xs text-white/70">{checkedLabel(turn.reply.checkedAt)}</p>
                        )}
                        {/* After the latest answer about a named product, the other job is one tap away. */}
                        {followUp && turn === turns[turns.length - 1] && (
                          <button type="button" onClick={() => void send(followUp.message)} className={`mt-2 min-h-11 ${link}`}>
                            {followUp.label}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* One pill: the box, with the send button inside it. */}
            <form
              className={`relative w-full ${started ? 'mt-3' : 'mt-8 max-w-xl'}`}
              onSubmit={(event) => {
                event.preventDefault();
                if (!tooLong) void send(text);
              }}
            >
              <label htmlFor="pickbot-input" className="sr-only">
                Ask PickBot
              </label>
              <input
                id="pickbot-input"
                type="text"
                inputMode="text"
                autoComplete="off"
                enterKeyHint="send"
                value={text}
                maxLength={MAX_INPUT_CHARS}
                onChange={(event) => setText(event.target.value)}
                // The bot check's script is fetched the first time the box is used.
                onFocus={() => void loadTurnstile().catch(() => undefined)}
                // Short enough to show whole on a phone.
                placeholder={started ? 'Ask something else' : 'Type what you want'}
                // 16px so iOS does not zoom the page on focus.
                className="min-h-14 w-full rounded-full pl-5 pr-14 text-base sm:pl-6 sm:pr-16"
              />
              <button
                type="submit"
                disabled={busy || tooLong || text.trim().length === 0}
                aria-label="Send"
                className="tap-grow absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-[#FFFFFF] text-[#0C1917] transition-opacity disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <ArrowUp className="h-5 w-5" aria-hidden="true" />
              </button>
            </form>

            {/* Turnstile draws here only when it needs the shopper to do something. */}
            <div ref={widgetHost} className="mt-2 empty:hidden" />

            {!started && (
              <ul className="mt-4 flex flex-col gap-x-6 md:flex-row md:flex-wrap" aria-label="Things to try">
                {EXAMPLES.map((example) => (
                  <li key={example}>
                    <button type="button" disabled={busy} onClick={() => void send(example)} className={`min-h-11 md:min-h-9 ${link}`}>
                      {example}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {(notice || (turnsLeft !== null && turnsLeft <= 3)) && (
              <p className="mt-2 text-xs text-white/80">
                {notice}
                {notice && turnsLeft !== null && turnsLeft <= 3 ? ' ' : ''}
                {turnsLeft !== null && turnsLeft <= 3
                  ? turnsLeft === 0
                    ? 'This chat is full. Your next message starts a new one.'
                    : `${turnsLeft} ${turnsLeft === 1 ? 'message' : 'messages'} left in this chat.`
                  : ''}
              </p>
            )}
          </div>
        </section>
      </div>

      {/* The small print sits on the page, under the picture. */}
      <p className="mx-auto mt-4 max-w-3xl text-center text-xs leading-relaxed text-neutral-500">
        {DISCLAIMER_BASE} {commission ? DISCLAIMER_COMMISSION : DISCLAIMER_NO_COMMISSION} Picks are chosen with AI from real store listings, and it can be wrong.
        {standIn && ' Local preview: a keyword stand-in is answering in place of the AI model, so these are not the picks shoppers will get.'}
      </p>
    </div>
  );
}
