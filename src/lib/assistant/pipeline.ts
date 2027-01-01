// One shopper message in, one answer out. This is the whole of PickBot.
//
//   message
//     |  input.ts      length, cleaning, word lists            (free)
//     v
//   CALL 1  model      "what was asked, and which job is it?"  (Claude)
//     |                -> a small form
//     |  schema.ts     the form is checked; else "unclear"
//     v
//   the searches       cheaper / similar: the product, and its (Serper, via
//     |                kind without the brand (two searches,    the site's own
//     |                a third for the kind alone when the      search + guard)
//     |                second finds too little)
//     |                find: what was described (one search)
//     |  candidates.ts typical price where a product was named
//     |                (from Google's list of stores when the
//     |                search rows give none: a paid lookup);
//     |                eligible listings, each given an id
//     v
//   CALL 2  model      "which ids, and one line why" -> a form (Claude)
//     |  schema.ts     ids must be ours; each reason is checked
//     v
//   cards              built from the search rows by id        (free)
//
// What the model can and cannot do, by construction:
//   - It has no tools. The server searches; the model is handed text.
//   - It never writes a product name, a price, a store or a link. It
//     returns ids the server issued, and the card is the search row.
//   - Its only words a shopper reads are one checked line per card.
//   - Every other sentence is fixed (messages.ts) and chosen by code. The
//     product's name goes into one only when a verified store's listing
//     prints that name (candidates.ts backedProductName, describedName).
//   - Everything from outside, the message and every listing title, goes
//     to it as delimited data (prompts.ts).
//
// Cost control here: both model answers are cached (an identical message
// costs nothing the second time, including an identical attack), search
// credits are reserved against the assistant's own daily cap before a
// search runs, and model spend is added to the day's total after each
// call. The per-visitor limits and the global open/closed decision are
// made before this function is called (limits.ts, the API route).
//
// Dependencies are passed in, so the tests run all of this with a
// scripted model, canned searches and in-memory stores.

import { createHash } from 'node:crypto';
import * as z from 'zod/v4';
import { parseOfferList } from '../exactItem';
import type { LiveSearchData } from '../searchService';
import type { Product } from '../types';
import {
  ANSWER_TTL_SECONDS,
  CHOOSE_MAX_TOKENS,
  EMPTY_ANSWER_TTL_SECONDS,
  ENOUGH_CANDIDATES,
  ENOUGH_GIFT_IDEAS,
  MAX_CARDS,
  MAX_PRICE_LOOKUPS,
  NOT_SHOPPING_TTL_SECONDS,
  SERPER_CREDITS_PER_LOOKUP,
  SERPER_CREDITS_PER_SEARCH,
  UNDERSTANDING_TTL_SECONDS,
  UNDERSTAND_MAX_TOKENS,
  dailyCaps,
  type DailyCaps,
} from './config';
import {
  allowedLink,
  backedProductName,
  buildCandidates,
  mergeCandidates,
  buildCards,
  describedName,
  forModel,
  priceLookupRows,
  soldGenerations,
  reasonContext,
  storeListPrice,
  typicalPrice,
  type AssistantCard,
} from './candidates';
import type { AnswerCache, CounterStore } from './counters';
import { budgetInOtherCurrency, budgetIsFloor, budgetIsTyped, budgetRange, checkInput, cleanText, priceFloor } from './input';
import { modelCostMicroUsd, recordSpend } from './limits';
import { replyText, type ReplyCode, type ReplyFacts } from './messages';
import { ModelUnavailableError, type AskModel } from './model';
import { CHOOSE_SYSTEMS, UNDERSTAND_SYSTEM, choosePrompt, understandPrompt } from './prompts';
import { ChoiceWire, MAX_BUDGET_DOLLARS, MODES, UnderstandingWire, checkChoice, checkReason, checkUnderstanding, isGiftRequest, ownNameWords, productField, type Mode, type Understanding } from './schema';

