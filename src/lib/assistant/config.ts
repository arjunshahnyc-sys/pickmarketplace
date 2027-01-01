// PickBot, the shopping assistant on /compare: every number that limits it, in one
// place. Read the header of pipeline.ts for how the pieces fit.
//
// The assistant is OFF unless every secret it needs is present and
// ASSISTANT_ENABLED is "1". A deployment missing any one of them shows no
// chat box and its route answers "disabled": it fails closed.

/** The fast, low-cost Claude model. $0.10 in / $0.50 out per million tokens (prompts under 100K). */
export const ASSISTANT_MODEL = 'claude-haiku-5-5';
/** Micro-dollars per token, for the daily spend counter. */
export const MICRO_USD_PER_INPUT_TOKEN = 0.1;
export const MICRO_USD_PER_OUTPUT_TOKEN = 0.5;

/** Output ceilings. Both answers are a few short JSON fields. */
export const UNDERSTAND_MAX_TOKENS = 200;
export const CHOOSE_MAX_TOKENS = 450;
/** How long one model call may take before the shopper is told to try again. */
export const MODEL_TIMEOUT_MS = 12_000;

/** Longest message accepted, in characters. */
export const MAX_INPUT_CHARS = 300;
/** Messages in one conversation before the chat resets. */
export const MAX_TURNS = 10;
/** Per visitor (hashed IP) and per session. */
export const PER_MINUTE = 10;
export const PER_DAY = 50;
/** Search credits one visitor's messages may use in a day: a fifth of the assistant's daily share. */
export const PER_DAY_CREDITS = 200;
/** How long a session cookie lasts. */
export const SESSION_SECONDS = 2 * 60 * 60;

/** Options shown, and how many candidates the model chooses among. */
export const MIN_CARDS = 1;
export const MAX_CARDS = 4;
export const MAX_CANDIDATES = 12;
/** An alternative costs at most this share of the product's typical price... */
export const CHEAPER_SHARE = 0.85;
/** ...and at least this share: far below it is an accessory or a part, not an alternative. */
export const TOO_CHEAP_SHARE = 0.15;
/**
 * A similar product sits in the same price class as the one named: from
 * this share of its typical price...
 */
export const SIMILAR_MIN_SHARE = 0.4;
/** ...up to this share. Above it the shopper asked for something like it, not a step up. */
export const SIMILAR_MAX_SHARE = 1.3;

/** One shopping search (lib/scrapers.ts asks for 30 rows). */
export const SERPER_CREDITS_PER_SEARCH = 2;

/**
 * When the search for a named product gives no price to stand on, Google's
 * list of stores for the product is asked instead (candidates.ts
 * storeListPrice): one lookup, and a second only when the first list was
 * about another product or named no verified store.
 */
export const MAX_PRICE_LOOKUPS = 2;
/** One lookup of a product's list of stores (lib/exactOffers.ts). */
export const SERPER_CREDITS_PER_LOOKUP = 2;

/**
 * Fewer eligible listings than this from the search for alternatives, and
 * one more search is made, for the kind of thing alone ("hair styler"):
 * the model's own phrase sometimes brings back no store Pick verifies
 * (2026-12-31: "hair styling tool with rotating air brushes" returned 40
 * rows and not one verified store).
 */
export const ENOUGH_CANDIDATES = 3;
/**
 * A gift answer is a mix of things, so it needs more to choose from than
 * an answer about one kind of product: with fewer than this many listings
 * from the first gift idea, the second idea is searched too.
 */
export const ENOUGH_GIFT_IDEAS = 6;

/** How long answers are kept. A cached answer costs nothing. */
export const UNDERSTANDING_TTL_SECONDS = 24 * 60 * 60;
/**
 * A message read as not shopping is kept for an hour, not a day. The model
 * does not read every message the same way twice ("is the Kindle
 * Paperwhite worth it" was off topic in 4 runs of 6), and the first
 * reading is what every later visitor gets until it lapses. An hour still
 * means the same attack is paid for once, not once a message.
 */
export const NOT_SHOPPING_TTL_SECONDS = 60 * 60;
export const ANSWER_TTL_SECONDS = 6 * 60 * 60;
export const EMPTY_ANSWER_TTL_SECONDS = 10 * 60;

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export interface DailyCaps {
  /** Messages answered across all visitors in a UTC day. */
  messages: number;
  /** Claude spend in a UTC day, micro-dollars. */
  claudeMicroUsd: number;
  /** Search credits the assistant may spend in a UTC day (its share of lib/searchBudget.ts's cap). */
  serperCredits: number;
}

/**
 * The global daily ceilings. Past any one of them the assistant answers
 * "back tomorrow" for everyone until the next UTC day; the rest of the site
 * is untouched. Defaults: 1,500 messages, $1.50 of Claude, 1,000 search
 * credits (a quarter of the site's 4,000 a day).
 */
export function dailyCaps(): DailyCaps {
  return {
    messages: envNumber('ASSISTANT_DAILY_MESSAGE_CAP', 1500),
    claudeMicroUsd: envNumber('ASSISTANT_DAILY_USD_CAP', 1.5) * 1_000_000,
    serperCredits: envNumber('ASSISTANT_DAILY_SERPER_CAP', 1000),
  };
}

/**
 * Whether a keyword stand-in answers in place of Claude (devModel.ts).
 * Only ever under `next dev`: a deployed build has NODE_ENV "production",
 * so the variable does nothing there.
 */
export function standInModel(): boolean {
  return process.env.NODE_ENV === 'development' && process.env.ASSISTANT_DEV_MODEL === '1' && !process.env.ANTHROPIC_API_KEY;
}

/** Whether this deployment runs the assistant at all. Server only. */
export function assistantEnabled(): boolean {
  return (
    process.env.ASSISTANT_ENABLED === '1' &&
    (Boolean(process.env.ANTHROPIC_API_KEY) || standInModel()) &&
    Boolean(process.env.TURNSTILE_SITE_KEY) &&
    Boolean(process.env.TURNSTILE_SECRET_KEY) &&
    Boolean(process.env.AUTH_SECRET)
  );
}

/** The Turnstile site key, public by nature; passed to the chat box as a prop. */
export function turnstileSiteKey(): string {
  return process.env.TURNSTILE_SITE_KEY ?? '';
}
