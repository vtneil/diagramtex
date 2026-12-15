// Group plots (pgfplots' groupplots) as plots on the canvas: read as one plot a panel, in a group; written back as one
// groupplot while the panels stand as the library sets them, else as axes of their own (src/domain/panels.ts).
(function () {
  const { T, TD } = window;
  const doc = (body, pre = '\\usepgfplotslibrary{groupplots}\\pgfplotsset{compat=1.18}') => `\\documentclass{standalone}\\usepackage{pgfplots}${pre}\\begin{document}\\begin{tikzpicture}\n${body}\n\\end{tikzpicture}\\end{document}`;
  const shapesOf = (src) => TD.importLatex(src).blocks.flatMap((b) => b.shapes || []).filter((s) => !(s.type === 'tikz' && s.kind === 'defs'));
  const tex = (list, o = {}) => TD.toTikz(list, { standalone: true, ...o });
  const near = (a, b, why) => T.ok(Math.abs(a - b) < 0.6, `${why}: ${a} is not ${b}`);
  const FOUR = String.raw`\begin{groupplot}[group style={group name=my plots, group size=2 by 2, horizontal sep=1.6cm, vertical sep=1.2cm, xticklabels at=edge bottom}, width=5cm, height=4cm, xmin=0, xmax=3]
\nextgroupplot[title={One}, ylabel={$y$}] \addplot[blue, thick] coordinates {(0,0) (1,2) (3,1)};
\nextgroupplot[title={Two}] \addplot[red] coordinates {(0,1) (3,4)};
\nextgroupplot[xlabel={$t$}, ylabel={$y$}] \addplot[only marks] coordinates {(0,0) (2,2)};
\nextgroupplot[xlabel={$t$}, ymode=log] \addplot[domain=0.1:3] {x^2};
\end{groupplot}
\draw[->] (my plots c1r1.east) -- (my plots c2r1.west);`;

  T.test('plot panels: a groupplot comes in as editable plots in one group, its code kept until something changes', () => {
    const S = shapesOf(doc(FOUR)), P = S.filter((s) => s.type === 'plot');
    T.eq(S.filter((s) => s.type === 'tikz' && s.kind === 'code').length, 0, 'nothing kept as code');
    T.eq(P.map((p) => p.name), ['my plots c1r1', 'my plots c2r1', 'my plots c1r2', 'my plots c2r2']);
    T.eq([new Set(P.map((p) => p.g)).size, P[0].gname], [1, 'my plots'], 'one group, named as it is');
    T.ok(tex(S).includes(String.raw`\begin{groupplot}[group style={group name=my plots, group size=2 by 2, horizontal sep=1.6cm`), 'unchanged: as written');
    const G = TD.plotPanels.grid(P);
    T.eq([G.cols, G.rows, +(G.hsep / 40).toFixed(3), +(G.vsep / 40).toFixed(3), G.name], [2, 2, 1.6, 1.2, 'my plots']);
  });

  T.test('plot panels: changed, they are written as one groupplot that reads back the same', () => {
    const S = shapesOf(doc(FOUR)), P = S.filter((s) => s.type === 'plot');
    P[1].title = 'Second'; P[2].series[0].color = '#2e7d32';
    const out = tex(S);
    T.eq((out.match(/\\nextgroupplot/g) || []).length, 4); T.ok(!/\\begin\{axis\}/.test(out), out);
    T.ok(/\\usepgfplotslibrary\{[^}]*groupplots/.test(out), 'loads the library');
    T.ok(/group name=my plots, group size=2 by 2, horizontal sep=1\.6cm, vertical sep=1\.2cm/.test(out), out.slice(0, 900));
    T.ok(/\\begin\{groupplot\}\[[^]*?xmin=0,\s+xmax=3[^]*?\\nextgroupplot/.test(out), 'what all share is said once');
    const Q = shapesOf(out).filter((s) => s.type === 'plot');
    T.eq(Q.length, 4); T.eq(Q[1].title, 'Second');
    P.forEach((p, k) => { for (const f of ['x', 'y', 'w', 'h']) near(Q[k][f], p[f], `panel ${k + 1} ${f}`); });
    T.tex('plot-panels-edited', out);
  });

  T.test('plot panels: out of their places, with something else among them or ungrouped, they are axes of their own', () => {
    const S = () => { const L = shapesOf(doc(FOUR)); L.find((s) => s.type === 'plot').title = 'Changed'; return L; };
    const axes = (L) => [(tex(L).match(/\\begin\{axis\}/g) || []).length, /groupplot\}/.test(tex(L))];
    const a = S(); a.filter((s) => s.type === 'plot')[3].x += 12; T.eq(axes(a), [4, false], 'one moved');
    const b = S(); for (const s of b) delete s.g; T.eq(axes(b), [4, false], 'ungrouped');
    const c = S(), P = c.filter((s) => s.type === 'plot'); P[2].name = 'mine'; T.eq(axes(c), [4, false], 'a name the library would not give');
    T.tex('plot-panels-moved', tex(a));
    // every panel moved together: still one groupplot, placed by its first
    const d = S(); for (const s of d) if (s.type === 'plot') TD.translate(s, 80, -40);
    T.eq(axes(d), [0, true]); T.ok(/\\nextgroupplot\[\s+at=\{\(2cm,1cm\)\}/.test(tex(d)), tex(d).slice(0, 900));
  });

  T.test('plot panels: the grid needs one gap each way, full columns and a last row filled from the left', () => {
    const p = (x, y, w = 100, h = 80, name) => ({ x, y, w, h, name }), grid = (...L) => { const G = TD.plotPanels.grid(L); return G && [G.cols, G.rows, G.cells.length]; };
    T.eq(grid(p(0, 0), p(140, 0), p(0, 120)), [2, 2, 3], 'a short last row');
    T.eq(grid(p(0, 0), p(140, 0), p(140, 120)), null, 'a hole at its left');
    T.eq(grid(p(0, 0), p(140, 0), p(300, 0)), null, 'two gaps');
    T.eq(grid(p(0, 0), p(0, 0)), null, 'one over the other');
    T.eq(grid(p(0, 0, 100, 80), p(140, -20, 160, 120), p(0, 120), p(170, 150)), null, 'rows of their own gaps');
    T.eq(grid(p(0, 0, 100, 80), p(140, -20, 160, 120), p(0, 120), p(170, 140)), [2, 2, 4], 'each centred under the one above');
    const L = [p(0, 0), p(130, 0)];
    T.eq(TD.plotPanels.next(L, L[0], 'right'), { x: 260, y: 0 }, 'the same gap again'); T.eq(TD.plotPanels.next(L, L[1], 'below'), { x: 130, y: 120 });
  });

  T.test('plot panels: a group plot is placed by its own at=, and its edge labels stay off when one is changed', () => {
    const S = shapesOf(doc(String.raw`\begin{groupplot}[at={(2cm,1cm)}, group style={group size=1 by 2, x descriptions at=edge bottom, vertical sep=5pt}, height=3.5cm, width=6cm, xlabel=$t$]
\nextgroupplot \addplot coordinates {(0,0) (1,1)};
\nextgroupplot \addplot coordinates {(0,1) (1,0)};
\end{groupplot}`)), P = S.filter((s) => s.type === 'plot');
    near(P[0].x, 80, 'x'); near(P[0].y + P[0].h, -40, 'y');
    T.eq([!!P[0].xticklabelsNone, P[0].xlabel || '', P[1].xlabel], [true, '', '$t$']);
    P[0].title = 'Changed';
    const out = tex(S);
    T.ok(/group size=1 by 2, vertical sep=0\.1757cm/.test(out), out.slice(0, 700)); T.tex('plot-panels-tight', out);
  });
})();