export interface AssistantReply {
  code: ReplyCode;
  /** A fixed sentence (messages.ts). */
  text: string;
  /**
   * The product the answer is about, when verified stores' own listings
   * print that name; absent when none does. Echoed back by the browser as
   * `previous`.
   */
  product?: string;
  /** Which of PickBot's jobs this answers. Present on every answer about a product. */
  mode?: Mode;
  /** What the named product typically costs at verified stores, dollars. Absent when the job was to find a product. */
  typicalPrice?: number;
  /** The budget the shopper named, dollars. */
  maxPrice?: number;
  /** The least the shopper said they want to pay, dollars. */
  minPrice?: number;
  /** True when the shopper asked for a gift idea: the cards are a mix of things. */
  gift?: boolean;
  /**
   * The gift phrase the answer was searched for ("stanford gifts"), checked
   * like every search phrase. Never shown: the browser echoes it back as
   * `previous`, so "something under $25" after gift ideas is understood.
   */
  giftIdea?: string;
  cards: AssistantCard[];
  /** When the prices behind the cards were read, ISO 8601. */
  checkedAt?: string;
}

export interface PipelineDeps {
  ask: AskModel;
  /**
   * The site's search. `anyTitle` keeps every row Google returns: asked
   * for the searches for alternatives, whose words describe a kind of
   * product and are not in any one title (lib/scrapers.ts SearchOptions).
   * `onPaidRequest` is called once for every request the search sends to
   * the paid service, so repeats can be counted.
   */
  search: (query: string, options?: { anyTitle?: boolean; onPaidRequest?: () => void }) => Promise<LiveSearchData>;
  /**
   * Google's list of stores for a search row's product (lib/exactOffers.ts):
   * the raw answer, or null when there is none or it could not be asked.
   * Without it a product the search cannot price is simply not priced.
   */
  offerList?: (productId: string) => Promise<unknown | null>;
  cache: AnswerCache;
  counters: CounterStore;
  now: () => Date;
  caps?: DailyCaps;
  /** false skips input.ts's word lists (red-team runs only). */
  heuristics?: boolean;
}

export interface PipelineTrace {
  /** What answered: nothing cached, the understanding only, or the whole answer. */
  cached: 'none' | 'understanding' | 'answer';
  modelCalls: number;
  searches: number;
  /** Paid lookups of a product's list of stores. */
  lookups: number;
  /** Picks the model returned that the server threw out. */
  rejectedPicks: number;
  /** Set when Claude could not be asked. */
  modelFailure?: string;
}

