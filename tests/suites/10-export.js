// Export: every parity figure (docs/latex-parity/tools/scenes-kit.js) exports the same code every time,
// matches its golden file, and compiles with pdflatex.
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
for (const n of Object.keys(KIT)) {
  T.test(`export ${n}`, async () => {
    const list = KIT[n]();
    const { result: tex, files } = TD.texImages.collect(() => TD.toTikz(list, { standalone: true }));
    // deterministic: again, and from a copy that went through a project file's JSON
    T.eq(TD.toTikz(list, { standalone: true }), tex, 'second export');
    T.eq(TD.toTikz(JSON.parse(JSON.stringify(list)), { standalone: true }), tex, 'export of a JSON copy');
    T.golden(`kit/${n}.tex`, tex);
    // the pictures it names go next to it, as a .zip carries them: the one for a setup without Inkscape (as
    // here), whose SVGs come as PDFs and whose LaTeX tells the svg package to use them
    const put = {};
    for (const e of await TD.app.texFiles(files, TD.texImages.svgFallback, true)) put[e.name] = [b64(e.data), Math.floor(e.date.getTime() / 1000)];
    T.tex(n, TD.texImages.noInkscape(tex), files.size ? put : undefined);
  });
}

T.test('page export: one compile places every page (eso-pic, no remember picture)', () => {
  const R = (id, x, y) => ({ id, type: 'rect', x, y, w: 300, h: 150, stroke: '#000000', width: 2, fill: '#ffcc00' });
  const text = { ...TD.TYPES.text.create({ x: 150, y: 400 }, {}), id: 't1', text: 'Hello page' };
  const tex = TD.pageToLatex({ name: 'Two pages', page: {}, sheet: { pages: 2, shapes: [R('a', 100, 100), text, R('b', 200, 1300)] }, blocks: [] });
  T.ok(!/remember picture|current page|Compile twice/.test(tex), tex);
  T.ok(tex.includes('\\usepackage{eso-pic}') && tex.includes('\\newsavebox{\\tdpage}'), 'eso-pic and the page box');
  T.eq((tex.match(/\\AddToShipoutPictureFG\*\{\\AtPageUpperLeft\{\\usebox\{\\tdpage\}\}\}\n\\null/g) || []).length, 2, 'one placement per page');
  T.ok(tex.includes('(2.5,-6.25) rectangle (10,-2.5)'), 'measured from the paper\'s top-left corner');
  T.tex('page-two-pages', tex);
});

T.test('page export: a typed page list (1–3, 5) is read as print dialogs read it, and only those pages are written', () => {
  const { parsePages: P, formatPages: F } = TD.app;
  T.eq(P('', 4), [0, 1, 2, 3], 'empty: every page');
  T.eq(P('1-2, 4', 4), [0, 1, 3], 'a run and a page');
  T.eq(P(' 3 – 1 ', 4), null, 'a run backwards');
  T.eq(P('2 - 3;1', 4), [0, 1, 2], 'spaces round the dash, a semicolon, any order');
  T.eq(P('3-', 5), [2, 3, 4], 'from 3 to the last');
  T.eq(P('2,2,2', 3), [1], 'each page once');
  T.eq(P('5', 4), null, 'a page that isn\'t there');
  T.eq(P('0', 4), null, 'page 0');
  T.eq(P('one', 4), null, 'words');
  T.eq(F([0, 1, 2, 4, 6, 7]), '1–3, 5, 7–8', 'runs written with an en dash');
  T.eq(F(P('8-7', 9) || []), '', 'nothing from a run backwards');
  const R = (id, y) => ({ id, type: 'rect', x: 100, y, w: 300, h: 150, stroke: '#000000', width: 2, fill: '#ffcc00' });
  const doc = { name: 'Three pages', page: {}, sheet: { pages: 3, shapes: [R('a', 100), R('b', 1300), R('c', 2500)] }, blocks: [] };
  const all = TD.pageToLatex(doc), some = TD.pageToLatex(doc, { pages: [0, 2] });
  T.eq((all.match(/% ---- page \d ----/g) || []).join(), '% ---- page 1 ----,% ---- page 2 ----,% ---- page 3 ----', 'every page by default');
  T.eq((some.match(/% ---- page \d ----/g) || []).join(), '% ---- page 1 ----,% ---- page 3 ----', 'only those chosen');
  T.eq((some.match(/\\newpage/g) || []).length, 1, 'one page break between two pages');
  T.eq((TD.pageToLatex(doc, { pages: [1] }).match(/\\newpage/g) || []).length, 0, 'none before a lone page 2');
});

T.test('export: an empty line in a text is \\mbox{}, so a box with a width still compiles (no "There\'s no line here to end")', () => {
  const t = (id, x, extra) => ({ ...TD.TYPES.text.create({ x, y: 100 }, {}), id, text: '\nFirst\n\n  \nLast\n', ...extra });
  const list = [t('a', 100, { tw: 120, align: 'left' }), t('b', 300, { tw: 120, align: 'right' }), t('c', 500, {})];
  const tex = TD.toTikz(list, { standalone: true });
  T.eq((tex.match(/\{\\mbox\{\} \\\\ First \\\\ \\mbox\{\} \\\\ \\mbox\{\} \\\\ Last \\\\ \\mbox\{\}\}/g) || []).length, 3, tex);
  T.ok(!TD.toTikz([{ ...list[0], text: '' }], { standalone: true }).includes('\\mbox'), 'an empty text is still empty');
  T.tex('text-empty-lines', tex);
  const back = TD.importLatex(TD.toTikz([{ ...list[2], text: 'First\n\nLast' }], { standalone: true })).blocks.flatMap((b) => b.shapes || []);
  T.eq(back.map((s) => s.text), ['First\n\nLast'], 'imported again, the empty line is empty');
});
