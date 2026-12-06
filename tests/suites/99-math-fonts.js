// A file's math font (page.mathFont, src/core/doc-fonts.ts): what LaTeX loads for it beside each text font and with each
// engine, and what formulas are drawn by and in here (src/domain/mathengine.ts, src/domain/mathml-svg.ts).
{
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const label = (id, x, text) => ({ ...TD.TYPES.text.create({ x, y: 0 }, TD.state.defaults), id, x, y: 0, text });
  const MATH = 'Label $x^2_i\\boldsymbol{x\\alpha}\\mathbf{B}\\mathrm{kg}\\sin 12\\,\\mathcal{C}\\mathbb{R}\\mathfrak{g}$ $\\mathscr{L}\\mathds{1}\\bm{y}\\mathsf{s}\\mathtt{t}\\int\\Gamma\\hbar\\leqslant$';
  const docOf = (family, mathFont, math = MATH) => ({ name: 'math fonts', kind: 'classic', page: { ...TD.PAGE_DEFAULT, family, mathFont }, blocks: [
    { type: 'text', text: 'Some text with $\\int_0^1 x\\,dx = \\sin 12$, $\\hbar$ and $\\bm{v}$.' }, { type: 'diagram', shapes: [label('a', 0, math)] }] });
  const PKG = { times: 'newtxmath', palatino: 'newpxmath', sans: 'newtxsf' };
  const openBoard = (shapes) => TD.app.newDoc('math font', shapes, null, null, null, 'board');
  // the picture of the board's first label, made
  const drawn = async () => { for (let i = 0; i < 400 && (TD.math.pending || !document.querySelector('#canvas image.svg-label, svg image.svg-label')); i++) await wait(25); await TD.math.whenReady(); TD.app.render(); };
  const setFont = async (key) => {
    const s = document.querySelector('#props select[data-mathfont]');
    s.value = key; s.dispatchEvent(new Event('change', { bubbles: true }));
    await drawn();
  };

  for (const engine of ['pdflatex', 'xelatex']) T.test(`math fonts: each beside each text font compiles with ${engine}`, () => {
    for (const family of ['cm', 'lm', 'times', 'palatino', 'helvetica', 'kinnari']) for (const math of ['cm', 'times', 'palatino', 'sans']) {
      const tex = TD.docToLatex(docOf(family, math), { engine });
      const own = PKG[math];
      for (const pkg of Object.values(PKG)) T.eq(new RegExp(`\\{${pkg}\\}`).test(tex), pkg === own, `${family} with ${math}: ${pkg}\n${tex}`);
      if (engine === 'xelatex' && own) T.ok(tex.indexOf(own) < tex.indexOf('[no-math]{fontspec}'), `${family} with ${math}: before fontspec, which leaves it alone\n${tex}`);
      T.tex(`math-font-${family}-${math}-${engine}`, tex, null, engine);
    }
  });

  // the in-browser engines have only the bundle's files (scripts/tex-bundle.mjs): each maths alphabet at each size
  // (newtxmath's \\mathit at \\small is OT1/ntxtlf/m/it/9, which the symbol fonts never open)
  for (const engine of ['pdflatex', 'xelatex']) T.test(`math fonts: every maths alphabet at every size compiles with the in-browser ${engine}`, async () => {
    const s = await TD.texEngine.support(engine);
    if (!s.ok) return; // no bundle on this site (made locally by scripts/tex-bundle.mjs)
    // the bundles made before their font documents used the maths alphabets (tex-2026-01113a82ec10) haven't these faces
    const made = await fetch(`tex/bundle/${engine === 'xelatex' ? 'xetex' : 'pdftex'}/manifest.json`).then((r) => r.json());
    if (['2026-b593a28dbac5', '2026-aecf30b2e982'].includes(made.version)) return;
    const ALPHA ='Ab $\\mathit{n}\\mathrm{d}\\mathsf{s}\\mathtt{t}\\mathbf{B}\\mathnormal{v}\\operatorname{tr}\\text{w}\\boldsymbol{\\alpha}\\mathcal{C}\\mathbb{R}x^{\\mathit{i}}$';
    const shapes = ['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Huge'].flatMap((size, i) => [false, true].map((bold) => ({ ...label(`a${i}${bold}`, i * 30, ALPHA), y: bold ? 40 : 0, size, bold })));
    for (const family of ['cm', 'times', 'palatino', 'helvetica']) for (const math of ['times', 'palatino', 'sans']) {
      const tex = TD.pageToLatex({ name: 'p', kind: 'page', page: { ...TD.PAGE_DEFAULT, family, mathFont: math }, sheet: { pages: 1, shapes } }, { engine });
      const r = await TD.texEngine.compile(tex, {}, { engine });
      T.ok(r.ok, `${family} text, ${math} maths: ` + r.errors.map((e) => e.line + ': ' + e.message).join('\n'));
    }
  });

  T.test('math fonts: no choice of one is the text font\'s own; Computer Modern writes what it always did', () => {
    for (const engine of ['pdflatex', 'xelatex']) for (const [family, own] of [['cm', 'cm'], ['lm', 'cm'], ['times', 'times'], ['palatino', 'palatino'], ['helvetica', 'cm'], ['kinnari', 'cm']]) {
      const none = TD.docToLatex(docOf(family), { engine });
      T.eq(TD.docToLatex(docOf(family, own), { engine }), none, `${family} with ${own}`);
      T.eq(TD.docToLatex(docOf(family, 'nonsense'), { engine }), none, `${family} with an unknown one`);
      T.eq([none.includes('bmmax'), none.includes('[no-math]{fontspec}')], own === 'cm' ? [false, false] : [true, engine === 'xelatex'], `${family}: the maths font's lines\n${none}`);
    }
  });

  T.test('math fonts: digits and words are in the maths font, with both engines and whatever the text', () => {
    // LaTeX stops with an error when the family of \\sin and 12 is another
    const check = { times: 'ntx-', palatino: 'zpl-', sans: 'qhv' };
    for (const engine of ['pdflatex', 'xelatex']) for (const family of ['cm', 'times', 'palatino']) for (const [math, name] of Object.entries(check)) {
      const tex = TD.docToLatex(docOf(family, math), { engine }).replace('\\begin{document}', `\\begin{document}\n$x$\\ExplSyntaxOn\\exp_args:Ne\\str_if_in:nnF{\\fontname\\textfont0}{${name}}{\\errmessage{Digits~are~in~\\fontname\\textfont0}}\\ExplSyntaxOff\n`);
      T.tex(`math-font-digits-${family}-${math}-${engine}`, tex, null, engine);
    }
  });

  T.test('math fonts: a page and a whiteboard write theirs; a snippet only names it', () => {
    const page = TD.pageToLatex({ name: 'p', kind: 'page', page: { ...TD.PAGE_DEFAULT, mathFont: 'sans' }, sheet: { pages: 1, shapes: [label('a', 100, MATH)] } });
    T.ok(page.includes('\\usepackage{newtxsf}'), page);
    T.tex('math-font-page-sans', page);
    const id = openBoard([label('a', 0, MATH)]);
    try {
      TD.state.doc.page = { ...TD.state.doc.page, mathFont: 'times' };
      for (const engine of ['pdflatex', 'xelatex']) {
        const alone = TD.toTikz(TD.state.doc.shapes, { standalone: true, engine });
        T.ok(alone.indexOf('{amsmath, amssymb}') < alone.indexOf('{newtxmath}') && alone.includes('{newtxmath}'), alone);
        T.tex(`math-font-board-times-${engine}`, alone, null, engine);
      }
      const snippet = TD.toTikz(TD.state.doc.shapes);
      T.ok(/^% Note: The math font here is Times: your document needs \\usepackage\{newtxmath\} to match\.$/m.test(snippet) && !/^% Requires:.*newtx/m.test(snippet), snippet);
      TD.state.doc.page = { ...TD.state.doc.page, mathFont: undefined };
      T.ok(!TD.toTikz(TD.state.doc.shapes).includes('math font'), 'Computer Modern: nothing said');
    } finally { TD.app.cmd.docAction?.('del', id); }
  });

  T.test('math fonts: a whiteboard\'s formulas are drawn in it (Times and Palatino by KaTeX, Sans by Temml), with an undo step each, and KaTeX comes back', async () => {
    const was = TD.math.engine;
    TD.math.set('katex');
    const id = openBoard([label('a', 0, '$\\int x\\hbar\\mathbb{R}\\mathfrak{g}\\leftrightharpoons$')]);
    try {
      await drawn();
      T.eq([TD.math.engine, TD.math.font], ['katex', 'cm'], 'Computer Modern');
      const pictures = new Set(), box = {};
      for (const key of ['times', 'palatino', 'sans']) {
        await setFont(key);
        T.eq([TD.state.doc.page.mathFont, TD.math.engine, TD.math.font], [key, key === 'sans' ? 'temml' : 'katex', key], key);
        const svg = TD.textSvg('$\\int x\\hbar\\mathbb{R}\\mathfrak{g}\\leftrightharpoons$', { size: 'normalsize', font: 'default' }, '#000000', 0, 0, { export: true });
        T.ok(!/Computer Modern|KaTeX_|temml-error|katex-error|<text/.test(atob((/base64,([^"]+)"/.exec(svg) || [])[1] || '')), key + ': every symbol in the font');
        pictures.add(svg);
        if (key !== 'sans') continue; // KaTeX's placement: the next tests
        // accents and primes sit as they do in Computer Modern (bars and double primes have their own glyphs in MathJax's
        // other fonts, and \\vec's arrow its own place): sizes in em, from the formula's viewport
        const size = (tex) => { const m = /<svg[^>]*?width="([\d.]+)em"[^>]*?height="([\d.]+)em"/.exec(TD.math.synchronous(() => TD.math.render(tex))); return [+m[1], +m[2]]; };
        T.ok(size('\\bar f')[1] < size('\\hat f')[1] * 1.12 && size('\\bar f')[0] < size('f')[0] + 0.12, `${key}: \\bar f ${size('\\bar f')} beside \\hat f ${size('\\hat f')}`);
        T.ok(Math.abs(size("f''")[1] - size("f'")[1]) < 0.06 && Math.abs(size("f''^2")[1] - size("f'^2")[1]) < 0.06, `${key}: f'' ${size("f''")} beside f' ${size("f'")}`);
        T.ok(size('\\vec v')[0] < size('v')[0] + 0.12, `${key}: \\vec v ${size('\\vec v')} beside v ${size('v')}`);
      }
      T.eq(pictures.size, 3, 'three different drawings');
      const k = document.querySelector('#engineBox [data-engine="katex"]'), t = document.querySelector('#engineBox [data-engine="temml"]');
      T.ok(k.disabled && t.classList.contains('on') && !k.classList.contains('on'), 'the switch shows Temml, and KaTeX can\'t be picked');
      T.ok(localStorage.getItem('diagramtex.engine') !== 'temml', 'the choice for other files is kept');
      TD.math.set('katex');
      T.eq(TD.math.engine, 'temml', 'nor set');
      for (const [key, font] of [['palatino', 'palatino'], ['times', 'times'], [undefined, 'cm']]) {
        TD.app.cmd.undo(); await drawn();
        T.eq([TD.state.doc.page.mathFont, TD.math.font], [key, font], 'undone to ' + font);
      }
      T.eq(TD.math.engine, 'katex', 'KaTeX again');
      TD.app.cmd.redo(); await drawn();
      T.eq([TD.math.engine, TD.math.font], ['katex', 'times'], 'redone');
      // Quick is no file's
      TD.app.cmd.setQuick(true);
      T.eq([TD.math.engine, TD.math.font], ['katex', 'cm'], 'Quick: the renderer chosen');
      TD.app.cmd.setQuick(false); await drawn();
      T.eq([TD.math.engine, TD.math.font], ['katex', 'times'], 'and the file\'s again');
      // another file
      const other = openBoard([label('b', 0, '$y$')]); await drawn();
      T.eq([TD.math.engine, TD.math.font], ['katex', 'cm'], 'another file: the renderer chosen');
      TD.app.cmd.docAction?.('del', other);
    } finally { TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
  });

  // widths in pt at 10pt from \hbox{$…$} in pdfLaTeX with the package (scripts/generate-math-font-katex.py's preamble), beside
  // Computer Modern text and beside the package's own (newtxtext, newpxtext): Times, Times with Termes text, Palatino,
  // Palatino with Pagella text. A size command first: the formula at that size (\tiny maths is 5.5pt in both packages)
  const WIDTHS = [
        ["a+b=c", 38.6747, 38.6747, 38.81972, 38.81972],
        ["\\alpha\\beta\\gamma\\leq\\int f\\,dx", 56.80356, 56.80356, 59.66858, 59.66858],
        ["\\mathbb{R}\\times\\mathcal{C}", 24.6643, 24.6643, 25.68431, 25.68431],
        ["\\sin\\theta+\\cos\\phi", 50.16754, 50.16754, 55.37752, 55.37752],
        ["x_i^2+y_j", 29.48097, 29.48097, 30.08968, 30.08968],
        ["\\frac{a}{b}", 7.03548, 7.03548, 6.29819, 6.29819],
        ["\\sum_{i=1}^n x_i", 29.04266, 29.04266, 30.53708, 30.53708],
        ["\\left(\\frac{1}{2}\\right)", 15.16995, 15.16995, 14.32996, 14.32996],
        ["\\mathbf{X}\\mathit{n}\\mathrm{d}", 17.22, 17.22, 18.34, 18.34],
        ["\\int f", 15.22661, 15.22661, 16.15659, 16.15659],
        ["\\scriptstyle i=1", 10.92442, 10.92442, 11.14708, 11.14708],
        ["\\scriptstyle b", 4.52599, 4.52599, 3.81789, 3.81789],
        ["\\displaystyle\\int", 11.79999, 11.79999, 12.42, 12.42],
        ["\\int_0^1", 11.42998, 11.42998, 11.80998, 11.80998],
        ["\\tiny a_b+c", 17.66504, 17.66504, 15.00581, 15.00581],
        ["\\tiny x^{2}_{i}", 7.05873, 7.05873, 6.44, 6.44],
        ["\\scriptsize a_b+c", 20.8221, 20.8221, 18.81186, 18.81186],
        ["\\scriptsize\\frac{x}{y}", 6.20872, 6.20872, 5.69998, 5.69998],
        ["\\footnotesize x_{i_j}", 10.76222, 10.76222, 9.76457, 9.76457],
        ["\\small x^2_{i}", 8.23248, 8.23248, 9.36998, 9.36998],
        ["\\large a_b", 12.03679, 12.03679, 11.27039, 11.27039],
        ["\\Large a_b", 14.31049, 14.31049, 13.39307, 13.39307],
        ["x_{\\sqrt{y}}", 14.81027, 14.81027, 15.88197, 15.88197],
        ["x_{\\text{max}}", 19.99701, 17.81058, 20.85701, 19.96268],
        ["\\text{ok }x", 18.53612, 17.42497, 19.41113, 19.31998],
        ["\\scriptsize x_{\\text{max}}", 17.10457, 14.11009, 17.05347, 15.03249],
        ["\\sqrt{y}", 12.24998, 12.24998, 13.39998, 13.39998],
        ["\\sqrt{\\frac{a}{b}}", 14.35547, 14.35547, 14.00818, 14.00818],
        ["\\displaystyle\\sqrt{\\frac{a}{b}}", 17.46997, 17.46997, 17.69998, 17.69998],
        ["\\sqrt{\\rule{1pt}{1.6em}}", 9.23999, 9.23999, 9.68, 9.68],
        ["\\sqrt{\\rule{1pt}{2.2em}}", 10.45999, 10.45999, 10.95999, 10.95999],
        ["\\sqrt{\\rule{1pt}{2.8em}}", 9.99998, 9.99998, 10.48, 10.48],
        ["\\sqrt{\\rule{1pt}{4em}}", 10.39, 10.39, 10.89, 10.89],
        ["\\tiny\\sqrt{x}", 7.67522, 7.67522, 7.26, 7.26],
        // the package's glyphs where Computer Modern's had been (<, ⊗) and the commands TeX builds of two (⟶, ↦, \bowtie)
        ["a<b>c", 39.78578, 39.78578, 40.79082, 40.79082],
        ["x\\otimes y", 21.54929, 21.54929, 22.9343, 22.9343],
        ["a\\longrightarrow b", 31.87653, 31.87653, 32.11322, 32.11322],
        ["x\\mapsto y", 25.94037, 25.94037, 28.12538, 28.12538],
        ["a\\ldots b", 26.26645, 26.26645, 25.72646, 25.72646],
        ["a\\bowtie b", 23.89655, 23.89655, 23.45323, 23.45323],
        ["\\cong", 6.95999, 6.95999, 7.32999, 7.32999],
        ["a\\neq b", 23.02539, 23.02539, 22.8154, 22.8154],
        ["x\\notin A", 22.83037, 22.83037, 24.5154, 24.5154],
        // operators side by side, a limit on a display integral, italic corrections and kerns in the upright letters
        ["\\iint\\iiint", 24.7066, 24.7066, 25.92662, 25.92662],
        ["\\displaystyle\\int_0", 9.84999, 9.84999, 10.15, 10.15],
        ["\\Pi\\Sigma", 14.30997, 14.30997, 14.87999, 14.87999],
        ["\\mathrm{AV}", 13.14, 13.14, 13.59999, 13.59999],
        // delimiters: sized, stretched (the bar's width), mathtools' rcases
        ["\\big(\\Big(\\bigg(\\Bigg(", 17.99995, 17.99995, 18.94995, 18.94995],
        ["\\left|\\rule{0pt}{3em}\\right|", 4.63998, 4.63998, 4.88, 4.88],
        ["\\begin{rcases}a&x\\\\b&y\\end{rcases}", 28.34998, 28.34998, 27.97998, 27.97998],
        ["\\vec{a}", 5.5, 5.5, 5.34, 5.34],
  ];
  // heights and depths in pt at 10pt, as WIDTHS (pdfLaTeX's \ht and \dp): Times, then Palatino
  const HEIGHTS = [
        ["\\vec{a}", 7.56999, 0.09999, 8.18, 0.09499],
        ["\\cong", 5.10999, 0, 5.37999, 0],
        ["a\\neq b", 6.75, 0.46999, 7.23499, 0.61499],
        ["\\displaystyle\\int_0", 13.60498, 8.93219, 14.32999, 9.42099],
        ["\\big(\\Big(\\bigg(\\Bigg(", 17.60999, 12.47, 18.54749, 13.1275],
        ["\\left|\\rule{0pt}{3em}\\right|", 30.00005, 24.43001, 30.00005, 22.56998],
        ["\\begin{rcases}a&x\\\\b&y\\end{rcases}", 17.60999, 12.47, 16.20999, 10.79001],
        ["\\left[\\rule[-30pt]{0pt}{60pt}\\right]", 35.56999, 30.43001, 34.30995, 30],
  ];
  // the ink of a parenthesis stretched to 60pt, in pt: pdfLaTeX's at 1000 dpi (its pieces stacked to 64.88pt and 62.02pt)
  const TALL = { times: 64.90, palatino: 62.08 };
  for (const [col, key] of [[1, 'times'], [3, 'palatino']]) T.test(`math fonts: KaTeX draws ${key} as wide as pdfLaTeX sets it (the package's sizes, designs, italic corrections, kerns and radicals; \\text in the text's font)`, async () => {
    const was = TD.math.engine;
    TD.math.set('katex');
    const id = openBoard([label('a', 0, '$x$')]);
    try {
      await setFont(key);
      T.eq([TD.math.engine, TD.math.font], ['katex', key]);
      const box = document.createElement('div');
      document.body.append(box);
      try {
        // Computer Modern text (the label's: \text in cmr at LaTeX's size for it), then the package's own text
        for (const [own, at] of [[false, col], [true, col + 1]]) {
          // at 1000px, so a browser that puts each glyph on a whole pixel (Chromium on Linux) is still within 0.3%
          box.style.cssText = 'position:absolute;left:-99999px;font-size:1000px;white-space:nowrap;' + (own ? TD.textInMaths(key, TD.FONTS.find((f) => f[0] === key)[2]) : '');
          for (const row of WIDTHS) {
            const tex = row[0], pt = row[at];
            if (own && row[col] === pt) continue; // no text in it
            box.innerHTML = TD.math.synchronous(() => TD.math.render(tex));
            const k = box.querySelector(`.katex.td-${key} .katex-html`);
            const w = k ? k.getBoundingClientRect().width / parseFloat(getComputedStyle(box.querySelector('.katex')).fontSize) * 10 : NaN;
            T.ok(Math.abs(w / pt - 1) < 0.003, `${key}${own ? ' with its text' : ''}: ${tex}: ${w.toFixed(3)}pt, pdfLaTeX ${pt}pt`);
          }
        }
      } finally { box.remove(); }
      const rule = /border-bottom-width:([\d.]+)em/.exec(TD.math.synchronous(() => TD.math.render('\\frac{a}{b}')));
      T.ok(rule && +rule[1] > 0.05, 'the fraction bar, the package\'s 0.056em or more: ' + (rule && rule[1]));
      T.ok(!TD.math.synchronous(() => TD.math.render('\\sqrt{x}')).includes('M95,'), 'the radical sign is the package\'s, not KaTeX\'s Computer Modern one');
    } finally { TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
  });

  for (const [col, key] of [[1, 'times'], [3, 'palatino']]) T.test(`math fonts: KaTeX sets ${key} as tall and deep as pdfLaTeX does (accents, operators, delimiters sized and stretched), and a stretched parenthesis has no gap`, async () => {
    const was = TD.math.engine;
    TD.math.set('katex');
    const id = openBoard([label('a', 0, '$x$')]);
    try {
      await setFont(key);
      const box = document.createElement('div');
      document.body.append(box);
      try {
        for (const row of HEIGHTS) {
          box.innerHTML = TD.math.synchronous(() => TD.math.render(row[0]));
          // each strut's height above the baseline and depth below it, in em of 10pt
          let h = 0, d = 0;
          for (const s of box.querySelectorAll('.katex-html > .katex-base > .katex-strut')) {
            const x = parseFloat(s.style.height) || 0, y = -(parseFloat(s.style.verticalAlign) || 0);
            h = Math.max(h, x - y); d = Math.max(d, y);
          }
          T.ok(Math.abs(h * 10 - row[col]) < 0.05 && Math.abs(d * 10 - row[col + 1]) < 0.05, `${key}: ${row[0]}: ${(h * 10).toFixed(3)}pt and ${(d * 10).toFixed(3)}pt, pdfLaTeX ${row[col]}pt and ${row[col + 1]}pt`);
        }
      } finally { box.remove(); }
      // the parenthesis' ink, drawn at 1000 dpi: its rows from top to bottom, with no gap between its pieces (a row or two
      // of a seam's antialiasing aside)
      const dpi = 1000;
      const shape = { ...TD.TYPES.text.create({ x: 0, y: 0 }, TD.state.defaults), id: 'tall', x: 0, y: 0, text: '$\\left(\\rule[-30pt]{0pt}{60pt}\\right.$', size: 'normalsize', font: 'default' };
      const bitmap = await createImageBitmap(await TD.app.pngOf([shape], dpi, false));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      const inked = [];
      for (let y = 0; y < bitmap.height; y++) {
        let any = false;
        for (let x = 0; x < bitmap.width && !any; x++) { const i = 4 * (y * bitmap.width + x); any = data[i + 3] > 128 && data[i] + data[i + 1] + data[i + 2] < 384; }
        inked.push(any);
      }
      const top = inked.indexOf(true), bottom = inked.lastIndexOf(true);
      const tall = (bottom - top + 1) / dpi * 72.27;
      T.ok(Math.abs(tall - TALL[key]) < 0.5, `${key}: the stretched parenthesis is ${tall.toFixed(2)}pt tall, pdfLaTeX's ${TALL[key].toFixed(2)}pt`);
      const gap = inked.slice(top, bottom + 1).reduce(([run, most], v) => (v ? [0, most] : [run + 1, Math.max(most, run + 1)]), [0, 0])[1];
      T.ok(top >= 0 && gap <= 2, `${key}: its pieces meet (the most rows with no ink between them: ${gap})`);
    } finally { TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
  });

  T.test('math fonts: KaTeX\'s Times and Palatino faces are one licence each (TDNewtx_ LPPL and GUST, TDNewtxGPL_ GPL), each named in its licence file, with KaTeX\'s own face last in every list', async () => {
    const was = TD.math.engine;
    TD.math.set('katex');
    const id = openBoard([label('a', 0, '$x$')]);
    try {
      for (const [key, prefix] of [['times', 'TDNewtx'], ['palatino', 'TDNewpx']]) {
        await setFont(key);
        const data = globalThis.TDKatexFonts?.[key];
        T.ok(data, `${key}'s data loaded`);
        const families = [...new Set([...data.faces.matchAll(/font-family:([^;}]+)/g)].map((m) => m[1]))];
        T.eq(families.filter((f) => !new RegExp(`^${prefix}(|OFL|GPL)_[A-Za-z0-9]+$`).test(f)), [], `${key}: each face named by its licence`);
        const lists = [...data.css.matchAll(/font-family:([^;}]+)/g)].map((m) => m[1]).filter((l) => l.includes(prefix));
        T.eq(lists.filter((l) => !/,KaTeX_[A-Za-z0-9]+$/.test(l)), [], `${key}: KaTeX's own face last, for what the package's lack`);
        const text = await fetch(`fonts/katex-${key}-LICENSE.txt`).then((r) => (r.ok ? r.text() : ''));
        // (a design's face, TDNewtx_Main7, under its 10pt one's)
        T.eq(families.filter((f) => !text.includes(f + '-') && !text.includes(f.replace(/\d+$/, '') + '-')), [], `${key}: every face in fonts/katex-${key}-LICENSE.txt`);
        for (const licence of [/The LaTeX Project Public License/, /GUST Font License/, /GNU GENERAL PUBLIC LICENSE/, /font exception/i])
          T.ok(licence.test(text), `${key}: the licence file has ${licence.source}`);
      }
    } finally { TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
  });

  T.test('math fonts: \\text is in the text\'s font (Computer Modern maths too), and KaTeX goes back to its own after another font', async () => {
    const was = TD.math.engine;
    TD.math.set('katex');
    const box = document.createElement('div');
    document.body.append(box);
    const textFont = (css, tex = 'x\\text{max}') => {
      box.style.cssText = 'position:absolute;left:-9999px;font-size:40px;' + css;
      box.innerHTML = TD.math.synchronous(() => TD.math.render(tex));
      return getComputedStyle(box.querySelector('.text')).fontFamily;
    };
    const id = openBoard([label('a', 0, '$x$')]);
    try {
      await drawn();
      const cmWidth = TD.math.synchronous(() => TD.math.render('\\sqrt{x}'));
      T.ok(/^KaTeX_Main/.test(textFont(TD.textStyle({ font: 'default', size: 'normalsize' }).css)), 'Computer Modern text: KaTeX\'s own');
      T.ok(/Times New Roman/.test(textFont(TD.textStyle({ font: 'times', size: 'normalsize' }).css)), 'a Times object: its font');
      await setFont('times');
      T.ok(/^TDNewtx_Main/.test(textFont(TD.textStyle({ font: 'times', size: 'normalsize' }).css)), 'beside Times maths: newtx\'s Termes');
      T.ok(/^TDScript_Main7/.test(textFont('', 'x_{\\text{max}}')), 'Computer Modern text in a script: cmr7, as LaTeX has it beside 7.3pt maths');
      T.ok(Math.abs(parseFloat(getComputedStyle(box.querySelector('.text')).fontSize) / parseFloat(getComputedStyle(box.querySelector('.katex')).fontSize) - 0.7) < 0.002, 'at 7pt, the size LaTeX has nearest');
      await setFont('cm');
      T.eq(TD.math.synchronous(() => TD.math.render('\\sqrt{x}')), cmWidth, 'Computer Modern again: KaTeX as it was');
    } finally { box.remove(); TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
  });

  T.test('text fonts: a whiteboard and a page set theirs, which the font default and Match text follow, an undo step each', async () => {
    const was = TD.math.engine;
    TD.math.set('katex');
    const pick = async (attr, v) => { const s = document.querySelector(`#props select[${attr}]`); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); await drawn(); };
    const select = (attr) => document.querySelector(`#props select[${attr}]`);
    const latex = () => (TD.state.doc.kind === 'page' ? TD.pageToLatex(TD.state.doc) : TD.toTikz(TD.state.doc.shapes, { standalone: true }));
    const ids = [openBoard([label('a', 0, MATH)]), TD.app.newDoc('text font page', null, null, null, null, 'page', { pages: 1, shapes: [label('a', 100, MATH)] })];
    try {
      for (const id of ids) {
        TD.app.cmd.openDoc?.(id); TD.state.sel.clear(); TD.app.render(); TD.app.renderProps?.(); await drawn();
        const kind = TD.state.doc.kind;
        T.eq([select('data-textfont').value, select('data-mathfont').value, TD.math.font], ['cm', '', 'cm'], kind + ': Computer Modern, maths matching it');
        await pick('data-textfont', 'palatino');
        T.eq([TD.state.doc.page.family, TD.state.doc.page.mathFont, TD.math.font, select('data-mathfont').value], ['palatino', undefined, 'palatino', ''], kind + ': Palatino, maths matching it');
        T.ok(/Pagella/.test(TD.textStyle({ font: 'default', size: 'normalsize' }).css) && !/Pagella/.test(TD.textStyle({ font: 'cmr', size: 'normalsize' }).css), kind + ': the font default is the text font; an object\'s own font stays');
        const pal = latex();
        T.ok(pal.includes('\\usepackage{newpxtext}') && pal.includes('\\usepackage{newpxmath}'), kind + ':\n' + pal);
        T.tex(`text-font-${kind}-palatino`, pal);
        await pick('data-mathfont', 'cm');
        T.eq([TD.state.doc.page.mathFont, TD.math.font], ['cm', 'cm'], kind + ': Computer Modern maths of its own');
        T.ok(!latex().includes('newpxmath') && latex().includes('newpxtext'), kind + ': Palatino text, Computer Modern maths');
        TD.app.cmd.undo(); await drawn();
        T.eq([TD.state.doc.page.family, TD.state.doc.page.mathFont], ['palatino', undefined], kind + ': maths undone');
        TD.app.cmd.undo(); await drawn();
        T.eq([TD.state.doc.page.family, TD.math.font], [undefined, 'cm'], kind + ': text font undone');
        TD.app.cmd.redo(); await drawn();
        T.eq(TD.state.doc.page.family, 'palatino', kind + ': redone');
        await pick('data-textfont', 'cm');
        T.ok(!('family' in TD.state.doc.page), kind + ': Computer Modern is written as none');
        // with a maths font of its own, the text font changing doesn't change the maths font: the label is drawn again all the same
        await pick('data-mathfont', 'cm');
        const shown = () => document.querySelector('#content [data-id="a"]').innerHTML;
        const cm = shown();
        await pick('data-textfont', 'times');
        T.eq([TD.state.doc.page.family, TD.math.font], ['times', 'cm'], kind + ': Times text, Computer Modern maths of its own');
        T.ok(shown() !== cm, kind + ': the label is drawn in the new text font');
        await pick('data-textfont', 'cm');
        T.eq(shown(), cm, kind + ': and in Computer Modern again');
      }
    } finally { for (const id of ids) TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
  });

  T.test('math fonts: a Document matches its text font unless it has its own', async () => {
    const was = TD.math.engine, page = { ...TD.PAGE_DEFAULT, family: 'times' };
    TD.math.set('katex');
    const id = TD.app.newDoc('math font document', null, null, [{ type: 'text', text: 'Text $x$' }, { type: 'diagram', shapes: [] }], page, 'classic');
    try {
      TD.app.setMode('document'); await drawn1();
      T.eq([TD.math.engine, TD.math.font], ['katex', 'times'], 'Times with Times (KaTeX draws it)');
      const sel = () => document.querySelector('#props select[data-pg="mathFont"]');
      T.eq([sel().value, sel().options[0].textContent.trim()], ['', 'Match text']);
      const pick = async (v) => { sel().value = v; sel().dispatchEvent(new Event('change', { bubbles: true })); await drawn1(); };
      await pick('cm');
      T.eq([TD.math.engine, TD.math.font, TD.state.doc.page.mathFont], ['katex', 'cm', 'cm'], 'Computer Modern of its own');
      await pick('sans');
      T.eq([TD.math.engine, TD.math.font], ['temml', 'sans']);
      T.ok(document.querySelector('.doc-page .td-math svg'), 'drawn by Temml');
      await pick('');
      T.eq([TD.math.font, 'mathFont' in JSON.parse(JSON.stringify(TD.state.doc.page))], ['times', false], 'the text font\'s again, and nothing kept');
    } finally { TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
    async function drawn1() { await wait(60); await TD.math.whenReady(); await wait(60); }
  });
}