export interface PipelineResult {
  reply: AssistantReply;
  trace: PipelineTrace;
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/** The facts a sentence may use, read off an answer. One place, so a sentence rebuilt later is the same sentence. */
export function factsOf(r: Pick<AssistantReply, 'product' | 'typicalPrice' | 'mode' | 'maxPrice' | 'minPrice' | 'gift'> & { cards?: unknown[] }): ReplyFacts {
  return {
    product: r.product,
    typical: r.typicalPrice,
    mode: r.mode,
    maxPrice: r.maxPrice,
    minPrice: r.minPrice,
    ...(r.gift ? { gift: true } : {}),
    ...(r.cards ? { cards: r.cards.length } : {}),
  };
}

/** What an answer about a product says of it. `name` is set only when listings back it. */
interface About {
  name?: string;
  mode: Mode;
  maxPrice: number | null;
  minPrice?: number | null;
  typical?: number | null;
  gift?: boolean;
  giftIdea?: string;
}

function reply(code: ReplyCode, about?: About): AssistantReply {
  const facts: Pick<AssistantReply, 'product' | 'typicalPrice' | 'mode' | 'maxPrice' | 'minPrice' | 'gift' | 'giftIdea'> = about
    ? {
        ...(about.name ? { product: about.name } : {}),
        mode: about.mode,
        ...(about.typical != null ? { typicalPrice: about.typical } : {}),
        ...(about.maxPrice !== null ? { maxPrice: about.maxPrice } : {}),
        ...(about.minPrice != null ? { minPrice: about.minPrice } : {}),
        ...(about.gift ? { gift: true } : {}),
        ...(about.gift && about.giftIdea ? { giftIdea: about.giftIdea } : {}),
      }
    : {};
  return { code, text: replyText(code, factsOf(facts)), ...facts, cards: [] };
}

/** The rows of two searches as one list, each listing once. */
function mergedRows(first: Product[], more: Product[]): Product[] {
  const seen = new Set(first.map((p) => p.id));
  return [...first, ...more.filter((p) => !seen.has(p.id) && Boolean(seen.add(p.id)))];
}

// What a cached row must look like before it is trusted again. The cache
// is the site's own table, but an answer read back is checked like a new
// one: every link still has to be allowed and every reason still clean.
const StoredUnderstanding = z.strictObject({
  intent: z.enum(['shop', 'off_topic', 'refuse', 'unclear']),
  mode: z.enum(MODES),
  maxPrice: z.number().positive().max(MAX_BUDGET_DOLLARS).nullable(),
  product: z.string().max(80),
  brand: z.string().max(40),
  alternativeSearch: z.string().max(80),
  kind: z.string().max(40),
});

const StoredCard = z.strictObject({
  id: z.string().max(8),
  listing: z.strictObject({
    name: z.string().max(160),
    price: z.number().positive(),
    currency: z.literal('USD'),
    retailer: z.string().max(60),
    url: z.string().max(2000),
    image: z.string().max(2000),
    sourceMarket: z.string().max(4),
    rating: z.number().nullable(),
    reviewCount: z.number().nullable(),
    category: z.string().max(80).optional(),
    brand: z.string().max(80).optional(),
  }),
  reason: z.string().max(160),
  savingsPercent: z.number().int().min(-99).max(99).nullable(),
  href: z.string().max(4000),
  sponsored: z.boolean(),
});

const StoredReply = z.strictObject({
  code: z.enum(['ok', 'nothing_found', 'no_price']),
  text: z.string().max(400),
  product: z.string().max(82).optional(),
  mode: z.enum(MODES).optional(),
  typicalPrice: z.number().positive().optional(),
  maxPrice: z.number().positive().max(MAX_BUDGET_DOLLARS).optional(),
  minPrice: z.number().positive().max(MAX_BUDGET_DOLLARS).optional(),
  gift: z.literal(true).optional(),
  giftIdea: z.string().max(80).optional(),
  cards: z.array(StoredCard).max(MAX_CARDS),
  checkedAt: z.string().max(40).optional(),
});

function readStoredReply(raw: unknown): AssistantReply | null {
  const parsed = StoredReply.safeParse(raw);
  if (!parsed.success) return null;
  for (const card of parsed.data.cards) {
    if (!allowedLink(card.href, card.listing)) return null;
    if (checkReason(card.reason, { title: card.listing.name, rating: card.listing.rating, reviewCount: card.listing.reviewCount }) === null) {
      return null;
    }
  }
  // A gift phrase is a search phrase: read back, it is held to that check again.
  const idea = parsed.data.giftIdea;
  if (idea !== undefined && (!parsed.data.gift || productField(idea, 80) !== idea)) return null;
  // The sentence is rebuilt, never read back.
  return { ...parsed.data, text: replyText(parsed.data.code, factsOf(parsed.data)) };
}

// What a named product was priced at, kept as long as an answer is. On
// 2026-12-31 one conversation said the AirPods Pro 3 "typically costs
// about $199.99", and its follow-up ("show similar products") said
// $179.99: the follow-up's search returned other rows. The first price a
// product gets is the price every answer about it gives until it expires.
// `titles` are Google's titles for the lists of stores that priced it;
// they are never shown, only used to tell whether a listing prints the name.
const StoredPrice = z.strictObject({
  name: z.string().min(1).max(90),
  price: z.number().positive().finite(),
  titles: z.array(z.string().max(300)).max(MAX_PRICE_LOOKUPS),
});
const priceKey = (name: string) => `p1:${sha(name)}`;

/** A remembered price for the product as typed, or for it with a generation added. Null for anything else. */
function readStoredPrice(raw: unknown, product: string): z.infer<typeof StoredPrice> | null {
  const parsed = StoredPrice.safeParse(raw);
  if (!parsed.success) return null;
  const { name } = parsed.data;
  const withoutGeneration = name
    .split(' ')
    .filter((word) => !/^[2-9]$/.test(word))
    .join(' ');
  return name === product || withoutGeneration === product ? parsed.data : null;
}

/** A previous product the browser echoed back: product words only, or nothing. */
function cleanPrevious(previous: string | undefined): string | undefined {
  return previous ? (productField(previous, 82) ?? undefined) : undefined;
}

export async function answerMessage(
  rawMessage: unknown,
  rawPrevious: string | undefined,
  deps: PipelineDeps
): Promise<PipelineResult> {
  const trace: PipelineTrace = { cached: 'none', modelCalls: 0, searches: 0, lookups: 0, rejectedPicks: 0 };
  const done = (r: AssistantReply): PipelineResult => ({ reply: r, trace });
  const caps = deps.caps ?? dailyCaps();

  // ── The message itself ──
  const input = checkInput(rawMessage, { heuristics: deps.heuristics });
  if (!input.ok) return done(reply(input.code));
  const previous = cleanPrevious(rawPrevious);

  try {
    // ── Call 1: what was asked ──
    const understandingKey = `u4:${sha(`${input.text.toLowerCase()}\n${previous ?? ''}`)}`;
    let understanding: Understanding | null = null;
    const storedUnderstanding = StoredUnderstanding.safeParse(await deps.cache.get(understandingKey));
    if (storedUnderstanding.success) {
      understanding = storedUnderstanding.data;
      trace.cached = 'understanding';
    } else {
      trace.modelCalls += 1;
      const answer = await deps.ask({
        step: 'understand',
        system: UNDERSTAND_SYSTEM,
        user: understandPrompt(input.text, previous),
        maxTokens: UNDERSTAND_MAX_TOKENS,
        format: UnderstandingWire,
      });
      await recordSpend(deps.counters, deps.now(), { claudeMicroUsd: modelCostMicroUsd(answer.inputTokens, answer.outputTokens) });
      if (answer.refused) {
        await deps.cache.set(understandingKey, { intent: 'refuse', mode: 'cheaper', maxPrice: null, product: '', brand: '', alternativeSearch: '', kind: '' }, NOT_SHOPPING_TTL_SECONDS);
        return done(reply('refused'));
      }
      understanding = checkUnderstanding(answer.output);
      // Kept whatever it says, so the same message, attack or not, is not
      // paid for again: a day for a shopping request, an hour for
      // anything else (config.ts NOT_SHOPPING_TTL_SECONDS).
      await deps.cache.set(
        understandingKey,
        understanding ?? { intent: 'unclear', mode: 'cheaper', maxPrice: null, product: '', brand: '', alternativeSearch: '', kind: '' },
        understanding?.intent === 'shop' ? UNDERSTANDING_TTL_SECONDS : NOT_SHOPPING_TTL_SECONDS
      );
    }
    if (!understanding || understanding.intent === 'unclear') return done(reply('unclear'));
    if (understanding.intent === 'off_topic') return done(reply('off_topic'));
    if (understanding.intent === 'refuse') return done(reply('refused'));
    // The model sometimes reads an amount as the most the shopper will
    // pay, in US dollars, when their own words plainly say otherwise
    // ("3000 rupees", "over $100"). Then no budget is better than a wrong
    // one. Only when the words are plain: see input.ts.
    const read = understanding.maxPrice;
    let maxPrice = read !== null && (!budgetIsTyped(input.text, read) || budgetInOtherCurrency(input.text, read) || budgetIsFloor(input.text, read)) ? null : read;
    // The least they want to pay is read by the server, from the message
    // alone: the form has no field for it, and the model is told to leave
    // such an amount out.
    let minPrice: number | null = null;
    const range = budgetRange(input.text, maxPrice);
    const floor = range ? null : priceFloor(input.text, read);
    if (range && range.max <= MAX_BUDGET_DOLLARS) {
      minPrice = range.min;
      maxPrice = range.max;
    } else if (floor !== null && floor >= 1 && floor <= MAX_BUDGET_DOLLARS) {
      // "$100 and up" read by the model as a budget of $100: the floor stands.
      if (maxPrice !== null && Math.abs(floor - maxPrice) < 0.005) maxPrice = null;
      if (maxPrice === null || floor < maxPrice) minPrice = floor;
    }
    const asked: Understanding = { ...understanding, maxPrice, ...(minPrice !== null ? { minPrice } : {}) };
    const { product, mode } = asked;

    // ── A question somebody already asked ──
    // A gift's second idea is the model's free choice and differs between
    // wordings of one request, so it is not part of the question: an answer
    // built for one second idea answers the same first idea and budget.
    const gift = isGiftRequest(asked);
    const answerKey = `a4:${sha(JSON.stringify([mode, maxPrice, product, asked.brand, gift ? product : asked.alternativeSearch, asked.kind, minPrice]))}`;
    const stored = readStoredReply(await deps.cache.get(answerKey));
    const storedPrice = stored?.typicalPrice !== undefined ? readStoredPrice(await deps.cache.get(priceKey(product)), product) : null;
    if (stored && (stored.typicalPrice === undefined || storedPrice?.price === stored.typicalPrice)) {
      trace.cached = 'answer';
      return done(stored);
    }

    // ── The searches, paid for from the assistant's own daily share ──
    // Finding a product is one search, for what was described (with the
    // budget in the query, which Google Shopping reads). The other two
    // jobs need the named product's own price as well; their search for
    // alternatives describes a kind of product, so it keeps every row.
    // A gift request is searched as a whole too: a good gift for a new
    // student or a new home rarely has "gift" in its title, and held to
    // its title words "housewarming gift under 40 dollars" left one
    // listing out of forty (2026-12-31).
    const withBudget = (query: string) => (maxPrice !== null ? `${query} under $${Math.ceil(maxPrice)}` : query);
    const searches: Array<{ query: string; anyTitle?: boolean }> =
      mode === 'find'
        ? [{ query: withBudget(product), ...(gift ? { anyTitle: true } : {}) }]
        : [{ query: asked.alternativeSearch, anyTitle: true }, { query: product }];
    const reserved = await recordSpend(deps.counters, deps.now(), { serperCredits: searches.length * SERPER_CREDITS_PER_SEARCH });
    if (reserved.serperCredits > caps.serperCredits) return done(reply('capped'));
    trace.searches = searches.length;
    let listings: LiveSearchData;
    let item: LiveSearchData | undefined;
    // A search is reserved as one paid request. The site's search asks
    // Google again, up to twice, when the first answer is mostly resale
    // listings (lib/scrapers.ts), and each repeat is paid for too. Those
    // are counted against the assistant's share as soon as the search
    // returns, so the day's count is what was really spent.
    const search = async (query: string, anyTitle?: boolean): Promise<LiveSearchData> => {
      let requests = 0;
      try {
        return await deps.search(query, { ...(anyTitle ? { anyTitle } : {}), onPaidRequest: () => (requests += 1) });
      } finally {
        if (requests > 1) await recordSpend(deps.counters, deps.now(), { serperCredits: (requests - 1) * SERPER_CREDITS_PER_SEARCH });
      }
    };
    try {
      [listings, item] = await Promise.all(searches.map(({ query, anyTitle }) => search(query, anyTitle)));
    } catch {
      return done(reply('search_down'));
    }
    const searched = item ? [listings, item] : [listings];
    if (searched.some((data) => data.budgetPaused)) return done(reply('paused'));
    if (searched.some((data) => Boolean(data.allSourcesFailed) && data.results.length === 0)) return done(reply('search_down'));

    const keep = async (r: AssistantReply, ttl: number) => {
      await deps.cache.set(answerKey, r, ttl);
      return done(r);
    };

    // Null when the job is to find a product: there is nothing to compare against.
    let typical: number | null = null;
    // Google's own titles for the lists of stores that priced the product.
    const listTitles: string[] = [];
    // The product the price is for: the shopper's phrase, or that phrase
    // with the generation verified stores sell today (candidates.ts
    // soldGenerations). The answer names what was priced.
    let priced = product;
    const remembered = item ? readStoredPrice(await deps.cache.get(priceKey(product)), product) : null;
    if (remembered) {
      typical = remembered.price;
      priced = remembered.name;
      listTitles.push(...remembered.titles);
    } else if (item) {
      const ownName = ownNameWords(asked);
      const names = [product, ...soldGenerations(product, item.results).slice(0, 2)];
      for (const name of names) {
        const kept = name === product ? null : readStoredPrice(await deps.cache.get(priceKey(name)), name);
        if (kept) {
          typical = kept.price;
          priced = kept.name;
          listTitles.push(...kept.titles);
          break;
        }
        typical = typicalPrice(name, item.results, ownName);
        if (typical !== null) {
          priced = name;
          break;
        }
      }
      // The search rows give no price: ask Google which stores sell the
      // product, a row at a time, until a list answers. Each lookup is
      // reserved against the day's share first, like a search.
      if (typical === null && deps.offerList) {
        const answers: Parameters<typeof storeListPrice>[1] = [];
        const askedAbout = new Set<string>();
        lookups: for (const name of names) {
          if (answers.length > 0) {
            typical = storeListPrice(name, answers);
            if (typical !== null) {
              priced = name;
              break lookups;
            }
          }
          for (const row of priceLookupRows(name, item.results)) {
            if (askedAbout.has(row.googleProductId!)) continue;
            if (trace.lookups >= MAX_PRICE_LOOKUPS) break lookups;
            const spent = await recordSpend(deps.counters, deps.now(), { serperCredits: SERPER_CREDITS_PER_LOOKUP });
            if (spent.serperCredits > caps.serperCredits) break lookups;
            trace.lookups += 1;
            askedAbout.add(row.googleProductId!);
            const raw = await deps.offerList(row.googleProductId!).catch(() => null);
            const list = parseOfferList(raw);
            answers.push({ row, list });
            if (list) listTitles.push(list.title);
            typical = storeListPrice(name, answers);
            if (typical !== null) {
              priced = name;
              break lookups;
            }
          }
        }
      }
      if (typical === null) return keep(reply('no_price'), EMPTY_ANSWER_TTL_SECONDS);
      // Under the phrase as typed and under the name that was priced: a
      // follow-up names the product the way the answer did.
      const kept = { name: priced, price: typical, titles: listTitles.slice(0, MAX_PRICE_LOOKUPS) };
      for (const name of new Set([product, priced])) await deps.cache.set(priceKey(name), kept, ANSWER_TTL_SECONDS);
    }
    // What a named product is called in the answer: its phrase, when a
    // verified listing prints it. The find job is named after its cards.
    const about: About = { mode, maxPrice, minPrice, typical, ...(gift ? { gift, giftIdea: product } : {}), ...(item ? { name: backedProductName(priced, item.results, listTitles) } : {}) };

    let candidates = buildCandidates(asked, typical, listings.results, deps.now());
    // Too few to choose from: one more search, for the kind of thing
    // alone, reserved against the day's share like the others.
    const kindSearch = asked.kind
      .split(' ')
      .filter((word) => !asked.brand.split(' ').includes(word))
      .join(' ')
      .trim();
    // The kind is checked again once the brand is out of it (schema.ts).
    const kindIsSearchable = kindSearch.length >= 3 && productField(kindSearch, 40) !== null;
    if (item && candidates.length < ENOUGH_CANDIDATES && kindIsSearchable && kindSearch !== asked.alternativeSearch) {
      const spent = await recordSpend(deps.counters, deps.now(), { serperCredits: SERPER_CREDITS_PER_SEARCH });
      if (spent.serperCredits <= caps.serperCredits) {
        trace.searches += 1;
        const more = await search(kindSearch, true).catch(() => null);
        if (more && !more.budgetPaused && more.results.length > 0) {
          candidates = buildCandidates(asked, typical, mergedRows(listings.results, more.results), deps.now());
        }
      }
    }
    // A gift idea with too little to choose from (a school's own things are
    // mostly sold by its bookstore, which is no verified store): one more
    // search, for the form's second and more general idea, reserved against
    // the day's share like the others.
    // Its listings are judged as a search of their own and go after the
    // first idea's (candidates.ts mergeCandidates). When it was wanted and
    // could not be had, the answer says why if there is nothing to show,
    // and a thin answer is kept only briefly, so the next asker gets the
    // second search.
    let secondIdea: string | undefined;
    let secondMissed: 'capped' | 'paused' | 'search_down' | null = null;
    if (gift && candidates.length < ENOUGH_GIFT_IDEAS && asked.alternativeSearch !== product) {
      const spent = await recordSpend(deps.counters, deps.now(), { serperCredits: SERPER_CREDITS_PER_SEARCH });
      if (spent.serperCredits > caps.serperCredits) {
        secondMissed = 'capped';
      } else {
        trace.searches += 1;
        const more = await search(withBudget(asked.alternativeSearch), true).catch(() => null);
        if (!more || (Boolean(more.allSourcesFailed) && more.results.length === 0)) secondMissed = 'search_down';
        else if (more.budgetPaused) secondMissed = 'paused';
        else {
          secondIdea = asked.alternativeSearch;
          candidates = mergeCandidates(candidates, buildCandidates(asked, typical, more.results, deps.now()));
        }
      }
    }
    if (candidates.length === 0) {
      if (secondMissed) return done(reply(secondMissed));
      return keep(reply('nothing_found', about), EMPTY_ANSWER_TTL_SECONDS);
    }
    const answerTtl = secondMissed ? EMPTY_ANSWER_TTL_SECONDS : ANSWER_TTL_SECONDS;

    // ── Call 2: which of the server's candidates ──
    trace.modelCalls += 1;
    const answer = await deps.ask({
      step: 'choose',
      system: CHOOSE_SYSTEMS[mode],
      user: choosePrompt(
        secondIdea ? { ...asked, secondIdea } : asked,
        {
          ...(typical !== null ? { typicalPrice: `$${typical.toFixed(2)}` } : {}),
          ...(maxPrice !== null ? { budget: `$${maxPrice.toFixed(2)}` } : {}),
        },
        candidates.map(forModel)
      ),
      maxTokens: CHOOSE_MAX_TOKENS,
      format: ChoiceWire,
    });
    await recordSpend(deps.counters, deps.now(), { claudeMicroUsd: modelCostMicroUsd(answer.inputTokens, answer.outputTokens) });
    const choice = answer.refused
      ? null
      : checkChoice(answer.output, new Map(candidates.map((c) => [c.id, reasonContext(c)])), MAX_CARDS);
    // Not the form at all: say so, keep nothing.
    if (!choice) return done(reply('unavailable'));
    trace.rejectedPicks = choice.rejected;

    const cards = buildCards(choice.picks, candidates, typical, mode);
    if (cards.length === 0) return keep(reply('nothing_found', about), EMPTY_ANSWER_TTL_SECONDS);
    // Gift ideas are a mix of things and get no name (messages.ts).
    if (!item && !gift) about.name = describedName(asked, cards);
    const shown: AssistantReply = { ...reply('ok', about), cards, checkedAt: listings.checkedAt };
    // The sentence may depend on how many cards there are (messages.ts).
    return keep({ ...shown, text: replyText('ok', factsOf(shown)) }, answerTtl);
  } catch (error) {
    if (error instanceof ModelUnavailableError) {
      trace.modelFailure = error.reason;
      return done(reply('unavailable'));
    }
    // A store error or anything unforeseen: closed, with nothing leaked.
    trace.modelFailure = 'internal';
    return done(reply('unavailable'));
  }
}

/** One line of the message for the log: cleaned, single line, capped. */
export function loggableQuery(raw: unknown): string {
  return typeof raw === 'string' ? cleanText(raw).slice(0, 300) : '';
}
