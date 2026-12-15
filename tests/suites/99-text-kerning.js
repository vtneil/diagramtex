// Plain canvas text in Computer Modern is kerned as TeX kerns it (src/domain/shapes.ts kernText, with the tables of
// src/domain/katex-cm-kerns.ts): the widths are pdflatex's \hbox widths, pt. And two things that place blocks in
// LaTeX's picture: no stray space before a block's \begin, and tikz-cd's box round a to path.
{
  const K = 0.7113, wide = (t, st = {}) => (TD.textBox(t, { size: 'normalsize', font: 'default', ...st }).w - 2) * K;
  const near = (a, b, why) => T.ok(Math.abs(a - b) < 0.06, `${why}: ${a.toFixed(2)}pt, not ${b}pt`);

  T.test('text is as wide as TeX sets it: pairs that kern, at two sizes, bold and sans', async () => {
    await document.fonts.ready;
    for (const [t, w] of [['Web', 19.444], ['APAC', 27.917], ['AVATAR', 40.694], ['To', 11.389], ['we have', 34.444], ['Director', 36.028], ['Mobile', 29.722]]) near(wide(t), w, t);
    T.ok(Math.abs(wide('Web', { size: 'large' }) - 22.843) < 0.12, 'large');
    const bold = wide('AV', { bold: true }), apart = wide('A', { bold: true }) + wide('V', { bold: true }); T.ok(bold < apart - 0.9, `bold: ${bold} ${apart}`);
    T.ok(wide('AV', { font: 'cmss' }) <= wide('A', { font: 'cmss' }) + wide('V', { font: 'cmss' }), 'sans');
  });

  T.test('kerning keeps the text: markup, entities, other fonts and the document\'s own text', () => {
    const html = (t, st) => TD.textBox(t, { size: 'normalsize', font: 'default', ...st }).html, plain = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent; };
    T.eq(plain(html('We & <To> \\textbf{AV} at')), 'We & <To> AV at');
    T.ok(/letter-spacing:-0\.08333em/.test(html('We')), 'a kern is a letter\'s own space');
    T.ok(!/letter-spacing/.test(html('AV To We', { font: 'times' })), 'another font keeps its own spacing');
    T.ok(!/letter-spacing/.test(TD.textHtml('AV To We')), 'and so does text that is not on the canvas');
    T.ok(!/<script/i.test(html('<script>AVAVAV</script>')), 'not markup');
  });

  T.test('a block written with lines before its \\begin has no space there', () => {
    const src = '\\tikzset{\n  big/.style={\n    thick}\n}\n\\begin{tikzcd}\nA \\arrow[r] & B\n\\end{tikzcd}';
    const s = { ...TD.TYPES.cd.create({ x: 0, y: 0 }, {}), id: 'cd1', src }, code = TD.toTikz([s]);
    T.ok(/thick\}\n\s*\}%\n\s*\\begin\{tikzcd\}/.test(code), code);
    T.ok(/\{tikzcd\}\n\s*A/.test(code), 'nothing is added inside it');
    const once = { ...s, src: src.replace('}\n\\begin', '} % mine\n\\begin') };
    T.ok(/\} % mine\n/.test(TD.toTikz([once])), 'a comment there is kept');
  });

  T.test('tikz-cd: dots that end a cell are as wide as its LaTeX draws them', async () => {
    await document.fonts.ready;
    const w = (src) => TD.cdLayout({ ...TD.TYPES.cd.create({ x: 0, y: 0 }, {}), src: `\\begin{tikzcd}\n${src}\n\\end{tikzcd}` }).nodes[0].w * K;
    w('\\cdots & B'); await TD.math.whenReady();
    T.ok(Math.abs(w('\\cdots & B') - w('\\cdots b & B') + 1.667 + 4.292) < 0.2, `${w('\\cdots & B')} ${w('\\cdots b & B')}`);
  });
}
