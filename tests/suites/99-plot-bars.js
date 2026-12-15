// Bars lying down, stacked series, a y axis on the right, legend entries of their own, declared functions and loops
// (src/domain/plots.ts, pgfplots-import.ts). Against pdflatex: tests/import-parity/plot-*.tex
const pbOne = (axis, o = '') => {
  const sh = TD.importLatex(`\\begin{tikzpicture}${o}\n${axis}\n\\end{tikzpicture}`).blocks.find((b) => b.shapes).shapes.filter((s) => s.kind !== 'defs');
  T.eq([sh.map((s) => s.type), sh.flatMap((s) => s.issues || [])], [['plot'], []], 'one plot of the app’s own');
  delete sh[0].tex; // (so it is written from what it holds, not its source)
  return sh[0];
};
const pbSvg = (s) => { const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); g.innerHTML = TD.TYPES.plot.svg({ ...s, id: 'pb' }, { export: true }); return g; };
const pbRects = (s, fill) => [...pbSvg(s).querySelectorAll(`g[clip-path] rect[fill="${fill}"]`)].map((r) => ['x', 'y', 'width', 'height'].map((k) => +r.getAttribute(k)));
const pbBack = (s) => TD.importLatex(TD.toTikz([s], { standalone: true })).blocks.flatMap((b) => b.shapes || []).filter((q) => q.kind !== 'defs')[0];

T.test('plot bars: xbar draws from the left, the first series lowest, and comes back from its export', () => {
  const p = pbOne(String.raw`\begin{axis}[xbar, xmin=0, xmax=6, symbolic y coords={a,b}, ytick=data, nodes near coords]
\addplot[fill=red] coordinates {(3,a) (5,b)};
\addplot[fill=blue] coordinates {(1,a) (2,b)};
\legend{One,Two}
\end{axis}`);
  T.eq(p.series.map((q) => [q.kind, q.across, q.legend]), [['bar', true, 'One'], ['bar', true, 'Two']]);
  const [a] = pbRects(p, '#ff0000'), [b] = pbRects(p, '#0000ff');
  T.ok(Math.abs(a[0] - p.x) < 0.1 && Math.abs(a[2] - p.w / 2) < 0.1, `from the axis to 3 of 6: ${a}`);
  T.ok(a[1] > b[1] && Math.abs(a[0] - b[0]) < 0.1, 'the second stands above the first');
  const q = pbBack(p);
  T.eq(q.series.map((e) => [e.across, e.data]), p.series.map((e) => [e.across, e.data]));
  T.tex('plot xbar', TD.toTikz([p], { standalone: true }));
});

T.test('plot bars: stacked bars and areas stand on the ones before, negative values below 0, and the data stays as given', () => {
  const p = pbOne(String.raw`\begin{axis}[ybar stacked, ymin=-4, ymax=8]
\addplot[fill=red] coordinates {(0,3) (1,-1)};
\addplot[fill=blue] coordinates {(0,2) (1,-2)};
\end{axis}`), u = p.h / 12, zero = p.y + (8 * p.h) / 12;
  const a = pbRects(p, '#ff0000'), b = pbRects(p, '#0000ff');
  T.ok(Math.abs(b[0][1] + b[0][3] - a[0][1]) < 0.1 && Math.abs(b[0][3] - 2 * u) < 0.1, 'the second on the first');
  T.ok(Math.abs(a[1][1] - zero) < 0.1 && Math.abs(b[1][1] - (a[1][1] + a[1][3])) < 0.1, 'negative ones hang from 0');
  T.eq(pbBack(p).series.map((q) => q.data), ['0 3\n1 -1', '0 2\n1 -2']);
  const old = { ...p, stackNeg: 'previous' };
  T.ok(Math.abs(pbRects(old, '#0000ff')[0][1] - b[0][1]) < 0.1 && /stack negative=separate/.test(TD.toTikz([p])) && !/stack negative/.test(TD.toTikz([old])), 'stack negative is written');
  T.tex('plot stacked', TD.toTikz([p], { standalone: true }));
  const r = pbOne(String.raw`\begin{axis}[stack plots=y, area style]
\addplot coordinates {(0,1) (1,3)} \closedcycle;
\addplot coordinates {(0,2) (1,1)} \closedcycle;
\end{axis}`);
  T.eq([r.stack, r.onTop, r.series.map((q) => q.kind)], [true, true, ['area', 'area']]);
  T.tex('plot stacked areas', TD.toTikz([r], { standalone: true }));
});

