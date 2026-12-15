// Plots from data files (.csv, .tsv, .xlsx), error bars, logarithmic axes and kept pgfplots options
// (src/domain/plot-data.ts, plot-parts.ts, plots.ts; the panel is src/ui/models/plots.ts)
const pdPlot = (o = {}, kind = 'scatter') => { const s = TD.TYPES.plot.create({ x: 0, y: 0 }, null, 'plot:' + kind); Object.assign(s, { w: 280, h: 200, id: 'pd' }, o); TD.TYPES.plot.fix?.(s); return s; };
const pdRead = async (name, text) => TD.plotData.readSheet(name, await TD.table.readCells(new File([text], name)));
const pdTex = (s) => TD.toTikz([s], { standalone: true });
const pdData = (s) => s.series.map((q) => q.data.split('\n'));
const pdSvg = (s) => { const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); g.innerHTML = TD.TYPES.plot.svg(s, { export: true }); return g; };

T.test('plot data: a CSV is read as x, series and their error columns, and text columns are left out', async () => {
  const sh = await pdRead('yield.csv', 'Temperature,Yield A,± A,Yield B,Yield B sd,Note\n10,2.1,0.2,1.4,0.3,a\n20,3.4,0.3,2.2,0.2,b\n30,5.2,0.4,3.1,0.35,c\n');
  T.eq(sh.heads, ['Temperature', 'Yield A', '± A', 'Yield B', 'Yield B sd', 'Note']);
  T.eq(sh.roles, ['x', 'y', 'err', 'y', 'err', 'skip']);
  const s = pdPlot();
  T.eq(TD.plotData.putSheet(s, sh), 2, 'two series, in place of the sample one');
  T.eq(pdData(s), [['10 2.1 0.2', '20 3.4 0.3', '30 5.2 0.4'], ['10 1.4 0.3', '20 2.2 0.2', '30 3.1 0.35']]);
  T.eq(s.series.map((q) => [q.legend, q.yerr]), [['Yield A', { by: 'data' }], ['Yield B', { by: 'data' }]]);
  T.eq([s.xlabel, s.ylabel], ['Temperature', '']);
  const tex = pdTex(s);
  T.ok(/y dir=both, y explicit/.test(tex) && /\(10,2\.1\) \+- \(0,0\.2\)/.test(tex), 'written as explicit error bars');
  T.tex('plot data csv', tex);
});

