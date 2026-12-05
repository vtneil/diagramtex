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

  T.test('math fonts: a whiteboard\'s formulas are drawn in it by Temml, with an undo step each, and KaTeX comes back', async () => {
    const was = TD.math.engine;
    TD.math.set('katex');
    const id = openBoard([label('a', 0, '$\\int x\\hbar\\mathbb{R}\\mathfrak{g}\\leftrightharpoons$')]);
    try {
      await drawn();
      T.eq([TD.math.engine, TD.math.font], ['katex', 'cm'], 'Computer Modern');
      const pictures = new Set(), box = {};
      for (const key of ['times', 'palatino', 'sans']) {
        await setFont(key);
        T.eq([TD.state.doc.page.mathFont, TD.math.engine, TD.math.font], [key, 'temml', key], key);
        const svg = TD.textSvg('$\\int x\\hbar\\mathbb{R}\\mathfrak{g}\\leftrightharpoons$', { size: 'normalsize', font: 'default' }, '#000000', 0, 0, { export: true });
        T.ok(!/Computer Modern|temml-error|<text/.test(atob((/base64,([^"]+)"/.exec(svg) || [])[1] || '')), key + ': every symbol in the font');
        pictures.add(svg);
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
      T.eq([TD.math.engine, TD.math.font], ['temml', 'times'], 'redone');
      // Quick is no file's
      TD.app.cmd.setQuick(true);
      T.eq([TD.math.engine, TD.math.font], ['katex', 'cm'], 'Quick: the renderer chosen');
      TD.app.cmd.setQuick(false); await drawn();
      T.eq([TD.math.engine, TD.math.font], ['temml', 'times'], 'and the file\'s again');
      // another file
      const other = openBoard([label('b', 0, '$y$')]); await drawn();
      T.eq([TD.math.engine, TD.math.font], ['katex', 'cm'], 'another file: the renderer chosen');
      TD.app.cmd.docAction?.('del', other);
    } finally { TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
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
      }
    } finally { for (const id of ids) TD.app.cmd.docAction?.('del', id); TD.math.set(was); }
  });

  T.test('math fonts: a Document matches its text font unless it has its own', async () => {
    const was = TD.math.engine, page = { ...TD.PAGE_DEFAULT, family: 'times' };
    TD.math.set('katex');
    const id = TD.app.newDoc('math font document', null, null, [{ type: 'text', text: 'Text $x$' }, { type: 'diagram', shapes: [] }], page, 'classic');
    try {
      TD.app.setMode('document'); await drawn1();
      T.eq([TD.math.engine, TD.math.font], ['temml', 'times'], 'Times with Times');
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