T.test('plot bars: standing up and lying down change places with the axes’ labels, names and errors', () => {
  const P = TD.panels.plot, s = { ...TD.TYPES.plot.create({ x: 0, y: 0 }, null, 'plot:bar'), w: 280, h: 200, id: 'pb', xlabel: 'a', ylabel: 'b', xsym: ['p', 'q'], xtick: [0, 1], ymax: '9' };
  Object.assign(s.series[0], { data: '0 3 1 2\n1 5 1 2', yerr: { by: 'data2' } });
  const canon = (o) => JSON.stringify(o, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)), was = canon(s);
  P.apply(s, { dataset: { p: 'bars' }, value: 'across', type: 'select-one' });
  T.eq([s.xlabel, s.ylabel, s.ysym, s.ytick, s.xmax, s.xsym], ['b', 'a', ['p', 'q'], [0, 1], '9', undefined]);
  T.eq([s.series[0].data, s.series[0].xerr, s.series[0].yerr, s.series[0].across], ['3 0 1 2\n5 1 1 2', { by: 'data2' }, undefined, true]);
  T.tex('plot bars laid down', TD.toTikz([s], { standalone: true }));
  P.apply(s, { dataset: { p: 'bars' }, value: '', type: 'select-one' });
  T.eq(canon(s), was, 'and back');
});

T.test('plot axes: two axes, one with its y axis on the right', () => {
  const sh = TD.importLatex(String.raw`\begin{tikzpicture}
\begin{axis}[axis y line*=left, xlabel=t, ylabel=left, xmin=0, xmax=2]
\addplot[blue] coordinates {(0,1) (2,2)};
\end{axis}
\begin{axis}[axis y line*=right, axis x line=none, ylabel=right, xmin=0, xmax=2]
\addplot[red] coordinates {(0,100) (2,50)};
\end{axis}
\end{tikzpicture}`).blocks[0].shapes;
  T.eq(sh.map((s) => [s.type, !!s.yRight, s.boxed || '', !!s.hideX]), [['plot', false, 'x', false], ['plot', true, '', true]]);
  const b = TD.bbox(sh[1]);
  T.ok(b.x + b.w > sh[1].x + sh[1].w + 30 && b.x > sh[1].x - 5, 'its numbers and label are on the right');
  const tex = TD.toTikz(sh, { standalone: true });
  T.ok(/axis y line\*=right/.test(tex), 'written back');
  T.tex('plot twin axes', tex);
});

T.test('plot legend: entries go to the pictures in order, \\addlegendimage has one of its own, and legend to name draws none', () => {
  const p = pbOne(String.raw`\begin{axis}
\addlegendimage{red, dashed, only marks, mark=square*}
\addplot[blue] coordinates {(0,1) (1,3)};
\addplot[green] coordinates {(0,2) (1,1)};
\addlegendentry{one} \addlegendentry{two} \addlegendentry{three}
\addlegendimage{area legend, fill=yellow}
\addlegendentry{four}
\end{axis}`);
  T.eq(p.series.map((q) => [q.kind, q.key ?? '', q.legend]), [['key', 'scatter', 'one'], ['line', '', 'two'], ['line', '', 'three'], ['key', 'area', 'four']]);
  const q = pbBack(p);
  T.eq(q.series.map((e) => [e.kind, e.key ?? '', e.legend]), p.series.map((e) => [e.kind, e.key ?? '', e.legend]));
  T.tex('plot legend entries', TD.toTikz([p], { standalone: true }));
  const n = pbOne(String.raw`\begin{axis}[legend to name=leg] \addplot[blue] {x}; \addlegendentry{one} \end{axis}`);
  T.ok(!pbSvg(n).querySelector('rect[fill="#fff"]') && /legend to name=\{?leg/.test(TD.toTikz([n])), 'kept, and not drawn here');
});

T.test('plot functions: declared ones are written into the expressions, and a loop’s plots are read', () => {
  const at = (e, x) => TD.getExpr(e.expr, ['x']).fn(x, 0);
  const p = pbOne(String.raw`\begin{axis}[domain=0:2] \addplot {f(x)}; \addplot {g(x,3)}; \end{axis}`, String.raw`[declare function={f(\x)=\x^2; g(\x,\y)=\x+\y;}]`);
  T.eq(p.series.map((e) => at(e, 2)), [4, 5]);
  const q = pbOne(String.raw`\pgfmathdeclarefunction{gauss}{2}{\pgfmathparse{exp(-((x-#1)^2)/(2*#2^2))}}
\begin{axis}[domain=0:2] \foreach \m in {0,1,2} { \addplot {gauss(\m,1)}; } \legend{a,b,c} \end{axis}`);
  T.eq(q.series.map((e, k) => [e.legend, +at(e, k).toFixed(6)]), [['a', 1], ['b', 1], ['c', 1]]);
});
