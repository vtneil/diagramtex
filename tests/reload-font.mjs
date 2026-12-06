// A file with a maths font of its own (Times, Palatino: Match text in a Times or Palatino document; Sans) is drawn in
// it from the first moment after the page loads, every formula at once, as a Computer Modern file is: its font is
// fetched before the file opened first is read in, and set before that reading lays its labels out (which compiles
// every formula), so nothing is drawn in Computer Modern first, and the formulas compiled then aren't dropped and drawn
// again a few at a time (dashed placeholders). The render worker is kept when the file opens (an idle one isn't stopped).
import assert from 'node:assert/strict';
import { prepare, APP_DIR } from './args.mjs';
import { serve } from './chrome.mjs';
import { launchBrowser, testBrowsers, waitForAppReady } from './browser.mjs';
await prepare();
const server = await serve(APP_DIR);
const CASES = [
  { family: 'cm', engine: 'katex', font: 'cm' },
  { family: 'palatino', engine: 'katex', font: 'palatino' },
  { family: 'times', engine: 'katex', font: 'times' },
  { family: 'palatino', engine: 'temml', font: 'palatino' },
  { family: 'helvetica', mathFont: 'sans', engine: 'katex', font: 'sans' }, // Sans: Temml's, whatever the choice
];
let failed = 0;
try {
  for (const name of testBrowsers()) {
    const b = await launchBrowser(name, `http://127.0.0.1:${server.port}/`);
    try {
      // every change to the canvas's label pictures from the page's first moment: the maths font each was drawn in
      await b.page.addInitScript(() => {
        window.__draws = [];
        new MutationObserver(() => {
          const images = [...document.querySelectorAll('#content image.svg-label')];
          if (!images.length) return;
          const seen = images.map((i) => i.getAttribute('href')).join('|');
          if (seen !== window.__seen) {
            window.__seen = seen;
            const placeholders = document.querySelectorAll('#content .td-math-placeholder, #content .math-pending').length;
            window.__draws.push({ font: window.TD?.math?.font, workers: window.__workers || 0, placeholders });
          }
        }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });
        const Native = window.Worker;
        window.Worker = class extends Native { constructor(...a) { super(...a); window.__workers = (window.__workers || 0) + 1; } };
      });
      for (const c of CASES) {
        await b.page.evaluate(async ({ family, mathFont, engine }) => {
          TD.math.set(engine);
          // many formulas, more than one draw's time compiles: they must all be ready by the first draw
          const shapes = Array.from({ length: 400 }, (_, i) => ({ ...TD.TYPES.text.create({ x: 100 + (i % 4) * 220, y: 80 + Math.floor(i / 4) * 40 }, {}),
            id: 'reload-font-' + i, text: `Item ${i}: $v_{${i}}=\\frac{dx}{dt}+\\sum_{k=0}^{${i}} e^{2\\pi i k/${i + 2}}$ and $\\alpha^{${i}}+\\beta$` }));
          TD.app.newDoc('Reload ' + family, shapes, null, null, null, 'board');
          TD.state.doc.page = { ...TD.state.doc.page, family, ...(mathFont ? { mathFont } : {}) };
          TD.app.render();
          await TD.math.whenReady();
          await new Promise((r) => setTimeout(r, 1200)); // saved, and remembered as the file to open
        }, c);
        await b.page.reload(); await waitForAppReady(b.page);
        await b.page.evaluate(() => TD.math.whenReady());
        await b.page.waitForTimeout(500);
        const draws = await b.page.evaluate(() => window.__draws);
        const label = `${name} ${c.family}${c.mathFont ? ' + ' + c.mathFont : ''} (${c.engine})`;
        const wrong = draws.filter((d) => d.font !== c.font);
        try {
          assert.ok(draws.length, `${label}: the label was drawn`);
          assert.deepEqual(wrong, [], `${label}: every draw in ${c.font}, got ${draws.map((d) => d.font).join(' → ')}`);
          assert.ok(draws.at(-1).workers <= 1, `${label}: one render worker, got ${draws.at(-1).workers}`);
          assert.equal(draws[0].placeholders, 0, `${label}: every formula drawn at the first draw, got ${draws.map((d) => d.placeholders).join(' → ')} waiting`);
          console.log(`[PASSED] ${label}: drawn in ${c.font}, every formula, from the first draw`);
        } catch (error) { failed++; console.log(`[FAILED] ${error.message}`); }
      }
    } finally { await b.close(); }
  }
} finally { server.close(); }
assert.equal(failed, 0, 'a file was drawn in another maths font before its own after a reload');
