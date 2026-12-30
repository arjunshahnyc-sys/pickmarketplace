# Pick browser extension

On a product page, click the Pick icon to see the cheapest price at a store Pick trusts, how it compares with the page you are on, and cheaper lookalikes.

This is the second extension. The first (removed 2026-07-31) ran on every Amazon, Walmart, Target and Best Buy page, searched on each page load, and ranked raw prices in the browser. This one is built around three rules:

1. **Nothing happens until the shopper clicks the icon.** No script runs on any page by itself, and no search is made without a click. One click on a product page is one Pick search (2 Serper credits). The answer is kept for 30 minutes, so reopening the popup on the same product costs nothing. A page that is not a product page gets a search box and nothing is asked.
2. **Pick's server does the choosing.** The popup calls `/api/extension/compare`, which runs the site's own search, grouping, seller trust and condition rules (`src/lib/extensionCompare.ts`). Only a verified store's new listing of the same item can be shown as a saving. Possible-scam sellers and prices flagged as far below verified stores are never shown.
3. **It asks for as little as Chrome allows.** `activeTab` (read the one tab the shopper clicked it on), `scripting` (to do that reading), `storage` (the 30-minute answer cache, kept in memory and cleared when the browser closes, and the shopper's cart, kept on their computer until they empty it), and network access to pickmarketplace.app only. Chrome shows no "read your data on all websites" warning.

## Try it

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this `extension` folder.
4. Pin Pick from the puzzle-piece menu, open any product page, and click it.

The API route has to be deployed first: the extension talks to https://pickmarketplace.app, so it works once this folder's pull request is merged and live. To try it against a local server, change the address in `config.js` and add that address to `host_permissions` in `manifest.json`.

## What it costs

Each popup opening on a product page is one request to `/api/extension/compare`, which is one search. It shares everything that already limits searches on the site: the 30-minute server cache (a product someone already searched is free), the per-visitor rate limit (the same 20-a-minute bucket as the site's search, so the two cannot be stacked) and the daily spending guard (`src/lib/searchBudget.ts`). Extension searches are counted per day as `extension_search` in the usage counters (`node scripts/visitor-stats.mjs`).

## How it reads a page

`lib/detect.js`, most reliable source first:

1. schema.org Product data (JSON-LD), which stores publish for search engines.
2. schema.org microdata.
3. Open Graph product tags.
4. The page's own elements on Amazon, Walmart, Target and Best Buy.
5. Otherwise the page is not treated as a product page.

On the four big stores the price on screen is preferred over the published one, because it follows the size or colour the shopper selected. A price in another currency is never compared with Pick's dollar prices.

Checked against live pages on 2026-12-02: Best Buy (published data and price), Walmart (name and price elements), Target (name element; the price did not render in the test browser), a Shopify store (published data). Amazon refuses automated browsers, so its selectors are covered by the sample page in the end-to-end test only. When a store changes its page and a selector stops matching, the extension falls back to the next source or to the search box; it never guesses.

## Files

| File | What it is |
| --- | --- |
| `manifest.json` | Manifest V3. No content scripts, no background worker. |
| `popup.html`, `popup.css`, `popup.js` | The popup: read the tab, ask Pick, draw the answer. |
| `lib/detect.js` | The page reader, injected into the clicked tab. |
| `lib/query.js` | Pure logic: price parsing, title to search text, what the popup may claim. |
| `config.js` | Pick's address. |
| `tests/` | Unit tests for `lib/query.js`, run by `npm test`. |

## Tests

- `npm test` runs the unit tests here and the server's (`src/lib/__tests__/extensionCompare.test.ts`).
- `node scripts/extension-e2e.mjs` loads the real extension into Chromium, opens sample store pages under the stores' real addresses, and has the popup ask a real local Pick server, which answers from saved search results (no credits). It needs Playwright with its Chromium. `--shots <folder>` also saves popup screenshots.

## The cart

"Add to cart" puts the page the popup was opened on aside, from any site, with or without a price Pick can read (`lib/bag.js`). It keeps the address (without ad tracking), name, dollar price, picture and quantity in `chrome.storage.local`, up to 50 products. Nothing in it is sent to Pick. Store logos ship inside the extension (`logos/`, a copy of the site's `public/logos`: run `cp public/logos/*.svg extension/logos/` after adding one, and include `logos` in the Web Store zip); a store without one shows its own site icon. The shopper pays at each store; "Open all" opens every product page in a background tab.

## Before publishing to the Chrome Web Store

- A Chrome Web Store developer account (a one-time $5 fee, in the owner's name).
- A privacy disclosure: the extension sends Pick the name of the product on the page, only when the shopper clicks the icon, and nothing else (no page address, no history, no account). The site's privacy page should say so before the listing goes up.
- A zip of this folder without `tests/`, `README.md` and `package.json`.
- Store listing text and screenshots.
