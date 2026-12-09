// Brackets in TeX code coloured by depth (src/ui/tex-brackets.ts), here in the LaTeX view: {{{1}2}3} takes three
// colours in and the same three out, \{ \} (braces drawn) are left alone, and copying part of a line copies its text.
T.test('LaTeX view: brackets coloured by depth, escaped braces left plain, a partial copy still exact', async () => {
  TD.app.newDoc(); TD.app.setMode('diagram');
  TD.state.doc.shapes.push(T.make('text', { set: { text: '$x^{{{1}2}3}$' } }), T.make('text', { y: 2, set: { text: '$\\{a\\}$' } }));
  TD.app.render();
  // the LaTeX window opens only once no maths is pending (outputAllowed), and its lines are polled for up to 5 s: a
  // fixed 300 ms was too short for a loaded runner
  await TD.math.whenReady();
  TD.app.cmd.runCmd('tikz');
  const view = document.querySelector('#tikzOut');
  for (const end = Date.now() + 5000; ![...view.querySelectorAll('.cl')].some((l) => l.textContent.includes('{{{1}2}3}') && l.querySelector('[class^="tx-b"]')) && Date.now() < end;) await new Promise((r) => setTimeout(r, 20));
  try {
    const at = (el, node) => { const r = document.createRange(); r.setStart(el, 0); r.setStart(el, 0); r.setEnd(node, 0); return r.toString().length; };
    const marksIn = (needle) => {
      const line = [...view.querySelectorAll('.cl')].find((l) => l.textContent.includes(needle));
      T.ok(line, 'a line holds ' + needle);
      const i = line.textContent.indexOf(needle);
      return { line, i, spans: [...line.querySelectorAll('[class^="tx-b"]')].map((s) => [at(line, s.firstChild), +s.className.slice(4)]).filter(([o]) => o >= i && o < i + needle.length) };
    };
    const { spans } = marksIn('{{{1}2}3}');
    T.eq(spans.length, 6, 'all six brackets coloured');
    const k = spans[0][1], d = spans.map(([, c]) => (c - k + 3) % 3).join('');
    T.eq(d, '012210', 'depths in and out');
    const esc = marksIn('\\{a\\}');
    T.eq(esc.spans.filter(([o]) => o === esc.i + 1 || o === esc.i + 4).length, 0, '\\{ and \\} are not brackets');
    // copy from inside a coloured line, starting and ending within text between brackets
    const { line, i } = marksIn('{{{1}2}3}');
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), texts = [];
    for (let n; (n = walker.nextNode());) texts.push(n);
    const find = (pos) => { let o = 0; for (const n of texts) { if (pos <= o + n.length) return [n, pos - o]; o += n.length; } };
    const [a, ao] = find(i + 3), [b, bo] = find(i + 8); // "1}2}3"
    const R = document.createRange(); R.setStart(a, ao); R.setEnd(b, bo);
    getSelection().removeAllRanges(); getSelection().addRange(R);
    const dt = new DataTransfer();
    view.dispatchEvent(T.clipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
    T.eq(dt.getData('text/plain'), '1}2}3', 'a partial copy is the text selected');
  } finally { getSelection().removeAllRanges(); TD.app.cmd.closeModal?.(); document.querySelector('#modal [data-close], #modal .modal-close')?.click(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }
});

T.test('block editor code pane: brackets coloured while it has focus', async () => {
  TD.app.newDoc(); TD.app.setMode('diagram');
  TD.graphEditor.open({ src: TD.GRAPH_DEFAULT }, () => {});
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    const code = document.querySelector('#graphModal .cz-code textarea');
    code.focus();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const ov = code.parentElement.querySelector('.tx-hl');
    T.ok(ov, 'the code pane has the highlighting copy over it');
    T.ok(ov && ov.querySelector('.tx-b0') && ov.textContent === code.value + '\n', 'its brackets are coloured, its text the same');
  } finally { document.activeElement?.blur(); document.querySelector('#graphModal [data-ge="done"]')?.click(); } // Done closes it; TD.graphEditor.close only undocks it from Quick
});

T.test('maths highlighting: a formula broken over lines by an environment is read whole, as it is drawn', async () => {
  const src = '(1) $ab$: x\n(2) $\\displaystyle f=\\begin{cases}\n  x & \\text{if } a\\\\\n  1 & b\n\\end{cases}$, e.g., $dd$';
  const ta = document.createElement('textarea');
  ta.dataset.tx = 'text'; ta.value = src; ta.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:200px';
  document.body.append(ta);
  try {
    ta.focus();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const ov = ta.nextElementSibling;
    T.ok(ov && ov.classList.contains('tx-hl') && ov.textContent === src + '\n', 'the copy holds the text as it is');
    // each green run, and what is left ink
    const green = [...ov.querySelectorAll('.tx-m')].map((e) => e.textContent).join('|');
    T.ok(green.includes('$dd$'), 'the formula after \\end{cases} is green: ' + green);
    T.ok(!green.includes('e.g.'), 'the text between them is not: ' + green);
    T.ok(!green.includes('if '), '\\text{…} in the environment stays text: ' + green);
    const joined = green.replace(/\|/g, ''); // (the environment's runs are its own, beside the formula's)
    T.ok(joined.includes('$\\displaystyle f=\\begin{cases}') && joined.includes('\\end{cases}$'), 'both ends of the formula are green: ' + green);
    const at = (s) => TD.texMath.inMath(src, src.indexOf(s));
    T.ok(!at(', e.g.'), 'after the closing $: text');
    T.ok(at('d$') && at('x & '), 'in $dd$ and in the environment: maths');
  } finally { ta.blur(); ta.remove(); }
});
