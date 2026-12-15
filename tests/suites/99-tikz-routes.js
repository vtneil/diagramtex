// TikZ read into shapes: edges along a to path of the document's own, rounded corners on a polyline, nodes along a piece
// of path (sloped, shifted, with a border, on a -| or |-), the keys a picture gives its nodes, dash patterns and what a
// \foreach works out (src/domain/tikzimport.ts). Against pdflatex's drawing: tests/import-parity/routes-*.tex
{
  const read = (body, opt = '', pre = '') => TD.importLatex(`\\documentclass{article}\\usepackage{tikz}\\usetikzlibrary{quotes,calc}${pre}\\begin{document}\\begin{tikzpicture}${opt && `[${opt}]`}\n${body}\n\\end{tikzpicture}\\end{document}`).blocks.flatMap((b) => b.shapes || []);
  const N = '\\coordinate (a) at (0,0); \\coordinate (b) at (3,2); ';
  // (the coordinates themselves are shapes too: what the paths drew)
  const drawn = (body, opt, pre) => read(N + body, opt, pre).filter((s) => s.type !== 'coord');
  const cm = (s) => s.pts.map(([x, y]) => [+(x / 40).toFixed(3), +(-y / 40).toFixed(3)]);
  const why = (shapes) => shapes.filter((s) => s.type === 'tikz' && s.kind !== 'defs').flatMap((s) => s.issues || []).join('; ');
  const HV = 'hv/.style={to path={-| (\\tikztotarget) \\tikztonodes}}, vh/.style={to path={|- (\\tikztotarget)}}, skip/.style={to path={-- ++(0,#1) -| (\\tikztotarget) \\tikztonodes}}';

  T.test('to path: a to, an edge, a path\'s own option and every edge follow it', () => {
    for (const [body, opt, pts] of [
      ['\\draw (a) to[hv] (b);', HV, [[0, 0], [3, 0], [3, 2]]],
      ['\\path (a) edge[vh] (b);', HV, [[0, 0], [0, 2], [3, 2]]],
      ['\\draw[skip=-1cm] (a) to (b);', HV, [[0, 0], [0, -1], [3, -1], [3, 2]]],
      ['\\path (a) edge (b);', 'every edge/.style={draw, to path={-| (\\tikztotarget)}}', [[0, 0], [3, 0], [3, 2]]],
      ['\\draw (a) to[to path={-- ($(\\tikztostart)!0.5!(\\tikztotarget)$) -- (\\tikztostart -| \\tikztotarget)}] (b);', '', [[0, 0], [1.5, 1], [3, 0]]],
    ]) {
      const s = drawn(body, opt);
      T.eq(s.map((x) => x.type), ['poly'], body + ' ' + why(s)); T.eq(cm(s[0]), pts, body);
    }
    // a bend after it draws the bend; the options of one edge are not the next one's
    T.eq(drawn('\\path (a) edge[vh, bend left] (b) (a) edge (b);', HV).map((s) => s.type), ['curve', 'line']);
  });

  T.test('to path: labels go where \\tikztonodes is, and nowhere without it', () => {
    const t = (body) => drawn(body, HV).filter((s) => s.type === 'text').map((s) => s.text);
    T.eq(t('\\draw (a) to[hv] node[above] {one} (b);'), ['one']);
    T.eq(t('\\draw (a) to[vh] node[above] {one} (b);'), []);
    // the names its ends are given while it is read are gone after
    const s = read('\\draw (0,0) to[hv] (1,1); \\draw (1,1) -- (2,0);', HV);
    T.ok(!JSON.stringify(s).includes('tikz@'), 'no name of ours left');
  });

  T.test('to path: one that can\'t be read keeps the statement as code, a hostile one ends', () => {
    T.ok(/let/.test(why(drawn('\\draw (a) to[to path={let \\p1=(\\tikztostart) in -- (\\tikztotarget)}] (b);'))), 'let');
    const t0 = performance.now();
    const s = drawn('\\draw (a) to[loopy] (b);', 'loopy/.style={to path={to[loopy] (\\tikztotarget)}}');
    T.ok(performance.now() - t0 < 2000 && s.length >= 1, 'a to path made of itself ends');
  });

  T.test('rounded corners: kept on a polyline, drawn and written back', () => {
    const [s] = drawn('\\draw[rounded corners=5pt] (0,0) -- (2,0) -- (2,1) -- (3,1);');
    T.ok(Math.abs(s.radius - 5 / 0.7113) < 0.01, `radius ${s.radius}`);
    const svg = TD.TYPES.poly.svg(s, {}), d = /d="([^"]+)"/.exec(svg)[1];
    T.eq((d.match(/C/g) || []).length, 2, 'two corners');
    T.ok(/rounded corners=5pt/.test(TD.toTikz([s])), 'written');
    const closed = drawn('\\draw[rounded corners] (0,0) -- (2,0) -- (1,1) -- cycle;')[0];
    T.eq((/d="([^"]+)"/.exec(TD.TYPES.poly.svg(closed, {}))[1].match(/C/g) || []).length, 3, 'three round a closed one');
    T.eq(drawn('\\draw (0,0) -- (2,0) -- (2,1);', 'rounded corners').map((x) => !!x.radius), [true], 'the picture\'s own');
    T.eq(drawn('\\draw[sharp corners] (0,0) -- (2,0) -- (2,1);', 'rounded corners').map((x) => !!x.radius), [false], 'sharp corners');
    T.ok(/rounded corners/.test(why(drawn('\\draw[rounded corners] (0,0) -- (1,0) to[bend left] (2,1) -- (3,1);'))), 'corners at a curve are said');
    // a smooth one has no corners; a radius from a file that isn't a number draws none
    const bad = { ...s, radius: '5"/><img src=x>' };
    T.ok(!/img/.test(TD.TYPES.poly.svg(bad, {})), 'not markup');
    T.ok(!/C/.test(/d="([^"]+)"/.exec(TD.TYPES.poly.svg({ ...s, radius: 0 }, {}))[1]), 'none');
  });

  T.test('nodes along a path: sloped, shifted, bordered, and on a -|', () => {
    const one = (body, opt) => { const s = drawn(body, opt); T.eq(why(s), '', body); return s.find((x) => x.type !== 'line' && x.type !== 'poly' && x.type !== 'curve'); };
    const up = one('\\draw (0,0) -- node[sloped, above] {t} (2,2);'), back = one('\\draw (2,2) -- node[sloped, above] {t} (0,0);');
    T.ok(Math.abs(Math.abs(up.angle) - 45) < 1e-6 && Math.abs(up.angle - back.angle) < 1e-6, `upright both ways: ${up.angle} ${back.angle}`);
    T.ok(Math.abs(up.x - back.x) < 0.01 && Math.abs(up.y - back.y) < 0.01, 'above both ways');
    const p = one('\\draw (0,0) -- node[above] {t} (2,0);'), q = one('\\draw (0,0) -- node[above, yshift=3pt] {t} (2,0);');
    T.ok(Math.abs(p.y - q.y - 3 / 0.7113) < 0.01 && p.x === q.x, 'yshift');
    const box = one('\\draw (0,0) -- node[draw, circle, pos=.25] (m) {m} (4,0); \\draw (m) -- (1,2);');
    T.eq(box.type, 'ellipse'); T.ok(Math.abs(box.cx - 40) < 0.01 && Math.abs(box.cy) < 0.01, 'a quarter along');
    const leg = one('\\draw (0,0) -| node[near start, above] {t} (4,2);'), leg2 = one('\\draw (0,0) -| (4,2) node[near end, right] {t};');
    T.ok(Math.abs(leg.x - 80) < 0.01 && leg.y < 0, `on the first leg: ${leg.x}`); T.ok(leg2.x > 160 && Math.abs(leg2.y + 40) < 0.5, `on the second: ${leg2.x} ${leg2.y}`);
    for (const [k, x] of [['at start', 0], ['very near start', 0.5], ['near start', 1], ['midway', 2], ['near end', 3], ['very near end', 3.5], ['at end', 4]]) T.ok(Math.abs(one(`\\draw (0,0) -- node[${k}, above] {t} (4,0);`).x / 40 - x) < 0.01, k);
  });

  T.test('a picture\'s own node keys: text colour, opacity, every edge quotes; every node wins over them', () => {
    const text = (body, opt) => drawn(body, opt).filter((s) => s.type === 'text' || s.label)[0];
    T.eq(text('\\node at (1,1) {x};', 'text=red').color, '#ff0000'); T.eq(text('\\node at (1,1) {x};', 'text=red, every node/.style={text=blue}').color, '#0000ff');
    T.eq(text('\\node at (1,1) {x};', 'every node/.style={text=blue}, text=red').color, '#0000ff');
    T.eq(text('\\node[text opacity=0.5] at (1,1) {x};').color, '#00000080');
    T.eq(text('\\draw (a) edge["x"] (b);', 'every edge quotes/.append style={text=red}').color, '#ff0000');
    const s = drawn('\\node[draw, fill=red, opacity=.5, text opacity=1] at (1,1) {x};')[0];
    T.eq([s.opacity, s.stroke, s.fill, s.color], [1, '#00000080', '#ff000080', '#000000'], 'the text keeps its own');
  });

  T.test('dash patterns: TikZ\'s lengths, with dots as long as the line is wide', () => {
    const dash = (o) => drawn(`\\draw[${o}] (0,0) -- (3,0);`)[0].dash;
    T.eq(dash('densely dashed'), 'p:3 2'); T.eq(dash('loosely dashed'), 'p:3 6'); T.eq(dash('dashed'), 'dashed');
    T.eq(dash('densely dotted, very thick'), 'p:1.2 1'); T.eq(dash('dash dot'), 'dashdot');
    T.eq(dash('thick, densely dash dot dot'), 'p:3 1 0.8 1 0.8 1'); T.eq(dash('dash dot, very thick'), 'p:3 2 0.4 2', 'the width when it is named');
  });

  T.test('\\foreach: remember, evaluate with as and using, count from, letters, points', () => {
    const t = (body) => { const s = drawn(body); T.eq(why(s), '', body); return s.filter((x) => x.text || x.label).map((x) => (x.text || x.label).replace(/[{}]/g, '')); }; // (a value is put in in braces)
    T.eq(t('\\foreach \\x [count=\\i from 0] in {p,q} \\node at (\\i,0) {\\x\\i};'), ['p0', 'q1']);
    // (TeX counts in scaled points: 14.4 is past the last step, and 1 is past 0.90005 + 0.1)
    T.eq(t('\\foreach \\x in {8.0,9.6,...,14.4} \\node at (\\x,0) {\\x};'), ['8.0', '9.6', '11.20001', '12.80002']);
    T.eq(t('\\foreach \\x in {1,0.8,...,0} \\node at (\\x,0) {\\x};'), ['1', '0.8', '0.6', '0.40001', '0.20001', '0.00002']);
    T.eq(t('\\foreach \\x in {0,.5,...,2,3,5,...,8} \\node at (\\x,0) {\\x};'), ['0', '.5', '1', '1.5', '2', '3', '5', '7']);
    T.eq(t('\\foreach \\x [count=\\i] in {a,c,...,i} \\node at (\\i,0) {\\x};'), ['a', 'c', 'e', 'g', 'i']);
    T.eq(t('\\foreach \\x in {1,...,0} \\node at (\\x,0) {\\x};'), ['1', '0']);
    T.eq(t('\\def\\n{3}\\foreach \\x in {1,...,\\n} \\node at (\\x,0) {\\x};'), ['1', '2', '3']);
    T.eq(t('\\foreach \\x [count=\\i] in {x_1,x_...,x_3} \\node at (\\i,0) {$\\x$};'), ['$x_1$', '$x_2$', '$x_3$']);
    // (an inner loop without braces loses its "using", as PGF finds the "in" in it)
    T.eq(t('\\foreach \\x in {1,2} \\foreach \\y [evaluate=\\y as \\z using int(\\y+1)] in {3} \\node at (\\x,\\y) {\\z};'), ['3', '3']);
    T.eq(t('\\foreach \\x in {1,2} {\\foreach \\y [evaluate=\\y as \\z using int(\\y+1)] in {3} \\node at (\\x,\\y) {\\z};}'), ['4', '4']);
    T.eq(t('\\foreach \\x [remember=\\x as \\y (initially 7)] in {1,2,3} \\node at (\\x,0) {\\y};'), ['7', '1', '2']);
    T.eq(t('\\foreach \\x [evaluate=\\x as \\y using int(2*\\x+1)] in {1,2} \\node at (\\x,0) {\\y};'), ['3', '5']);
    T.eq(t('\\foreach \\x [evaluate={\\y=\\x/2; \\z=int(\\y+1);}] in {1,4} \\node at (\\x,0) {\\y/\\z};'), ['0.5/1', '2.0/3']);
    T.eq(t('\\foreach \\l [count=\\n] in {a,...,d} \\node at (\\n,0) {\\l};'), ['a', 'b', 'c', 'd']);
    const s = drawn('\\foreach \\c in {(1,1),(2,0)} \\node at \\c {x};'); T.eq(s.map((x) => Math.round(x.x / 40)), [1, 2]);
  });

  // where nodes go, cm (y up), by their text
  const spots = (body, opt = '', libs = '\\usetikzlibrary{positioning}') => {
    const L = read(body, opt, libs); T.eq(why(L), '', body);
    return Object.fromEntries(L.filter((s) => s.text || s.nodeText).map((s) => { const b = TD.bbox(s); return [s.text || s.nodeText, [(b.x + b.w / 2) / 40, -(b.y + b.h / 2) / 40]]; }));
  };
  const near = (a, b, why) => T.ok(Math.abs(a[0] - b[0]) < 0.02 && Math.abs(a[1] - b[1]) < 0.02, `${why}: ${a.map((v) => v.toFixed(3))}, not ${b}`);
  // (circles of 1cm, so their borders are at known places; outer sep=0 takes the line's half width off)
  const C = 'every node/.style={circle, draw, minimum size=1cm, inner sep=0pt, outer sep=0pt}';

  T.test('a node\'s own shift is not scaled or turned by the scope it is in (without transform shape)', () => {
    near(spots('\\begin{scope}[scale=2] \\node[xshift=5mm] at (1,0) {x}; \\end{scope}', C).x, [2.5, 0], 'scale');
    near(spots('\\begin{scope}[rotate=90] \\node[xshift=5mm] at (1,0) {x}; \\end{scope}', C).x, [0.5, 1], 'rotate');
    near(spots('\\begin{scope}[scale=2, transform shape] \\node[xshift=5mm] at (1,0) {x}; \\end{scope}', C).x, [3, 0], 'transform shape');
    near(spots('\\begin{scope}[rotate=90] \\draw (1,0) node[xshift=5mm] {x} -- (2,0); \\end{scope}', C).x, [0.5, 1], 'on a path');
    const [t] = read('\\node[draw, rotate=30] at (0,0) {boxed};').filter((s) => s.nodeText);
    T.ok(/rotate\(-30 /.test(TD.TYPES.rect.svg(t, {})), 'the text in a turned box turns with it');
  });

  T.test('right=of a and the rest: how far, in which units, in any scope', () => {
    const A = '\\node (a) at (0,0) {a}; ';
    near(spots(A + '\\node[right=of a] {b};', C).b, [2, 0], 'of');
    near(spots(A + '\\node[right=5mm of a] {b};', C).b, [1.5, 0], '5mm');
    near(spots(A + '\\node[above right=1cm of a] {b};', C).b, [0.7071 * 2, 0.7071 * 2], 'one length on a diagonal is its length');
    near(spots(A + '\\node[below right=1cm and 2cm of a] {b};', C).b, [2 + 0.7071, -1 - 0.7071], 'down and across');
    near(spots(A + '\\node[right=1 of a] {b};', 'x=2cm, ' + C).b, [3, 0], 'in the picture\'s units');
    near(spots(A + '\\node[right of=a] {b};', 'node distance=15mm, ' + C).b, [1.5, 0], 'right of=');
    near(spots(A + '\\node[right=of a, node distance=3cm] {b};', C).b, [2, 0], 'a distance given after it is the next one\'s');
    near(spots(A + '\\node[above right=1cm] at (0,0) {b};', C).b, [0.7071 + 0.3536, 0.7071 + 0.3536].map((v) => v + 0), 'no of: from the point');
    const S = spots('\\begin{scope}[scale=2, rotate=90] \\node (a) at (1,0) {a}; \\node[right=of a] {b}; \\end{scope}', C); near(S.a, [0, 2], 'a'); near(S.b, [2, 2], 'a scope moves the node, not the distance');
  });

  T.test('nodes placed of one another on one path, and edges from the node before them', () => {
    const P = spots('\\path node (a) {a} node[right=of a] (b) {b} (b) node[below=of b] {c};', C); near(P.b, [2, 0], 'b'); near(P.c, [2, -2], 'c');
    near(spots('\\node (a) at (0,3) {a}; \\draw (0,0) -- node[above=of a] {m} (4,0);', C).m, [2, 1.5], 'on a line only the distance counts');
    const L = read('\\node (a) at (0,0) {a}; \\node (b) at (4,0) {b} edge (a) edge[bend left] (a);', C); T.eq(why(L), '');
    const l = L.find((s) => s.type === 'line'), [x1, x2] = [l.x1, l.x2].sort((p, q) => p - q);
    near([x1 / 40, x2 / 40], [0.5, 3.5], 'from border to border'); T.eq(L.filter((s) => s.type === 'curve').length, 1, 'the second edge starts there too');
    T.ok(/no name/.test(why(read('\\node (a) at (0,0) {a}; \\path (4,0) node {b} edge (a);', C))), 'from a node with no name: said');
    T.ok(/Unresolved/.test(why(read('\\draw (0,0) -- (q) node (q) {q};'))), 'a name used before its node');
  });

  T.test('a scaled box holds its text and its labels scaled, on the canvas and written back', () => {
    const s = { id: 'b1', type: 'rect', x: 0, y: 0, w: 80, h: 40, stroke: '#000000', width: 1, fill: null, opacity: 1, dash: 'solid', radius: 0, color: '#000000', size: 'normalsize', nodeText: 'big', nodeLabel: 'top', objectScale: 2 };
    const svg = TD.TYPES.rect.svg(s, {}); T.ok(/^<g class="object-scaled"[^>]*scale\(2\)/.test(svg) && svg.lastIndexOf('</g>') === svg.length - 4, 'all of it in the scaled group');
    const code = TD.toTikz([s]); T.ok(/scale around=\{2:/.test(code) && /transform shape/.test(code) && /minimum width=2cm/.test(code), code);
    T.ok(/label=\{\[absolute/.test(TD.toTikz([{ ...s, objectScale: 1, angle: 30 }])), 'beside a turned one, above is up the page');
  });
}
