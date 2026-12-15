// What a TikZ node takes from what is round it (src/domain/tikzimport.ts): a path's options, every node, every path,
// every picture, its labels' own; and how tall TeX makes a formula (src/domain/automata.ts lineHD). Against pdflatex's
// drawing: tests/import-parity/label-nodes, path-ink, scaled-placing, math-heights … .tex
{
  const read = (body, opt = '', pre = '') => TD.importLatex(`\\documentclass{article}\\usepackage{tikz,amsmath}\\usetikzlibrary{calc,positioning,fit,matrix}${pre}\\begin{document}\\begin{tikzpicture}[${opt}]\n${body}\n\\end{tikzpicture}\\end{document}`).blocks.flatMap((b) => b.shapes || []).filter((s) => !(s.type === 'tikz' && s.kind === 'defs'));
  const why = (L) => L.flatMap((s) => s.issues || []).join('; ');
  const native = (body, opt, pre) => { const L = read(body, opt, pre); T.eq(why(L), '', body); return L; };
  const pt = (px) => Math.round(px * TD.PT_PER_PX * 100) / 100, cm = (v) => Math.round(v / 40 * 1000) / 1000;
  const box = (L, t) => L.find((s) => (s.nodeText || s.text) === t);

  T.test('a node on a path takes its width, dashes, corners, opacity and colour, not its fill or double line', () => {
    const b = (opt) => box(native(`\\draw[${opt}] (0,0) -- (2,0) node[draw, right] {a};`), 'a');
    T.eq(pt(b('line width=2pt').width), 2); T.eq(b('dashed').dash, 'dashed'); T.eq(pt(b('rounded corners=4pt').radius), 4); T.eq(b('opacity=.4').opacity, 0.4);
    const red = b('red'); T.eq([red.stroke, red.color], ['#ff0000', '#ff0000']);
    const ink = b('draw=red'); T.eq([ink.stroke, ink.color], ['#ff0000', '#000000'], 'draw= is the line\'s colour only');
    const f = b('fill=green, double'); T.eq([f.fill, !!f.double], [null, false]);
    T.eq(pt(box(native('\\path (0,0) node {p} (2,0) node {q}; \\draw (0,1) edge[very thick] node[draw] {a} (2,1);'), 'a').width), 1.2, 'an edge\'s own');
    T.eq(native('\\path[red] (0,0) -- node {t} (2,0);').map((s) => s.type), ['text'], 'a coloured \\path draws nothing');
    T.eq(native('\\path[draw, red] (0,0) -- (2,0);')[0].stroke, '#ff0000');
  });

  T.test('every picture and every path: scale, width and colour; a picture written again starts from none of the scale', () => {
    const pre = '\\tikzset{every picture/.style={scale=0.5, line width=2pt}}', L = native('\\draw (0,0) -- (2,0);', '', pre);
    T.eq([cm(L[0].x2), pt(L[0].width)], [1, 2]);
    const s = JSON.parse(JSON.stringify(L[0])); s.y2 = 40;
    const out = TD.toTikz([s], { standalone: true });
    T.ok(/\\begin\{tikzpicture\}\[[^\]]*reset cm/.test(out) && /\(1,-1\)/.test(out), out);
    T.eq(pt(native('\\draw (0,0) -- (2,0);', 'every path/.style={line width=3pt}')[0].width), 3);
    const M = native('\\draw (0,0) -- (1,0); \\begin{scope}[every path/.style={line width=3pt}] \\draw (0,1) -- (1,1); \\end{scope} \\draw (0,2) -- (1,2);');
    T.eq(M.map((x) => pt(x.width)), [0.4, 3, 0.4]);
    T.ok(!/every path/.test(TD.toTikz(M.map((x) => ({ ...JSON.parse(JSON.stringify(x)), tex: undefined })), {})), 'not written as a style');
    T.ok(/every path/.test(why(read('\\draw (0,0) -- (1,0);', '', '\\tikzset{every path/.style={draw=red, postaction={decorate}}}'))), 'one it can\'t hold is said');
    T.ok(/every circle/.test(why(read('\\draw (0,0) circle (1);', '', '\\tikzset{every circle/.style={fill=red}}'))), 'as is one it does not read');
    T.eq(why(read('\\draw (0,0) -- (1,0);', '', '\\tikzset{every circle/.style={fill=red}}')), '', 'for the statements it reaches');
  });

  T.test('a label takes what every node takes, not its own node\'s scale or turn, and no border unless every label has one', () => {
    const L = native('\\node[draw, label=right:lab] at (0,0) {c};', 'every node/.style={scale=.5, font=\\small}'), t = box(L, 'lab');
    T.eq([t.type, t.objectScale, t.size], ['text', 0.5, 'small']);
    const O = native('\\node[draw, scale=.5, label=right:lab] at (0,0) {c};');
    T.eq([box(O, 'c').objectScale, box(O, 'lab').objectScale ?? 1], [0.5, 1]);
    T.eq(native('\\node[draw, label=right:lab] at (0,0) {c};', 'every node/.style={draw}').length, 1, 'draw of every node is not a label\'s');
    const D = native('\\node[label=right:lab] at (0,0) {c};', 'every label/.style={draw=red}');
    T.ok(D.some((s) => s.type === 'rect' && s.nodeText === 'lab' && s.stroke === '#ff0000'), JSON.stringify(D.map((s) => [s.type, s.stroke])));
    // turned by 90°, its right side is at the top: the label sits above it, upright
    const R = native('\\node[draw, rotate=90, minimum width=2cm, minimum height=1cm, label=right:lab] at (0,0) {c};'), lab = box(R, 'lab');
    T.ok(!+lab.angle && Math.abs(lab.x) < 1 && lab.y < -40, `${lab.angle} ${lab.x} ${lab.y}`);
  });

  T.test('scale and rotate before above of= (or above= without positioning) scale and turn the distance too', () => {
    const at = (opts, pre) => { const L = native(`\\coordinate (A) at (0,0); \\node[draw, minimum size=1cm, inner sep=0pt, outer sep=0pt, ${opts}] {b};`, 'node distance=2cm', pre), b = TD.bbox(box(L, 'b')); return [cm(b.x + b.w / 2), -cm(b.y + b.h / 2)].map((v) => v + 0); };
    T.eq(at('scale=.5, right of=A'), [1, 0]); T.eq(at('right of=A, scale=.5'), [2, 0]);
    T.eq(at('rotate=90, right of=A'), [0, 2]); T.eq(at('right=2cm of A, scale=.5'), [2.25, 0]); T.eq(at('scale=.5, right=2cm of A'), [2.25, 0], 'the library moves first');
  });

  T.test('xscale with transform shape stretches a border; text it can\'t stretch is said; xscale and yscale alike are a scale', () => {
    const r = native('\\node[draw, minimum width=2cm, minimum height=1cm] at (1,0) {};', 'xscale=.5, transform shape')[0];
    T.eq([cm(r.w), cm(r.h), cm(r.x + r.w / 2)], [1, 1, 0.5]);
    T.ok(/stretched/.test(why(read('\\node at (1,0) {x};', 'xscale=.5, transform shape'))));
    T.eq(native('\\node at (1,0) {x};', 'xscale=.5, yscale=.5, transform shape')[0].objectScale, 0.5);
  });

  T.test('a matrix cell is as big as its nodes with their labels', () => {
    const y = (label) => { const L = native(`\\matrix { \\node[draw${label}] {a}; \\\\ \\node[draw] {b}; \\\\ };`); return TD.bbox(box(L, 'b')).y - TD.bbox(box(L, 'a')).y; };
    T.ok(y(', label=below:lab') - y('') > 12, `${y(', label=below:lab')} ${y('')}`);
  });

  T.test('fit round nodes on a path, directions as angles, a rectangle\'s diagonal, a bend from a macro', () => {
    const L = native('\\draw (0,0) node[draw] (a) {a} -- (4,0) node[draw] (b) {b}; \\node[fit=(a)(b), draw, inner sep=5mm] {};'), f = L.find((s) => s.type === 'rect' && !s.nodeText);
    T.ok(f.w > 180 && Math.abs(f.x + f.w / 2 - 80) < 1, `${f.x} ${f.w}`);
    const c = native('\\draw (0,0) to[out=north, in=west] (2,1); \\draw (south west:1) -- (0,0);');
    T.ok(Math.abs(c[0].c1x ?? c[0].cx1 ?? 0) < 1e-6, JSON.stringify(c[0]).slice(0, 300)); T.eq([cm(c[1].x1), cm(c[1].y1)], [-0.707, 0.707]);
    const q = native('\\draw (0,0) rectangle coordinate (m) (4,2); \\draw (m) -- (4,0);').find((s) => s.type === 'line'); T.eq([cm(q.x1), cm(q.y1)], [2, -1]);
    const bend = (v) => JSON.stringify(Object.entries(native(`\\draw (0,0) to[bend left=${v}] (3,0);`, '', '\\newcommand\\bd{15}')[0]).filter(([k, x]) => typeof x === 'number').map(([k, x]) => [k, Math.round(x * 100)]));
    T.eq(bend('\\bd'), bend('15'));
  });

  T.test('a formula is as tall and deep as TeX makes it, and drawn where its ink is', () => {
    const hd = (t) => { const r = TD.texLineHD(`$${t}$`, 10); return [r.ht, r.dp].map((v) => Math.round(v * 10) / 10); };
    T.eq(hd('\\bot'), [6.9, 0]); T.eq(hd('\\hat{x}'), [6.9, 0]); T.eq(hd('\\underline{x}'), [4.3, 2]); T.eq(hd('\\underset{x}{A}'), [6.8, 7]); T.eq(hd('\\dfrac{a}{b}'), [11.1, 6.9]); T.eq(hd('\\vec{v}'), [7.1, 0]);
    T.eq(hd('\\alpha'), hd('a'), 'Greek from its letters'); T.eq(TD.texLineHD('$\\nosuchcommand$', 10), null);
    const gap = TD.texLineHD('gap $\\hat{x}$', 10); T.eq([gap.ht, gap.dp].map((v) => Math.round(v * 100) / 100), [6.94, 1.94]);
    const st = { size: 'normalsize', font: 'default' }, up = (t, h, d) => TD.texLift(t, st, h, d) * TD.PT_PER_PX;
    T.ok(Math.abs(up('$\\underline{x}$', 4.31 / TD.PT_PER_PX, 2 / TD.PT_PER_PX) - 2) < 0.3 && Math.abs(up('A', 6.83 / TD.PT_PER_PX, 0) + 0.56) < 0.15, `${up('$\\underline{x}$', 4.31 / TD.PT_PER_PX, 2 / TD.PT_PER_PX)} ${up('A', 6.83 / TD.PT_PER_PX, 0)}`);
  });

  T.test('a colour after fill=, draw= or text= takes over from it, and one before it does not', () => {
    const r = native('\\draw[fill=yellow, red] (0,0) rectangle (1,1); \\draw[red, fill=yellow] (2,0) rectangle (3,1); \\draw[draw=blue, red] (0,2) -- (1,2); \\fill[fill=none, red] (4,0) rectangle (5,1);');
    T.eq(r.map((s) => [s.stroke, s.fill ?? null]), [['#ff0000', '#ff0000'], ['#ff0000', '#fff200'], ['#ff0000', null], [null, null]].map((q, i) => (i === 1 ? [q[0], r[1].fill] : q)));
    T.ok(r[1].fill !== '#ff0000', 'a fill after it stays');
    const n = native('\\node[fill=yellow, text=blue, red] at (0,0) {a}; \\node[red, text=blue] at (1,0) {b};');
    T.eq([box(n, 'a').fill, box(n, 'a').color, box(n, 'b').color], ['#ff0000', '#ff0000', '#0000ff']);
  });

  T.test('where a node after the path goes: pos= along the line, curve or arc before it, not along a to or an edge', () => {
    const at = (body, opt) => { const t = box(native(body, opt), 'x'), b = t.type === 'text' ? t : { x: t.x + t.w / 2, y: t.y + t.h / 2 }; return [cm(b.x) + 0, -cm(b.y) + 0]; };
    T.eq(at('\\draw (1,1) -- (4,1) node[midway, draw] {x};'), [2.5, 1]);
    T.eq(at('\\draw (1,1) to (4,1) node[midway] {x};'), [0, 0], 'a to keeps its timer to itself');
    T.eq(at('\\draw (1,1) -- (2,1) to (4,1) node[midway, draw] {x};'), [1.5, 1], 'the line before it');
    T.eq(at('\\draw (1,1) -- (4,1) node[auto, sloped] {x};'), [4, 1], 'auto and sloped do not move it');
    T.eq(at('\\draw (1,1) -- (4,1) node[draw] {x};', 'every node/.style={near start}'), [1.75, 1], 'every node\'s');
    T.eq(at('\\draw (1,1) -- (4,1) node[draw, midway] {x};', 'every node/.style={pos=.1}'), [2.5, 1], 'its own wins');
    const l = native('\\draw (0,0) -- node {x} (3,0);', 'every node/.style={auto}')[0]; T.eq([l.label, l.labelSide], ['x', 'left']);
    T.eq(why(read('\\node[auto, sloped] at (1,1) {x};')), '', 'nothing to a node placed by itself');
  });

  T.test('a scaled node keeps its line width, corners and dashes, and an export and import of one too', () => {
    const L = native('\\node[draw, very thick, rounded corners=4pt, dashed, scale=.5] at (0,0) {a};'), s = L[0], k = s.objectScale;
    T.eq([k, pt(s.width * k), pt(s.radius * k), s.dash], [0.5, 1.2, 4, 'p:6 6']);
    const code = TD.toTikz([{ ...JSON.parse(JSON.stringify(s)), tex: undefined }], {});
    T.ok(/line width=1\.2pt/.test(code) && /rounded corners=4pt/.test(code) && /, dashed,/.test(code), code);
    const b = native(code.slice(code.indexOf('\n', code.indexOf('\\begin{tikzpicture}')), code.indexOf('\\end{tikzpicture}')))[0];
    T.eq([b.objectScale, pt(b.width), b.dash], [k, pt(s.width), s.dash]);
    const line = { ...TD.TYPES.line.create({ x: 0, y: 0 }, {}), x1: 0, y1: 0, x2: 80, y2: 0, width: 1 / TD.PT_PER_PX, dash: 'dotted', stroke: '#000000', objectScale: 2 };
    T.ok(/line width=2pt, dash pattern=on 2pt off 4pt/.test(TD.toTikz([line], {})), TD.toTikz([line], {}));
  });

  T.test('a scaled or turned text\'s border is where lines stop; a label\'s distance scales with it', () => {
    const end = (opt, scope = '') => { const l = native(`\\node[${opt}] (a) at (0,0) {long text}; \\draw (a) -- (3,0);`, scope).find((s) => s.type === 'line'); return cm(l.x1); };
    const full = end('');
    T.ok(Math.abs(end('scale=.5') - full / 2) < 0.002, `${end('scale=.5')} ${full}`);
    T.ok(Math.abs(end('', 'scale=.5, transform shape') - full / 2) < 0.002 && end('rotate=90') < full / 2);
    const gap = (d) => box(native(`\\node[draw, minimum size=1cm, label={[label distance=${d}cm, scale=.5]right:x}] at (0,0) {};`), 'x').x / 40;
    T.ok(Math.abs(gap(3) - gap(1) - 1) < 1e-3, `${gap(1)} ${gap(3)}`);
  });

  T.test('a matrix cell with a scaled scope is as big as what it draws', () => {
    const L = native('\\matrix { \\begin{scope}[scale=.5] \\draw (0,0) -- (0,6) node {a}; \\end{scope} \\\\ \\node {b}; \\\\ };'), a = box(L, 'a'), b = box(L, 'b');
    T.ok(Math.abs(cm(b.y - a.y) - 3.246) < 0.02, `${cm(b.y - a.y)}`);
  });

  T.test('a text placed beside a circle or a box keeps that once drawn, moves with it, and lets go when it is resized', async () => {
    const src = `\\begin{tikzpicture}\n  \\node[draw, circle] (a) at (0,0) {A};\n  \\node[above=1cm of a] (t) {top};\n  \\node[draw, minimum width=2cm] (b) at (4,0) {B};\n  \\node[right=1cm of b] (u) {side};\n  \\node[draw, below right=1cm of t] (c) {C};\n\\end{tikzpicture}`;
    const L = read(src.split('\n').slice(1, -1).join('\n')), doc = TD.app.state.doc, was = doc.shapes;
    try {
      doc.shapes = L; TD.app.render();
      const t = box(L, 'top'), u = box(L, 'side'), a = box(L, 'A'), b = box(L, 'B'), out = () => TD.toTikz(L, { standalone: true });
      T.eq([t.pos && t.pos.of, u.pos && u.pos.of], ['a', 'b']);
      T.ok(/above=1cm of a/.test(out()) && /right=1cm of b/.test(out()), out());
      const x0 = t.x; a.cx += 40; TD.app.render();
      T.ok(Math.abs(t.x - x0 - 40) < 1e-6 && !!t.pos, `moved with it ${t.x - x0}`);
      b.w += 40; TD.app.render();
      T.eq([!!u.pos, /\(u\) at \(/.test(out())], [false, true], 'resized: where it is, by its own place');
      // (edited, it keeps its name on the node: what is placed beside it stays beside its border)
      t.pos = undefined; t.color = '#ff0000'; t.x += 10;
      T.ok(/\\node\[text=[^\]]*\] \(t\) at \(/.test(out()) && !/\\coordinate \(t\)/.test(out()), out());
    } finally { doc.shapes = was; TD.app.render(); }
  });

  T.test('a node placed beside one a loop was to make is kept, without stopping the import', () => {
    const L = read('\\foreach \\j [evaluate={\\k=int(mod(\\j,3));}] in {1,2} { \\foreach \\i in {1,2} \\node at (\\j,-\\i) (h-\\i-\\j) {$h$}; \\ifcase\\k \\draw (h-1-\\j) -- (h-2-\\j); \\fi } \\node[left=of h-2-1] {x};');
    T.ok(L.length > 1, why(L));
  });

  T.test('transform shape among a node\'s own options, or every node\'s: the scopes scale and turn the node too', () => {
    const w = (opt, own = '') => { const b = box(native(`\\node[draw, minimum width=2cm${own}] at (1,0) {a};`, opt), 'a'); return cm(b.w * (b.objectScale || 1)); };
    T.eq([w('scale=.5'), w('scale=.5, every node/.style={transform shape}'), w('scale=.5', ', transform shape'), w('scale=.5, every node/.style={transform shape}', ', transform shape=false')], [2, 1, 1, 2]);
    const t = box(native('\\draw (0,0) -- node[draw] {m} (2,0);', 'rotate=30, every node/.style={transform shape}'), 'm');
    T.eq(t.angle, 30);
    const kinds = (opt) => native('\\draw (0,0) -- node[above] {m} (2,0);', opt).map((s) => [s.type, s.label ?? null]);
    T.eq(kinds('every node/.style={transform shape}'), kinds(''), 'nothing to transform: as without it');
  });

  T.test('a line end in the source is a space in a node\'s text, as TeX reads it; \\\\\\\\ starts a new line', () => {
    const text = (src, i = 0) => native(src)[i];
    T.eq(text('\\node {one\n   two};').text, 'one two'); T.eq(text('\\node {one\n\n two};').text, 'one two', 'an empty line too, where the text is no paragraph');
    T.eq(text('\\node[draw, align=center] {one\n two \\\\ three\n four};').nodeText, 'one two\nthree four');
    T.eq(text('\\node {a $x\n + y$ b};').text, 'a $x + y$ b');
    T.eq(text('\\draw (0,0) -- node[auto] {one\n two} (4,0);').label, 'one two');
    T.eq(text('\\node[draw, label={one\n two}] {x};').nodeLabel, 'one two');
    T.ok(/\\begin\{cases\}\n/.test(text('\\node {$\\begin{cases}\na & b \\\\\nc & d\n\\end{cases}$};').text), 'an environment keeps the lines it is typed in');
  });

  T.test('a path\'s own rotate, scale or shift leaves a point or node named before where it was drawn', () => {
    const ends = (o, to) => { const s = native(`\\coordinate (o) at (2,1); \\draw[${o}] (o) -- ${to};`).find((q) => q.type === 'line'); return [s.x1, s.y1, s.x2, s.y2].map(cm); };
    T.eq(ends('rotate=90', '+(1,0)'), [2, -1, 2, -2]); T.eq(ends('scale=.5', '(2,2)'), [2, -1, 1, -1]); T.eq(ends('shift={(1,0)}', '(0,0)'), [2, -1, 1, 0]);
    // (and a name it gives is where its transform puts it)
    const L = native('\\draw[rotate=90] (0,0) -- (1,0) coordinate (p); \\draw (p) -- (3,1);').filter((q) => q.type === 'line');
    T.eq([L[1].x1, L[1].y1].map(cm), [0, -1]);
    const c = native('\\draw (1,0) circle ({.5*2} and {1/2});')[0]; T.eq([cm(c.rx), cm(c.ry)], [1, 0.5], 'sizes in braces');
  });

  T.test('sloped, said of the path or of the edge, turns its nodes', () => {
    const at = (src) => native(src).find((q) => q.type === 'text').angle;
    T.eq(at('\\draw[sloped] (0,0) -- node[above] {x} (2,2);'), at('\\draw (0,0) -- node[above, sloped] {x} (2,2);'));
    const e = native('\\node[draw] (a) {a}; \\node[draw] (b) at (2,2) {b}; \\path (a) edge[sloped] node[above] {x} (b);').find((q) => q.text === 'x'); T.eq(Math.abs(Math.round(e.angle)), 45);
    T.ok(Math.abs(at('\\draw (0,0) to[sloped] node[above] {x} (2,2);')) === 45);
    T.ok(!at('\\draw[sloped] (0,0) -- node[above, sloped=false] {x} (2,2);'));
  });

  T.test('\\\\tikzset in a picture: how far apart nodes are, and what nodes read, till its scope ends', () => {
    const at = (src, t) => { const b = box(native(src), t); return cm(b.y + b.h / 2); };
    const two = (set) => '\\node[draw, minimum size=1cm] (a) {a}; ' + set + ' \\node[draw, minimum size=1cm, below=of a] (b) {b};';
    T.ok(Math.abs(at(two('\\tikzset{node distance=2cm}'), 'b') - 3) < 0.03); T.ok(Math.abs(at(two('\\begin{scope}\\tikzset{node distance=2cm}\\end{scope}'), 'b') - 2) < 0.03);
    T.ok(Math.abs(cm(box(native('\\tikzset{inner sep=5mm} \\node[draw] {.};'), '.').w) - 1) < 0.15);
  });

  T.test('on a grid, a node placed from a named point of another hangs by its own side', () => {
    const x = (of) => cm(box(native(`\\node[draw, minimum width=2cm] (o) at (0,0) {}; \\node[draw, minimum width=1cm, left=1cm of ${of}] {x};`, 'on grid'), 'x').x + 20);
    T.eq(x('o'), -1, 'centre to centre');
    T.ok(Math.abs(x('o.west') + 2.5) < 0.03, `${x('o.west')}`);
    // (beside a node with nothing in it too, kept as code; a coordinate is a point: the node's own side)
    const of = (first) => { const s = read(`${first} \\node[draw, minimum width=1cm, right=2cm of o] {x};`, 'on grid').find((q) => q.type === 'rect' || q.prev?.length); return cm((s.prev?.[0] || s).x + 20); };
    T.eq(of('\\node[inner sep=5pt] (o) at (0,0) {};'), 2); T.ok(Math.abs(of('\\coordinate (o) at (0,0);') - 2.5) < 0.01);
  });
}
