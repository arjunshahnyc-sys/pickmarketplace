// Every sentence PickBot can say that is not a product card.
//
// These are fixed. The model does not write them and cannot change them:
// the server picks one by code. The only things placed into a sentence are
// a product name that verified stores' own listings print (candidates.ts
// backedProductName, describedName), a price that came from the search,
// and the budget the shopper named, as a number the server checked.

import type { Mode } from './schema';

export type ReplyCode =
  | 'ok'
  | 'nothing_found'
  | 'no_price'
  | 'off_topic'
  | 'refused'
  | 'unclear'
  | 'no_links'
  | 'too_long'
  | 'empty'
  | 'rate_minute'
  | 'rate_day'
  | 'reset'
  | 'verify'
  | 'capped'
  | 'paused'
  | 'search_down'
  | 'unavailable'
  | 'forbidden'
  | 'bad_request'
  | 'disabled';

export const DISCLAIMER_BASE = 'Prices are estimates from store listings and can change. Check the store before you buy.';
export const DISCLAIMER_COMMISSION = 'We may earn a commission when you buy through these links. It never changes what is shown.';
export const DISCLAIMER_NO_COMMISSION = 'Results are never chosen by commission.';

const FIXED: Record<Exclude<ReplyCode, 'ok' | 'nothing_found' | 'no_price'>, string> = {
  off_topic: 'I only help with shopping: finding a product, cheaper alternatives to one, or products similar to one. What are you looking for?',
  refused: 'That is not something I can help find. Ask me about another product.',
  unclear: 'Tell me a little more. Name a product, like AirPods Pro, describe what you want, like wireless earbuds under $50, or say who a gift is for.',
  no_links: 'I cannot open links. Tell me the name of the product instead.',
  too_long: 'That message is too long. Keep it to 300 characters or fewer.',
  empty: 'Type what you are looking for to start.',
  rate_minute: 'You are going a little fast. Give it a minute and try again.',
  rate_day: "You have reached today's limit for PickBot. It resets tomorrow.",
  reset: 'This chat is full, so it has been cleared. Ask again to start a new one.',
  verify: 'Please confirm you are not a robot, then send your message again.',
  capped: 'PickBot has reached its limit for today and will be back tomorrow. You can still browse the products below.',
  paused: 'Price searches are paused for now. Please try again later.',
  search_down: 'Our price sources are not answering right now. Please try again in a few minutes.',
  unavailable: 'PickBot is not available right now. Please try again in a few minutes.',
  forbidden: 'This request was not accepted.',
  bad_request: 'That message could not be read. Please try again.',
  disabled: 'PickBot is not available right now.',
};

/**
 * A product phrase as a name. Each word gets a capital, and a word that
 * mixes letters with digits is a model number, written in capitals:
 * "sony wh-1000xm5" reads "Sony WH-1000XM5".
 */
export const titleCase = (text: string) =>
  text
    .split(' ')
    .map((word) =>
      /\p{L}/u.test(word) && /\d/.test(word)
        ? word.toUpperCase()
        : word.replace(/(^|[\-/(])(\p{L})/gu, (_, lead: string, letter: string) => lead + letter.toUpperCase())
    )
    .join(' ');
const dollars = (amount: number) => `$${amount.toFixed(2)}`;
/** A budget as the shopper would say it: "$50", or "$49.99" when they were that exact. */
const budgetText = (amount: number) => (Number.isInteger(amount) ? `$${amount}` : dollars(amount));

/** What a sentence about a product needs beyond its code. All of it is the server's own data. */
export interface ReplyFacts {
  product?: string;
  /** What the named product typically costs, dollars. Absent when no product was named. */
  typical?: number;
  /** Which of PickBot's jobs the answer is for. 'cheaper' when absent. */
  mode?: Mode;
  /** The shopper's stated budget, dollars. */
  maxPrice?: number;
  /** The least the shopper said they want to pay, dollars. */
  minPrice?: number;
  /** The shopper asked for a gift idea, and the cards are a mix of things. */
  gift?: boolean;
  /** How many cards the answer shows, when that is known. */
  cards?: number;
}

/** The sentence for a code. `facts` is used only by the three codes that name a product. */
export function replyText(code: ReplyCode, facts: ReplyFacts = {}): string {
  const { product, typical, maxPrice, minPrice } = facts;
  const mode = facts.mode ?? 'cheaper';
  // No name: no listing backed one, and nothing unbacked is repeated.
  const name = product ? titleCase(product) : null;
  // The price limits the cards were held to, as the shopper gave them.
  const under =
    minPrice !== undefined && maxPrice !== undefined
      ? ` between ${budgetText(minPrice)} and ${budgetText(maxPrice)}`
      : maxPrice !== undefined
        ? ` under ${budgetText(maxPrice)}`
        : minPrice !== undefined
          ? ` priced ${budgetText(minPrice)} or more`
          : '';
  if (code === 'ok') {
    // Gift ideas are a mix of things: no one name fits them, so none is said.
    if (mode === 'find' && facts.gift) {
      return facts.cards === 1 ? `Here is a gift idea${under} at a verified store.` : `Here are some gift ideas${under} at verified stores.`;
    }
    if (mode === 'find') return `Here is what I found${name ? ` for ${name}` : ''}${under} at verified stores.`;
    const lead = mode === 'similar' ? 'Products similar to' : 'Cheaper alternatives to';
    return `${lead} ${name ?? 'that product'}${under}. It typically costs about ${dollars(typical ?? 0)} at verified stores.`;
  }
  if (code === 'nothing_found') {
    if (mode === 'find' && facts.gift) {
      return `I found no gift ideas for that${under} at a verified store that I would stand behind. Tell me more about the person, or name a kind of gift.`;
    }
    if (mode === 'find') {
      return `I found nothing for ${name ?? 'that'}${under} at a verified store that I would stand behind. Try describing it another way.`;
    }
    const what = mode === 'similar' ? 'no product similar to' : 'no cheaper alternative to';
    return `I found ${what} ${name ?? 'that product'}${under} at a verified store that I would stand behind. It typically costs about ${dollars(typical ?? 0)}.`;
  }
  if (code === 'no_price') {
    // The name is not repeated here: no verified listing confirmed it is a product.
    return 'I could not find a reliable price for that product at verified stores, so I have nothing to compare against. Try its full name.';
  }
  return FIXED[code];
}
