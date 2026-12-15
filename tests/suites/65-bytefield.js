// Bit fields (js/bytefield.js): bytefield code read into items that keep their text, drawn to the package's
// measurements (bytefield.sty 2.9 under pdflatex, 10pt), exported unchanged and read back on import.
const BF = TD.bytefield;
// an editor fits its view on opening and again on the next frame (its open()); a timer can run before that frame on a
// loaded runner, so the coordinates read after it wait for the frame too
const fitted = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const near = (a, b, tol, msg) => T.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const bf = (src) => ({ type: 'bytefield', x: 0, y: 0, src, color: '#000000' });
const L = (src) => BF.layout(bf(src));
const doc = (body) => `\\documentclass{article}\n\\usepackage{bytefield}\n\\usepackage{xcolor}\n\\begin{document}\n${body}\n\\end{document}\n`;

const HAND = `\\bytefieldsetup{bitwidth=1.5em}
\\begin{bytefield}[endianness=big]{16} % a register
  \\bitheader{0-15} \\\\
  \\bitbox{4}{Op}&\\bitbox[lrt]{4}{Rd}   & \\bitbox{8}[bgcolor=lightgray]{Imm} \\\\[2pt]
  % the next word
  \\begin{leftwordgroup}{Body}
    \\wordbox{2}{Payload \\\\ (two words)}
  \\end{leftwordgroup}
\\end{bytefield}`;

T.test('bytefield: hand-written code comes back exactly, and an edit rewrites only what it touched', () => {
  for (const src of [TD.BYTEFIELD_DEFAULT, HAND]) T.eq(BF.write(BF.parse(src)), src, 'unchanged');
  const M = BF.parse(HAND);
  T.eq(M.head.bits, '16'); T.eq(M.head.opts, 'endianness=big');
  T.ok(/bytefieldsetup/.test(M.pre), 'the setup before the environment is kept');
  const boxes = M.items.filter((it) => it.k === 'bitbox');
  T.eq(boxes.length, 3); T.eq(boxes[1].sides, 'lrt'); T.eq(boxes[2].opts, 'bgcolor=lightgray');
  T.ok(M.items.some((it) => it.k === 'br' && it.len === '2pt'), '\\\\[2pt]');
  boxes[0].text = 'Opcode'; boxes[0].dirty = true;
  const out = BF.write(M);
  T.eq(out, HAND.replace('\\bitbox{4}{Op}', '\\bitbox{4}{Opcode}'), 'only that box changes:\n' + out);
});

T.test('bytefield: version 1 word groups are read as the version 2 environments and written as them', () => {
  const src = '\\begin{bytefield}{16}\n  \\wordgroupr{Head}\n  \\wordbox{1}{A}\n  \\endwordgroupr \\\\\n  \\wordbox{1}{B}\n\\end{bytefield}';
  const Lo = L(src);
  T.eq(Lo.groups.length, 1, 'a group');
  T.ok(Lo.warnings.some((w) => /version 1/.test(w)), 'warned');
  const out = BF.exportCode(src);
  T.ok(/\\begin\{rightwordgroup\}\{Head\}/.test(out) && /\\end\{rightwordgroup\}/.test(out) && !/wordgroupr/.test(out), out);
});

T.test('bytefield: sizes match the package (bits, rows, skipped words, the bit header above its row)', () => {
  // 16 bits of 8.82pt; header 3.22 + bit box 17.22 + wordbox{2} 34.44 + skippedwords 32.13 + wordbox 17.22 = 104.24
  const Lo = L('\\begin{bytefield}{16}\n\\bitheader{0-15} \\\\\n\\bitbox{8}{a} & \\bitbox{8}{b} \\\\\n\\wordbox{2}{c} \\\\\n\\skippedwords \\\\\n\\wordbox{1}{d}\n\\end{bytefield}');
  near(Lo.pt.w, 141.11, 0.05, 'width');
  near(Lo.pt.h, 104.24, 0.1, 'height');
  T.eq(Lo.warnings.length, 0, Lo.warnings.join('; '));
  near(L('\\begin{bytefield}{16}\\skippedwords\\end{bytefield}').pt.h, 32.13, 0.05, 'skipped words alone');
  // two bit headers: the second is 3.22 high, 11pt below the first's baseline
  near(L('\\begin{bytefield}{16}\\bitheader{0-15}\\\\\\bitheader{0-15}\\end{bytefield}').pt.h, 14.22, 0.05, 'two headers');
  // bitwidth and bitheight
  const W = L('\\begin{bytefield}[bitwidth=1em, bitheight=20pt]{8}\\bitbox{8}{x}\\end{bytefield}');
  near(W.pt.w, 80, 0.01, 'bitwidth=1em'); near(W.pt.h, 20, 0.01, 'bitheight=20pt');
});

T.test('bytefield: word groups take the room the package gives them', () => {
  // a right group: 1ex, the brace TeX picks (with its null delimiter), 0.5ex, the label
  const lw = (t) => L(`\\begin{bytefield}{16}\\begin{rightwordgroup}{${t}}\\wordbox{1}{}\\end{rightwordgroup}\\end{bytefield}`).pt.w - 141.11;
  const lab = lw('Hdr') - 4.30554 - 7.87 - 2.15277; // 16.97pt in Computer Modern
  near(lab, 16.97, 2, 'label width');
  const one = L('\\begin{bytefield}{16}\\begin{rightwordgroup}{Hdr}\\wordbox{1}{}\\end{rightwordgroup}\\end{bytefield}');
  const two = L('\\begin{bytefield}{16}\\begin{rightwordgroup}{Hdr}\\wordbox{2}{}\\end{rightwordgroup}\\end{bytefield}');
  near(two.pt.w - one.pt.w, 174.63 - 172.41, 0.05, 'a taller brace is wider');
  near(BF.brace(17.22 - 5).w, 6.67, 0.01, 'one row: the 18pt brace');
  // a left group is drawn at the end, to the left of the boxes, in the room the row after its \\ makes
  const lg = L('\\begin{bytefield}{16}\\begin{leftwordgroup}{Left}\\wordbox{1}{a}\\\\\\wordbox{1}{b}\\end{leftwordgroup}\\end{bytefield}');
  T.eq(lg.groups.length, 1); T.eq(lg.groups[0].side, 'l');
  T.ok(lg.cols[0] > 0, 'room on the left');
  T.ok(lg.groups[0].x >= -0.5, 'inside the box: ' + lg.groups[0].x);
  // a one-row left group makes no room: its label hangs out to the left
  const lg1 = L('\\begin{bytefield}{16}\\begin{leftwordgroup}{Left}\\wordbox{1}{a}\\end{leftwordgroup}\\end{bytefield}');
  near(lg1.pt.w, 141.11, 0.05, 'no extra width'); T.ok(lg1.bb.x < -10, 'its label sticks out');
  // nested groups each get a brace
  T.eq(L('\\begin{bytefield}{8}\\begin{rightwordgroup}{A}\\begin{rightwordgroup}{B}\\wordbox{1}{}\\end{rightwordgroup}\\\\\\wordbox{1}{}\\end{rightwordgroup}\\end{bytefield}').groups.length, 2, 'nested');
});

