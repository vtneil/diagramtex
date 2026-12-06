// A file with a maths font of its own (Times, Palatino: Match text in a Times or Palatino document; Sans) is drawn in
// it from the first moment after the page loads: its font is fetched before the file opened first draws, so the canvas
// isn't drawn in Computer Modern and then again once the font arrives. The render worker that read the font for that
// draw is kept when the file opens (an idle worker isn't stopped), so Temml's formulas don't wait for it to read it again.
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
          if (seen !== window.__seen) { window.__seen = seen; window.__draws.push({ font: window.TD?.math?.font, workers: window.__workers || 0 }); }
        }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });
        const Native = window.Worker;
        window.Worker = class extends Native { constructor(...a) { super(...a); window.__workers = (window.__workers || 0) + 1; } };
      });
      for (const c of CASES) {
        await b.page.evaluate(async ({ family, mathFont, engine }) => {
          TD.math.set(engine);
          const shape = { ...TD.TYPES.text.create({ x: 200, y: 200 }, {}), id: 'reload-font', text: 'Speed $v=\\frac{dx}{dt}$, $\\alpha+\\beta$' };
          TD.app.newDoc('Reload ' + family, [shape], null, null, null, 'board');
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
          console.log(`[PASSED] ${label}: drawn in ${c.font} from the first draw (${draws.length} draw${draws.length > 1 ? 's' : ''})`);
        } catch (error) { failed++; console.log(`[FAILED] ${error.message}`); }
      }
    } finally { await b.close(); }
  }
} finally { server.close(); }
assert.equal(failed, 0, 'a file was drawn in another maths font before its own after a reload');
