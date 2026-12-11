// Maths alphabets and text styles: the KaTeX font table, plus the LaTeX ones the engines lack (\mathbfit, \textsl,
// \textsc in KaTeX, \mathds, \mathbbm), drawn with stand-ins; declarations ({\bfseries …}) in prose; the export
// loads what they need and compiles.
const STYLES = ['mathrm', 'mathbf', 'mathsf', 'mathnormal', 'textbf', 'textsf', 'textrm', 'mathsfit', 'textnormal', 'boldsymbol', 'text',
  'bm', 'textup', 'textmd', 'mathit', 'mathtt', 'mathfrak', 'textit', 'texttt', 'mathcal', 'emph', 'mathscr', 'mathbb', 'Bbb', 'bold', 'frak',
  'mathbfit', 'mathds', 'mathbbm', 'textsl', 'textsc'];
const DECLS = ['bf', 'rm', 'sf', 'it', 'tt', 'cal', 'bfseries', 'itshape', 'em', 'slshape', 'scshape', 'ttfamily', 'sffamily', 'rmfamily', 'upshape', 'mdseries', 'normalfont'];

T.test('text styles: every style renders in both engines', async () => {
  const was = TD.math.engine;
  try {
    for (const e of ['katex', 'temml']) {
      TD.math.set(e);
      for (const c of STYLES) TD.math.render(`\\${c}{AB}`, { throwOnError: true });
      for (const c of DECLS) TD.math.render(`\\text{\\${c} AB}`.replace('\\text{\\cal AB}', '\\cal AB'), { throwOnError: true });
      TD.math.render('\\mathbfit{\\alpha x_1}', { throwOnError: true });
    }
  } finally { TD.math.set(was); await TD.math.whenReady(); }
});

