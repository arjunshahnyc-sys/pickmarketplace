// Result-set facets: the filter chips are derived from what the search
// actually returned, never from rewrites of the query string, and clicking
// one filters the current results in place (no new paid search).
//
// Four groups, each shown only when it can actually narrow the set:
//   type   a shopper-facing product type from the name (taxonomy.ts)
//   line   a model or series code that recurs across names ("Pro V1", "T100")
//   feature a descriptive phrase that recurs ("Noise Cancelling", "Over Ear")
//   brand  the feed's brand, only when it is a real brand word in the
//          name and not the store (scrapers.ts guessBrand falls back to
//          the retailer, and matches "GE" inside "LINKSLEGEND")
//   store  the retailer
//
// Runs once server-side in performLiveSearch so the JSON API, the cache,
// and the ISR category page share one computation; the pure helpers below
// also do the client-side filtering and counting. Pure, DOM-free, tested.

import { collapse } from '../trust/identity';
import type { Product, ProductAttributes } from '../types';
import { productTypeFor, TYPE_WORDS } from './taxonomy';

export type FacetKey = 'type' | 'line' | 'feature' | 'brand' | 'store';

export interface FacetValue {
  value: string;
  label: string;
  count: number;
}

export interface FacetGroup {
  key: FacetKey;
  label: string;
  values: FacetValue[];
}

export type SelectedFacets = Partial<Record<FacetKey, string[]>>;

const GROUP_LABELS: Record<FacetKey, string> = {
  type: 'Type',
  line: 'Series',
  feature: 'Features',
  brand: 'Brand',
  store: 'Store',
};

const MAX_VALUES = 6;
const LABEL_MAX = 32;

// Words that recur in almost any two names and say nothing about the
// product. Kept in sync in spirit with productGrouping's GENERIC_NAME_WORDS.
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'of', 'in', 'on', 'by', 'to', 'from', 'or', 'a', 'an',
  'new', 'set', 'pack', 'official', 'genuine', 'original', 'authentic', 'edition',
  'men', 'mens', "men's", 'women', 'womens', "women's", 'kids', 'unisex', 'adult',
  'black', 'white', 'blue', 'red', 'grey', 'gray', 'green', 'pink', 'silver', 'gold',
  'size', 'sizes', 'color', 'colors', 'style', 'large', 'small', 'medium', 'xl',
  'left', 'right', 'hand', 'handed', 'rh', 'lh', 'inch', 'inches', 'oz', 'ml', 'ct',
  'pcs', 'piece', 'pieces', 'bundle', 'kit', 'free', 'shipping', 'sale', 'deal',
  'wireless', 'bluetooth', 'portable', 'premium',
]);

// Words that sell rather than describe ("Best Noise Canceling", "Power
// Brick & More") or that are what is left of a phrase once its number is
// gone ("2 Year Warranty"). They end a phrase, so "Best Noise" is never a
// chip and "Best Noise Canceling" counts as "Noise Canceling".
const FILLER_WORDS = new Set([
  'best', 'more', 'top', 'great', 'good', 'latest', 'exclusive', 'includes', 'included',
  'including', 'plus', 'extra', 'ultimate', 'amazing', 'year', 'years', 'month', 'months',
]);

// One spelling per feature word, so "Noise Cancelling" and "Noise Canceling"
// are one chip. (productGrouping.ts has its own, wider map for deciding
// whether two names are one product; this one only tidies chip labels.)
const FEATURE_SPELLINGS = new Map<string, string>([
  ['cancelling', 'canceling'], ['cancellation', 'canceling'], ['cancelation', 'canceling'],
  ['colour', 'color'], ['grey', 'gray'], ['fibre', 'fiber'], ['aluminium', 'aluminum'],
  ['moisturising', 'moisturizing'], ['moisturiser', 'moisturizer'],
]);

