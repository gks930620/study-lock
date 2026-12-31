import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
const b = await puppeteer.launch({ channel: 'chrome' });
const p = await b.newPage();
for (const s of [16, 32, 48, 128]) {
  await p.setViewport({ width: s, height: s });
  await p.setContent(`<style>*{margin:0}svg{display:block}</style><svg width="${s}" height="${s}" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1f6b4f"/><path d="M11 15v-4a5 5 0 0 1 10 0v4" fill="none" stroke="#fff" stroke-width="3"/><rect x="7" y="14" width="18" height="12" rx="2" fill="#fff"/><path d="M16 17.5v5" stroke="#1f6b4f" stroke-width="2.5"/></svg>`);
  await p.screenshot({ path: fileURLToPath(new URL(`../extension/icons/${s}.png`, import.meta.url)), omitBackground: true });
}
await b.close();
