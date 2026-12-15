// 2D plots: with axis lines=middle the y label sits on top of the axis, so the title goes above it (preview and
// export), and the colour bar starts 0.3cm right of the x label, like pgfplots' "right of north east".
const P = TD.TYPES.plot;
const plot = (o) => { const s = P.create({ x: 0, y: 0 }, null, 'plot:function'); Object.assign(s, { w: 280, h: 200, id: 'p1', title: '1234', colorbar: true }, o); P.fix(s); return s; };
const svgOf = (s) => { const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); g.innerHTML = P.svg(s, { export: true }); return g; };
const barX = (s) => +[...svgOf(s).querySelectorAll('rect')].find((r) => r.getAttribute('fill') === 'none' && +r.getAttribute('width') === 0.5 * TD.PX_PER_CM).getAttribute('x');

T.test('plot layout: the colour bar clears the middle x label; in a box it is 0.3cm from the axis', () => {
  const mid = plot({}), box = plot({ axisLines: 'box' });
  const xl = TD.textBox(mid.xlabel, { size: 'normalsize', font: 'default' }).w;
  T.ok(barX(mid) >= mid.x + mid.w + 4 + xl + 0.3 * TD.PX_PER_CM, `past the x label: ${barX(mid)}`);
  T.eq(barX(box), box.x + box.w + 0.3 * TD.PX_PER_CM, 'box axis');
  T.ok(P.samples(mid)[1].x >= barX(mid) + 0.5 * TD.PX_PER_CM, 'the bounds reach the bar');
});

T.test('plot layout: with middle axes the title goes above the y label, in the export too', () => {
  const s = plot({});
  const tex = TD.toTikz([s], { standalone: true });
  T.ok(/every axis y label\/\.style=\{[^\n]*name=ylabel\}/.test(tex), 'the y label is named');
  T.ok(tex.includes('title style={at={(ylabel.north -| current axis.north)}}') && tex.includes('every axis title shift=0pt'), 'the title is put over it');
  T.ok(!TD.toTikz([plot({ title: '' })], { standalone: true }).includes('name=ylabel'), 'no title: nothing added');
  T.ok(!TD.toTikz([plot({ axisLines: 'box' })], { standalone: true }).includes('name=ylabel'), 'box axes: nothing added');
  const top = Math.min(...[...svgOf(s).querySelectorAll('foreignObject, image')].map((e) => +e.getAttribute('y')));
  T.ok(top < s.y - 20 && Math.abs(P.samples(s)[0].y - top) < 5, `the bounds reach the title: ${P.samples(s)[0].y} for ${top}`);
  T.tex('plot-middle-title', tex);
});

T.test('plot layout: an automatic range sampled just short of a round value reaches it (sin(x) from -1 to 1, with its ticks)', () => {
  const s = plot({ colorbar: false, title: '' });
  s.series[0].expr = 'sin(x)'; s.series[0].f = 'sin(x)'; s.xmin = '-5'; s.xmax = '5';
  const tex = TD.toTikz([s], { standalone: true });
  T.ok(/ymin=-1\b/.test(tex) && /ymax=1\b/.test(tex), (tex.match(/ymin=[^,\]]*|ymax=[^,\]]*/g) || []).join(' '));
  T.ok(/ytick=\{[^}]*-1[,}]/.test(tex) || !/ytick=/.test(tex), 'and its -1 tick');
  T.tex('plot sin range', tex);
});

T.test('plot layout: the panel\'s x numbers / y numbers checkboxes hide one axis\' tick labels (preview and export)', () => {
  const s = plot({ colorbar: false });
  const box = (k) => TD.panels.plot.model(s).sections[0].rows.flatMap((r) => r.controls || []).find((c) => c.attrs?.['data-p'] === k);
  T.ok(box('xnumbers')?.checked && box('ynumbers')?.checked, 'shown at first');
  const n0 = svgOf(s).querySelectorAll('text, foreignObject, image').length;
  TD.panels.plot.apply(s, { dataset: { p: 'xnumbers' }, type: 'checkbox', checked: false });
  T.ok(s.xticklabelsNone && !s.yticklabelsNone && !box('xnumbers').checked && box('ynumbers').checked, 'x off, y kept');
  T.ok(TD.toTikz([s], { standalone: true }).includes('xticklabels={}') && !TD.toTikz([s], { standalone: true }).includes('yticklabels={}'), 'export: xticklabels={} only');
  T.ok(svgOf(s).querySelectorAll('text, foreignObject, image').length < n0, 'the preview drops the x numbers');
  TD.panels.plot.apply(s, { dataset: { p: 'xnumbers' }, type: 'checkbox', checked: true });
  T.ok(!('xticklabelsNone' in s) && !TD.toTikz([s], { standalone: true }).includes('ticklabels={}'), 'back on: the flag goes');
  T.ok(!TD.panels.plot.model({ ...plot({}), dim: 3 }).sections[0].rows.some((r) => (r.controls || []).some((c) => c.attrs?.['data-p'] === 'xnumbers')), '3D plots: not offered');
});

T.test('plot panel: Move series up / down reorder the series (drawing and legend order), and undo puts them back', async () => {
  const tick = () => new Promise((r) => setTimeout(r, 30));
  const modeWas = TD.app.cmd.fileMode();
  TD.app.cmd.setMode('diagram'); await tick();
  const s = plot({ id: 'plotOrder', colorbar: false });
  s.series = [P.create({ x: 0, y: 0 }, null, 'plot:function').series[0], P.create({ x: 0, y: 0 }, null, 'plot:function').series[0]];
  Object.assign(s.series[0], { expr: 'x', legend: 'blue', color: '#2255dd' });
  Object.assign(s.series[1], { expr: '2*x', legend: 'red', color: '#cc3333' });
  TD.state.doc.shapes.push(s); TD.state.sel = new Set([s.id]); TD.app.render(); TD.app.renderProps(); await tick();
  try {
    const btn = (act, i) => document.querySelector(`#props [data-act="${act}"][data-i="${i}"]`);
    const order = () => TD.state.doc.shapes.find((q) => q.id === s.id).series.map((q) => q.legend).join(',');
    T.ok(btn('serup', 0) && btn('serup', 0).disabled, 'the first series cannot move up');
    T.ok(btn('serdown', 1) && btn('serdown', 1).disabled, 'the last cannot move down');
    T.eq(btn('serdown', 0).title || btn('serdown', 0).getAttribute('aria-label'), 'Move series down');
    btn('serdown', 0).click(); await tick();
    T.eq(order(), 'red,blue', 'series 1 moved below series 2');
    const tex = TD.toTikz([TD.state.doc.shapes.find((q) => q.id === s.id)], { standalone: true });
    T.ok(tex.indexOf('red') < tex.indexOf('blue'), 'the TikZ follows: blue is drawn last, on top');
    btn('serup', 1).click(); await tick();
    T.eq(order(), 'blue,red', 'and back up');
    btn('serup', 1).click(); await tick();
    TD.app.cmd.undo(); await tick();
    T.eq(order(), 'blue,red', 'undo puts the order back');
    TD.state.doc.shapes.find((q) => q.id === s.id).series.pop(); TD.app.renderProps(); await tick();
    T.ok(!btn('serup', 0) && !btn('serdown', 0), 'a single series shows no move buttons');
  } finally {
    TD.state.doc.shapes = TD.state.doc.shapes.filter((q) => q.id !== s.id); TD.state.sel = new Set(); TD.app.render(); TD.app.renderProps();
    TD.app.cmd.setMode(modeWas); await tick();
  }
});
