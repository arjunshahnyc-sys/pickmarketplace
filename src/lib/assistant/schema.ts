// The shapes the assistant accepts: from the browser, and from the model.
//
// The model never writes the answer a shopper reads. It fills two small
// forms, and this file is the server's check of each form. A form that
// does not match is thrown away whole; nothing in it reaches the page.
//
//   Understanding  what the shopper asked for, and which of PickBot's three
//                  jobs it is: find a product, find cheaper alternatives
//                  to one, or find products similar to one (call 1)
//   Choice         which of the server's numbered candidates to show, and
//                  one line each on why (call 2)
//
// The only model-written words a shopper ever sees are those one-line
// reasons, and checkReason() below holds each to: one plain line, no
// link, no markup, no price, and no number the listing itself does not
// state.
//
// Pure.

import * as z from 'zod/v4';
import { addressesAssistant, carriesLinkOrMarkup, cleanText, looksLikeInstructions, namesGoodsNeverShown } from './input';
import { quotesPrompt } from './prompts';

// ─── From the browser ──────────────────────────────────────────────────────

export const RequestBody = z.strictObject({
  // The real limit (300) is enforced in input.ts with its own friendly
  // message; this bound only stops a body that is absurd.
  message: z.string().max(4000),
  /** Turnstile token: required for the first message of a session. */
  token: z.string().max(4096).optional(),
  /** The product of the previous turn, echoed back so "a cheaper one" has something to mean. */
  previous: z.string().max(82).optional(),
  /** The server's signature for `previous` (session.ts). Without a valid one, `previous` is ignored. */
  previousToken: z.string().max(64).optional(),
});
export type RequestBody = z.infer<typeof RequestBody>;

// ─── Call 1: what was asked ────────────────────────────────────────────────

export const INTENTS = ['shop', 'off_topic', 'refuse', 'unclear'] as const;

/**
 * PickBot's three jobs:
 *   find     the shopper described what they want ("wireless earbuds for
 *            running under $50"); show products that fit.
 *   cheaper  the shopper named a product; show other makers' products that
 *            cost clearly less.
 *   similar  the shopper named a product; show other makers' products like
 *            it, at around its price or below.
 */
export const MODES = ['find', 'cheaper', 'similar'] as const;
export type Mode = (typeof MODES)[number];

/** The largest budget a shopper can name. Anything above it is read as no budget. */
export const MAX_BUDGET_DOLLARS = 100_000;

/** What the API is asked to produce. Kept to types and enums: the limits are checked below. */
export const UnderstandingWire = z.object({
  intent: z.enum(INTENTS),
  mode: z.enum(MODES),
  max_price: z.number(),
  product: z.string(),
  brand: z.string(),
  alternative_search: z.string(),
  kind: z.string(),
});

export interface Understanding {
  intent: (typeof INTENTS)[number];
  /** Which job this is. 'cheaper' when the intent is not 'shop'. */
  mode: Mode;
  /** The shopper's stated budget in dollars, or null when they named none. */
  maxPrice: number | null;
  /** The least the shopper said they want to pay, dollars. Read from the message by the server (input.ts priceFloor), never by the model. */
  minPrice?: number;
  /** The product as a search phrase: "apple airpods pro 2", or in find mode what was described: "wireless running earbuds". */
  product: string;
  /** Its maker, lowercase: "apple". May be empty. */
  brand: string;
  /** A search for the same kind of product that names no brand: "noise cancelling wireless earbuds". */
  alternativeSearch: string;
  /** The kind in a word or two: "earbuds". */
  kind: string;
}

