// Regenerates the link-preview images from the first stop of each language: node scripts/social.mjs
// social-<lang>.png is 1200 x 630 px, the size road-template.html states.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => fs.readFileSync(path.join(root, name));
const escapeHtml = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const font = (family, file) =>
  `@font-face { font-family: ${family}; font-weight: 100 900; src: url(data:font/woff2;base64,${read(file).toString('base64')}) format('woff2'); }`;

const browser = await chromium.launch();
for (const lang of ['en', 'de']) {
  const { jobTitle, stops: [hero] } = JSON.parse(read(`road-content.${lang}.json`).toString('utf8'));
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(`<!doctype html><style>
    ${font('Anton', 'anton-latin.woff2')}
    ${font('Inter', 'inter-latin.woff2')}
    body { margin: 0; box-sizing: border-box; height: 630px; padding: 64px 72px; display: flex; flex-direction: column;
      justify-content: space-between; background: ${hero.color}; color: #111; font: 700 34px/1.3 Inter; }
    h1 { margin: 0; font: 400 190px/1.08 Anton; text-transform: uppercase; }
    p { margin: 0; display: flex; justify-content: space-between; }
  </style><h1>${[].concat(hero.heading).map(escapeHtml).join('<br>')}</h1>
  <p><span>Gerrit Hoskins · ${escapeHtml(jobTitle)}</span><span>pixeltronic.dev</span></p>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(root, `social-${lang}.png`) });
  await page.close();
}
await browser.close();
console.log('Wrote social-en.png and social-de.png.');