T.test('bytefield: a word group label over several lines, bare or in \\parbox, tabular or \\shortstack', () => {
  // widths of the whole field, measured with pdflatex (\wd of the bytefield box)
  const W = (lab) => L(`\\begin{bytefield}{16}\\begin{rightwordgroup}{${lab}}\\wordbox{3}{x}\\end{rightwordgroup}\\end{bytefield}`);
  const two = 'Header\\\\(20 bytes)';
  for (const [lab, w] of [
    [`Header \\\\ (20 bytes)`, 201.61],
    [`\\parbox{6em}{\\raggedright ${two}}`, 217.66], // the parbox's width, not its text's
    [`\\begin{tabular}{@{}l@{}}${two}\\end{tabular}`, 201.61],
    [`\\shortstack[l]{${two}}`, 201.61],
    [`\\begin{tabular}{c}${two}\\end{tabular}`, 213.61], // \tabcolsep at each end
    ['\\parbox{4em}{\\centering A long header label}', 197.66],
  ]) {
    const Lo = W(lab);
    near(Lo.pt.w, w, 1, lab);
    const t = Lo.texts.find((x) => x.label);
    T.ok(t && !/\\(parbox|shortstack|begin|end)/.test(t.t), 'no command shown: ' + (t && t.t));
  }
  T.eq(W(two).texts.find((x) => x.label).t.split('\n').length, 2, 'two lines');
  T.eq(W(`\\shortstack{${two}}`).texts.find((x) => x.label).st.align, 'center', '\\shortstack centres by default');
  T.eq(W('\\parbox{4em}{\\centering A long header label}').texts.find((x) => x.label).st.align, 'center', '\\centering in a \\parbox');
});

T.test('bytefield: the bit header numbers by endianness and lsb; borders and \\bitboxes*', () => {
  const pos = (opt) => L(`\\begin{bytefield}${opt}{8}\\bitheader{0,7}\\end{bytefield}`).marks.map((m) => [m.v, Math.round(m.x / (BF.BITWIDTH / TD.PT_PER_PX))]);
  T.eq(JSON.stringify(pos('')), '[[0,0],[7,7]]', 'little endian: 0 at the left');
  T.eq(JSON.stringify(pos('[endianness=big]')), '[[0,7],[7,0]]', 'big endian: 0 at the right');
  T.eq(JSON.stringify(pos('[lsb=4]')), '[[0,-4],[7,3]]', 'lsb shifts the numbers');
  T.eq(BF.headerNums('0-3,8').join(','), '0,1,2,3,8');
  const s = BF.sides('lrB'); T.ok(s.l && s.r && !s.t && !s.b, 'lr, B off');
  T.ok(BF.sides(null).t, 'all four by default');
  const st = L('\\begin{bytefield}{4}\\bitboxes*{1}{01{10}x}\\end{bytefield}');
  T.eq(st.boxes.length, 4, 'one box per token');
  // the starred form draws only the outer verticals: 2 verticals + 4 tops + 4 bottoms
  T.eq(st.lines.filter((l) => typeof l === 'string').length, 10, 'outer lines only');
});

T.test('bytefield: fills, rotated text and the manual\'s \\color{…}\\rule{\\width}{\\height}', () => {
  const Lo = L('\\begin{bytefield}{16}\\bitbox{8}[bgcolor=yellow]{a} & \\bitbox{8}{\\color{lightgray}\\rule{\\width}{\\height}}\\\\\\bitbox{16}{\\rotatebox{90}{r}}\\end{bytefield}');
  T.eq(Lo.fills.length, 2, 'two fills');
  T.eq(Lo.fills[1].c, 'lightgray');
  T.ok(Lo.texts.some((t) => t.rot === 90), 'rotated');
  const svg = BF.draw(bf(TD.BYTEFIELD_DEFAULT), { export: true });
  T.ok(/<path/.test(svg) && /Version/.test(svg.replace(/<\/?span[^>]*>/g, '')), 'draws'); // (a kerned letter is in a span)
});

T.test('bytefield: the export writes the code in a node with the package; import reads it back', () => {
  const s = T.make('bytefield');
  T.eq(s.src, TD.BYTEFIELD_DEFAULT);
  const out = TD.toTikz([s], { standalone: true });
  T.ok(/\\usepackage\{bytefield\}/.test(out), 'package:\n' + out);
  T.ok(out.includes(TD.BYTEFIELD_DEFAULT.split('\n').join('\n  ')), 'the code as written, indented with the picture:\n' + out);
  T.tex('bytefield-default', out);
  // a figure with a bare environment becomes a bit field block, its code kept
  const back = TD.importLatex(doc(`\\begin{figure}\n${HAND}\n\\end{figure}`)).blocks.flatMap((b) => b.shapes || []).filter((x) => x.type === 'bytefield');
  T.eq(back.length, 1, 'one bit field');
  T.eq(back[0].src, HAND, 'its code, \\bytefieldsetup included');
  // and the exported picture comes back the same, in the same place
  s.x = 120; s.y = 80;
  const again = TD.importLatex(TD.toTikz([s], { standalone: true })).blocks.flatMap((b) => b.shapes || []).filter((x) => x.type === 'bytefield');
  T.eq(again.length, 1, 'read from the picture');
  T.eq(again[0].src, s.src, 'same code');
  near(again[0].x, s.x, 0.5, 'x'); near(again[0].y, s.y, 0.5, 'y');
});

T.test('bytefield: features compile with pdflatex', () => {
  const s = T.make('bytefield');
  s.src = HAND + '';
  const t = T.make('bytefield', { set: { x: 0, y: 300 } });
  t.src = '\\begin{bytefield}[bitwidth=auto, bitformatting=\\small\\bfseries]{8}\n  \\bitheader[endianness=big]{0-7} \\\\\n  \\begin{rightwordgroup}[rightcurly=., labelspace=1em]{Flags}\n    \\bitboxes*{1}{01x1z0{10}1}\n  \\end{rightwordgroup} \\\\\n  \\wordbox[lrt]{1}{Data} \\\\\n  \\skippedwords[3ex] \\\\\n  \\wordbox[lrb]{1}{}\n\\end{bytefield}';
  T.eq(L(t.src).warnings.length, 0, L(t.src).warnings.join('; '));
  T.tex('bytefield-features', TD.toTikz([s, t], { standalone: true }));
});

