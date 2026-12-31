'use client';

import { useState, useEffect, useSyncExternalStore, FormEvent } from 'react';
import { History, Search, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  clearSearchHistory,
  getSearchHistory,
  getServerSearchHistory,
  matchingSearches,
  removeSearch,
  subscribeSearchHistory,
} from '@/lib/searchHistory';

interface SearchBarProps {
  onSearch: (query: string) => void;
  isLoading?: boolean;
  /**
   * The search the page is showing. The box takes this text whenever it
   * changes, so a search that did not start in the box (a link to /?q=...,
   * a suggestion, a recent search) is still what the box says.
   */
  value?: string;
}

// Realistic example queries, rotated through the placeholder while the
// input is empty so the box demonstrates what to type. The native
// placeholder keeps the text for assistive tech but is drawn transparent;
// a visual copy on top swaps with a short fade and rise (none under
// prefers-reduced-motion), since a placeholder attribute cannot animate.
const PLACEHOLDER_QUERIES = [
  'wireless earbuds',
  'laptop stand',
  'hoodie',
  'air fryer',
  'running shoes',
  'water bottle',
  'desk lamp',
];

export function SearchBar({ onSearch, isLoading = false, value }: SearchBarProps) {
  const [query, setQuery] = useState(value ?? '');
  // Adjusted during render, not in an effect: the box never shows one frame
  // of the old text beside the new results.
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    if (value) setQuery(value);
  }
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const reduceMotion = useReducedMotion();
  // Recent searches from this device (lib/searchHistory.ts). The list opens
  // under the box while the box has focus, narrows as the shopper types, and
  // is recorded by the page's handleSearch, so chip and link searches count.
  const history = useSyncExternalStore(subscribeSearchHistory, getSearchHistory, getServerSearchHistory);
  const [open, setOpen] = useState(false);
  const recent = matchingSearches(history, query);
  const showRecent = open && !isLoading && recent.length > 0;
  const placeholder = `Try "${PLACEHOLDER_QUERIES[placeholderIndex]}"`;

  // Only rotate while the field is empty — once the user types, the
  // placeholder is invisible and the interval is just wasted renders.
  useEffect(() => {
    if (query) return;
    const interval = setInterval(() => {
      setPlaceholderIndex((i) => (i + 1) % PLACEHOLDER_QUERIES.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [query]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      setOpen(false);
      onSearch(query.trim());
    }
  };

  const searchAgain = (term: string) => {
    setQuery(term);
    setOpen(false);
    onSearch(term);
  };

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-2xl">
      <div
        className="relative"
        onFocus={() => setOpen(true)}
        onBlur={(e) => {
          // Stay open while focus moves between the box and the list.
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-neutral-500 pointer-events-none" aria-hidden="true" />
        <input
          id="pick-search"
          type="text"
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          autoComplete="off"
          aria-controls={showRecent ? 'pick-recent-searches' : undefined}
          placeholder={placeholder}
          className="h-14 w-full rounded-xl bg-white pl-12 pr-28 text-base text-neutral-900 placeholder:text-transparent border border-gray-300 hover:border-gray-400 focus:border-[#1F7A6F] focus:outline-none focus:ring-2 focus:ring-[#1F7A6F]/25 transition-colors"
          disabled={isLoading}
        />
        {!query && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-12 right-28 flex items-center overflow-hidden text-base text-neutral-500"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={placeholder}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
                className="truncate"
              >
                {placeholder}
              </motion.span>
            </AnimatePresence>
          </span>
        )}
        <button
          type="submit"
          // Not dimmed while the box is empty (a washed-out button reads as
          // broken); an empty search simply does nothing, see handleSubmit.
          disabled={isLoading}
          aria-label={isLoading ? 'Searching' : undefined}
          className="absolute right-2 top-1/2 -translate-y-1/2 flex h-10 min-w-[5.5rem] items-center justify-center rounded-lg bg-[#1F7A6F] px-4 text-sm font-semibold text-white hover:bg-[#14524B] disabled:cursor-not-allowed transition-colors"
        >
          {isLoading ? (
            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full spinner" />
          ) : (
            'Search'
          )}
        </button>
        {showRecent && (
          <div
            id="pick-recent-searches"
            role="group"
            aria-label="Recent searches"
            // Keeps the cursor in the box on a mouse press (Safari gives a
            // pressed button no focus, which would close the list before
            // the click lands).
            onMouseDown={(e) => e.preventDefault()}
            className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-gray-200 bg-white py-2 shadow-[0_8px_24px_rgba(0,0,0,0.10)]"
          >
            <div className="flex items-center justify-between px-4 pb-1 pt-1">
              <span className="text-xs font-medium text-neutral-500">Recent searches</span>
              <button
                type="button"
                onClick={() => clearSearchHistory()}
                className="-mr-2 rounded-full px-2 py-1 text-xs text-neutral-500 hover:text-neutral-900 transition-colors"
              >
                Clear all
              </button>
            </div>
            <ul>
              {recent.map((term) => (
                <li key={term} className="flex items-center hover:bg-neutral-50">
                  <button
                    type="button"
                    onClick={() => searchAgain(term)}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 pl-4 pr-2 text-left text-base text-neutral-800"
                  >
                    <History className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                    <span className="truncate">{term}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSearch(term)}
                    aria-label={`Remove ${term} from recent searches`}
                    className="mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:text-neutral-800 transition-colors"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </form>
  );
}
