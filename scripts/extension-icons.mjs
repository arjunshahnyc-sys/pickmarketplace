// Renders the extension's toolbar icons (extension/icons/*.png) from the
// drawing below: the site's own mark, a white shopping bag on Pick's teal.
// Needs Playwright with its Chromium; run it only when the mark changes.
//
//   node scripts/extension-icons.mjs

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'extension', 'icons');
const svg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="7" fill="#2A9D8F"/>
  <g transform="translate(5 5) scale(0.9167)" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
    <line x1="3" y1="6" x2="21" y2="6"/>
    <path d="M16 10a4 4 0 0 1-8 0"/>
  </g>
</svg>`;

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;background:transparent">${svg(size)}</body>`);
  await page.screenshot({ path: join(out, `icon${size}.png`), omitBackground: true });
  await page.close();
}
await browser.close();
console.log(`icons written to ${out}`);