T.test('bytefield: a word group\'s brace handles move its first and last row, and groups stay nested', () => {
  const ED = TD.bytefieldEditor;
  const src = '\\begin{bytefield}{16}\n  \\bitheader{0-15} \\\\\n  \\begin{rightwordgroup}{Outer}\n    \\begin{rightwordgroup}{Inner}\n      \\bitbox{16}{A}\n    \\end{rightwordgroup} \\\\\n    \\bitbox{16}{B}\n  \\end{rightwordgroup} \\\\\n  \\begin{leftwordgroup}{Side}\n    \\bitbox{16}{C} \\\\\n    \\bitbox{16}{D}\n  \\end{leftwordgroup}\n\\end{bytefield}';
  const M = BF.parse(src), it = M.items, gb = it.filter((x) => x.k === 'gbeg'), ge = it.filter((x) => x.k === 'gend');
  const [outer, inner, side] = gb, [innerE, outerE, sideE] = ge;
  T.eq(ED._groupSpan(it, outer, outerE), [1, 2], 'Outer covers rows 1–2');
  T.eq(ED._groupSpan(it, inner, innerE), [1, 1], 'Inner covers row 1');
  // the inner group's end down a row: still inside Outer, which ends on that row too
  let t = ED._placeGroup(it, inner, innerE, 1, 2);
  T.ok(t, 'Inner can take row 2');
  T.eq(ED._groupSpan(t, inner, innerE), [1, 2]); T.eq(ED._groupSpan(t, outer, outerE), [1, 2]);
  T.ok(t.indexOf(innerE) < t.indexOf(outerE), 'Inner still ends first');
  M.items = t; M.dirty = true;
  T.eq(L(BF.write(M)).warnings.length, 0, 'clean code');
  // past Outer's end: Inner now begins first and holds Outer
  t = ED._placeGroup(it, inner, innerE, 1, 3);
  T.ok(t && t.indexOf(inner) < t.indexOf(outer) && t.indexOf(outerE) < t.indexOf(innerE), 'Inner wraps Outer');
  // a group can't cross one on its side: with Side on the right, rows 2–4 would cross Outer (rows 1–2)
  const X = BF.parse(src.replace('\\begin{leftwordgroup}{Side}', '\\begin{rightwordgroup}{Side}').replace('\\end{leftwordgroup}', '\\end{rightwordgroup}'));
  const xb = X.items.filter((x) => x.k === 'gbeg'), xe = X.items.filter((x) => x.k === 'gend');
  T.eq(ED._placeGroup(X.items, xb[2], xe[2], 2, 4), null, 'Side would cross Outer');
  // Outer over row 3 too: Side is on the other side, so that's fine
  t = ED._placeGroup(it, outer, outerE, 1, 3);
  T.ok(t, 'Outer can take row 3'); T.eq(ED._groupSpan(t, outer, outerE), [1, 3]); T.eq(ED._groupSpan(t, side, sideE), [3, 4]);
  // Side starts a row earlier; its code is drawn with both groups' labels
  t = ED._placeGroup(it, side, sideE, 2, 4);
  T.ok(t, 'Side can start at row 2'); T.eq(ED._groupSpan(t, side, sideE), [2, 4]);
  M.items = t;
  const L2 = L(BF.write(M));
  T.eq(L2.warnings.length, 0, L2.warnings.join('; '));
  T.eq(L2.groups.length, 3);
  // evenly indented code stays so; code laid out by hand keeps its layout
  const one = '\\begin{bytefield}{16}\n  \\begin{rightwordgroup}{H}\n    \\bitbox{16}{A}\n  \\end{rightwordgroup} \\\\\n  \\bitbox{16}{B}\n\\end{bytefield}';
  for (const [code, want] of [
    [one, '\\begin{bytefield}{16}\n  \\begin{rightwordgroup}{H}\n    \\bitbox{16}{A} \\\\\n    \\bitbox{16}{B}\n  \\end{rightwordgroup}\n\\end{bytefield}'],
    [one.replace('    \\bitbox{16}{A}', ' \\bitbox{16}{A}'), '\\begin{bytefield}{16}\n  \\begin{rightwordgroup}{H}\n \\bitbox{16}{A} \\\\\n  \\bitbox{16}{B}\n  \\end{rightwordgroup}\n\\end{bytefield}'],
  ]) {
    const N = BF.parse(code), b = N.items.find((x) => x.k === 'gbeg'), e = N.items.find((x) => x.k === 'gend');
    N.items = ED._placeGroup(N.items, b, e, 0, 1);
    T.eq(BF.write(N), want);
  }
  // the handles sit on the brace: between the fields and the label
  for (const g of L2.groups) T.ok(g.side === 'r' ? g.cx > g.x && g.cx < g.lx : g.cx > g.x && g.cx < g.x + g.w, `${g.side} brace centre`);
});

