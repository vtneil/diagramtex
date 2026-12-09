// A maths label already on screen keeps its picture until the replacement has decoded, so
// resizing a text box (each width is a new picture) never paints a blank frame, and the
// label still follows the drag rather than waiting for the pointer to stop.
import assert from 'node:assert/strict';
import { prepare, APP_DIR } from './args.mjs';
import { serve } from './chrome.mjs';
import { launchBrowser, testBrowsers } from './browser.mjs';
await prepare(); const server = await serve(APP_DIR);
try {
  for (const browser of testBrowsers()) {
    const b = await launchBrowser(browser, `http://127.0.0.1:${server.port}/`);
    try {
      await b.page.evaluate(async () => {
        // every picture the page has decoded: the app decodes a label's picture (Image.decode) before it shows it
        const decode = Image.prototype.decode; window.__decoded = new Set();
        Image.prototype.decode = function () { const src = this.src; return decode.call(this).then((v) => { window.__decoded.add(src); return v; }); };
        const s = { ...TD.TYPES.text.create({ x: 300, y: 200 }, {}), id: 'swap', text: String.raw`Energy $E=mc^2$ and $\int_0^1 x^2\,dx$ in words that wrap` };
        TD.app.newDoc('Label swap', [s], null, null, null, 'classic'); TD.app.setMode('diagram');
        // the diagram view fits itself to the drawing in the next frame: measure the handle after that
        await TD.math.whenReady(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        TD.state.sel = new Set(['swap']); TD.app.render();
        window.__swaps = 0; window.__blank = 0;
        new MutationObserver((list) => { for (const m of list) {
          if (!m.target.matches('image.svg-label')) continue;
          window.__swaps++; if (!window.__decoded.has(m.target.getAttribute('href'))) window.__blank++;
        } }).observe(document.querySelector('#content'), { subtree: true, attributes: true, attributeFilter: ['href'] });
      });
      let h = null; // the canvas may redraw the handle while it settles
      for (let i = 0; i < 50 && !h; i++) { h = await b.page.locator('[data-handle="tw"]').first().boundingBox().catch(() => null); if (!h) await b.page.waitForTimeout(100); }
      assert(h, 'the text box shows its width handle');
      const x0 = h.x + h.width / 2, y0 = h.y + h.height / 2;
      await b.page.mouse.move(x0, y0); await b.page.mouse.down();
      // paced: every few moves the label is given time to follow (a new picture each width), or a fast driver ends the
      // drag before any has decoded
      for (let i = 1, swaps = 0; i <= 30; i++) {
        await b.page.mouse.move(x0 - i * 5, y0);
        if (i % 5 || i === 30) continue; // (the last is waited for below, once the drag has ended)
        await b.page.waitForFunction((n) => window.__swaps > n, swaps, { timeout: 5000 }).catch(() => {});
        swaps = await b.page.evaluate(() => window.__swaps);
      }
      await b.page.mouse.up();
      await b.page.evaluate(() => TD.math.whenReady());
      // until the final picture has decoded and replaced the last one shown during the drag, not for a fixed time, which a
      // loaded runner can outlast
      await b.page.waitForFunction(() => {
        const image = document.querySelector('#content image.svg-label'), hit = image.parentElement.querySelector('rect.hitfill');
        return window.__decoded.has(image.getAttribute('href')) && hit && +image.getAttribute('width') <= +hit.getAttribute('width') + 4;
      }, null, { timeout: 5000 }).catch(() => {});
      const r = await b.page.evaluate(() => {
        const image = document.querySelector('#content image.svg-label');
        const hit = image.parentElement.querySelector('rect.hitfill');
        return { swaps: window.__swaps, blank: window.__blank, settled: window.__decoded.has(image.getAttribute('href')), width: +image.getAttribute('width'), box: hit ? +hit.getAttribute('width') : NaN };
      });
      assert(r.swaps >= 3, `the label follows the drag (${r.swaps} swaps)`);
      assert.equal(r.blank, 0, 'no swap to a picture that has not decoded');
      assert(r.settled, 'the label ends on its final, decoded picture');
      assert(r.width <= r.box + 4, `the shown picture is the final, narrower one (${r.width} in a ${r.box} box)`);
      assert.deepEqual(b.logs, []);
      console.log(`[PASSED] ${browser}: ${r.swaps} label swaps while resizing, none blank`);
    } finally { await b.close(); }
  }
} finally { server.close(); }
