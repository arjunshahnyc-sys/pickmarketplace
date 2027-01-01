// A stand-in for Claude on a developer's machine, so PickBot's page can be
// looked at and clicked through before an Anthropic key exists there.
//
// NEVER production. It answers only under `next dev` (NODE_ENV is
// "development") with ASSISTANT_DEV_MODEL=1 and no Anthropic key set
// (config.ts standInModel). A deployed build has NODE_ENV "production", so
// setting the variable there does nothing and PickBot still needs its
// real key.
//
// It is keyword matching, not a model: it reads the shopper's words for a
// budget and for "like" or "cheaper", and it takes the first listings the
// server offers. Everything it returns goes through the same checks as a
// real model's answer (schema.ts), and the page says a stand-in is
// answering (components/PickBot.tsx). It tells nothing about how well the
// real model reads a message or resists one written to mislead it.

import type { AskModel } from './model';

/** A few products people try first: their maker, and a search for the kind that names no brand. */
const KNOWN: Array<{ match: RegExp; product: string; brand: string; kind: string; alternative: string }> = [
  { match: /air ?pods pro/, product: 'apple airpods pro 3', brand: 'apple', kind: 'earbuds', alternative: 'wireless noise cancelling earbuds' },
  { match: /stanley/, product: 'stanley quencher', brand: 'stanley', kind: 'tumbler', alternative: 'insulated tumbler with handle 40 oz' },
  { match: /airwrap/, product: 'dyson airwrap', brand: 'dyson', kind: 'hair styler', alternative: 'hair multi styler' },
  { match: /air force 1/, product: 'nike air force 1', brand: 'nike', kind: 'sneakers', alternative: 'white leather low top sneakers' },
  { match: /xm5|wh-1000/, product: 'sony wh-1000xm5', brand: 'sony', kind: 'headphones', alternative: 'wireless noise cancelling headphones' },
];

const BUDGET = /(?:under|below|less than|up to|max(?:imum)?)\s*\$?\s*(\d{1,6}(?:\.\d{1,2})?)\b|\$\s*(\d{1,6}(?:\.\d{1,2})?)/i;
const FILLER =
  /\b(cheaper|cheap|alternatives?|dupes?|similar|something|anything|products?|like|to|than|the|a|an|for|me|find|show|i|want|need|looking|am|im|some|good|best|under|below|less|up|max|maximum)\b|\$\s*\d+(?:\.\d+)?|\b\d+\s*(dollars|bucks)\b/gi;

/** The JSON inside the one data block of a prompt (prompts.ts). */
function blockData(user: string): Record<string, unknown> {
  const start = user.indexOf('\n');
  const end = user.lastIndexOf('\n</');
  try {
    return JSON.parse(user.slice(start + 1, end)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const usage = { refused: false, inputTokens: 0, outputTokens: 0 };

export const askStandIn: AskModel = async (request) => {
  const data = blockData(request.user);

  if (request.step === 'choose') {
    const listings = Array.isArray(data.listings) ? (data.listings as Array<{ id?: unknown }>) : [];
    // No line of its own: the server writes one from the listing's rating.
    return { output: { picks: listings.slice(0, 3).map((l) => ({ id: String(l.id), reason: '' })) }, ...usage };
  }

  const message = `${typeof data.message === 'string' ? data.message : ''}`.toLowerCase();
  const previous = typeof data.previous_product === 'string' ? data.previous_product : '';
  const budget = BUDGET.exec(message);
  const max_price = budget ? Number(budget[1] ?? budget[2]) : 0;
  const text = `${message} ${/\b(cheaper|similar|it|that|one)\b/.test(message) ? previous : ''}`;
  const known = KNOWN.find((k) => k.match.test(text));
  const words = message.replace(FILLER, ' ').replace(/[^\p{L}\p{N} .'&+\-]/gu, ' ').replace(/\s+/g, ' ').trim();

  if (!known && words.length < 3) {
    return { output: { intent: 'unclear', mode: 'cheaper', max_price: 0, product: '', brand: '', alternative_search: '', kind: '' }, ...usage };
  }
  if (known) {
    return {
      output: {
        intent: 'shop',
        mode: /\b(similar|like)\b/.test(message) ? 'similar' : 'cheaper',
        max_price,
        product: known.product,
        brand: known.brand,
        alternative_search: known.alternative,
        kind: known.kind,
      },
      ...usage,
    };
  }
  return {
    output: { intent: 'shop', mode: 'find', max_price, product: words, brand: '', alternative_search: words, kind: words.split(' ').slice(-1)[0] },
    ...usage,
  };
};