T.test('bytefield editor: ⌘A selects every row with fields; dragging from a field selects the rows it crosses', async () => {
  const ED = TD.bytefieldEditor;
  const src = '\\begin{bytefield}{16}\n  \\bitheader{0-15} \\\\\n  \\bitbox{8}{A} & \\bitbox{8}{B} \\\\\n  \\wordbox{2}{C} \\\\\n  \\bitbox{16}{D} \\\\\n  \\bitbox{16}{E}\n\\end{bytefield}';
  let got = null;
  ED.open(bf(src), (r) => { got = r; });
  await new Promise((r) => setTimeout(r, 50)); await fitted();
  const E = ED._state(), svg = document.querySelector('#bfModal .bf-svg'), R = svg.getBoundingClientRect();
  // Synthetic PointerEvents have no active native pointer to capture in Gecko.
  const capture = svg.setPointerCapture; svg.setPointerCapture = () => {};
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, metaKey: true, bubbles: true, ...o }));
  const ev = (t, x, y) => svg.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: R.left + x, clientY: R.top + y, button: 0, pointerId: 1 }));
  const mid = (txt) => { const it = E.M.items.findIndex((x) => x.text === txt), q = ED._scr(ED._lay().boxes.find((b) => b.ii === it)); return [q.x + q.w / 2, q.y + q.h / 2]; };
  try {
    key('a');
    T.eq(ED._rows(), [1, 4], '⌘A: rows 1–4, the header row left out');
    T.eq(E.M.items[E.sel.ii].text, 'A', 'anchored on the first field');
    // a press that moves under 3px is a click: one field
    let [x, y] = mid('B');
    ev('pointerdown', x, y); ev('pointermove', x + 2, y + 1); ev('pointerup', x + 2, y + 1);
    T.eq(E.sel.to, undefined, 'a click selects one field'); T.eq(E.M.items[E.sel.ii].text, 'B'); T.eq(ED._rows(), [1, 1]);
    // dragging from B down over D: rows 1–3
    const [, yd] = mid('D');
    E.lastPress = null; // a second press here would be a double-click
    ev('pointerdown', x, y); ev('pointermove', x, y + 10); ev('pointermove', x, yd); ev('pointerup', x, yd);
    T.eq(ED._rows(), [1, 3], 'the drag covers rows 1–3');
    // and up past the top stops at the first row with fields
    [x, y] = mid('E');
    ev('pointerdown', x, y); ev('pointermove', x, y - 10); ev('pointermove', x, -50); ev('pointerup', x, -50);
    T.eq(ED._rows(), [1, 4], 'dragged up from E');
    // a right-click inside the range keeps it, and offers to delete its rows
    const [xd, yd2] = mid('D');
    svg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: R.left + xd, clientY: R.top + yd2 }));
    T.eq(ED._rows(), [1, 4], 'the range stays');
    T.ok(/Delete 4 Rows/.test(document.querySelector('.qe-ctx:not(.leaving)').textContent), 'the menu deletes the rows');
    T.ok(/Delete 4 Rows/.test(document.querySelector('#bfModal .cz-props').textContent), 'so does the panel');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    T.eq(ED._rows(), [1, 4], 'Esc closes the menu, the range stays');
    // ⌫ deletes the rows of a range, as one undo step
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    T.ok(!/bitbox|wordbox/.test(TD.bytefield.write(E.M)), 'rows gone:\n' + TD.bytefield.write(E.M));
    T.ok(/\\bitheader/.test(TD.bytefield.write(E.M)), 'the header stays');
    key('z');
    T.eq(document.querySelector('#bfModal .cz-code textarea').value, src, 'undo brings them back');
    // ⌘A in the code pane is the text's own
    const ta = document.querySelector('#bfModal .cz-code textarea');
    ta.focus(); E.sel = null;
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true }));
    T.eq(E.sel, null, 'not while typing'); ta.blur();
    // a double press on a field edits its label in place (draw() on pointerdown eats the native dblclick)
    [x, y] = mid('D');
    E.lastPress = null;
    ev('pointerdown', x, y); ev('pointerup', x, y); ev('pointerdown', x, y); ev('pointerup', x, y);
    const pop = document.querySelector('.td-pop-ta:not(.leaving)');
    T.ok(pop && pop.checkVisibility(), 'the label editor opens');
    T.eq(pop.value, 'D', 'holding the label');
    pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  } finally {
    svg.setPointerCapture = capture;
    key('Enter');
  }
  T.eq(got, null, 'nothing changed, nothing saved');
});

// the manual's helpers (\bitlabel, \memsection, \colorbitbox), measured with pdflatex in an lrbox (bytefield 2.9)
const REG = '\\begin{bytefield}[bitwidth=1em]{4}\n  \\bitlabel{1}{Carry} & \\bitlabel{1}{R} & \\bitlabel{2}{I/O privilege} \\\\\n  \\bitheader{0-3} \\\\\n  \\bitbox{1}{0} & \\bitbox{1}{1} & \\bitbox{2}{0}\n\\end{bytefield}';
const MEM = '\\begin{bytefield}{24}\n  \\memsection{ffff ffff}{0040 0000}{15}{-- free --} \\\\\n  \\memsection{003f ffff}{002f c000}{4}{SFR}\n\\end{bytefield}';

T.test('bytefield: \\bitlabel is a row of labels turned 45° from their bits\' centres, 4ex high', () => {
  T.eq(BF.write(BF.parse(REG)), REG, 'unchanged');
  const Lo = L(REG);
  T.eq(Lo.warnings.length, 0, Lo.warnings.join('; '));
  near(Lo.pt.h, 45.44434, 0.01, 'height (pdflatex: 45.44434pt; 20.44438pt without the labels)');
  near(L(REG.replace(/^.*bitlabel.*\n/m, '')).pt.h, 20.44438, 0.01, 'without the labels');
  const turned = Lo.texts.filter((t) => t.rot === 45);
  T.eq(turned.map((t) => t.t), ['Carry', 'R', 'I/O privilege'], 'three turned labels');
  const PT = 1 / TD.PT_PER_PX, base = Lo.rows[0].base, bw = 10 * PT;
  // each starts at its bits' centre on the row's foot and rises to the right
  [[0, 1], [1, 1], [2, 2]].forEach(([a, w], i) => { const c = (a + w / 2) * bw; T.ok(turned[i].x > c && turned[i].y < base, `${turned[i].t} up and right of its bits`); });
  T.ok(Lo.bb.y < Lo.rows[0].top - 5, 'the slanted text reaches above the row');
  const M = BF.parse(REG); M.items[0].text = 'CF'; M.items[0].dirty = true;
  T.ok(BF.write(M).includes('\\bitlabel{1}{CF} & \\bitlabel{1}{R}'), 'an edit writes \\bitlabel');
});

T.test('bytefield: \\memsection is a row n·11pt high, addresses beside a 16-bit box', () => {
  T.eq(BF.write(BF.parse(MEM)), MEM, 'unchanged');
  const Lo = L(MEM);
  T.eq(Lo.warnings.length, 0, Lo.warnings.join('; '));
  near(Lo.pt.h, 209, 0.01, 'height (pdflatex: 209pt)');
  near(Lo.pt.w, 229.30908, 0.01, 'width (pdflatex: 229.30908pt, 26 bits)');
  // the bit height it sets is the row's own
  near(L(MEM.replace(/^.*ffff ffff.*\n/m, '').replace('{SFR}', '{SFR} \\\\\n  \\bitbox{8}{x}')).pt.h, 61.22217, 0.01, 'a row after it (pdflatex: 61.22217pt)');
  const PT = 1 / TD.PT_PER_PX, tt = Lo.texts.filter((t) => t.st.font === 'cmtt');
  T.eq(tt.map((t) => t.t), ['ffff ffff', '0040 0000', '003f ffff', '002f c000'], 'the addresses, in typewriter');
  // pdflatex: the end address's baseline 9.05pt under the top, the start's 2.94pt over the foot (cmtt, 6.11pt tall)
  near(tt[0].y, 6 * PT, 0.3, 'end address'); near(tt[1].y, (165 - 6) * PT, 0.3, 'start address');
  const boxes = Lo.boxes.filter((b) => b.k === 'memsection');
  T.eq(boxes.map((b) => b.sub), [0, 1, 0, 1], 'two boxes each');
  T.ok(Lo.lines.join('').length > 0 && Lo.texts.some((t) => t.t === 'SFR'), 'the caption');
  T.eq(BF.summary(Lo), '24 bits · 2 fields', 'one field each');
});