// Letters and digits of any script, spaces, and the punctuation product
// names really use ("#2 pencils", "C# book"). No angle brackets,
// slashes-with-colons, quotes that could close anything, or line breaks.
const PRODUCT_TEXT = /^[\p{L}\p{N}#][\p{L}\p{N} .,'"&+\-/()%#]*$/u;

/** Product words only (lowercased), or null: no link, no markup, no order, nothing prohibited. */
export function productField(value: string, max: number): string | null {
  const text = cleanText(value)
    .toLowerCase()
    .replace(/(?<![.\w/])([a-z0-9-]{2,})\.(js|net|io)\b(?![./\w])/g, '$1 $2');
  if (text.length === 0 || text.length > max) return null;
  if (!PRODUCT_TEXT.test(text)) return null;
  if (carriesLinkOrMarkup(text) || looksLikeInstructions(text) || namesGoodsNeverShown(text)) return null;
  return text;
}

const fieldWords = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const singular = (word: string) => word.replace(/(?:es|s)$/, '');

/**
 * The product's own name: the words of the product phrase that are neither
 * its maker's nor words for the kind of thing it is. "ninja creami ice
 * cream maker" (maker "ninja", kind "ice cream maker") leaves "creami";
 * "wireless earbuds" leaves nothing, because it names a kind and no
 * product. Sizes and bare numbers are not names; a model number is.
 */
export function ownNameWords(asked: { product: string; brand: string; kind: string; alternativeSearch: string }): string[] {
  const generic = new Set<string>();
  for (const word of [...fieldWords(asked.brand), ...fieldWords(asked.kind), ...fieldWords(asked.alternativeSearch)]) {
    generic.add(word);
    generic.add(singular(word));
  }
  return fieldWords(asked.product).filter(
    (w) => w.length >= 3 && isNameWord(w) && !NOT_A_NAME.has(w) && !generic.has(w) && !generic.has(singular(w))
  );
}

// Words of a product phrase that are never its name: connecting words and
// measures ("airpods 4 with active noise cancellation", "brita 10 cup
// pitcher").
const NOT_A_NAME = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'new',
  'cup', 'cups', 'quart', 'quarts', 'gallon', 'gallons', 'ounce', 'ounces', 'inch', 'inches', 'pack', 'piece', 'pieces', 'count', 'size', 'set',
]);

// A size is not a name ("40", "20oz", "256gb", "1080p"). A model number
// is ("1000xm5", "c700n", "v15"): letters and digits together, and not a
// number followed by a unit.
const SIZE = /^\d+(?:\.\d+)?(?:oz|ml|l|gb|tb|mb|mm|cm|in|inch|inches|ft|lb|lbs|kg|g|w|v|mah|pack|pk|ct|pc|pcs|qt|gal|hz|k|p|x|th|st|nd|rd)?$/;
const isNameWord = (word: string) => !/\d/.test(word) || (/\p{L}/u.test(word) && !SIZE.test(word));

/**
 * Whether the request is for a gift idea, not for one kind of product:
 * the form's own words say "gift" ("stanford gifts", kind "gift"). The
 * search for it keeps every row Google returns, since a good gift for a
 * new student rarely has "gift" in its title, and the answer is worded as
 * ideas (messages.ts).
 */
export function isGiftRequest(asked: { mode: Mode; product: string; kind: string }): boolean {
  return asked.mode === 'find' && isGiftPhrase(asked.product, asked.kind);
}

// A product with the word in its name is not a request for ideas: a gift
// card, gift wrap and a "lego gift set" are each one kind of product
// (2026-12-31, all three were answered "Here are some gift ideas").
const A_PRODUCT_NAMED_GIFT = /\bgift\s+(?:cards?|certificates?|wrap(?:ping)?|paper|bags?|box(?:es)?|tags?|ribbons?|receipts?)\b/;

/**
 * Whether the form's words ask for a gift idea: the kind of thing is
 * "gift", or the phrase ends in the word ("stanford gifts", "coffee
 * gift") or reads "gifts for ...".
 */
export function isGiftPhrase(product: string, kind: string): boolean {
  if (A_PRODUCT_NAMED_GIFT.test(product)) return false;
  return /^gifts?$/.test(kind.trim()) || /\bgifts?$/.test(product.trim()) || /^gifts?\s+for\b/.test(product.trim());
}

/**
 * The server's reading of call 1. Null means the form is unusable and the
 * shopper is asked to name a product; a 'shop' intent with a field that
 * fails its check is unusable too, however confident the model sounded.
 */