/** True when the two words are one edit apart (a dropped, added or swapped letter). */
function oneEditApart(a: string, b: string): boolean {
  if (a === b) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}

/** Long enough that one wrong letter is a typo and not another word. */
const TYPO_MIN_LENGTH = 7;
const LONG_TYPE_WORDS = [...TYPE_WORDS].filter((w) => w.length >= TYPO_MIN_LENGTH - 1);

/** "Heaphones" is "headphones": a misspelled product-type word ends a phrase like the real one. */
function isMisspelledTypeWord(low: string): boolean {
  return low.length >= TYPO_MIN_LENGTH - 1 && LONG_TYPE_WORDS.some((w) => oneEditApart(low, w));
}

const titleCase = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The query minus price and quality modifiers, as scrapers.ts strips them. */
function coreQueryTokens(query: string): Set<string> {
  const stripped = query
    .toLowerCase()
    .replace(/\b(?:under|over|below|above|around)\s*\$?\d+(?:\.\d+)?\b/g, ' ')
    .replace(/\$\d+(?:\.\d+)?/g, ' ')
    .replace(/\b(?:cheap|cheapest|best rated|top rated|on sale|deals?|discount(?:ed)?|for students?)\b/g, ' ');
  const out = new Set<string>();
  // The whole word as typed too, so a searched model code ("wh-1000xm6")
  // is not offered back as a Series chip.
  for (const whole of stripped.split(/\s+/).filter((w) => w.length > 1)) out.add(whole);
  for (const t of stripped.split(/[^a-z0-9]+/).filter((w) => w.length > 1)) {
    out.add(t);
    // singular / plural variants so "balls" also excludes "ball"
    if (t.endsWith('s')) out.add(t.slice(0, -1));
    else out.add(`${t}s`);
  }
  return out;
}

/** Name tokens in order, keeping short alphanumerics ("V1") and hyphens. */
function tokenize(name: string): string[] {
  return name
    .split(/[\s,/|()[\]]+/)
    .map((t) => t.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9+]+$/g, ''))
    .filter((t) => t.length >= 2);
}

const YEAR = /^(?:19|20)\d{2}$/;

/**
 * A token that reads as a model or series code: "V1", "T100", "SM11",
 * "WH-1000XM5", or a short all-caps word ("AVX", "ANC"). Digits alone
 * ("5.4", "360", years) are specs, not series, and two-letter caps ("DJ")
 * are too ambiguous to be a chip.
 */
function isCodeToken(t: string): boolean {
  if (YEAR.test(t)) return false;
  if (/\d/.test(t)) return t.length <= 12 && /[A-Za-z]/.test(t) && /^[A-Za-z0-9+.-]+$/.test(t);
  return /^[A-Z]{3,5}$/.test(t);
}

function isCapitalized(t: string): boolean {
  return /^[A-Z][a-z]+$/.test(t);
}