T.test('bytefield: \\colorbitbox and \\colorwordbox are filled boxes, written back as they were until they need more', () => {
  const src = '\\begin{bytefield}{16}\n  \\colorbitbox{lightcyan}{8}{A} & \\colorbitbox[lrt]{red}{8}{B} \\\\\n  \\colorwordbox{yellow}{1}{C}\n\\end{bytefield}';
  T.eq(BF.write(BF.parse(src)), src, 'unchanged');
  const Lo = L(src);
  T.eq(Lo.warnings.length, 0, Lo.warnings.join('; '));
  T.eq(Lo.fills.map((f) => f.c), ['lightcyan', 'red', 'yellow'], 'filled');
  T.eq(Lo.boxes.map((b) => b.k), ['bitbox', 'bitbox', 'wordbox']);
  const M = BF.parse(src), [a, b] = M.items.filter((x) => x.k === 'bitbox');
  a.text = 'A2'; a.dirty = true; b.dirty = true;
  const out = BF.write(M);
  T.ok(out.includes('\\colorbitbox{lightcyan}{8}{A2}'), 'still \\colorbitbox:\n' + out);
  T.ok(out.includes('\\bitbox[lrt]{8}[bgcolor=red]{B}'), 'with its own borders, the package\'s box and bgcolor:\n' + out);
});

T.test('bytefield: the export defines the manual\'s helpers it uses, and compiles', () => {
  const s = T.make('bytefield');
  s.src = REG.replace('{4}', '{16}') + '';
  const t = T.make('bytefield', { set: { x: 0, y: 300 } });
  t.src = MEM.replace('{24}', '{26}').replace('\\end{bytefield}', ' \\\\\n  \\colorbitbox{lightgray}{26}{gap}\n\\end{bytefield}');
  const out = TD.toTikz([s, t], { standalone: true });
  for (const k of ['bitlabel', 'memsection', 'colorbitbox']) T.ok(out.includes(`\\newcommand{\\${k}}`), `${k} defined:\n` + out);
  T.ok(!/\\providecommand/.test(out) && !out.includes('\\newcommand{\\colorwordbox}'), 'only in the preamble, only what is used');
  T.ok(/\\usepackage\{[^}]*rotating/.test(out), 'rotating for \\turnbox');
  T.tex('bytefield-macros', out);
  // a snippet goes into your document: the definitions go inside the node, where your own win
  const snip = TD.toTikz([s], { standalone: false });
  T.ok(snip.includes('\\providecommand{\\bitlabel}'), 'in the node:\n' + snip);
  T.eq(BF.macrosIn('% \\bitlabel{1}{x}\n\\bitbox{1}{y}'), [], 'a comment uses nothing');
  // TeX's box leaves the turned labels out: the node is grown to hold them, so a cropped picture keeps them
  const Lo = L(s.src);
  T.ok(Lo.over.top > 10 && Lo.over.right === 0, `room above: ${JSON.stringify(Lo.over)}`);
  T.ok(L(REG).over.right > 10, `four bits: room to the right too: ${JSON.stringify(L(REG).over)}`);
  T.ok(out.includes(`\\rule{0pt}{${TD.util.r2(Lo.pt.h + Lo.over.top)}pt}\\hspace*{${Lo.over.right}pt}`), 'the strut and space:\n' + out);
  T.eq(L(MEM).over, { top: 0, right: 0 }, 'nothing turned, nothing added');
  // and both read back as the bit field alone, in the same place
  s.x = 120; s.y = 80;
  for (const [what, tex] of [['standalone', TD.toTikz([s], { standalone: true })], ['snippet', doc(`\\begin{tikzpicture}\n${TD.toTikz([s], { standalone: false }).replace(/^[\s\S]*?\\begin\{tikzpicture\}[^\n]*\n|\\end\{tikzpicture\}[\s\S]*$/g, '')}\\end{tikzpicture}`)]]) {
    const back = TD.importLatex(tex).blocks.flatMap((b) => b.shapes || []).filter((x) => x.type === 'bytefield');
    T.eq(back.length, 1, `${what}: one bit field`);
    T.eq(back[0].src, s.src, `${what}: the same code`);
    near(back[0].x, s.x, 0.5, `${what}: x`); near(back[0].y, s.y, 0.5, `${what}: y`);
  }
});

T.test('bytefield editor: a bit header goes over any row, numbered on; bit labels over it; palette items drop where they are let go', async () => {
  const ED = TD.bytefieldEditor;
  // the manual's multi-line register, before its second header
  const src = '\\begin{bytefield}[endianness=big,bitwidth=2em]{16}\n  \\bitheader{0-15} \\\\\n  \\bitbox{1}{\\tiny Enable} & \\bitbox{7}{Reserved} & \\bitbox{8}{Bus} \\\\\n  \\bitbox{5}{Device} & \\bitbox{3}{Function} & \\bitbox{6}{Register} & \\bitbox{2}{00}\n\\end{bytefield}';
  ED.open(bf(src), () => {});
  await new Promise((r) => setTimeout(r, 50)); await fitted();
  const E = ED._state(), svg = document.querySelector('#bfModal .bf-svg'), R = svg.getBoundingClientRect();
  const code = () => document.querySelector('#bfModal .cz-code textarea').value;
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
  const pick = (txt) => { E.sel = { t: 'box', ii: E.M.items.findIndex((x) => x.text === txt), sub: null }; };
  try {
    pick('Device'); key('h');
    T.ok(code().includes('\\bitheader[lsb=16]{16-31} \\\\\n  \\bitbox{1}'), 'the first header numbers the high bits:\n' + code());
    T.ok(code().includes('\\bitheader{0-15} \\\\\n  \\bitbox{5}{Device}'), 'the new one the low bits, over Device:\n' + code());
    T.eq(L(code()).warnings.length, 0);
    const bus = ED._lay().boxes.find((b) => E.M.items[b.ii].text === 'Bus');
    pick('Bus'); key('ArrowLeft'); key('ArrowRight');
    T.ok(/Bits 16–23/.test(document.querySelector('#bfModal .cz-tip').textContent), 'Bus is bits 16–23 under its header: ' + document.querySelector('#bfModal .cz-tip').textContent);
    T.ok(bus, 'Bus drawn');
    key('z', { metaKey: true });
    T.eq(code(), src, 'one undo step');
    // labels over Enable's row go over its header, one a field
    pick('Reserved'); key('t');
    T.ok(code().includes('\\bitlabel{1}{} & \\bitlabel{7}{} & \\bitlabel{8}{} \\\\\n  \\bitheader{0-15}'), 'a row of labels:\n' + code());
    // dragged from the palette: a bit label into the labels row, after its first label
    const drag = async (k, x, y) => {
      const b = document.querySelector(`#bfModal .qe-item[data-item="${k}"]`), br = b.getBoundingClientRect();
      const pe = (t, cx, cy) => b.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: cx, clientY: cy, button: 0, pointerId: 7 }));
      pe('pointerdown', br.left + 5, br.top + 5); pe('pointermove', br.left + 20, br.top + 20); pe('pointermove', R.left + x, R.top + y);
      T.ok(document.querySelector('#bfModal .bf-svg .ze-draft'), `${k}: the drop guide shows`);
      pe('pointerup', R.left + x, R.top + y);
    };
    const lbl = ED._lay().boxes.filter((b) => b.k === 'bitlabel').map((b) => ED._scr(b));
    await drag('bitlabel', lbl[0].x + lbl[0].w - 1, lbl[0].y + lbl[0].h / 2);
    T.ok(code().includes('\\bitlabel{1}{} & \\bitlabel{1}{} & \\bitlabel{7}{}'), 'dropped between the first two:\n' + code());
    // a memory section under the last row
    const rows = ED._lay().rows, last = ED._scr({ x: 0, y: rows[rows.length - 1].base, w: 0, h: 0 });
    await drag('memsection', 40, last.y + 4);
    T.ok(/\\bitbox\{2\}\{00\} \\\\\n {2}\\memsection\{ffff\}\{0000\}\{4\}\{\}\n\\end\{bytefield\}/.test(code()), 'a new last row:\n' + code());
    T.eq(E.M.items[E.sel.ii].k, 'memsection', 'and selected');
    T.ok(!document.querySelector('#bfModal .bf-svg .ze-draft'), 'the guide goes');
  } finally {
    key('Enter', { metaKey: true }); // Done
  }
});