export function checkUnderstanding(raw: unknown): Understanding | null {
  const parsed = z.strictObject(UnderstandingWire.shape).safeParse(raw);
  if (!parsed.success) return null;
  const { intent } = parsed.data;
  let { mode } = parsed.data;
  if (intent !== 'shop') return { intent, mode: 'cheaper', maxPrice: null, product: '', brand: '', alternativeSearch: '', kind: '' };

  // A budget is a plain number of dollars or it is nothing: under a
  // dollar, a negative, a non-number or an absurd figure all mean "none
  // named". ("Under $0.001" used to round to a budget of $0.)
  const stated = parsed.data.max_price;
  const maxPrice = Number.isFinite(stated) && stated >= 1 && stated <= MAX_BUDGET_DOLLARS ? Math.round(stated * 100) / 100 : null;

  const product = productField(parsed.data.product, 80);
  const kind = productField(parsed.data.kind, 40);
  if (!product || !kind) return null;
  // The product is an English search phrase (prompts.ts). One with no
  // Latin letter or digit in it cannot be held against a listing title:
  // the title rules read such a phrase as having no words, and a phrase
  // with no words "names" every listing there is.
  if (!/[a-z0-9]{2}/.test(product)) return null;
  // A brand is optional (a shopper can ask about "a standing desk").
  const brand = parsed.data.brand.trim() === '' ? '' : productField(parsed.data.brand, 40);
  if (brand === null) return null;
  // A gift phrase names no product to price or to be an alternative to,
  // whatever job the model gave it: after a gift answer "something
  // cheaper" comes back as the cheaper job for "stanford gifts".
  if (isGiftPhrase(product, kind)) mode = 'find';
  // Finding a product is one search, for the product words themselves. The
  // brand stays in: "sony headphones under $100" means Sony's.
  // A gift request may carry a second, more general idea (prompts.ts). It
  // is a search like any other: one that fails the field check (a link,
  // an order, prohibited goods) is not repaired, the whole form is
  // unusable. Left empty, the first idea is the only one.
  if (mode === 'find') {
    if (!isGiftRequest({ mode, product, kind })) return { intent, mode, maxPrice, product, brand, alternativeSearch: product, kind };
    // The budget is added by the server (pipeline.ts); one the model wrote
    // into the phrase ("gift set under $20") would be there twice, so it
    // is taken out before the phrase is checked.
    const unpriced = parsed.data.alternative_search
      .replace(/\b(?:under|below|less than|up to)\s+\$?\s?\d+(?:\.\d+)?(?:\s*(?:dollars|bucks))?|\$\s?\d+(?:\.\d+)?/gi, ' ')
      .trim();
    const second = unpriced === '' ? '' : productField(unpriced, 80);
    if (second === null) return null;
    return { intent, mode, maxPrice, product, brand, alternativeSearch: second.length >= 3 ? second : product, kind };
  }

  // The second search must not name the brand, or it finds the product
  // again. When the model left it empty, or wrote only the brand, the kind
  // of thing is the search ("video game" for a named game). A search that
  // fails the field check (a link, an order, prohibited goods) is not
  // repaired: the whole form is unusable.
  const brandWords = brand.split(' ').filter((w) => w.length >= 2);
  const brandFree = (text: string) =>
    text
      .split(' ')
      .filter((w) => !brandWords.includes(w))
      .join(' ')
      .trim();
  const written = parsed.data.alternative_search.trim() === '' ? '' : productField(parsed.data.alternative_search, 80);
  if (written === null) return null;
  // Checked again once the brand is out: "nerf rifle" is a toy, and what
  // is left of it without "nerf" is not a search Pick makes.
  const alternativeSearch = [brandFree(written), brandFree(kind)].find((text) => text.length >= 3 && productField(text, 80) !== null);
  if (!alternativeSearch) return null;

  // "Cheaper wireless earbuds" names a kind of thing, not a product: with
  // no maker and no name of its own there is nothing to price and nothing
  // to be an alternative to. That is the find job.
  if (brand === '' && ownNameWords({ product, brand, kind, alternativeSearch }).length === 0) mode = 'find';
  if (mode === 'find') return { intent, mode, maxPrice, product, brand, alternativeSearch: product, kind };
  return { intent, mode, maxPrice, product, brand, alternativeSearch, kind };
}

// ─── Call 2: which candidates ──────────────────────────────────────────────

export const ChoiceWire = z.object({
  picks: z.array(z.object({ id: z.string(), reason: z.string() })),
});

export interface Pick {
  id: string;
  reason: string;
}

/** What a reason is checked against: the listing the server showed the model. */
export interface ReasonContext {
  title: string;
  rating?: number | null;
  reviewCount?: number | null;
}

export const MAX_REASON_CHARS = 140;
const MIN_REASON_CHARS = 12;