T.test('plot data: TSV, no header, decimal commas, one column, words and nothing to plot', async () => {
  const tsv = await pdRead('a.tsv', '1\t2,5\n2\t3,5\n');
  T.eq([tsv.heads, tsv.roles], [['Column 1', 'Column 2'], ['x', 'y']], 'no header: numbered columns');
  const a = pdPlot(); TD.plotData.putSheet(a, tsv); T.eq(pdData(a), [['1 2.5', '2 3.5']]);
  const one = pdPlot(); TD.plotData.putSheet(one, await pdRead('b.csv', 'v\n3\n4\n5\n'));
  T.eq([pdData(one), one.ylabel, one.series[0].legend], [[['1 3', '2 4', '3 5']], 'v', ''], 'one column: 1, 2, 3 …, and the column names the axis');
  const words = pdPlot(); TD.plotData.putSheet(words, await pdRead('c.csv', 'Group,Mean\nControl,4\nLow,6\nHigh,9\n'));
  T.eq([words.series[0].kind, words.xsym, pdData(words)], ['bar', ['Control', 'Low', 'High'], [['0 4', '1 6', '2 9']]], 'words on x: bars at their names');
  T.ok(/symbolic x coords/.test(pdTex(words)) || /xticklabels=\{\{?Control/.test(pdTex(words)), 'their names are written');
  T.tex('plot data words', pdTex(words));
  T.eq(await pdRead('d.csv', 'a,b\nx,y\n'), null, 'no numbers: nothing to plot');
  const gaps = pdPlot(); TD.plotData.putSheet(gaps, await pdRead('e.csv', 'x,y\n1,2\n2,\n3,n/a\n4,5\n5,6\n6,7\n7,8\n8,9\n9,10\n10,11\n'));
  T.eq(pdData(gaps)[0].slice(0, 3), ['1 2', '4 5', '5 6'], 'a missing value leaves its point out');
});

T.test('plot data: a column’s role can change, hand edits release it, and the series keep their order and looks', async () => {
  const s = pdPlot(), P = TD.panels.plot, set = (data, value, extra = {}) => P.apply(s, { dataset: data, value, type: 'text', ...extra });
  TD.plotData.putSheet(s, await pdRead('m.csv', 't,A,B,C,e\n1,1,2,3,0.1\n2,2,3,4,0.2\n'));
  T.eq(s.sheet.roles, ['x', 'y', 'y', 'y', 'y'], 'a bare e is not taken for an error');
  s.series[1].color = '#123456';
  P.action(s, 'serup', 1);
  T.eq(s.series.map((q) => q.legend), ['B', 'A', 'C', 'e']);
  set({ p: 'role:4' }, 'err');
  T.eq(s.series.map((q) => [q.legend, q.data.split('\n')[0]]), [['B', '1 2'], ['A', '1 1'], ['C', '1 3 0.1']], 'the order stays; e is now the error of C');
  T.eq([s.series[0].color, s.series[2].yerr], ['#123456', { by: 'data' }]);
  set({ i: '1', sk: 'data' }, '1 9\n2 9');
  T.eq([s.series[1].from, s.sheet.roles[1]], [undefined, 'skip'], 'written over: no longer the file’s');
  set({ p: 'role:4' }, 'skip');
  T.eq([s.series[1].data, s.series[2].data, s.series[2].yerr], ['1 9\n2 9', '1 3\n2 4', undefined], 'and kept when another column changes');
  P.action(s, 'rmser', 2);
  T.eq([s.series.map((q) => q.legend), s.sheet.roles], [['B', 'A'], ['x', 'skip', 'y', 'skip', 'skip']], 'a removed series frees its column');
  set({ p: 'role:2' }, 'x');
  T.eq(s.sheet.roles[0], 'skip', 'one column of x values');
  P.action(s, 'rmsheet', 0);
  T.ok(!s.sheet && s.series.every((q) => q.from == null), 'the file can be forgotten');
});

// a workbook of one sheet, zipped as Excel writes it; text cells in sharedStrings, numbers as numbers
const pdXlsx = async (name, rows) => {
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', enc = new TextEncoder(), words = [];
  const cell = (v, r, c) => (v === '' ? '' : typeof v === 'number' ? `<c r="${'ABCDEF'[c]}${r + 1}"><v>${v}</v></c>` : `<c r="${'ABCDEF'[c]}${r + 1}" t="s"><v>${words.push(v) - 1}</v></c>`);
  const sheet = `<worksheet ${NS}><sheetData>${rows.map((q, r) => `<row r="${r + 1}">${q.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const files = { 'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst ${NS}>${words.map((w) => `<si><t>${w}</t></si>`).join('')}</sst>`, 'xl/worksheets/sheet1.xml': sheet };
  const parts = [], central = []; let off = 0;
  for (const [nm, text] of Object.entries(files)) {
    const raw = enc.encode(text), n = enc.encode(nm), data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint16(8, 8, true); h.setUint32(18, data.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(10, 8, true); c.setUint32(20, data.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), n, data); central.push(new Uint8Array(c.buffer), n); off += 30 + n.length + data.length;
  }
  const e = new DataView(new ArrayBuffer(22)), k = Object.keys(files).length;
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, k, true); e.setUint16(10, k, true); e.setUint32(12, central.reduce((a, b) => a + b.length, 0), true); e.setUint32(16, off, true);
  return new File([...parts, ...central, new Uint8Array(e.buffer)], name);
};

T.test('plot data: an .xlsx dropped on a plot is plotted, its numbers as they are in the cells', async () => {
  const s = pdPlot({ x: 40, y: 40, id: 'dropx' }); TD.app.newDoc('Plot data xlsx', [s], null, null, null, 'board');
  await TD.app.takeIn('', [await pdXlsx('run.xlsx', [['t', 'A & B'.replace('&', '&amp;'), 'err'], [0.5, 1.25, 0.1], [1, 1234.5678, 0.2], [1.5, '', 0.3], [2, 1e-3, 0.4]])], { x: 150, y: 120 });
  const p = TD.state.doc.shapes[0];
  T.eq([TD.state.doc.shapes.length, p.type, p.sheet?.name, p.sheet?.roles], [1, 'plot', 'run.xlsx', ['x', 'y', 'err']]);
  T.eq([p.series[0].data, p.series[0].yerr], ['0.5 1.25 0.1\n1 1234.5678 0.2\n2 0.001 0.4', { by: 'data' }], 'a missing cell leaves its point out');
  T.tex('plot data xlsx', pdTex(p));
});

T.test('plot data: a file dropped on a 2D plot is plotted there, beside it it is a Table; one undo takes it back', async () => {
  const s = pdPlot({ x: 40, y: 40, id: 'drop1' }); TD.app.newDoc('Plot data', [s], null, null, null, 'board');
  const file = () => new File(['x,y\n1,2\n2,4\n3,3\n'], 'run.csv', { type: 'text/csv' }), shapes = () => TD.state.doc.shapes;
  await TD.app.takeIn('', [file()], { x: 150, y: 120 });
  T.eq(shapes().map((q) => q.type), ['plot']);
  const p = shapes()[0];
  T.eq([p.sheet?.name, p.series.length, p.series[0].data], ['run.csv', 1, '1 2\n2 4\n3 3']);
  T.ok(document.querySelector('#props [data-p="role:1"]'), 'its columns show in the panel');
  TD.app.cmd.undo();
  T.ok(!shapes()[0].sheet && shapes()[0].series[0].data.startsWith('0.5 1.2'), 'undone at once');
  await TD.app.takeIn('', [file()], { x: 900, y: 900 });
  T.eq(shapes().map((q) => q.type), ['plot', 'table'], 'elsewhere it is still a table');
});

T.test('plot error bars: fixed, percent and from the data, drawn and written, with the limits round them', () => {
  const s = pdPlot(); Object.assign(s.series[0], { kind: 'line', data: '1 10 1\n2 20 2\n3 15 1.5', yerr: { by: 'data' } });
  const bars = (q) => [...pdSvg(q).querySelectorAll('path')].filter((e) => /M[^M]*V|M[^M]*M[^M]*M/.test(e.getAttribute('d')) && e.getAttribute('fill') === 'none' && e.getAttribute('stroke') === TD.css(q.series[0].color)).length;
  T.ok(bars(s) >= 1, 'drawn in the series’ colour');
  T.ok(TD.plotLimits(s).ymax >= 22, 'the top of the tallest bar is inside');
  T.tex('plot error bars data', pdTex(s));
  s.series[0].data = '1 10\n2 20\n3 15'; s.series[0].yerr = { by: 'percent', v: '10' }; s.series[0].xerr = { by: 'fixed', v: '0.2' };
  const tex = pdTex(s);
  T.ok(/y dir=both, y fixed relative=0\.1/.test(tex) && /x dir=both, x fixed=0\.2/.test(tex), tex.match(/error bars[^\]]*/)?.[0]);
  T.tex('plot error bars fixed', tex);
  s.series[0].data = '1 10 1 3\n2 20 2 4'; s.series[0].yerr = { by: 'data2' }; delete s.series[0].xerr;
  T.ok(/\+= \(0,1\) -= \(0,3\)/.test(pdTex(s)), 'up and down by their own columns');
  T.tex('plot error bars both', pdTex(s));
});

T.test('plot axes: logarithmic scales, minor ticks and grids are drawn and written', () => {
  const s = pdPlot(), P = TD.panels.plot, set = (p, value) => P.apply(s, { dataset: { p }, value, type: 'text' });
  s.series[0].data = '1 1\n10 100\n1000 100000';
  set('scale', 'xy'); T.eq([s.xlog, s.ylog], [true, true]);
  set('gridMode', 'both'); T.eq([s.grid, s.gridMinor, s.gridOnly], [true, true, undefined]);
  const tex = pdTex(s);
  T.ok(/xmode=log/.test(tex) && /ymode=log/.test(tex) && /grid=both/.test(tex), 'written');
  T.tex('plot log axes', tex);
  set('scale', 'y'); T.eq([s.xlog, s.ylog], [undefined, true]);
  set('scale', ''); set('xminor', '3'); set('gridMode', 'x');
  T.eq([s.xlog, s.ylog, s.xminor, s.gridOnly], [undefined, undefined, 3, 'x']);
  T.ok(/minor x tick num=3/.test(pdTex(s)) && /xmajorgrids|grid=major/.test(pdTex(s)), 'minor ticks and the x grid');
  T.tex('plot minor ticks', pdTex(s));
  const before = TD.importLatex(pdTex(s)).blocks.flatMap((b) => b.shapes || []).find((q) => q.type === 'plot') || {};
  T.eq([before.type, before.xminor, before.gridOnly], ['plot', 3, 'x'], 'and read back');
});

T.test('plot options: pgfplots options typed in the panel are followed or named, and written; unbalanced ones are not', () => {
  const s = pdPlot(), P = TD.panels.plot, axis = () => P.model(s).sections[0].rows;
  P.apply(s, { dataset: { p: 'opts' }, value: 'tick align=outside, colormap/jet, legend style={at={(0.5,-0.2)},anchor=north}', type: 'text' });
  T.ok(axis().some((r) => r.kind === 'help' && JSON.stringify(r.text).includes('colormap/jet')), 'what isn’t drawn is named');
  T.ok(!axis().some((r) => r.kind === 'help' && JSON.stringify(r.text).includes('tick align')), 'what is drawn isn’t');
  T.ok(/colormap\/jet/.test(pdTex(s)) && /tick align=\{?outside/.test(pdTex(s)), 'all of it is written');
  T.tex('plot kept options', pdTex(s));
  s.opts = 'title style={red';
  T.ok(axis().some((r) => r.kind === 'error'), 'an open brace is an error in the panel');
  T.ok(!pdTex(s).includes('title style'), 'and isn’t written');
  T.tex('plot unbalanced options', pdTex(s));
});

T.test('plot data: names down the side when the bars lie down, and their error bars along them', async () => {
  const s = pdPlot(); TD.plotData.putSheet(s, await pdRead('q.csv', 'Group,Mean,sd\nLow,4,1\nHigh,6,2\n'));
  TD.panels.plot.apply(s, { dataset: { p: 'bars' }, value: 'across', type: 'select-one' });
  T.eq([s.ysym, s.xsym, s.series[0].data, s.series[0].xerr, s.series[0].yerr], [['Low', 'High'], undefined, '4 0 1\n6 1 2', { by: 'data' }, undefined]);
  TD.panels.plot.apply(s, { dataset: { p: 'role:2' }, value: 'y', type: 'select-one' });
  T.eq(s.series.map((q) => [q.across, q.data, q.xerr]), [[true, '4 0\n6 1', undefined], [true, '1 0\n2 1', undefined]], 'a column made a series lies down too');
  T.tex('plot data bars down the side', pdTex(s));
});

T.test('plot fill: the panel fills between two series, and the bounds hold a legend under the axis', () => {
  const s = pdPlot({}, 'function'), P = TD.panels.plot;
  P.action(s, 'addser'); P.apply(s, { dataset: { i: '2', sk: 'kind' }, value: 'fill', type: 'text' });
  const f = s.series[2];
  T.ok(f.of[0] === s.series[0].namePath && f.of[1] === s.series[1].namePath && f.of[0] !== f.of[1], 'the two curves there are');
  T.ok(pdSvg(s).querySelector(`path[fill="${TD.css(f.color)}"][stroke="none"]`), 'drawn');
  T.tex('plot fill between', pdTex(s));
  const l = pdPlot({ legendPos: 'default', opts: 'legend style={at={(0.5,-0.4)},anchor=north}' }); l.series[0].legend = 'a long name for this series';
  const b = TD.bbox(l), box = [...pdSvg(l).querySelectorAll('rect')].find((r) => r.getAttribute('fill') === '#fff');
  T.ok(b.y + b.h + 0.01 >= +box.getAttribute('y') + +box.getAttribute('height'), 'the legend is inside the plot’s bounds');
});

T.test('plot round trip: the app’s own plots come back from their TikZ as plots, bars beside each other and surfaces too', () => {
  const back = (s) => TD.importLatex(pdTex(s)).blocks.flatMap((b) => b.shapes || []).filter((q) => q.kind !== 'defs');
  for (const k of ['function', 'line', 'scatter', 'area', 'bar', 'param3d', 'curve3d', 'function3d', 'surface3d', 'mesh3d', 'scatter3d']) {
    const s = pdPlot({}, k), [q, ...more] = back(s);
    T.eq([k, q.type, q.series?.map((e) => e.kind), q.colormap ?? null, more.length], [k, 'plot', s.series.map((e) => e.kind), s.colormap ?? null, 0]);
  }
  const two = pdPlot({ barGap: 3 }, 'bar'); two.series.push({ ...two.series[0], color: '#d62728' });
  const q = back(two)[0];
  T.ok(Math.abs(q.barGap - 3) < 0.3 && q.series.every((e) => e.barShift == null), `the gap between the bars: ${q.barGap}`);
  const own = TD.importLatex('\\begin{tikzpicture}\\begin{axis}\\addplot[ybar, fill=red, bar shift=5pt] coordinates {(1,2) (2,3)};\\end{axis}\\end{tikzpicture}').blocks[0].shapes[0];
  T.ok(Math.abs(own.series[0].barShift - 5 / TD.PT_PER_PX) < 0.01, 'a bar shift of its own stays');
  T.tex('plot bar shift', pdTex(own));
});