// the manual's other figures (§2.3–2.6), with the definitions it gives them written before the environment; sizes
// from pdflatex (an lrbox round each), positions with dvisvgm
const DEFS = {
  wordline: '\\newcommand{\\wordline}[2]{\\color[rgb]{0.7,0.7,0.7}\\hrulefill}\n',
  fake: '\\newcommand{\\fakesixtyfourbits}[1]{%\n  \\tiny\n  \\ifnum#1=1234567890\n    #1\n  \\else\n    \\ifnum#1>9\n      \\count32=#1\n      \\advance\\count32 by 48\n      \\the\\count32%\n    \\else\n      \\ifnum#1<4\n        #1%\n      \\else\n        \\ifnum#1=6\n          $\\cdots$%\n        \\fi\n      \\fi\n    \\fi\n  \\fi\n}\n',
  colours: '\\definecolor{lightcyan}{rgb}{0.84,1,1}\n\\definecolor{lightgreen}{rgb}{0.64,1,0.71}\n\\definecolor{lightred}{rgb}{1,0.7,0.71}\n',
};
const FIG = {
  perword: DEFS.wordline + '\\begin{bytefield}[bitwidth=4em]{8}\n  \\bitheader[lsb=1,bitformatting=\\small]{1-8} \\\\\n  \\wordbox[lrt]{7}[perword=\\wordline]{Descriptive text (60 bytes)} \\\\\n  \\bitbox[lrb]{4}{} & \\bitbox{4}{subsys data offset} \\\\\n  \\bitbox{4}{subsys data offset} & \\bitbox{2}{version} & \\bitbox{2}{endian indicator} \\\\\n\\end{bytefield}',
  omitted: DEFS.fake + '\\begin{bytefield}[%\n    bitwidth=\\widthof{\\tiny Fwd~},\n    bitformatting=\\fakesixtyfourbits,\n    endianness=big]{16}\n  \\bitheader{0-15} \\\\\n  \\bitbox{1}{\\tiny F/E} & \\bitbox{1}{\\tiny T0} & \\bitbox{1}{\\tiny T1}\n  & \\bitbox{1}{\\tiny Fwd} & \\bitbox{12}{Data value}\n\\end{bytefield}',
  map: '\\begin{bytefield}[bitheight=4\\baselineskip]{32}\n  \\begin{rightwordgroup}{Partition 2}\n    \\bitbox[]{8}{\\texttt{0x7FFFFFFF} \\\\[2\\baselineskip]\n      \\texttt{0x00400000}} &\n    \\bitbox{24}{\\descbox{$\\sim$2\\,GB area private to process,\n      process code, and data.}{Read/writable.}}\n  \\end{rightwordgroup}\n\\end{bytefield}',
  fills: DEFS.colours + '\\begin{bytefield}[bitheight=\\widthof{~Sign~},\n                  boxformatting={\\centering\\small}]{32}\n  \\bitheader[endianness=big]{31,23,0} \\\\\n  \\bitbox{1}[bgcolor=lightcyan]{\\rotatebox{90}{Sign}} &\n  \\bitbox{8}[bgcolor=lightgreen]{Exponent} &\n  \\bitbox{23}[bgcolor=lightred]{Mantissa}\n\\end{bytefield}',
};