T.test('text styles: declarations in prose style the rest of their group and write back as typed', () => {
  const src = 'a {\\bfseries b c} d {\\em e \\emph{f}} \\itshape g';
  const nodes = TD.prose.parse(src);
  T.eq(TD.prose.source(nodes, (t) => t), src, 'source round trip');
  const h = TD.textHtml(src);
  T.ok(/font-weight:bold[^']*'>b c</.test(h), 'bold group');
  T.ok(/font-style:italic[^']*'>e <span style='font-style:normal[^']*'>f</.test(h), '\\emph inside \\em is upright');
  T.ok(/font-style:italic[^']*'>g</.test(h), 'a top-level declaration runs to the end');
  T.ok(!/tx-warn/.test(TD.textHtml('\\bf x \\it y')), '\\bf and \\it are fine in text');
  T.ok(/tx-warn/.test(TD.textHtml('\\mathbfit{x}')), '\\mathbfit outside $…$ is flagged as maths');
});

const label = (text) => ({ type: 'text', x: 0, y: 0, text, tw: 0, size: 'normalsize', font: 'default', color: '#000000', id: 't' + text.length });

T.test('text styles: the export loads packages and defines \\mathbfit, \\mathsfit; it compiles', () => {
  const shapes = [label('$\\mathbfit{Ab0}\\,\\mathsfit{Ab0}\\,\\mathscr{L}\\,\\mathds{R}\\,\\mathbb{R}\\,\\bm{\\alpha}\\,\\text{\\bfseries x}\\,\\Bbb{Z}\\,\\frak{g}$ \\textsl{sl} \\textsc{Sc} {\\em e}')];
  const snip = TD.toTikz(shapes);
  for (const p of ['amsmath', 'amssymb', 'mathrsfs', 'dsfont', 'bm']) T.ok(snip.includes(`\\usepackage{${p}}`), 'requires ' + p);
  T.ok(/in the preamble, these lines:\n%\s+\\ifdefined\\mathbfit/.test(snip), 'snippet notes the \\mathbfit definition');
  const doc = TD.toTikz(shapes, { standalone: true });
  T.ok(doc.includes('\\DeclareMathAlphabet{\\mathsfit}'), 'standalone defines \\mathsfit');
  T.ok(!TD.toTikz([label('$x$')]).includes('amsmath'), 'plain maths needs nothing');
  T.tex('text-styles', doc);
});

T.test('text: \\\\ and \\newline in prose break the line in the preview, and the export gives the node align= for them', () => {
  const src = 'one \\\\ two \\\\[2pt] three\\newline four $\\begin{pmatrix}a\\\\b\\end{pmatrix}$ \\textbf{five \\\\ six}';
  T.eq(TD.prose.source(TD.prose.parse(src), (t) => t), src, 'written back as typed');
  const h = TD.textHtml(src);
  T.eq((h.match(/<br>/g) || []).length, 4, 'four breaks (not the one inside the matrix): ' + h.slice(0, 300));
  T.ok(!/\\\\|newline|\[2pt\]/.test(h.replace(/<annotation[\s\S]*?<\/annotation>/g, '').replace(/aria-label="[^"]*"/g, '')), 'none of them shown as typed');
  T.ok(/one<br>two<br>three<br>four/.test(h), 'the spaces round a break are LaTeX\'s to drop: ' + h.slice(0, 120));
  const one = TD.textBox('ab', { size: 'normalsize' }), two = TD.textBox('ab \\\\ ab', { size: 'normalsize' });
  T.ok(two.h > one.h * 1.8 && Math.abs(two.w - one.w) < 0.5, `two lines as wide as one: ${one.w}×${one.h} vs ${two.w}×${two.h}`);
  T.ok(TD.textBreaks('a \\\\ b') && TD.textBreaks('a\nb') && TD.textBreaks('a \\newline b'), 'a break, a new line or \\newline breaks');
  T.ok(!TD.textBreaks('$\\begin{matrix}a\\\\b\\end{matrix}$') && !TD.textBreaks('a \\textbackslash b'), 'a \\\\ in maths does not');
  const shapes = [label('one \\\\ two'), { ...label('$x$ \\\\[3pt] \\textbf{y}'), id: 'b', y: 60 }];
  const doc = TD.toTikz(shapes, { standalone: true });
  T.ok(/\\node\[align=center\] at [^{]*\{one \\\\ two\}/.test(doc), 'align=center for the break: ' + doc);
  T.tex('text-line-breaks', doc);
});

T.test('math rendering: Temml keeps the entire equation and every matrix cell', async () => {
  const was = TD.math.engine;
  try {
    TD.math.set('temml');
    const box = document.createElement('div');
    box.innerHTML = TD.math.render(String.raw`\displaystyle\int_0^\infty e^{-x^2}\,dx=\frac{\sqrt\pi}{2}`, { throwOnError: true });
    T.eq(box.querySelectorAll('.td-math > svg').length, 1, 'one complete viewport');
    T.ok(box.querySelector('path[data-c="3D"]'), 'equality sign after the integral is retained');
    T.ok(box.querySelector('g[data-mml-node="mfrac"]'), 'right-hand fraction is retained');
    box.innerHTML = TD.math.render(String.raw`\begin{pmatrix}a&b\\c&d\end{pmatrix}`, { throwOnError: true });
    T.eq(box.querySelectorAll('g[data-mml-node="mtd"]').length, 4, 'all matrix cells are retained');
    box.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;font:20px KaTeX_Main';
    document.body.append(box);
    try {
      const cells = [...box.querySelectorAll('g[data-mml-node="mtd"]')].map(cell => cell.getBoundingClientRect());
      T.ok(cells[1].left - cells[0].right > cells[0].width / 2, 'matrix columns retain their declared spacing');
      const fences = box.querySelectorAll('g[data-mml-node="math"] > g[data-mml-node="mrow"] > g[data-mml-node="mo"]');
      T.ok(fences[fences.length - 1].getBoundingClientRect().left >= Math.max(cells[1].right, cells[3].right), 'closing fence stays outside the cells');
    } finally { box.remove(); }
  } finally { TD.math.set(was); await TD.math.whenReady(); }
});

T.test('paragraph box: made narrower, it grows to take in the text it now wraps to, so its handles do too', () => {
  const T0 = TD.TYPES.text, s = T0.create({ x: 0, y: 0 }, TD.state.defaults);
  Object.assign(s, { id: 'para', text: 'A paragraph long enough to wrap onto several more lines when its box is made narrow.', tw: 400, th: 40, align: 'left', x: 200, y: 20 });
  const o = JSON.parse(JSON.stringify(s)), top = s.y - s.th / 2;
  T0.setHandle(s, 'e', { x: 0 + 90, y: 20 }, {}, o); // the right edge dragged in to 90px wide
  const L = TD.paraLayout(s), handles = T0.handles(s), lowest = Math.max(...handles.map((h) => h.y));
  T.ok(Math.abs(s.tw - 90) < 0.5, 'the width is what was dragged: ' + s.tw);
  T.ok(Math.abs(s.y - s.th / 2 - top) < 0.01, 'the top edge holds');
  T.ok(lowest >= L.f.y + 2 * L.p + L.b.h - 0.01, `the bottom handles reach the text's last line (${lowest} vs ${L.f.y + L.b.h})`);
  // dragging the bottom edge up past the text stops at it
  const o2 = JSON.parse(JSON.stringify(s));
  T0.setHandle(s, 's', { x: 50, y: top + 10 }, {}, o2);
  T.ok(Math.abs(s.th - o2.th) < 0.01, 'and it cannot be dragged shorter than its text');
});

T.test('text styles: \\text, \\mbox and the kerns \\, and \\! in prose draw as LaTeX does and write back as typed', () => {
  T.eq(TD.prose.html(TD.prose.parse('\\text{...} \\mbox{a b}')), '... a b', 'their argument as it is');
  const w = (t) => TD.textBox(t, { size: 10 }).w, em = 10;
  T.ok(Math.abs(w('Q5') - w('Q\\!5') - em / 6) < 0.05, `\\! is -1/6 em: ${w('Q5')} ${w('Q\\!5')}`);
  T.ok(Math.abs(w('Q\\,5') - w('Q5') - em / 6) < 0.05, `\\, is 1/6 em: ${w('Q\\,5')}`);
  T.eq(TD.proseUnheld('Q\\!5\\,x'), null, 'held');
  T.eq(TD.prose.source(TD.prose.parse('Q\\!5\\,x'), (x) => x), 'Q\\!5\\,x', 'written back');
});

T.test('text styles: size switches (\\small …) draw at their size, not as typed, and write back as typed', () => {
  const w = (t, size = 'normalsize') => TD.textBox(t, { size }).w;
  T.ok(Math.abs(w('\\small note') - w('note', 'small')) < 0.05, `a leading switch sizes the box: ${w('\\small note')} vs ${w('note', 'small')}`);
  T.ok(Math.abs(w('{\\small note}') - w('note', 'small')) < 0.05, 'and a group round all of it');
  T.ok(Math.abs(w('\\Large a \\\\ b') - w('a \\\\ b', 'Large')) < 0.05, 'over every line');
  T.ok(Math.abs(w('\\small note', 'footnotesize') - w('note', 'small')) < 0.05, '\\small is 9pt in any box');
  const mid = TD.textBox('a {\\small b} c', { size: 'footnotesize' });
  T.ok(!/small/.test(mid.html.replace(/<[^>]*>/g, '')), 'not shown as typed: ' + mid.html);
  T.ok(/font-size:calc\(var\(--txn,1\)\*0\.9em\)/.test(mid.html) && /--txn:1\.25;/.test(mid.css), 'mid-text: 9pt against the box\'s normalsize: ' + mid.css);
  T.ok(/font-size:0\.75em/.test(TD.prose.html(TD.prose.parse('a {\\large b {\\small c}}'))), 'a switch inside another is sized against that one');
  T.ok(Math.abs(w('a {\\tiny b}') - w('a {b}')) > 1, 'mid-text: narrower');
  T.eq(TD.prose.source(TD.prose.parse('a {\\small b} \\Large c'), (x) => x), 'a {\\small b} \\Large c', 'written back');
  T.eq(TD.proseUnheld('a {\\small b}'), null, 'held: an import with one draws as LaTeX does');
});

T.test('text styles: a group or command round a formula in text holds it ({$x$}, \\textbf{a $x$ b}), with no brace left over', () => {
  const plain = TD.textBox('{$x$}', { size: 10 }).html.replace(/<[^>]*>/g, '');
  T.ok(!/\}/.test(plain), 'no stray brace: ' + plain);
  const b = TD.textBox('\\textbf{a $x$ b}', { size: 10 }).html;
  T.ok(/font-weight:bold[^']*'>a <span[^>]*katex[\s\S]* b<\/span>/.test(b), 'the bold runs round the formula: ' + b.slice(0, 200));
  T.eq(TD.importLatex('\\begin{tikzpicture}\\node {\\small{$S$}};\\end{tikzpicture}').blocks.flatMap((x) => x.shapes)[0].text, '$S$', '\\small{…}: the size, and the text without its group');
});

T.test('text styles: a formula at a size whose MathML nests empty elements in a token (\\mathrel{\\perp\\!\\!\\!\\perp}) keeps the rest of the text out of it', () => {
  const src = 'a $X\\mathrel{\\perp\\!\\!\\!\\perp} Y$\nb $c$ d';
  for (const size of ['small', 'normalsize']) {
    const h = TD.textBox(src, { size, tw: 300 }).html, div = document.createElement('div');
    div.innerHTML = h;
    T.eq(div.querySelectorAll(':scope > div').length, 2, `${size}: both lines are lines`);
    T.ok(div.querySelectorAll(':scope > div')[1].textContent.startsWith('b'), `${size}: the second line is not held by the formula`);
    T.ok(!/<m[a-z]+\b[^<>]*\/>/.test(h), `${size}: no self-closed MathML element`);
  }
});

// TeX's quotes and dashes in a label's prose, as pdfLaTeX prints them in every font: ` and ' are ‘ ’ (don't is don’t;
// Palatino's and Times' own ' and ` are a straight quote and a grave accent), `` and '' are “ ”; a straight " is the
// font's own; maths keeps its prime
T.test("text: TeX's quotes and dashes are drawn as they print, in every font", () => {
  const shown = (text, font) => new DOMParser().parseFromString(TD.textBox(text, { size: 'normalsize', font }).html, 'text/html').body.textContent;
  for (const font of ['cmr', 'palatino', 'times', 'cmtt']) {
    T.eq(shown("``double'' `single' don't x--y---z", font), '“double” ‘single’ don’t x–y—z', font);
    T.eq(shown('"straight"', font), '"straight"', font + ': a straight " is left to the font');
  }
  T.ok(/<math|katex/.test(TD.textBox("$f'(x)$ isn't", { size: 'normalsize' }).html), 'maths still drawn');
  T.ok(!TD.textBox("$f'(x)$", { size: 'normalsize' }).html.includes('’'), "a prime in maths stays a prime");
});

T.test('text accents: \\\'{e}, \\"o, \\c c, \\ss … show as their letters in text, in a Document and in maths, and are written back as typed', async () => {
  const src = String.raw`Caf\'{e} \'e na\"{\i}ve \^{o}\`{a}\~n \={a}\.{z}\u{g}\v s\H{o}\r{a}\c{c}\k{a}\d{a}\b{a}\t{oo} \aa{} \o{} \ss{} \ae{} \l{} \'{}`;
  const want = 'Café é naïve ôàñ āżğšőåçąạa̱o͡o å ø ß æ ł ´';
  // canvas text: drawn as the letters, its source as typed
  const nodes = TD.prose.parse(src), shown = new DOMParser().parseFromString(`<p>${TD.prose.html(nodes)}</p>`, 'text/html').body.textContent;
  T.eq(shown.replace(/\s+/g, ' '), want, 'canvas text');
  T.eq(TD.prose.source(nodes, (t) => t), src, 'written back as typed');
  T.eq(TD.prose.html(TD.prose.parse(String.raw`\c{xy}`)), String.raw`\c{xy}`, 'what is not one letter is left as typed, not flagged');
  T.ok(TD.prose.textOk('c') && TD.prose.textOk('ss'), 'accents are text commands (not flagged as maths)');
  // a Document text block: the page shows the letters, the LaTeX keeps the commands
  TD.app.newDoc('Accents', null, null, [{ type: 'text', text: src }, { type: 'diagram', shapes: [] }]);
  TD.app.setMode('document');
  for (let k = 0; k < 50 && !document.querySelector('#docview .blk-text'); k++) await new Promise((r) => setTimeout(r, 100));
  T.eq(document.querySelector('#docview .blk-text').textContent.trim().replace(/\s+/g, ' '), want, 'Document text');
  T.ok(TD.docToLatex(TD.state.doc).includes(src), 'the document\'s LaTeX keeps them as typed');
  TD.app.setMode('diagram');
  // maths: in \text{…}, both engines draw each one (the ones an engine lacks as their letters); a file's own \d is its own
  const was = TD.math.engine;
  try {
    for (const e of ['katex', 'temml']) {
      TD.math.set(e);
      for (const c of [String.raw`\k{a}`, String.raw`\d{a}`, String.raw`\b{a}`, String.raw`\d{c}`, String.raw`\k{x}`, String.raw`\t{oo}`, String.raw`\l`, String.raw`\'{e}`, String.raw`\c{c}`]) {
        TD.math.render(`\\text{${c}}`, { throwOnError: true });
      }
      T.ok(TD.math.render(String.raw`\text{\l{} \L{}}`).includes('ł') && !TD.math.render(String.raw`\text{\l{}}`).includes('Ł'), `${e}: \\l is ł`);
      const own = TD.math.render(String.raw`\text{\k{a}}`);
      T.ok(!/[\u0300-\u036f]/.test(own), `${e}: \\k drawn with the engine's own pieces, no combining mark`);
      TD.math.useMacros(String.raw`\newcommand{\d}{\mathrm{d}}`);
      try { T.ok(!/raise|\.<\/|>\.</.test(TD.math.render(String.raw`\int f \d x`, { throwOnError: true })), `${e}: a file's own \\d is its own`); }
      finally { TD.math.useMacros(''); }
    }
  } finally { TD.math.set(was); await TD.math.whenReady(); }
});
