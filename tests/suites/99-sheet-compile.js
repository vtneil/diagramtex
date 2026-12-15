// Pages drawn in the app that LaTeX refused (2026-12-15, two cheat sheets): KaTeX's own commands (\argmax), a typed \\
// before a line break, quantikz's \ctrl{} with nothing in it; and the calc library asked for by text in parentheses
{
  const text = (id, t, extra = {}) => ({ ...TD.TYPES.text.create({ x: 0, y: 0 }, {}), id, text: t, size: 'footnotesize', ...extra });
  const page = (shapes) => {
    TD.app.newDoc('Sheet compile', null, null, null, { paper: 'a4', orient: 'portrait', w: 21, h: 29.7, mt: 1, mb: 1, ml: 1, mr: 1, font: 11 }, 'page', { pages: 1, shapes });
    return TD.texImages.collect(() => TD.pageToLatex(TD.state.doc, { engine: 'pdflatex' })).result;
  };

  T.test('sheet: KaTeX\'s own commands (\\argmax, \\R, \\Alpha) are provided, unless the file defines them', () => {
    const need = TD.lint.mathNeeds('$\\argmax_q \\mathbb{E}_p[\\log q] = \\argmin_q D$ in $\\R^n$, $\\Alpha$');
    for (const c of ['argmax', 'argmin', 'R', 'Alpha']) T.ok(need.defs.some((d) => d.startsWith(`\\providecommand{\\${c}}`)), c + ': ' + need.defs.join(' '));
    T.ok(need.pkgs.includes('amsmath') && need.pkgs.includes('amssymb'), need.pkgs.join());
    T.ok(!need.defs.some((d) => d.includes('{\\Re}')), 'not what is not used');
    const own = TD.lint.mathNeeds('$\\argmax_x f$', { macros: '\\DeclareMathOperator*{\\argmax}{argmax}' });
    T.ok(!own.defs.some((d) => d.includes('\\argmax')), 'the file\'s own \\argmax wins');
    T.ok(!TD.lint.mathNeeds('$\\Rightarrow \\Real$').defs.some((d) => /\{\\R\}/.test(d)), '\\R only as a whole name');
  });

  T.test('sheet: a typed \\\\ before a line break is one break, as the canvas draws it', () => {
    const tex = TD.toTikz([text('a', 'One$x$\\\\\nTwo\\\\ \nThree\nFour', { tw: 200 })]);
    T.ok(/One\$x\$ \\\\ Two \\\\ Three \\\\ Four/.test(tex), tex);
    T.ok(!/\\\\\s*\\\\/.test(tex), 'never two in a row: ' + tex);
    T.ok(/a \\\\ b/.test(TD.toTikz([text('b', 'a\\\\\nb')])), 'without a text width too');
    T.ok(/a \\\\ \\mbox\{\} \\\\ b/.test(TD.toTikz([text('c', 'a\n\nb')])), 'an empty line is still one');
  });

  T.test('sheet: quantikz\'s \\ctrl{} and \\octrl{} are written with a 0, the dot without a wire', () => {
    const src = '\\begin{quantikz}\n\\lstick{a} & \\ctrl[vertical wire=c]{1} & \\octrl{} \\\\\n\\lstick{b} & \\ctrl{} & \\octrl[open]{ } \n\\end{quantikz}';
    const tex = TD.toTikz([{ ...TD.TYPES.qc.create({ x: 0, y: 0 }, {}), id: 'q', src }]);
    T.ok(/\\octrl\{0\}/.test(tex) && /& \\ctrl\{0\}/.test(tex) && /\\octrl\[open\]\{0\}/.test(tex) && /\\ctrl\[vertical wire=c\]\{1\}/.test(tex), tex);
    T.tex('sheet-qc-lone-controls', TD.toTikz([{ ...TD.TYPES.qc.create({ x: 0, y: 0 }, {}), id: 'q', src }], { standalone: true }));
  });

  T.test('sheet: text in parentheses with maths in it asks for no calc library; a calc coordinate does', () => {
    const libs = (body) => TD.lint(`\\documentclass{article}\\usepackage{tikz}\\begin{document}\\begin{tikzpicture}${body}\\end{tikzpicture}\\end{document}`, { preview: false }).map((d) => d.msg).filter((m) => /calc/.test(m));
    T.eq(libs('\\node[text width=4cm] {\\textbf{Lagrange} ($\\min_x f(x)~\\text{s.t. }g(x)=0$)};'), []);
    for (const c of ['($(0,0)!.5!(1,1)$)', '($ (0,0) + (1,0) $)', '($2*(1,0)$)', '($.5*(1,0)$)', '(${2}*(1,0)$)'])
      T.eq(libs(`\\draw (0,0) -- ${c};`).length, 1, c);
  });

  T.test('sheet: a page with all of them compiles', () => {
    const qc = { ...TD.TYPES.qc.create({ x: 200, y: 300 }, {}), id: 'q', src: '\\begin{quantikz}\n\\lstick{a} & \\ctrl{1} & \\octrl{} \\\\\n\\lstick{b} & \\targ{} & \\ctrl{} \n\\end{quantikz}' };
    T.tex('sheet-page-all', page([text('m', '\\textbf{Max. likelihood} $\\displaystyle \\argmax_q\\mathbb{E}_p[\\log q]$ in $\\R$\\\\\nnext line ($\\min_x f(x)$)', { x: 200, y: 100, tw: 300 }), qc]));
  });
}