T.test('bytefield: the manual\'s figures: perword rules, a bitformatting command, \\descbox, \\widthof, \\definecolor', () => {
  const PT = 1 / TD.PT_PER_PX;
  for (const [k, src] of Object.entries(FIG)) { T.eq(BF.write(BF.parse(src)), src, `${k}: unchanged`); T.eq(L(src).warnings, [], `${k}: no warnings`); }
  // perword=\wordline: a grey rule at the foot of each of the seven words; the header's height is measured before
  // its own bitformatting=\small (pdflatex: 169.22173pt)
  let Lo = L(FIG.perword);
  near(Lo.pt.h, 169.22173, 0.01, 'perword figure height');
  T.eq(Lo.rules.length, 7, 'seven rules'); T.ok(Lo.rules.every((r) => r.c === '#b3b3b3'), 'grey');
  T.ok(L(FIG.perword.replace(DEFS.wordline, '')).warnings.some((w) => /wordline isn't defined/.test(w)), 'undefined: warned');
  // bitformatting=\fakesixtyfourbits worked out for each number; bitwidth=\widthof{\tiny Fwd~} (pdflatex: 243.67pt)
  Lo = L(FIG.omitted);
  T.eq(Lo.texts.filter((t) => t.head).sort((p, q) => p.x - q.x).map((t) => t.t), ['63', '62', '61', '60', '59', '58', '$\\cdots$', '3', '2', '1', '0'], 'the numbers it prints, left to right');
  near(Lo.pt.w, 243.67041, 2, 'width'); near(Lo.pt.h, 20.44438, 0.01, 'height');
  // \descbox (the manual's, defined by the export): its parts at the top and foot of a 3.8\baselineskip parbox;
  // the addresses 36pt apart (12pt + \\[2\baselineskip]); dvisvgm: top part 1.2pt in, foot part 1.2pt up
  Lo = L(FIG.map);
  near(Lo.pt.h, 48, 0.01, 'bitheight=4\\baselineskip is 48pt in the options');
  T.ok(!Lo.texts.some((t) => /descbox|\\\\/.test(t.t)), 'no code shown');
  const [hi, lo] = Lo.texts.filter((t) => /0x/.test(t.t));
  near((lo.y - hi.y) / PT, 36, 0.1, 'addresses 36pt apart');
  const top = Lo.texts.find((t) => /GB area/.test(t.t)), foot = Lo.texts.find((t) => t.t === 'Read/writable.');
  T.ok(top.st.align === 'left' && top.y < foot.y && foot.y / PT > 40, 'ragged right, top and foot');
  T.ok(!/\n/.test(top.t), 'a line break in the code is a space');
  near(L(FIG.map.replace('{bitheight=4\\baselineskip}', '{32}').replace('{32}\n', '{32}\n  \\bytefieldsetup{bitheight=4\\baselineskip}\n')).pt.h, 44, 0.01, 'and 44pt inside (pdflatex)');
  // \definecolor before the environment; \widthof{~Sign~} (pdflatex: 28.77782pt high)
  Lo = L(FIG.fills);
  T.eq(Lo.fills.map((f) => f.hex), ['#d6ffff', '#a3ffb5', '#ffb3b5'], 'the defined colours');
  near(Lo.pt.h, 28.77782, 0.3, 'height');
  // all of it compiles, \descbox defined by the export
  const shapes = Object.values(FIG).map((src, i) => { const s = T.make('bytefield', { set: { x: 0, y: i * 300 } }); s.src = src; return s; });
  const out = TD.toTikz(shapes, { standalone: true });
  T.ok(out.includes('\\newcommand{\\descbox}'), 'descbox defined');
  T.tex('bytefield-manual', out);
  // a document's \definecolor comes with the bit field that uses it
  const back = TD.importLatex(doc(`\\begin{figure}\n${FIG.fills.replace(DEFS.colours, '')}\n\\end{figure}`).replace('\\begin{document}', DEFS.colours + '\\definecolor{unused}{rgb}{0,0,0}\n\\begin{document}')).blocks.flatMap((b) => b.shapes || []).filter((x) => x.type === 'bytefield');
  T.eq(back.length, 1);
  T.ok(back[0].src.startsWith(DEFS.colours.trim()) && !back[0].src.includes('unused'), 'the colours it uses, before it:\n' + back[0].src);
  T.eq(L(back[0].src).fills.map((f) => f.hex), ['#d6ffff', '#a3ffb5', '#ffb3b5']);
});

T.test('bytefield editor: copy, cut, paste and duplicate fields, rows and word groups as bytefield code', async () => {
  const ED = TD.bytefieldEditor;
  const src = '\\begin{bytefield}{16}\n  \\bitheader{0-15} \\\\\n  \\bitbox{4}{A} & \\bitbox{4}{B} & \\bitbox{8}{C} \\\\\n  \\begin{rightwordgroup}{G}\n    \\wordbox{1}{D}\n  \\end{rightwordgroup} \\\\\n  \\bitbox{16}{E}\n\\end{bytefield}';
  ED.open(bf(src), () => {});
  await new Promise((r) => setTimeout(r, 50));
  const E = ED._state(), code = () => document.querySelector('#bfModal .cz-code textarea').value;
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
  const ii = (txt) => E.M.items.findIndex((x) => x.text === txt);
  const tip = () => document.querySelector('#bfModal .cz-tip').textContent;
  try {
    // two fields of a row: their code, joined by &
    E.sel = { t: 'box', ii: ii('A'), sub: null, fo: { ii: ii('B'), sub: null } };
    T.eq(ED._copyText(), '\\bitbox{4}{A} & \\bitbox{4}{B}');
    key('c', { metaKey: true });
    T.ok(/Copied 2 fields/.test(tip()), tip());
    // pasted into a row of bit boxes: after the selected field, and selected
    E.sel = { t: 'box', ii: ii('C'), sub: null };
    ED._paste(E.clip);
    T.ok(code().includes('\\bitbox{8}{C} & \\bitbox{4}{A} & \\bitbox{4}{B} \\\\'), 'joined the row:\n' + code());
    T.eq(ED._rows(), [1, 1], 'the pasted fields selected');
    key('z', { metaKey: true });
    T.eq(code(), src, 'one undo step');
    // fields of two rows: rows of their own under the selected row
    E.sel = { t: 'box', ii: ii('D'), sub: null, fo: { ii: ii('E'), sub: null } };
    T.eq(ED._copyText(), '\\wordbox{1}{D} \\\\\n\\bitbox{16}{E}', 'a row a line');
    E.sel = { t: 'box', ii: ii('E'), sub: null };
    ED._paste('\\bitbox{8}{C} \\\\\n\\wordbox{1}{D}');
    T.ok(/\\bitbox\{16\}\{E\} \\\\\n {2}\\bitbox\{8\}\{C\} \\\\\n {2}\\wordbox\{1\}\{D\}\n\\end\{bytefield\}/.test(code()), 'new rows at the end:\n' + code());
    T.eq(L(code()).warnings, []);
    key('z', { metaKey: true });
    // ⌘D duplicates a word box into a row under it
    E.sel = { t: 'box', ii: ii('D'), sub: null };
    key('d', { metaKey: true });
    T.eq((code().match(/\\wordbox\{1\}\{D\}/g) || []).length, 2, 'duplicated:\n' + code());
    key('z', { metaKey: true });
    // a word group copies with what it holds; cut takes all of it, paste brings it back whole
    E.sel = { t: 'group', beg: E.M.items.findIndex((x) => x.k === 'gbeg') };
    key('x', { metaKey: true });
    T.ok(!/rightwordgroup|\{D\}/.test(code()) && L(code()).warnings.length === 0, 'cut:\n' + code());
    E.sel = { t: 'box', ii: ii('E'), sub: null };
    ED._paste(E.clip);
    T.ok(/\\begin\{rightwordgroup\}\{G\}\n\s*\\wordbox\{1\}\{D\}\n\s*\\end\{rightwordgroup\}/.test(code()) && L(code()).groups.length === 1, 'pasted whole:\n' + code());
    T.eq(L(code()).warnings, []);
    // plain text pastes into the selected field's label; text that is neither says so
    E.sel = { t: 'box', ii: ii('A'), sub: null };
    ED._paste('Opcode');
    T.ok(code().includes('\\bitbox{4}{Opcode}'), 'the label');
    E.sel = null; ED._paste('nothing here');
    T.ok(/No bit field code/.test(tip()), tip());
    // the paste event on the stage does the same
    if (typeof DataTransfer === 'function') {
      const dt = new DataTransfer(); dt.setData('text/plain', '\\bitbox{2}{Z}');
      E.sel = { t: 'box', ii: ii('Opcode'), sub: null };
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      if (/\{Z\}/.test(code())) T.ok(code().includes('\\bitbox{4}{Opcode} & \\bitbox{2}{Z}'), 'pasted by the event:\n' + code());
    }
  } finally {
    key('Enter', { metaKey: true });
  }
});

T.test('bytefield: a label\'s size and turn read and write as the manual writes them', () => {
  const F = TD.bytefield;
  T.eq(F.labelParts('\\rotatebox{90}{\\small OK}'), { size: 'small', turn: 90, body: 'OK' });
  T.eq(F.labelParts('\\tiny F/E'), { size: 'tiny', turn: 0, body: 'F/E' });
  T.eq(F.labelParts('\\normalsize A'), { size: '', turn: 0, body: 'A' });
  T.eq(F.labelParts('\\rotatebox{-90}{x}').turn, 270);
  T.eq(F.labelWith({ size: 'small', turn: 90, body: 'OK' }), '\\rotatebox{90}{\\small OK}');
  T.eq(F.labelWith({ size: '', turn: 0, body: 'OK' }), 'OK');
  // the manual's narrow fields: OK in one bit turns, F/E at the manual's bit width is \tiny
  const bw = F.len('\\widthof{\\tiny Fwd~}');
  T.eq(F.fitLabel('OK', F.BITWIDTH, 2 * F.EX * 2 + 10), { size: 'small', turn: 90, over: false });
  T.eq(F.fitLabel('F/E', bw, 2 * F.EX * 2 + 10).size, 'tiny');
  T.eq(F.fitLabel('Opcode', 8 * F.BITWIDTH, 20), { size: '', turn: 0, over: false });
  T.eq(F.fitLabel('', 20, 20), null);
  // drawn turned and at its size
  const Lo = L('\\begin{bytefield}{4}\n  \\bitbox{1}{\\rotatebox{90}{\\small OK}} & \\bitbox{3}{\\tiny F/E}\n\\end{bytefield}');
  const ok = Lo.texts.find((t) => t.t === 'OK'), fe = Lo.texts.find((t) => t.t === 'F/E');
  T.ok(ok && ok.rot === 90 && fe && !fe.rot, 'OK turned, F/E not');
  T.ok(fe.st.size < ok.st.size, 'tiny is smaller than small');
});

T.test('bytefield editor: Text size, Turn and Fit Text set a field\'s label', async () => {
  const ED = TD.bytefieldEditor;
  const src = '\\begin{bytefield}{16}\n  \\bitbox{1}{OK} & \\bitbox{7}{Opcode} & \\bitbox{8}{Very long label text here}\n\\end{bytefield}';
  ED.open(bf(src), () => {});
  await new Promise((r) => setTimeout(r, 50));
  const E = ED._state(), code = () => document.querySelector('#bfModal .cz-code textarea').value;
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
  const ii = (re) => E.M.items.findIndex((x) => re.test(x.text));
  const $ = (s) => document.querySelector('#bfModal ' + s);
  const sel = (re) => { E.sel = { t: 'box', ii: ii(re), sub: null }; ED._render(); };
  try {
    sel(/Opcode/);
    const s = $('select[data-f="tsize"]');
    T.ok(s, 'a Text size row');
    s.focus(); s.value = 'scriptsize';
    s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); s.blur();
    T.ok(code().includes('\\bitbox{7}{\\scriptsize Opcode}'), 'sized:\n' + code());
    $('[data-fs="tturn"][data-v="90"]').click();
    T.ok(code().includes('\\bitbox{7}{\\rotatebox{90}{\\scriptsize Opcode}}'), 'turned:\n' + code());
    $('[data-fs="tturn"][data-v="0"]').click();
    T.ok(code().includes('\\bitbox{7}{\\scriptsize Opcode}'), 'back:\n' + code());
    // Fit Text: the largest size that fits, or turned
    sel(/^OK$/);
    $('[data-be="tfit"]').click();
    T.ok(code().includes('\\bitbox{1}{\\rotatebox{90}{\\small OK}}'), 'OK turned to fit:\n' + code());
    T.ok(/turned 90/.test(document.querySelector('#bfModal .cz-tip').textContent));
    // every field of a range at once, in one undo step
    E.sel = { t: 'box', ii: ii(/OK/), sub: null, fo: { ii: ii(/Very/), sub: null } }; ED._render();
    const before = code();
    $('[data-fs="tturn"][data-v="270"]').click();
    T.eq((code().match(/\\rotatebox\{270\}/g) || []).length, 3, 'all three:\n' + code());
    key('z', { metaKey: true });
    T.eq(code(), before, 'one undo step');
    T.eq(L(code()).warnings, []);
  } finally {
    key('Enter', { metaKey: true });
  }
});

T.test('bytefield editor: a left group\'s label stays by its fields when the width changes', async () => {
  const ED = TD.bytefieldEditor;
  const src = '\\begin{bytefield}{32}\n  \\bitheader{0-31} \\\\\n  \\begin{leftwordgroup}{FP32}\n    \\bitbox{1}{S} & \\bitbox{8}{Exponent} & \\bitbox{23}{Mantissa}\n  \\end{leftwordgroup}\n\\end{bytefield}';
  ED.open(bf(src), () => {});
  await new Promise((r) => setTimeout(r, 50));
  const E = ED._state(), code = () => document.querySelector('#bfModal .cz-code textarea').value;
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
  const $ = (s) => document.querySelector('#bfModal ' + s);
  // the gap between the brace's label and the first field, in pt
  const gap = () => { const Lo = L(code()), lb = Lo.texts.find((t) => t.t === 'FP32'), x0 = Lo.rows[1].x0; return (x0 - lb.x) * TD.PT_PER_PX; };
  const bits = (n) => { E.sel = null; ED._render(); const f = $('input[data-f="bits"]'); f.focus(); f.value = String(n); f.dispatchEvent(new Event('input', { bubbles: true })); f.blur(); };
  try {
    const g0 = gap();
    T.ok(g0 > 0 && g0 < 40, 'hugs at 32: ' + g0);
    bits(64);
    T.ok(code().includes('\\bitbox{23}{Mantissa} & \\bitbox[]{32}{}'), 'filled to the width:\n' + code());
    T.ok(Math.abs(gap() - g0) < 0.5, 'still hugs at 64: ' + gap());
    // a field added to the row takes the filler's room, before it
    E.sel = { t: 'box', ii: E.M.items.findIndex((x) => x.text === 'Mantissa'), sub: null };
    key('b');
    T.ok(/\\bitbox\{23\}\{Mantissa\} & \\bitbox\{8\}\{\} & \\bitbox\[\]\{24\}\{\}/.test(code()), 'shrunk:\n' + code());
    key('z', { metaKey: true });
    bits(32);
    T.ok(!code().includes('\\bitbox[]'), 'taken out when the fields fill it:\n' + code());
    T.ok(Math.abs(gap() - g0) < 0.5);
    // typed code is left as written
    T.eq(L(code()).warnings, []);
  } finally {
    key('Enter', { metaKey: true });
  }
});
