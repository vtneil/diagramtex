// How TikZ draws what a path and a matrix say in a few words (src/domain/tikzimport.ts): the angles of a to's curve,
// what closes a path, what a preamble's \tikzset gives a picture, the room a matrix's cells take, shadings. Against
// pdflatex's drawing: tests/import-parity/to-curves, cycles-drawn, shortened, matrix-boxes, matrix-every, shadings … .tex
{
  const raw = (body, opt = '', pre = '', libs = 'calc,positioning,fit,matrix,arrows.meta') => TD.importLatex(`\\documentclass{article}\\usepackage{tikz}\\usetikzlibrary{${libs}}${pre}\\begin{document}\\begin{tikzpicture}[${opt}]\n${body}\n\\end{tikzpicture}\\end{document}`).blocks.flatMap((b) => b.shapes || [b]).filter((s) => !(s.type === 'tikz' && s.kind === 'defs'));
  const why = (L) => L.flatMap((s) => s.issues || []).join('; ');
  const native = (...a) => { const L = raw(...a); T.eq(why(L), '', a[0]); return L; };
  const pt = (px) => Math.round(px * TD.PT_PER_PX * 100) / 100, cm = (v) => Math.round(v / 40 * 1000) / 1000;
  const box = (L, t) => L.find((s) => (s.nodeText || s.text) === t);
  // the angles a curve leaves and arrives at
  const deg = (dx, dy) => Math.round(Math.atan2(-dy, dx) * 180 / Math.PI), ends = (c) => [deg(c.cx1 - c.x1, c.cy1 - c.y1), deg(c.cx2 - c.x2, c.cy2 - c.y2)];

  T.test('a to with out= or in= alone takes 45 and 135 for the other, and looseness alone makes it a curve', () => {
    T.eq(ends(native('\\draw (0,0) to[out=90] (3,1);')[0]), [90, 135]);
    T.eq(ends(native('\\draw (0,0) to[in=90] (3,1);')[0]), [45, 90]);
    T.eq(ends(native('\\draw (0,0) to[looseness=2] (3,1);')[0]), [45, 135]);
  });

  T.test('out= and in= after a bend are from the line; a bend after them replaces them; a bend keeps its angle for the next', () => {
    T.eq(ends(native('\\draw (0,0) to[bend left, out=90] (2,2);')[0]), [135, -165]);
    T.eq(ends(native('\\draw (0,0) to[out=10, bend left] (2,2);')[0]), [75, -165]);
    T.eq(ends(native('\\draw[out=90] (0,0) to[bend left] (2,0);')[0]), [30, 150]);
    T.eq(ends(native('\\draw[bend left=60] (0,0) to[bend right] (2,0);')[0]), [-60, -120]);
    T.eq(ends(native('\\draw (0,0) to[bend left] (2,0);', 'bend angle=20')[0]), [20, 160]);
    T.eq(native('\\draw (0,0) to[bend left=0] (2,0);')[0].type, 'line');
    const L = native('\\draw (0,0) [out=90,in=180] to (2,1);'); T.eq(ends(L[0]), [90, 180], 'said in the middle of the path');
  });

  T.test('a bend between nodes of two sizes runs from the line between their borders, and its ends are written as points', () => {
    const L = native('\\node[draw] (a) {a}; \\node[draw,circle,minimum size=2cm] (b) at (4,1) {b}; \\draw (a) to[bend left=50] (b); \\draw (a) -- (b);'), c = L.find((s) => s.type === 'curve'), l = L.find((s) => s.type === 'line');
    T.ok(c.link1 && c.link2 && !c.link1.border, 'attached, but not where (a) would put it');
    T.ok(l.link1.border && l.link2.border, 'a straight line is');
    const out = TD.toTikz(L.map((s) => ({ ...JSON.parse(JSON.stringify(s)), tex: undefined })), {});
    T.ok(/\(a\) -- \(b\)/.test(out), out);
    T.ok(!/\(a\) \.\. controls/.test(out), out);
  });

  T.test('a loop style takes no value, and a shortened line keeps its label where the whole line has it', () => {
    const a = native('\\node[draw] (a) {a}; \\path (a) edge[loop above=60] node {x} ();'), b = native('\\node[draw] (a) {a}; \\path (a) edge[loop above] node {x} ();');
    const c = (L) => { const s = L.find((q) => q.type === 'curve'); return [s.cx1, s.cy1, s.cx2, s.cy2].map(cm); };
    T.eq(c(a), c(b));
    const s = native('\\draw[shorten >=1cm] (0,0) -- (4,0) node[midway, above] {x}; \\draw[shorten >=1cm] (0,1) -- node[auto] {y} (4,1);');
    T.eq(s.filter((q) => q.label).map((q) => [cm(q.x2), q.labelPos]), [[3, 0.6667]], 'half of 4cm is two thirds of 3cm');
  });

  T.test('.. cycle, to cycle and -| cycle go back as they say; a rectangle with no height is a line', () => {
    const L = native('\\draw (0,0) -- (2,1) to[bend left] cycle;')[0];
    T.ok(L.closed && L.pts.length > 10, 'a curve back');
    T.eq(native('\\draw (0,0) -- (2,1) -| cycle;')[0].pts.length, 3);
    T.eq(native('\\draw (0,0) rectangle (2,0);').map((s) => [s.type, cm(s.x2 - s.x1)]), [['line', 2]]);
    T.ok(raw('\\fill (0,0) rectangle (2,0);').every((s) => s.type === 'tikz'), 'nothing to fill');
  });

  T.test('\\path[draw] draws in black; a \\path that says neither draws no arc, grid or line', () => {
    T.eq(native('\\path[draw] (0,0) -- (1,0);')[0].stroke, '#000000');
    T.eq(native('\\path[draw, blue] (0,0) -- (1,0);')[0].stroke, '#0000ff');
    for (const p of ['(1,0) arc (0:90:1)', '(0,0) grid (2,2)', '(0,0) -- (1,1)']) T.ok(raw(`\\draw (0,0) -- (1,0); \\path ${p};`).slice(1).every((s) => s.type === 'tikz'), p);
  });

  T.test('positioning: above=4 is 4pt in a document that does not load the library, 4cm in one that does or does not say', () => {
    const y = (pre) => cm(TD.importLatex(`${pre}\\begin{tikzpicture}\\node[above=4] at (0,0) {b};\\end{tikzpicture}`).blocks.flatMap((b) => b.shapes || [b]).find((s) => s.text === 'b').y);
    const far = y('\\documentclass{article}\\usepackage{tikz}\\usetikzlibrary{positioning}'), near = y('\\documentclass{article}\\usepackage{tikz}');
    T.ok(far < -4 && near > -1, `${far} ${near}`); T.eq(y(''), far);
  });

  T.test('plain keys of a \\tikzset before the picture: arrows, auto, fonts and sizes hold, widths, dashes and fills do not', () => {
    const L = native('\\draw (0,0) -- (1,0); \\node at (0,1) {zz};', '', '\\tikzset{-Stealth, ultra thick, dashed, red, scale=2, font=\\large}');
    T.eq([L[0].endTip, pt(L[0].width), L[0].dash, L[0].stroke, cm(L[0].x2)], ['stealth', 0.4, 'solid', '#000000', 1]);
    const t = box(L, 'zz'); T.eq([t.size, t.color], ['large', '#ff0000'], 'a colour is the text\'s alone');
  });

  T.test('an automaton takes what its document says of it; a state style of the document\'s own, or a font, is read as shapes', () => {
    const body = '\\node[state] (a) {a}; \\node[state] (b) [right=of a] {b}; \\path[->] (a) edge node {x} (b);', libs = 'automata,positioning,arrows.meta';
    const A = native(body, 'auto', '\\tikzset{every state/.style={fill=yellow}, node distance=3cm}', libs);
    T.eq(A.map((s) => s.type), ['automata']); T.ok(/every state\/\.style=\{fill=yellow\}/.test(A[0].src) && /node distance=\{?3cm/.test(A[0].src), A[0].src);
    const own = native(body, 'auto', '\\tikzset{state/.style={circle, draw=red, minimum size=1cm}}', libs);
    T.eq([own.filter((s) => s.type === 'ellipse').map((s) => s.stroke).join(), cm(own.find((s) => s.type === 'ellipse').rx)], ['#ff0000,#ff0000', 0.5]);
    T.eq(native(body, 'auto, font=\\small', '', libs).filter((s) => s.type === 'ellipse').map((s) => s.size), ['small', 'small']);
    T.eq(native(body, 'auto', '', libs).map((s) => s.type), ['automata']);
  });

  T.test('TikZ\'s own circuits library is not circuitikz', () => {
    const L = raw('\\draw (0,0) to [resistor] (2,0);', 'circuit ee IEC', '', 'circuits.ee.IEC');
    T.ok(L.every((s) => s.type !== 'cz') && /resistor/.test(why(L)), why(L));
  });

  T.test('a matrix cell takes up half its border\'s line too, a curve its control points, and short rows keep their room', () => {
    const M = (o, body) => native(`\\matrix[${o}] {${body}};`);
    const R = M('matrix of nodes, nodes={draw, anchor=center, minimum size=1cm}, column sep=-\\pgflinewidth', '0 & 1 & 2 \\\\');
    T.eq(R.filter((s) => s.type === 'rect').map((s) => Math.round((s.x - R[0].x) / 40 * 100) / 100), [0, 1, 2], 'borders on top of each other');
    const C = M('', '\\draw (0,0) .. controls (0,1) and (1,1) .. (1,0); \\\\ \\draw (0,0) -- (1,0); \\\\');
    T.eq(cm(C[1].y1 - C[0].y1), cm(0.4 / TD.PT_PER_PX), 'the first row goes no lower than its line');
    const N = M('matrix of nodes, column sep={1cm,between origins}', 'a & long long text \\\\ b & c & d \\\\');
    T.ok(cm(box(N, 'd').x - box(N, 'c').x) > 1.5, 'the first row ended at column 2: its text keeps its room');
    T.eq(cm(box(N, 'c').x - box(N, 'b').x), 1, 'between the two it knew of, the origins are 1cm apart');
  });

  T.test('every node/.style among a matrix\'s options is its cells\', and every node\'s is the matrix\'s own too', () => {
    const L = native('\\matrix[matrix of math nodes, every node/.style={draw=red}] {a & b \\\\};');
    T.eq(L.map((s) => [s.type, s.stroke, s.nodeText]), [['rect', '#ff0000', 'a'], ['rect', '#ff0000', 'b']], 'in place of the math mode before it');
    T.eq(native('\\matrix[matrix of math nodes, every node/.append style={draw=red}] {a & b \\\\};').map((s) => s.nodeText), ['$a$', '$b$']);
    T.eq(native('\\matrix {\\node {a}; \\\\};', 'every node/.style={draw=blue}').filter((s) => s.stroke === '#0000ff').length, 2, 'the matrix is drawn as well');
  });

  T.test('shadings: a circle of two colours, a plain \\shade, a ball with a border; a ball on a rectangle is said', () => {
    const f = (s) => [s.type, s.fill && s.fill.angle, s.fill && s.fill.stops.map((x) => x.join(' ')).join('; '), s.stroke];
    T.eq(f(native('\\shade[left color=red, right color=blue] (0,0) circle (1);')[0]), ['ellipse', 0, '0 #ff0000; 1 #0000ff', null]);
    T.eq(f(native('\\shade (0,0) rectangle (1,1);')[0]), ['rect', 90, '0 #ffffff; 1 #808080', null]);
    T.eq(f(native('\\shadedraw[bottom color=red] (0,0) rectangle (1,1);')[0]), ['rect', 90, '0 #ff0000; 1 #808080', '#000000']);
    T.eq(native('\\draw[ball color=red] (0,0) circle (1);').map((s) => [s.type, s.stroke || s.ballColor]), [['ball', '#ff0000'], ['ellipse', '#000000']]);
    T.ok(/ball/.test(why(raw('\\shade[ball color=red] (0,0) rectangle (2,1);'))));
    // the ball as pgf shades it: the middle of its light is 15% of its colour, its edge between 70% and 50% black
    const svg = TD.TYPES.ball.svg({ type: 'ball', cx: 0, cy: 0, r: 20, ballColor: '#ff0000', opacity: 1 }, { export: true });
    T.ok(/fx="0\.3" fy="0\.3"/.test(svg) && /offset="0" stop-color="#ffd9d9"/.test(svg) && /offset="0\.5" stop-color="#800000"/.test(svg), svg);
  });

  T.test('a text in a fit box stands on its middle; a label scaled with the picture is a text of its own', () => {
    const L = native('\\node[draw] (a) {Hello}; \\node[draw] (b) at (3,0) {World}; \\node[draw,fit=(a) (b)] {Caption};'), t = box(L, 'Caption');
    T.ok(t.type === 'text' && t.y < -2 && t.y > -8, `above the middle by half its height: ${t.y}`);
    T.ok(/fit/.test(why(raw('\\node[draw] (a) {Hello}; \\node[draw,fit=(a.base)] {};'))), 'a baseline is not a point it knows');
    const S = native('\\draw (0,0) -- node[auto] {\\Large x} (2,0);', 'scale=.5, transform shape');
    T.eq(S.map((s) => [s.type, s.label || s.text, s.size, s.objectScale]).filter((x) => x[0] === 'text'), [['text', 'x', 'Large', 0.5]]);
    T.eq(native('\\draw (0,0) -- node[auto] {\\Large x} (2,0);').map((s) => [s.label, s.size]), [['x', 'Large']], 'its size switch is its size');
  });

  T.test('< > and |: by their names in LaTeX, and read as what the document\'s font prints there', () => {
    const out = (text, more) => TD.toTikz([{ ...TD.TYPES.text.create({ x: 0, y: 0 }, {}), text, ...more }], {});
    T.ok(out('a < b | $c<d$').includes('{a \\textless{} b \\textbar{} $c<d$}'), out('a < b | $c<d$'));
    T.ok(out('a<b', { font: 'cmtt' }).includes('{a<b}'), 'a typewriter has them');
    T.ok(out('\\verb|x|').includes('\\verb|x|'));
    T.eq(native('\\node {a|b<c $x<y$};')[0].text, 'a---b¡c $x<y$', 'Computer Modern in OT1');
    // (never inside maths: displayed, with text in it, or between \\( and \\[)
    for (const m of ['$\\displaystyle \\left.I\\right|_{1}<2$', '$a \\text{x|$b|c$}|e$', '\\(a|b\\)', '\\[a|b\\]']) {
      const t = native(`\\node {${m}};`)[0].text, u = native(`\\node[align=left] {${m} | c};`)[0].text;
      T.ok(t.includes('|') && !/---|¡|¿/.test(t), t); T.ok(/ --- c$/.test(u) && !/---|¡|¿/.test(u.slice(0, -5)), u);
    }
    T.eq(native('\\node {a|b<c};', '', '\\usepackage[T1]{fontenc}')[0].text, 'a|b<c');
    T.eq(native('\\node {a \\textless{} b};')[0].text, 'a < b');
  });

  T.test('a line of text is as tall as TeX\'s: letters, figures, formulas and their scripts', () => {
    const hd = (t) => { const e = TD.texLineHD(t, 10); return [Math.round(e.ht * 100) / 100, Math.round(e.dp * 100) / 100]; };
    for (const [t, h, d] of [['10', 6.44, 0], ['Yes', 6.83, 0], ['out', 6.15, 0], ['ping', 6.68, 1.94], ['50\\%', 7.5, 0.56], ['$x^2$', 8.14, 0], ['$x_1^2$', 8.14, 2.48], ['$f$', 6.95, 1.94], ['$a-b$', 6.94, 0.83], ['$\\{a\\}$', 7.5, 2.5], ['\\textbf{AB}', 6.86, 0]]) {
      const [a, b] = hd(t); T.ok(Math.abs(a - h) < 0.02 && Math.abs(b - d) < 0.02, `${t}: ${a}/${b}, TeX ${h}/${d}`);
    }
  });

  T.test('a polar point with a minus and a macro\'s length: the angle is negative, not the radius', () => {
    const L = native('\\def\\rad{2cm} \\draw (0,0) -- (-30:\\rad); \\draw (0,0) -- (-30:2cm);').filter((s) => s.type === 'line');
    T.eq(L.map((s) => [cm(s.x2), cm(s.y2)]), [[1.732, 1], [1.732, 1]]);
  });
}
