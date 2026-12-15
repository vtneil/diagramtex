// A circuit's labels, voltages, currents and flows where circuitikz puts them, parts at the sizes \ctikzset and their
// own options set, mirror and invert, and symbols that stay upright (src/domain/circuit.ts). The numbers are pdfLaTeX's
// (TeX Live 2026, circuitikz 1.8.7), in cm: the anchors of the nodes a named part makes (qlabel, qvoltage, q-Vfrom …).
// Against pdflatex's drawing: tests/import-parity/circuit-*.tex
{
  const parse = (src) => { const r = TD.cz.parse(src); TD.cz.sizeAll(r.items, r.raw); return r; };
  const svgOf = (r) => TD.cz.itemsSvg(r.items, (x, y) => [x * 1000, -y * 1000], 1000, { st: { ...TD.cz.markStyle(r.raw), size: 'normalsize', font: 'default' } });
  const texts = (r) => [...svgOf(r).matchAll(/translate\(([\d.-]+),([\d.-]+)\)(?: rotate\([^)]*\))? scale/g)].map((m) => [+m[1] / 1000, -m[2] / 1000]);
  // (a text is drawn from its box's middle, which sits a little under its TeX box's, most for a letter like f)
  const at = (p, q, msg) => T.ok(p && Math.abs(p[0] - q[0]) < 0.02 && Math.abs(p[1] - q[1]) < 0.07, `${msg}: ${JSON.stringify(p)} vs ${JSON.stringify(q)}`);
  const all = (src, list) => { const t = texts(parse(src)); for (const [msg, q] of list) { const p = t.slice().sort((a, b) => Math.hypot(a[0] - q[0], a[1] - q[1]) - Math.hypot(b[0] - q[0], b[1] - q[1]))[0]; at(p, q, msg); } T.eq(t.length, list.length, 'every text drawn once'); };

  T.test('circuit: a part hangs by any side of its node box, as circuitikz measures it', () => {
    const at = (src, pre = '') => { const P = TD.cz.parse(`\\begin{tikzpicture}[node distance=1cm]${src}\\end{tikzpicture}`, { pre }), L = P.items; return TD.cz.anchorsOf(L[L.length - 1]); };
    const near = (got, x, y, why) => T.ok(got && Math.abs(got[0] - x) < 0.002 && Math.abs(got[1] - y) < 0.002, `${why}: ${got}`);
    near(at('\\node[and port] (a) {}; \\node[xor port, right=of a] (b) {};', '\\ctikzset{logic ports=ieee}').west, 2.0812, 0, 'an IEEE gate beside another');
    near(at('\\node[flipflop D] (a) {}; \\node[flipflop JK, right=of a] (b) {};').west, 1.84, 0, 'a flip-flop\'s box is inside its pins');
    near(at('\\node[triode, anchor=north west] at (0,0) {};')['north west'], 0, 0, 'a valve');
    near(at('\\node[fd op amp] at (0,0) {};').east, 0.833, 0, 'a box off its middle');
  });

  T.test('circuit marks: labels, voltages, currents and flows where LaTeX puts them, level and on a slope', () => {
    all('\\draw (0,0) to[R, l=$R$, a=$a$, i=$i$] (3,0);', [['label', [1.5, 0.4288]], ['annotation', [1.5, -0.4986]], ['current', [2.53, 0.2401]]]);
    all('\\draw (0,0) to[R, v=$v$, f=$f$] (3,0);', [['voltage', [1.5, -0.6115]], ['flow', [2.53, 0.5604]]]);
    all('\\draw (0,0) to[R, l=$R$, v=$v$, i=$i$] (3,3);', [['label', [1.1849, 1.8151]], ['voltage', [1.993, 1.0228]], ['current', [2.2633, 2.6881]]]);
  });

  T.test('circuit marks: sizes from \\ctikzset move the marks too, and only what they name', () => {
    const r = parse('\\ctikzset{resistors/scale=0.5}\n\\draw (0,0) to[R, l=$R$, v=$v$, i=$i$] (3,0) to[C] (6,0);');
    const t = texts(r);
    at(t.find((p) => p[1] > 0.28), [1.5, 0.3133], 'label'); at(t.find((p) => p[1] < 0), [1.5, -0.3822], 'voltage'); at(t.find((p) => p[0] > 2), [2.39, 0.2401], 'current');
    const R = r.items[0], C = r.items[1], A = TD.cz.voltageArc(R);
    T.ok(Math.abs(A.p0[0] + 1.5 - 0.65375) < 0.002 && Math.abs(A.p0[1] + 0.056) < 0.002, `Vfrom: ${A.p0}`);
    T.ok(R.z && R.z.x === 0.5 && !C.z, `the resistor alone: ${JSON.stringify([R.z, C.z])}`);
    // a setting between two parts is the second's alone, and the first keeps its size when all are sized again
    const two = parse('\\draw (0,0) to[D] (3,0);\n\\ctikzset{diodes/scale=0.5}\n\\draw (3,0) to[D] (6,0);');
    T.eq(two.items.map((it) => (it.z ? it.z.x : 1)), [1, 0.5], 'from where it is set');
    const back = parse(TD.cz.code(two.items, two.raw));
    T.eq(back.items.map((it) => (it.z ? it.z.x : 1)), [1, 0.5], 'and written so');
  });

  T.test('circuit marks: mirror turns a part over its path, invert turns it round', () => {
    // a Zener's hook and an LED's arrows say which side is up, its bar which way it points
    const ink = (o) => { const s = svgOf(parse(`\\draw (0,0) to[leD${o}] (3,0);`)), p = [...s.matchAll(/[ML ](-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1] / 1000, -m[2] / 1000]).filter((q) => q[0] > 1 && q[0] < 2); return { up: Math.max(...p.map((q) => q[1])), down: -Math.min(...p.map((q) => q[1])) }; };
    const plain = ink(''), mirror = ink(', mirror'), invert = ink(', invert'), both = ink(', invert, mirror');
    T.ok(plain.up > plain.down + 0.1, 'the arrows above'); T.ok(mirror.down > mirror.up + 0.1, 'mirror: below');
    T.ok(invert.up > invert.down + 0.1, 'invert: above'); T.ok(both.down > both.up + 0.1, 'both: below');
    T.ok(/to\[D, invert\]/.test(TD.cz.code(parse('\\draw (0,0) to[D, invert] (3,0);').items, '')), 'written back as it was');
  });

  T.test('circuit marks: text and symbols inside blocks stay upright, whichever way the path runs', () => {
    const t = (to) => texts(parse(`\\draw (0,0) to[twoport, t=$T$] ${to};`));
    T.eq(t('(3,0)').length, 1); at(t('(0,3)')[0], [0, 1.5], 'in the middle, going up'); at(t('(-3,0)')[0], [-1.5, 0], 'and back');
    const rot = (to) => /rotate\((-?[\d.]+)\)/.exec(svgOf(parse(`\\draw (0,0) to[twoport, t=$T$] ${to};`)));
    T.ok(!rot('(0,3)') || +rot('(0,3)')[1] === 0, 'not turned');
  });

  T.test('circuit marks: a circuit of wires and text alone is a Circuit block, short unit names are written in full', () => {
    const sh = TD.importLatex('\\documentclass{article}\\usepackage{circuitikz}\\begin{document}\\begin{circuitikz}\\draw (0,0) to[short, o-o] (2,0) node[right]{$b$};\\end{circuitikz}\\end{document}').blocks.flatMap((b) => b.shapes || []).filter((s) => s.kind !== 'defs');
    T.eq(sh.map((s) => s.type), ['cz']);
    const q = TD.importLatex('\\documentclass{article}\\usepackage[siunitx]{circuitikz}\\begin{document}\\begin{circuitikz}\\draw (0,0) to[R, l=3.3<\\kohm>] (3,0);\\end{circuitikz}\\end{document}').blocks.flatMap((b) => b.shapes || []).find((s) => s.type === 'cz');
    T.eq(q.items[0].l, '$\\SI{3.3}{\\kohm}$', 'the source keeps the name');
    const svg = svgOf({ items: q.items, raw: q.raw });
    T.ok(/k/.test(svg) && !/kohm/.test(svg.replace(/aria-label="[^"]*"/g, '')), 'drawn as kΩ');
  });

  T.test('circuit marks: a size from a file that is not a number draws nothing of its own', () => {
    const r = parse('\\draw (0,0) to[R, l=$R$, v=$v$, i=$i$] (3,0);'), bad = '1"/><img src=x onerror=alert(1)>';
    r.items[0].z = { x: bad, y: bad, t: bad, n: bad, p: bad, d: bad };
    let s = ''; try { s = svgOf(r); } catch { /* nothing drawn */ }
    T.ok(!/<img|onerror/.test(s), 'no markup from it');
  });
}
{
  T.test('circuit marks: \\ctikzset in the preamble sets the circuits, and MOS transistors their arrows', () => {
    const pre = '\\usepackage{circuitikz}\n\\newcommand\\big{\\ctikzset{resistors/scale=3}}\n% \\ctikzset{capacitors/scale=3}\n\\ctikzset{resistors/scale=0.5,\n  tripoles/mos style/arrows}\n';
    const q = TD.importLatex(`\\documentclass{article}\n${pre}\\begin{document}\n\\begin{circuitikz}\\draw (0,0) to[R] (3,0) to[C] (6,0) node[nmos]{} (9,0) node[nmos, noarrowmos]{} (12,0) node[npn]{};\\end{circuitikz}\n\\end{document}`).blocks.flatMap((b) => b.shapes || []).find((s) => s.type === 'cz');
    T.eq(q.items.filter((it) => it.part !== 'short').map((it) => [it.part, it.z || null]), [['res:us', { x: 0.5, y: 0.5 }], ['cap:iec', null], ['trans:nmos', { a: 1 }], ['trans:nmos', null], ['trans:npn', null]], 'the settings run, not the ones a macro holds or a comment');
    T.ok(/\\ctikzset\{resistors\/scale=0\.5/.test(TD.toTikz([q], { standalone: true })), 'and go out with the circuit');
  });
}
