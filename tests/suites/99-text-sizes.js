// A text's size as pdfLaTeX sets it (src/domain/shapes.ts textStyle, sizeSet; src/domain/mathml-svg.ts SIZE_TABLES):
// sans serif and typewriter text in TeX's design for each size (public/vendor/katex/katex-text-td1.css), its formulas'
// scripts at the maths package's sizes, and a typed size at the size Computer Modern prints it. The widths are pdfLaTeX's
// (TeX Live 2026, article 10pt): \setbox0\hbox{\sffamily\small The quick …} and its \wd, in pt.
{
  const K = TD.PT_PER_PX, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const wd = (text, st) => (TD.textBox(text, st).w - 2) * K; // 2px of slack round the glyphs
  // a formula's subscript: how much wider x_x is than x, at a text's size
  const sub = (size, font = 'default') => wd('$x_x$', { size, font }) - wd('$x$', { size, font });
  const open = async (mathFont) => {
    TD.app.newDoc('text sizes', null, null, null, { mathFont }, 'page', { shapes: [] });
    for (let i = 0; i < 200 && (TD.math.pending || TD.math.font !== mathFont); i++) await wait(25);
    await TD.math.whenReady(); TD.clearTextCache?.();
  };
  const SENTENCE = 'The quick brown fox jumps over the lazy dog, 1234.';

  T.test('text sizes: sans serif and typewriter text is set in TeX\'s design for each size, as wide as pdfLaTeX sets it', async () => {
    await Promise.all([5, 6, 7, 8, 9, 12, 17].flatMap((n) => [`10px TDScript_SansSerif${n}`, `italic 10px TDScript_SansSerif${n}`, `10px TDScript_Typewriter${n}`]
      .map((f) => document.fonts.load(f, 'a'))));
    TD.clearTextCache?.();
    // cmss8 for every size to 8pt, cmss9, cmss12, cmss17; cmtt8, cmtt9, cmtt12 (ot1cmss.fd, ot1cmtt.fd). Scaled 10pt
    // type is 6% narrower than cmss8 at \footnotesize, and widening it by roman's factors made \tiny 27% too wide.
    const TEX = {
      cmss: { tiny: 115.91798, scriptsize: 162.2853, footnotesize: 185.46922, small: 201.86357, normalsize: 218.23645, large: 255.59138, LARGE: 353.95537 },
      cmtt: { tiny: 132.81403, scriptsize: 185.93979, footnotesize: 212.50305, small: 236.24725, normalsize: 262.49771, large: 308.75015 },
    };
    const off = [];
    for (const [font, sizes] of Object.entries(TEX)) for (const [size, w] of Object.entries(sizes)) {
      const got = wd(SENTENCE, { size, font });
      if (!(Math.abs(got / w - 1) < 0.006)) off.push(`${font} ${size}: ${got.toFixed(2)}pt vs TeX ${w}pt`);
    }
    T.eq(off, [], 'within 0.6% of TeX (kerning, which labels leave out, is the rest)');
    T.ok(/^font-size:[\d.]+px;font-family:TDScript_SansSerif9, KaTeX_SansSerif/.test(TD.textStyle({ size: 'small', font: 'cmss' }).css), 'cmss9 for \\small');
    T.ok(/font-family:TDScript_Typewriter17, KaTeX_Typewriter/.test(TD.textStyle({ size: 'LARGE', font: 'cmtt' }).css), '\\LARGE\'s face (cmtt12: katex-text-td1.css)');
  });

  T.test('text sizes: a formula\'s scripts are at the maths package\'s sizes, whatever the text\'s font', async () => {
    const engine = TD.math.engine;
    try {
      await open('cm');
      // Computer Modern: \small and \footnotesize maths both have 6pt scripts (\DeclareMathSizes{9}{9}{6}{5}, {8}{8}{6}{5})
      for (const font of ['default', 'cmss', 'cmtt']) {
        T.ok(Math.abs(sub('small', font) - sub('footnotesize', font)) < 0.02, `${font}: \\small's and \\footnotesize's scripts are both 6pt`);
        T.ok(Math.abs(sub('tiny', font) - sub('scriptsize', font)) < 0.02, `${font}: \\tiny's and \\scriptsize's scripts are both 5pt`);
      }
      // a sans serif or typewriter text's formula is drawn as a roman one's: its size's command, not the text scaled
      for (const size of ['tiny', 'footnotesize', 'small', 'large']) {
        const f = '$x_{y_z}+\\alpha$', w = wd(f, { size, font: 'default' });
        T.eq([wd(f, { size, font: 'cmss' }), wd(f, { size, font: 'cmtt' })].map((v) => Math.round(v * 1000) / 1000), [w, w].map((v) => Math.round(v * 1000) / 1000), size);
      }
      // newtxsf and newpxmath: \small maths has 7.3pt scripts, as \normalsize maths has; \footnotesize's are 6.2pt
      for (const key of ['sans', 'palatino']) {
        await open(key);
        T.ok(Math.abs(sub('small') - sub('normalsize')) < 0.1, `${key}: \\small's scripts are \\normalsize's (${sub('small').toFixed(3)}, ${sub('normalsize').toFixed(3)})`);
        T.ok(sub('footnotesize') < sub('small') - 0.4, `${key}: \\footnotesize's are smaller`);
      }
    } finally { await open('cm'); TD.math.set(engine); await TD.math.whenReady(); TD.clearTextCache?.(); }
  });

  T.test('text sizes: a typed size is set as pdfLaTeX prints it (Computer Modern has its sizes only)', () => {
    const set = (pt, font = 'default') => { const st = TD.textStyle({ type: 'text', size: pt / K, font }); return [Math.round(st.px * K * 100) / 100, st.mathSize]; };
    T.eq(set(9), [9, 'small'], 'a LaTeX size is that size, by name');
    T.eq(set(13), [12, 'large'], 'another is printed at the nearest');
    T.eq(set(16), [17.28, 'LARGE']);
    T.eq(set(11), [10.95, ''], '(10.95pt: no size of its own here)');
    T.eq(set(13, 'cmtt'), [12, 'large'], 'typewriter alike');
    T.eq(set(13, 'times'), [13, ''], 'a font with every size keeps it');
    T.eq(set(9, 'times'), [9, 'small']);
    // a diagram's own sizes (its styles: no object type) are as they are
    T.eq(Math.round(TD.textStyle({ size: 13 / K, font: 'default' }).px * K * 100) / 100, 13);
    T.eq(Math.round(TD.textPx({ type: 'text', size: 13 / K, font: 'default' }) * K * 100) / 100, 12, 'its padding follows');
  });
}
