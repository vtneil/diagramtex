// Right-click › Copy as Image / Save as Image: the selection as PNG or SVG, to the clipboard or a file.
const ctxClick = (arg) => TD.app.cmd.ctxAct(arg);
const until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); };
const blobText = (b) => new Response(b).text();

T.test('copy image: the context menu offers Copy as Image and Save as Image, PNG and SVG', () => {
  TD.app.newDoc('Copy image', null, null, null, null, 'board');
  const s = T.make('rect'); TD.state.doc.shapes.push(s); TD.state.sel = new Set([s.id]); TD.app.render();
  const el = document.querySelector(`[data-id="${s.id}"]`), r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
  const menu = document.querySelector('#ctxMenu');
  for (const a of ['copy-png', 'copy-png-t', 'copy-svg', 'save-png', 'save-png-t', 'save-svg']) T.ok(menu.querySelector(`[data-act="img:${a}"]`), a);
  T.ok(/Copy as Image/.test(menu.textContent) && /Save as Image/.test(menu.textContent), 'labels');
  const saveRow = menu.querySelector('[data-act="img:save-png"]').closest('.has-sub');
  T.ok(saveRow && /M10 3v9/.test(saveRow.querySelector('svg').innerHTML), 'Save as Image uses the download (down-arrow) icon');
  T.eq(menu.querySelector('[data-act="img:copy-png"]').textContent.trim(), 'PNG (Background)');
  T.eq(menu.querySelector('[data-act="img:save-png-t"]').textContent.trim(), 'PNG (Transparent)');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
});

T.test('copy image: copies and saves the selection only', async () => {
  TD.app.newDoc('Copy image', null, null, null, null, 'board');
  const a = T.make('rect'), b = T.make('ellipse', { x: 300, y: 300 });
  TD.state.doc.shapes.push(a, b); TD.state.sel = new Set([a.id]); TD.app.render();
  const clip = navigator.clipboard.write, url = URL.createObjectURL, anchorClick = HTMLAnchorElement.prototype.click;
  const writes = [], saved = [];
  try {
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async (items) => { writes.push(items); } });
    // every blob gets its real address, and only the one a download link is clicked for is kept: label pictures drawn
    // meanwhile (platform/svg-label-resources.ts) are SVG blobs too, and a fake address for them stayed cached
    const blobs = new Map();
    URL.createObjectURL = (blob) => { const u = url.call(URL, blob); blobs.set(u, blob); return u; };
    HTMLAnchorElement.prototype.click = function () { const b = blobs.get(this.href); if (b) { b.fileName = this.download; saved.push(b); } };

    ctxClick('img:copy-svg'); await until(() => writes.length);
    const svg = await blobText(await writes[0][0].getType('text/plain'));
    T.ok(svg.startsWith('<svg') || svg.includes('<svg'), 'SVG text on the clipboard');
    T.ok(!/<circle|<ellipse/.test(svg), 'only the selected shape');
    T.ok(/@font-face[^}]*data:/.test(svg), 'the copied SVG embeds its maths fonts, as a saved one does');

    ctxClick('img:copy-png'); await until(() => writes.length > 1);
    const png = await writes[1][0].getType('image/png');
    T.eq(png.type, 'image/png'); T.ok(png.size > 100, 'PNG has content');
    // corner pixel: white with a background, see-through when transparent; 4× the export resolution (1200 DPI at default 300 DPI)
    const exp4xBm = await createImageBitmap(await TD.app.pngOf([a], 1200, false));
    const copyBm = await createImageBitmap(png);
    T.eq([copyBm.width, copyBm.height], [exp4xBm.width, exp4xBm.height], 'Copy as Image PNG is 4x export resolution');
    const corner = async (blob) => { const bm = await createImageBitmap(blob), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d'); g.drawImage(bm, 0, 0); return [...g.getImageData(0, 0, 1, 1).data]; };
    T.eq(await corner(png), [255, 255, 255, 255], 'PNG (Background) is white behind');
    ctxClick('img:copy-png-t'); await until(() => writes.length > 2);
    const pngT = await writes[2][0].getType('image/png');
    const copyTBm = await createImageBitmap(pngT);
    T.eq([copyTBm.width, copyTBm.height], [exp4xBm.width, exp4xBm.height], 'Copy as Image PNG (Transparent) is 4x export resolution');
    T.eq((await corner(pngT))[3], 0, 'PNG (Transparent) is see-through');
    writes.pop();

    ctxClick('img:save-svg'); await until(() => saved.length);
    T.ok(/-selection\.svg$/.test(saved[0].fileName), 'SVG file name ' + saved[0].fileName);
    T.ok((await blobText(saved[0])).includes('<svg'), 'SVG file');

    ctxClick('img:save-png'); await until(() => saved.length > 1);
    T.ok(/-selection\.png$/.test(saved[1].fileName), 'PNG file name');
    T.eq(saved[1].type, 'image/png');
    const saveBm = await createImageBitmap(saved[1]);
    T.eq([saveBm.width, saveBm.height], [exp4xBm.width, exp4xBm.height], 'Save as Image PNG is 4x export resolution');
    ctxClick('img:save-png-t'); await until(() => saved.length > 2);
    T.ok(/-selection\.png$/.test(saved[2].fileName) && saved[2].type === 'image/png', 'transparent PNG saved');
    const saveTBm = await createImageBitmap(saved[2]);
    T.eq([saveTBm.width, saveTBm.height], [exp4xBm.width, exp4xBm.height], 'Save as Image PNG (Transparent) is 4x export resolution');

    TD.state.sel = new Set(); const n = writes.length;
    ctxClick('img:copy-png'); await new Promise((r) => setTimeout(r, 50));
    T.eq(writes.length, n, 'nothing selected, nothing copied');
  } finally {
    delete navigator.clipboard.write; if (navigator.clipboard.write !== clip) Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: clip });
    URL.createObjectURL = url; HTMLAnchorElement.prototype.click = anchorClick;
  }
});
