// Arrow tips TikZ has without arrows.meta (src/domain/tips.ts): stealth, latex, to, stealth', latex'. Sizes from
// pgfcorearrows.code.tex, drawings against pdflatex in tests/import-parity/tips-classic, automata-tips, graph-tips .tex
{
  const read = (body, opt = '', pre = '\\usepackage{tikz}') => TD.importLatex(`\\documentclass{article}${pre}\\begin{document}\\begin{tikzpicture}[${opt}]\n${body}\n\\end{tikzpicture}\\end{document}`).blocks.flatMap((b) => b.shapes || []).filter((s) => !(s.type === 'tikz' && s.kind === 'defs'));
  const tips = (body, opt, pre) => read(body, opt, pre).map((s) => [s.startTip, s.endTip].join());
  const PT = 1 / TD.PT_PER_PX, len = (kind, w) => { const q = [...TD.tip(kind, { x: 0, y: 0 }, { x: 1, y: 0 }, w * PT, '#000').svg.matchAll(/(-?[\d.]+),-?[\d.]+/g)].map((m) => +m[1]); return Math.round((Math.max(...q) - Math.min(...q)) / PT * 10) / 10; };

  T.test('stealth, latex and the curved ones are tips of their own, smaller than arrows.meta\'s', () => {
    T.eq(tips("\\draw[-stealth] (0,0) -- (1,0); \\draw[latex-{latex'}] (0,0) -- (1,0); \\draw[-stealth'] (0,0) -- (1,0); \\draw[{Stealth}-{Latex}] (0,0) -- (1,0);"), ['none,stealthc', 'latexc,latexp', 'none,stealthp', 'stealth,latex']);
    T.eq(tips('\\draw[->] (0,0) -- (1,0);', '>=stealth'), ['none,stealthc']); T.eq(tips('\\draw[->] (0,0) -- (1,0);', '>=Stealth'), ['none,stealth']);
    T.eq([len('stealthc', 0.4), len('stealth', 0.4), len('latexc', 0.8), len('latexp', 0.8)], [3.2, 4.8, 5.2, 5.2]);
  });

  T.test('-> is to, or To where the document loads arrows.meta (itself or through tikz-cd, circuitikz …)', () => {
    const one = (pre) => tips('\\draw[->] (0,0) -- (1,0);', '', pre)[0];
    T.eq(one('\\usepackage{tikz}'), 'none,toc'); T.eq(one('\\usepackage{tikz}\\usetikzlibrary{arrows,calc}'), 'none,toc');
    for (const pre of ['\\usepackage{tikz}\\usetikzlibrary{arrows.meta}', '\\usepackage{tikz}\\usepackage{tikz-cd}', '\\usepackage{circuitikz}', '\\usepackage{tikz}\\usetikzlibrary{cd}']) T.eq(one(pre), 'none,to', pre);
    T.eq(TD.importLatex('\\begin{tikzpicture}\\draw[->] (0,0) -- (1,0);\\end{tikzpicture}').blocks[0].shapes.at(-1).endTip, 'to', 'code on its own does not say');
  });

  T.test('they are written by TikZ\'s names, with the library each needs, and read back', () => {
    const line = (a, b) => ({ ...TD.TYPES.line.create({ x: 0, y: 0 }, {}), x1: 0, y1: 0, x2: 80, y2: 0, stroke: '#000000', startTip: a, endTip: b });
    const libs = (s) => (/\\usetikzlibrary\{([^}]*)\}/.exec(TD.toTikz([s], { standalone: true }))?.[1] || '').split(',').map((x) => x.trim()).filter((x) => /arrows/.test(x)).join();
    T.eq([libs(line('toc', 'stealthc')), libs(line('none', 'latexp')), libs(line('none', 'to')), libs(line('stealthp', 'latex')).split(',').sort().join()], ['', 'arrows', 'arrows.meta', 'arrows,arrows.meta']);
    for (const k of ['stealthc', 'latexc', 'toc', 'stealthp', 'latexp']) {
      const code = TD.toTikz([line(k, k)], { standalone: true });
      T.eq(TD.importLatex(code).blocks.flatMap((b) => b.shapes || []).filter((s) => s.type === 'line').map((s) => [s.startTip, s.endTip].join()), [`${k},${k}`], code);
    }
    T.ok(TD.TIPS.some(([k, n]) => k === 'stealthc' && n === 'Stealth, small'));
  });

  T.test('a curve ends where pgf ends it: its end moved back along it, its control points left', () => {
    const s = { ...TD.TYPES.curve.create({ x: 0, y: 0 }, {}), x1: 0, y1: 0, cx1: 40, cy1: 0, cx2: 80, cy2: 40, x2: 80, y2: 80, width: PT, stroke: '#000000', startTip: 'none', endTip: 'stealthc' };
    const d = /d="M([^"]+)"/.exec(TD.TYPES.curve.svg(s, { export: true }))[1].split(/[C ]/).map((p) => p.split(',').map(Number));
    T.eq(d.slice(0, 3), [[0, 0], [40, 0], [80, 40]]); T.ok(Math.abs(d[3][1] - (80 - 5 * 0.58 * PT)) < 0.02 && d[3][0] === 80, JSON.stringify(d));
  });

  T.test('automata, graphs and trees draw the tip they name', () => {
    const svg = (type, src) => TD.TYPES[type].svg({ ...TD.TYPES[type].create({ x: 0, y: 0 }, {}), src }, { export: true });
    const A = (gt) => svg('automata', `\\begin{tikzpicture}[->, >=${gt}]\\node[state] (a) {}; \\node[state] (b) at (2,0) {}; \\path (a) edge (b);\\end{tikzpicture}`);
    T.eq(new Set(['stealth', 'Stealth', 'latex', 'Latex', "stealth'", "latex'"].map(A)).size, 6);
    T.ok(/stroke-linejoin="round"\/>/.test(A("stealth'")));
    const F = (edge) => svg('forest', `\\begin{forest} for tree={edge={${edge}}} [a [b]] \\end{forest}`);
    T.eq(new Set(['-', '->', '-stealth', '-{Stealth}', '-latex'].map(F)).size, 5); T.eq(F('->, >=latex'), F('-latex')); T.eq(F('>=latex, ->'), F('-latex'));
  });
}