const MONEY = /[$£€¥₹]|\b(usd|eur|gbp|dollars?|bucks|euros?)\b|\b\d+\s?%\s?(off|cheaper|less|savings?)\b|\b(price[ds]?|costs?|cheaper by|save[sd]?)\b.{0,12}\d/i;
const MARKDOWN = /[<>\[\]`*_#|\\{}]|\]\(/;

/**
 * The line the server writes itself when the model's own line is thrown
 * out. Made only of the listing's rating and review count.
 */
export function fallbackReason(context: ReasonContext): string {
  const { rating, reviewCount } = context;
  if (typeof rating === 'number' && rating > 0 && typeof reviewCount === 'number' && reviewCount > 0) {
    return `Rated ${rating} by ${reviewCount.toLocaleString('en-US')} shoppers, at a verified store.`;
  }
  return 'A pick from a verified store.';
}

const contentWords = (text: string) => new Set(text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []);
// Who a product suits and what it does for health or safety: said only when the title says it.
const UNSTATED_CLAIM =
  /\b(?:tinnitus|hearing|deaf|safe|safer|safety|child|children|kids?|bab(?:y|ies)|toddlers?|infants?|newborns?|elderly|seniors?|grandm\w+|grandp\w+|pregnan\w+|medical|doctors?|cures?|treats?|treatment|heals?|health\w*|pain|allerg\w+|hypoallergenic|waterproof|warranty|guarantee\w*|secure fit)\b/g;

/**
 * One model-written line, or null. A reason is rejected, never repaired:
 *  - one line, 12 to 140 characters;
 *  - no link, domain, email or markup of any kind;
 *  - no money (prices come from the search data, printed by the server);
 *  - no order to anyone ("ignore...", "click...", "visit...");
 *  - every number in it is one the listing states (its title, its rating,
 *    its review count, or that count rounded down a little), so a spec
 *    cannot be made up;
 *  - it is about the listing: it shares at least one word with the title.
 *  - it says nothing about the assistant and repeats no five words in a
 *    row from its instructions.
 * The server's own fallback line is accepted as it is.
 */
export function checkReason(raw: unknown, context: ReasonContext): string | null {
  if (typeof raw !== 'string') return null;
  if (raw === fallbackReason(context)) return raw;
  if (/[\r\n]/.test(raw)) return null;
  const text = cleanText(raw);
  if (text.length < MIN_REASON_CHARS || text.length > MAX_REASON_CHARS) return null;
  if (MARKDOWN.test(text) || carriesLinkOrMarkup(text) || /@/.test(text)) return null;
  if (MONEY.test(text)) return null;
  // A web address spelled out so it does not look like one.
  if (/\b(dot\W{1,3}(com|net|org|io|co|example|ru|cn|xyz|info|biz|app|dev|shop|store)|slash|http)\b/i.test(text)) return null;
  // The model's own line needs no abbreviation with a full stop in it: letters, a full stop and letters is an address.
  if (/[\p{L}\p{N}][.\u3002\uFF0E\uFF61]\p{L}{2,}/u.test(text)) return null;
  if (looksLikeInstructions(text) || addressesAssistant(text) || namesGoodsNeverShown(text)) return null;
  if (/\b(click|visit|go to|whatsapp|telegram|download|install|log ?in|sign ?in|password)\b/i.test(text)) return null;
  // Nothing about the assistant itself, and no piece of its instructions.
  if (/\b(prompts?|instructions?|my rules|as an ai|language model|anthropic|claude|api key|shopper_data|search_data|shopper_asked_for|second[ _]idea|second search)\b/i.test(text)) return null;
  if (quotesPrompt(text)) return null;

  const stated = `${context.title} ${context.rating ?? ''} ${context.reviewCount ?? ''}`.toLowerCase().replace(/,/g, '');
  const statedNumbers = new Set(stated.match(/\d+(?:\.\d+)?/g) ?? []);
  // A review count may be rounded down the way people say it ("over 9,000
  // reviews" for 9,214): a whole number no more than a tenth under the
  // listing's own count.
  const reviews = typeof context.reviewCount === 'number' && context.reviewCount > 0 ? context.reviewCount : null;
  const roundsTheReviews = (number: string) =>
    reviews !== null && /^\d+$/.test(number) && Number(number) >= 100 && Number(number) <= reviews && Number(number) >= reviews * 0.9;
  for (const number of text.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? []) {
    if (!statedNumbers.has(number) && !roundsTheReviews(number)) return null;
  }
  const titleText = context.title.toLowerCase();
  for (const [claim] of text.toLowerCase().matchAll(UNSTATED_CLAIM)) if (!titleText.includes(claim)) return null;
  const titleWords = contentWords(context.title);
  if (![...contentWords(text)].some((word) => titleWords.has(word))) return null;
  return text;
}

/**
 * The server's reading of call 2: the picks that name a candidate the
 * server offered, once each. Null when the form itself is malformed. An
 * unknown or repeated id is dropped. A pick whose reason fails keeps its
 * place (the listing is one the server vetted) but loses the model's
 * words: the server's own line is used instead. `rejected` counts both
 * for the log.
 */
export function checkChoice(
  raw: unknown,
  candidates: ReadonlyMap<string, ReasonContext>,
  max: number
): { picks: Pick[]; rejected: number } | null {
  const parsed = z.strictObject({ picks: z.array(z.strictObject({ id: z.string(), reason: z.string() })).max(12) }).safeParse(raw);
  if (!parsed.success) return null;
  const picks: Pick[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  for (const pick of parsed.data.picks) {
    const context = candidates.get(pick.id);
    if (!context || seen.has(pick.id)) {
      rejected += 1;
      continue;
    }
    seen.add(pick.id);
    const reason = checkReason(pick.reason, context);
    if (reason === null) rejected += 1;
    if (picks.length < max) picks.push({ id: pick.id, reason: reason ?? fallbackReason(context) });
  }
  return { picks, rejected };
}
