// Functions a picture declares (declare function={f(\x)=…;}) in plain TikZ: in coordinates, sizes and plots
// (src/domain/pgfplots-import.ts declareFunctions, read by src/domain/tikzimport.ts).
{
  const read = (body, opt) => TD.importLatex(`\\documentclass{article}\\usepackage{tikz}\\begin{document}\\begin{tikzpicture}[${opt}]\n${body}\n\\end{tikzpicture}\\end{document}`).blocks.flatMap((b) => b.shapes || []);

  T.test('declare function: used in coordinates and plots, one in another', () => {
    const s = read('\\draw (0,0) -- ({f(2)},{g(1)}); \\draw plot[domain=0:2, samples=3] (\\x,{g(\\x)});', 'declare function={f(\\x)=\\x^2; g(\\t)=f(\\t)+1;}');
    const l = s.find((x) => x.type === 'line'), p = s.find((x) => x.type === 'poly');
    T.ok(l && Math.abs(l.x2 - 160) < 0.01 && Math.abs(l.y2 + 80) < 0.01, JSON.stringify(s.map((x) => [x.type, x.issues])));
    T.eq(p.pts.map(([x, y]) => [Math.round(x / 40), Math.round(-y / 40)]), [[0, 1], [1, 2], [2, 5]], 'the plot');
  });

  T.test('declare function: one that calls itself ends, and what uses it is kept as code', () => {
    const t0 = performance.now();
    for (const f of ['f(\\x)=f(\\x);', 'f(\\x)=f(\\x)+f(\\x);', 'f(\\x)=g(\\x)+g(\\x); g(\\x)=f(\\x)*f(\\x);']) {
      const s = read('\\draw (0,0) -- ({f(1)},1);', `declare function={${f}}`);
      T.ok(s.some((x) => x.type === 'tikz' && (x.issues || []).length), f + ' ' + JSON.stringify(s.map((x) => [x.type, x.issues])));
    }
    T.ok(performance.now() - t0 < 2000, `${Math.round(performance.now() - t0)} ms`);
  });
}
