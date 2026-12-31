// What /api/alternatives answers and the results page's "Cheaper ones like
// it" section shows. Types only, safe to import anywhere.

import type { ComparisonTwin } from './comparisonPage';

export type CheaperAlternatives =
  | { match: false }
  | {
      match: true;
      /** The catalog page with the full comparison: /compare/<slug>. */
      slug: string;
      /** The searched product, as the catalog names it. */
      name: string;
      /** When the prices were checked, ISO 8601. */
      checkedAt: string;
      /** The price the savings are measured against. */
      referencePrice: number;
      referenceCurrency: string;
      /** The brand-free search the picks came from; null when they came from the product's own results. */
      search: string | null;
      /** One to three picks, the best first. Each states its saving and what it shares with the product. */
      picks: ComparisonTwin[];
    };