/** Clip a feed-derived label; it is untrusted text and renders as a text node. */
function clip(label: string): string {
  return label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 1).trimEnd()}…` : label;
}

interface Candidate {
  kind: 'line' | 'feature';
  keys: string[]; // lowercased tokens
  label: string;
}

/**
 * Series codes: a code token on its own ("T100", "AVX") or a code beside a
 * word ("Pro V1", "Vokey SM11"). Features: a maximal run of two to four
 * capitalized words ("Noise Cancelling", "Open Back Planar Magnetic"),
 * counted whole so fragments like "Active Noise" never surface. Query,
 * store, brand, stop and type words break runs and are never candidates.
 */
function lineCandidates(name: string, exclude: Set<string>): Candidate[] {
  const tokens = tokenize(name);
  const usable = tokens.map((t) => {
    const low = t.toLowerCase();
    return {
      t,
      low,
      ok: !exclude.has(low) && !STOP_WORDS.has(low) && !TYPE_WORDS.has(low) && !FILLER_WORDS.has(low),
    };
  });
  // Feature phrases read hyphenated words as their parts ("Noise-Canceling"
  // is "Noise Canceling", "Over-Ear" is "Over Ear") and count each word
  // under one spelling. Series codes above keep their hyphens.
  const words = tokens
    .flatMap((t) => (/^[A-Za-z]+(?:-[A-Za-z]+)+$/.test(t) ? t.split('-') : [t]))
    .filter((t) => t.length >= 2)
    .map((t) => {
      const raw = t.toLowerCase();
      const low = FEATURE_SPELLINGS.get(raw) ?? raw;
      return {
        t,
        low,
        ok:
          !exclude.has(raw) &&
          !STOP_WORDS.has(raw) &&
          !TYPE_WORDS.has(raw) &&
          !FILLER_WORDS.has(raw) &&
          !isMisspelledTypeWord(raw),
      };
    });
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const push = (kind: Candidate['kind'], keys: string[], label: string) => {
    const k = `${kind}:${keys.join(' ')}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ kind, keys, label });
  };
  for (let i = 0; i < usable.length; i++) {
    const a = usable[i];
    if (!a.ok) continue;
    if (isCodeToken(a.t)) push('line', [a.low], a.t);
    const b = usable[i + 1];
    if (b && b.ok && (isCodeToken(a.t) || isCodeToken(b.t)) && !(isCodeToken(a.t) && isCodeToken(b.t))) {
      push('line', [a.low, b.low], `${a.t} ${b.t}`);
    }
  }
  // Capitalized runs: every 2- to 4-word phrase inside a run is a
  // candidate ("Sony Active Noise Cancelling" yields "Active Noise
  // Cancelling", "Noise Cancelling", ...); keep() then drops any phrase
  // that only ever appears inside a longer kept phrase, so the chips are
  // the longest phrases that actually recur.
  let i = 0;
  while (i < words.length) {
    if (!words[i].ok || !isCapitalized(words[i].t)) {
      i++;
      continue;
    }
    let j = i;
    while (j < words.length && words[j].ok && isCapitalized(words[j].t)) j++;
    const run = words.slice(i, j);
    for (let len = 2; len <= Math.min(4, run.length); len++) {
      for (let k = 0; k + len <= run.length; k++) {
        const part = run.slice(k, k + len);
        // The label is the one spelling too, never whichever listing came first.
        push('feature', part.map((u) => u.low), part.map((u) => titleCase(u.low)).join(' '));
      }
    }
    i = j;
  }
  return out;
}

/** The feed brand, only when it is a whole word of the name and not the store. */
function brandFor(product: Product, exclude: Set<string>): string | undefined {
  const brand = product.brand?.trim();
  if (!brand) return undefined;
  if (collapse(brand) === collapse(product.retailer)) return undefined;
  if (exclude.has(brand.toLowerCase())) return undefined;
  const word = new RegExp(`(^|[^A-Za-z0-9])${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^A-Za-z0-9])`, 'i');
  return word.test(product.name) ? brand : undefined;
}

export interface DerivedFacets<T extends Product> {
  /** The same products, in the same order, with `attributes` attached. */
  products: T[];
  facets: FacetGroup[];
}

export function deriveFacets<T extends Product>(products: T[], query: string): DerivedFacets<T> {
  if (products.length === 0) return { products, facets: [] };
  const exclude = coreQueryTokens(query);

  // Per-product attributes plus the line candidates (kept aside; only the
  // recurring ones become attributes).
  const perProduct = products.map((p) => {
    const retailerTokens = new Set(collapse(p.retailer).split(/\s+/));
    const lineExclude = new Set([...exclude, ...retailerTokens]);
    const brand = brandFor(p, exclude);
    if (brand) lineExclude.add(brand.toLowerCase());
    return {
      type: productTypeFor(p.name, query, p.category),
      brand,
      candidates: lineCandidates(p.name, lineExclude),
    };
  });

  // Count candidates across products (each product counts once per key),
  // keep the ones that recur but do not cover nearly everything.
  const ceiling = Math.max(2, Math.floor(products.length * 0.8));
  const keep = (kind: Candidate['kind']) => {
    const count = new Map<string, { label: string; count: number; keys: string[] }>();
    perProduct.forEach(({ candidates }) => {
      for (const c of candidates) {
        if (c.kind !== kind) continue;
        const k = c.keys.join(' ');
        const entry = count.get(k) ?? { label: c.label, count: 0, keys: c.keys };
        entry.count += 1;
        count.set(k, entry);
      }
    });
    let kept = [...count.entries()]
      .map(([k, v]) => ({ key: k, ...v }))
      .filter((v) => v.count >= 2 && v.count <= ceiling);
    // A phrase one typo away from a more common one ("Noise Cancelng")
    // is that phrase misspelled, not a second feature.
    if (kind === 'feature') {
      const sameButForTypos = (a: string[], b: string[]) =>
        a.length === b.length &&
        a.some((w, i) => w !== b[i]) &&
        a.every((w, i) => w === b[i] || (Math.min(w.length, b[i].length) >= TYPO_MIN_LENGTH && oneEditApart(w, b[i])));
      for (const v of kept) {
        const better = kept.find((w) => w !== v && w.count >= v.count && sameButForTypos(v.keys, w.keys));
        if (better) typoOf.set(v.key, better.key);
      }
      kept = kept.filter((v) => !typoOf.has(v.key));
    }
    // A phrase that only ever appears inside a longer kept phrase is the
    // same chip twice: keep "Pro V1", drop "V1"; keep "Active Noise
    // Cancelling", drop "Active Noise".
    const contains = (outer: string[], inner: string[]) =>
      outer.length > inner.length &&
      outer.some((_, i) => inner.every((k, j) => outer[i + j] === k));
    kept = kept.filter(
      (v) => !kept.some((w) => contains(w.keys, v.keys) && w.count >= v.count)
    );
    if (kind === 'feature') {
      // Runs after the rule above, so the fragments of a glued phrase
      // ("Canceling Over Ear") have already gone with it.
      // Two features that happen to sit side by side in some titles
      // ("Noise Canceling Over Ear") are two chips, not a third one.
      const countOf = (keys: string[]) => count.get(keys.join(' '))?.count ?? 0;
      kept = kept.filter((v) => {
        for (let cut = 2; cut <= v.keys.length - 2; cut++) {
          if (countOf(v.keys.slice(0, cut)) >= v.count && countOf(v.keys.slice(cut)) >= v.count) return false;
        }
        return true;
      });
    }
    kept.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    return new Map(kept.slice(0, MAX_VALUES).map((v) => [v.key, v]));
  };
  /** A misspelled feature phrase, and the phrase it stands for. */
  const typoOf = new Map<string, string>();
  const keptLines = keep('line');
  const keptFeatures = keep('feature');

  const withAttributes = products.map((p, i) => {
    const info = perProduct[i];
    const attributes: ProductAttributes = {};
    if (info.type) attributes.type = info.type;
    if (info.brand) attributes.brand = info.brand;
    const productLines = info.candidates
      .filter((c) => c.kind === 'line' && keptLines.has(c.keys.join(' ')))
      .map((c) => keptLines.get(c.keys.join(' '))!.label);
    if (productLines.length > 0) attributes.lines = productLines;
    const productFeatures = [
      ...new Set(
        info.candidates
          .filter((c) => c.kind === 'feature')
          .map((c) => keptFeatures.get(typoOf.get(c.keys.join(' ')) ?? c.keys.join(' '))?.label)
          .filter((label): label is string => Boolean(label))
      ),
    ];
    if (productFeatures.length > 0) attributes.features = productFeatures;
    return { ...p, attributes };
  });

  const facets: FacetGroup[] = [];
  const countBy = (pick: (p: T & { attributes: ProductAttributes }) => string | undefined) => {
    const m = new Map<string, number>();
    for (const p of withAttributes) {
      const v = pick(p);
      if (v) m.set(v, (m.get(v) ?? 0) + 1);
    }
    return [...m.entries()]
      .map(([value, count]) => ({ value, label: clip(value), count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  };

  const types = countBy((p) => p.attributes.type);
  if (types.length >= 2) facets.push({ key: 'type', label: GROUP_LABELS.type, values: types.slice(0, MAX_VALUES) });

  // A single series or feature chip still narrows (the 80% ceiling
  // guarantees it), so one value is enough here; type, brand and store
  // need two values to be useful.
  const lineValues = [...keptLines.values()].map((v) => ({ value: v.label, label: clip(v.label), count: v.count }));
  if (lineValues.length >= 1) facets.push({ key: 'line', label: GROUP_LABELS.line, values: lineValues });
  // Counted from the products, so a listing that spelled the phrase wrong
  // is in its chip's number.
  const featureValues = [...keptFeatures.values()]
    .map((v) => ({
      value: v.label,
      label: clip(v.label),
      count: withAttributes.filter((p) => p.attributes.features?.includes(v.label)).length,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  if (featureValues.length >= 1) facets.push({ key: 'feature', label: GROUP_LABELS.feature, values: featureValues });

  const brands = countBy((p) => p.attributes.brand);
  if (brands.length >= 2) facets.push({ key: 'brand', label: GROUP_LABELS.brand, values: brands.slice(0, MAX_VALUES) });

  const stores = countBy((p) => p.retailer);
  if (stores.length >= 2) facets.push({ key: 'store', label: GROUP_LABELS.store, values: stores.slice(0, MAX_VALUES) });

  return { products: withAttributes, facets };
}

/** OR within a group, AND across groups. Products without attributes never match a type/line/brand pick. */
export function matchesFacets(product: Product, selected: SelectedFacets): boolean {
  const a = product.attributes;
  const type = selected.type;
  if (type && type.length > 0 && !(a?.type && type.includes(a.type))) return false;
  const line = selected.line;
  if (line && line.length > 0 && !(a?.lines && a.lines.some((l) => line.includes(l)))) return false;
  const feature = selected.feature;
  if (feature && feature.length > 0 && !(a?.features && a.features.some((f) => feature.includes(f)))) return false;
  const brand = selected.brand;
  if (brand && brand.length > 0 && !(a?.brand && brand.includes(a.brand))) return false;
  const store = selected.store;
  if (store && store.length > 0 && !store.includes(product.retailer)) return false;
  return true;
}

export function applyFacets<T extends Product>(products: T[], selected: SelectedFacets): T[] {
  if (!hasFacetSelection(selected)) return products;
  return products.filter((p) => matchesFacets(p, selected));
}

export function hasFacetSelection(selected: SelectedFacets): boolean {
  return Object.values(selected).some((v) => v && v.length > 0);
}

export function toggleFacet(selected: SelectedFacets, key: FacetKey, value: string): SelectedFacets {
  const current = selected[key] ?? [];
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  const out = { ...selected, [key]: next };
  if (next.length === 0) delete out[key];
  return out;
}

/**
 * Chip counts: each group's values are counted against the pool with the
 * OTHER groups' picks applied (the sale/verified toggle rule), so a chip's
 * number always matches what clicking it would show. Keyed "group:value".
 */
export function facetCounts(pool: Product[], facets: FacetGroup[], selected: SelectedFacets): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of facets) {
    const others: SelectedFacets = { ...selected };
    delete others[group.key];
    const base = applyFacets(pool, others);
    for (const v of group.values) {
      out[`${group.key}:${v.value}`] = base.filter((p) => matchesFacets(p, { [group.key]: [v.value] })).length;
    }
  }
  return out;
}
