// Quantum circuits (js/quantum.js): every quantikz2 command in the manual is read and drawn, with the
// package's geometry (swap gates, classical and bundled wires, meters, slices, groups) and its colours.
const QC = TD.qc;
const qc = (src) => ({ type: 'qc', x: 0, y: 0, src, size: 'normalsize', font: 'default', color: '#000000' });
const L = (src) => QC.layout(qc(src));
const svg = (src) => QC.draw(qc(src), { export: true, paper: '#ffffff' });
const wrap = (body, env = '') => `\\begin{quantikz}${env ? `[${env}]` : ''}\n${body}\n\\end{quantikz}`;
const near = (a, b, tol, msg) => T.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const PX = TD.PX_PER_CM;

const CASES = {
  wires: wrap('& \\gate{H} & & \\setwiretype{q} & \\\\\n& \\gate{H} & & & \\\\\n& \\gate{H} & \\ctrl[vertical wire=c]{-1} & & \\\\\n& \\gate{H} & & \\setwiretype{q} &', 'wire types={q,c,b,n}'),
  controls: wrap('& \\ctrl{1} & \\octrl{2} & \\ctrl[open]{1} & \\swap{1} & \\targ{} & \\\\\n& \\control{} & \\targ{} & \\ocontrol{} & \\targX{} & \\ctrl{-1} & \\\\\n& & \\control{} & & & &'),
  meters: wrap('& \\meter{} & \\metercw{x} & \\meter[2]{y} & \\\\\n& \\measure{x} & \\measuretab{x} & & \\\\\n\\inputD{0} & \\meterD{x} & & &'),
  gates: wrap('& \\gate[2,swap]{} & \\gate[2][1.7cm]{U}\\gateinput{$x$}\\gateoutput{$y$} & \\gate[3,disable auto height]{\\verticaltext{MAJ}} & \\\\\n& & \\gateinput{$a$}\\gateoutput{$b$} & & \\\\\n& \\gate{H} & & &'),
  sticks: wrap('\\lstick[2]{input} & \\gate{H} & \\midstick[2]{mid} & \\gate{X} & \\rstick[2,brackets=none]{out} \\\\\n& & & & \\\\\n\\lstick{\\ket{0}} & \\midstick[2,brackets=none]{=} & & & \\rstick{$\\frac{1}{\\sqrt 2}$} \\\\\n& & & &'),
  misc: wrap('& \\phase{\\alpha} & \\push{X} & \\phantomgate{wide} & \\hphantomgate{wide} & \\trash{\\text{trace}} \\\\\n& \\gate[2]{U} & \\linethrough & \\gate{H} & \\ground{} & \\\\\n& & \\ghost{H} & & &'),
  slices: wrap('& \\gate{H} & \\ctrl{1} & \\meter{} & \\\\\n& & \\targ{} & \\gate{H} &', 'slice all,remove end slices=1,slice titles=slice \\col,slice style=blue'),
  ebits: wrap('\\makeebit[angle=-60]{gen} & \\gate{H} & \\permute{2,1} & & \\\\\n& \\gate{X} & & & \\\\\n\\wave & & & & \\\\\n& \\gate{Z} & & &'),
  labels: wrap('& \\qwbundle{n} & \\gate{H}\\wire[d][1]{c} & \\wire[l][1]["p"{above,pos=0.2}]{a} \\\\\n& & \\gate{X} & \\meter{} \\wire[u][1]{c}', 'thin lines'),
  groups: wrap('& \\gate{H}\\slice{step} & \\ctrl{1} & \\meter{} \\\\\n& & \\targ{} & \\gate{H}\\gategroup[2,steps=2,style={dashed,rounded corners,fill=blue!20},background,label style={label position=below,anchor=north,yshift=-0.2cm}]{grp} & \\\\\n& \\gate{X} & & &'),
};

T.test('quantikz: every command in the manual is read and drawn, none skipped', () => {
  for (const [k, src] of Object.entries(CASES)) {
    const Lo = L(src);
    T.ok(!Lo.warnings.some((w) => /isn't drawn/.test(w)), `${k}: ${Lo.warnings.join(' | ')}`);
    T.ok(Lo.bb.w > 0 && Lo.bb.h > 0, `${k} has a size`);
    T.ok(svg(src).length > 200, `${k} draws`);
  }
  T.eq(QC.IGNORED.size, 0, 'nothing is parsed and then dropped');
});

T.test('quantikz: a swap gate is a box as wide as "Wide" with two crossing curves, one over a gap', () => {
  const Lo = L(wrap('& \\gate[2,swap]{} & \\\\\n& &'));
  const box = Lo.ops.find((o) => o.k === 'rect' && o.gate);
  T.ok(box, 'a gate box');
  T.ok(box.h > Lo.geo.cy[1] - Lo.geo.cy[0], 'it covers both wires');
  const curves = Lo.ops.filter((o) => o.k === 'path' && /C/.test(o.d));
  T.eq(curves.length, 3, 'two curves and the gap under the second');
  T.eq(curves.filter((o) => o.gap).length, 1, 'one gap');
  // \swap{1} with \targX{}: crosses on both wires, joined by a vertical line
  const S = L(wrap('& \\swap{1} & \\\\\n& \\targX{} &'));
  T.eq(S.ops.filter((o) => o.k === 'path' && /M.*L.*M.*L/.test(o.d)).length, 2, 'two crosses');
  T.ok(S.ops.some((o) => o.k === 'wire' && o.x1 === o.x2), 'the vertical link');
});

T.test('quantikz: a partial swap puts its label in a circle on the link, at partial position', () => {
  const Lo = L(wrap('& \\swap[partial swap=\\theta,partial position=0.25]{1} & \\\\\n& \\targX{} &'));
  const dot = Lo.ops.find((o) => o.k === 'dot' && o.open), t = Lo.ops.find((o) => o.k === 'text' && /theta/.test(o.t));
  T.ok(dot && t, 'circle and label');
  near(dot.y, Lo.geo.cy[0] + 0.25 * (Lo.geo.cy[1] - Lo.geo.cy[0]), 0.5, 'a quarter of the way down');
});

T.test('quantikz: classical wires are two lines a gap apart, bundles three, and classical gap sets the gap', () => {
  const two = (svg(wrap('& \\setwiretype{c} & \\gate{H} &')).match(/<path d="M[^"]*" stroke="#000000"/g) || []).length;
  const one = (svg(wrap('& & \\gate{H} &')).match(/<path d="M[^"]*" stroke="#000000"/g) || []).length;
  const three = (svg(wrap('& \\setwiretype{b} & \\gate{H} &')).match(/<path d="M[^"]*" stroke="#000000"/g) || []).length;
  T.ok(two > one && three > two, `quantum ${one}, classical ${two}, bundle ${three}`);
  T.eq(L(wrap('& \\gate{H} &', 'classical gap=0.1cm')).look.gap, 0.1 * PX, 'classical gap');
  T.ok(L(wrap('& \\gate{H} &', 'thin lines')).look.lw < L(wrap('& \\gate{H} &')).look.lw, 'thin lines are thinner');
});

T.test('quantikz: slice all puts a slice between every pair of steps, titled with \\col', () => {
  const Lo = L(CASES.slices);
  const sl = Lo.ops.filter((o) => o.k === 'line' && o.slice);
  T.eq(sl.length, 2, 'remove end slices=1 leaves two');
  T.ok(sl.every((o) => o.sc === '#0000ff'), 'slice style=blue');
  T.ok(Lo.ops.some((o) => o.k === 'text' && o.t === 'slice 1') && Lo.ops.some((o) => o.k === 'text' && o.t === 'slice 2'), 'titles');
});

T.test('quantikz: &[1cm] and \\\\[1cm] widen one gap; the cell text stays as written', () => {
  const a = L(wrap('& \\gate{H} & \\gate{X} &')), b = L(wrap('& \\gate{H} &[1cm] \\gate{X} &'));
  near((b.geo.cx[2] - b.geo.cx[1]) - (a.geo.cx[2] - a.geo.cx[1]), PX, 0.5, 'one more cm');
  T.eq(QC.grid('& \\gate{H} &[1cm] \\gate{X} &')[0][2], '[1cm] \\gate{X} ', 'kept verbatim for the editor');
  const c = L(wrap('& \\gate{H} \\\\[1cm]\n& \\gate{X}'));
  T.ok(c.geo.cy[1] - c.geo.cy[0] > a.geo.rowH[0] + PX, 'the row gap grows');
});

T.test('quantikz: colours from style, label style, the environment and wire styles', () => {
  const s = svg(wrap('& \\gate[style={fill=red!20,draw=red},label style={color=blue}]{H} & \\ctrl[style={draw=green}]{1} \\\\\n& & \\targ{}'));
  T.ok(/fill="#ffcccc"/i.test(s), 'fill=red!20');
  T.ok(/stroke="#ff0000"/i.test(s), 'draw=red');
  const labels = [...s.matchAll(/href="data:image\/svg\+xml;base64,([^"]+)"/g)].map(m => decodeURIComponent(escape(atob(m[1])))).join('');
  const labelDoc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${labels}</svg>`, 'image/svg+xml');
  T.ok([...labelDoc.querySelectorAll('[fill],[style]')].some(el =>
    [el.getAttribute('fill'), el.style?.color].some(value => ['#0000ff', 'rgb(0,0,255)'].includes((value || '').replace(/\s/g, '').toLowerCase()))), 'label style colour reaches painted vectors');
  T.ok(/stroke="#00ff00"/i.test(s), 'the control and its line in green');
  const e = svg(wrap('& \\gate{H} &', 'color=red,background color=yellow'));
  T.ok(/stroke="#ff0000"/i.test(e) && /fill="#ffff00"/i.test(e), 'environment colours');
  // draw= alone colours the box, not the label (as in quantikz)
  const lab = L(wrap('& \\gate[style={draw=red}]{H} &')).ops.find((o) => o.k === 'text');
  T.ok(!lab.tc, 'label stays in the ink');
  const tr = svg(wrap('& \\gate{H} &', 'transparent'));
  T.ok(/<rect[^>]*fill="none"/.test(tr), 'transparent: no fill');
});

T.test('quantikz: a background group is drawn first, others last; the label goes where label style says', () => {
  const Lo = L(CASES.groups);
  const gi = Lo.ops.findIndex((o) => o.k === 'rect' && o.fc), wi = Lo.ops.findIndex((o) => o.k === 'wire');
  T.ok(gi >= 0 && gi < wi, 'behind the wires');
  T.eq(Lo.ops[gi].fc, '#ccccff', 'fill=blue!20');
  const g = Lo.ops[gi], lab = Lo.ops.find((o) => o.k === 'text' && o.t === 'grp');
  T.ok(lab.y > g.y + g.h, 'below the box');
  const F = L(wrap('& \\gate{H}\\gategroup[1,steps=1]{g} &'));
  T.ok(F.ops.findIndex((o) => o.k === 'rect' && !o.gate) > F.ops.findIndex((o) => o.k === 'rect' && o.gate), 'over the circuit without background');
});

T.test('quantikz: wires stop at node borders, and run through phantoms and controls', () => {
  const Lo = L(wrap('& \\octrl{} & \\phantomgate{wide} & \\ctrl{} &'));
  const ws = Lo.ops.filter((o) => o.k === 'wire'), cx = Lo.geo.cx;
  T.ok(ws.some((w) => w.x2 < cx[1] - 1), 'stops at the open control');
  T.ok(ws.some((w) => w.x1 < cx[2] && w.x2 >= cx[2]), 'through the phantom');
  T.ok(ws.some((w) => w.x1 < cx[3] && w.x2 >= cx[3]) || ws.some((w) => w.x2 === cx[3]), 'into the control');
});

T.test('quantikz: the manual\'s examples compile', () => {
  for (const [k, src] of Object.entries(CASES)) {
    T.tex(`quantikz-${k}`, TD.toTikz([{ ...qc(src), id: 'q' }], { standalone: true }));
  }
});

T.test('quantikz: row sep and column sep, as a gap or between origins', () => {
  const body = '& \\gate{H} & \\ctrl{1} & \\meter{} \\\\\n& & \\targ{} & \\gate{X}';
  const pitch = L(wrap(body, 'row sep={1.5cm,between origins}, column sep={0.9cm,between origins}')).geo;
  near(pitch.cy[1] - pitch.cy[0], 1.5 * PX, 0.5, 'wire to wire');
  for (let i = 1; i < pitch.cx.length; i++) near(pitch.cx[i] - pitch.cx[i - 1], 0.9 * PX, 0.5, `step ${i} to step ${i + 1}`);
  const gap = L(wrap(body, 'row sep=1cm')).geo;
  near(gap.rowT[1] - gap.rowT[0] - gap.rowH[0], 1 * PX, 0.5, 'the gap between rows');
});

T.test('quantikz export: a comment before a separator cannot hide later cells', () => {
  const code = QC.fullCode(wrap('\\gate{H} % hello\n & \\meter{} \\setwiretype{c} & \\qw'));
  T.ok(!/\n\s*\n/.test(code), 'no paragraphs inside a circuit');
  T.tex('quantikz-export-comment', '\\documentclass{article}\\usepackage{quantikz}\\begin{document}\n' + code + '\n\\end{document}');
  const cells = QC.grid(QC.unwrap(code).inner)[0];
  T.eq(cells.length, 3, code);
  T.eq(cells[1].trim(), '\\meter{}');
});

T.test('quantikz export: a classical wire starts between consecutive measurements', () => {
  const code = QC.fullCode('\\meter{} \\setwiretype{c} & \\meter{} & \\qw');
  T.ok(!/\n\s*\n/.test(code), 'no paragraphs inside a circuit');
  T.tex('quantikz-export-classical', '\\documentclass{article}\\usepackage{quantikz}\\begin{document}\n' + code + '\n\\end{document}');
  const cells = QC.grid(QC.unwrap(code).inner)[0];
  T.eq(cells[1].trim(), '\\meter{} \\setwiretype{c}');
  T.eq(cells[2].trim(), '\\qw');
});

T.test('quantikz export: a meter\'s \\setwiretype{c} moves to the end of the next cell, after its gate', () => {
  // quantikz2 misreads a gate after \setwiretype in its cell: \ctrl[vertical wire=c]{1} came out as the text
  // "[phase=vertical wire=c]", \gate[2]{U} spanned the rest of the circuit
  const rows = (code) => QC.grid(QC.unwrap(QC.fullCode(code)).inner).map((r) => r.map((c) => c.trim()));
  let r = rows(wrap('& \\meter{} \\setwiretype{c} & \\ctrl[vertical wire=c]{1} & \\\\\n& & \\octrl{0} &'));
  T.eq(r[0][1], '\\meter{}', 'the meter keeps its cell');
  T.eq(r[0][2], '\\ctrl[vertical wire=c]{1} \\setwiretype{c}', 'the wire type comes after the control');
  const commented = QC.fullCode(wrap('& \\meter{} \\setwiretype{c} & \\gate{U} % note\n & \\\\\n& & &'));
  T.ok(commented.includes('\\gate{U} % note\n\\setwiretype{c}'), 'after a comment, on a line of its own: ' + commented);
  r = rows(wrap('& \\meter{} \\setwiretype{c} & & \\\\\n& & &'));
  T.eq(r[0][2], '\\setwiretype{c}', 'an empty cell holds the wire type alone');
});

T.test('quantikz export: a \\setwiretype typed before a gate goes to the end of its cell; one in a comment stays', () => {
  const rows = (code) => QC.grid(QC.unwrap(QC.fullCode(code)).inner).map((r) => r.map((c) => c.trim()));
  const r = rows(wrap('& \\setwiretype{c} \\gate[2]{U} & \\setwiretype{n}\\ctrl{1} \\setwiretype{ q } & \\gate{H} \\setwiretype{c} \\\\\n& & \\targ{} &'));
  T.eq(r[0][1], '\\gate[2]{U} \\setwiretype{c}', 'after the gate');
  T.eq(r[0][2], '\\ctrl{1} \\setwiretype{n} \\setwiretype{q}', 'several keep their order');
  T.eq(r[0][3], '\\gate{H} \\setwiretype{c}', 'one already last is left as written');
  const commented = QC.fullCode(wrap('& \\gate{U} % \\setwiretype{c} \\gate{V}\n & \\\\\n& &'));
  T.ok(commented.includes('% \\setwiretype{c} \\gate{V}'), 'a comment is left alone: ' + commented);
  const asWritten = wrap('& \\gate{H} \\setwiretype{c} & \\meter{} \\\\\n& & &');
  T.eq(QC.fullCode(asWritten), asWritten, 'code with nothing to move is exported as written');
  const a = L(wrap('& \\setwiretype{c} \\gate{H} & \\\\\n& &')), b = L(wrap('& \\gate{H} \\setwiretype{c} & \\\\\n& &'));
  T.eq(JSON.stringify(a.geo), JSON.stringify(b.geo), 'the canvas draws both orders alike');
});

T.test('quantikz editor: the Circuit spacing fields write row sep / column sep, and switching the measure keeps the look', async () => {
  const body = '& \\gate{H} & \\ctrl{1} & \\meter{} \\\\\n& & \\targ{} & \\gate{X}';
  let got = null;
  TD.qcEditor.open(qc(wrap(body)), (r) => { got = r; });
  await new Promise((r) => setTimeout(r, 50));
  let root = document.querySelector('[data-f="Erow"]');
  while (root && !root.querySelector('[data-qe="done"]')) root = root.parentElement;
  const q = (s) => root.querySelector(s), head = () => q('.cz-code textarea').value.split('\n')[0];
  // as a person types: focus opens an undo step, leaving the field closes it (fired by hand: a background page gets no focus events)
  const type = (f, v) => {
    const i = q(`[data-f="${f}"]`);
    i.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    i.value = v; i.dispatchEvent(new Event('input', { bubbles: true }));
    q(`[data-f="${f}"]`).dispatchEvent(new FocusEvent('focusout', { bubbles: true })); // the panel may have redrawn it
  };
  const mode = (axis, v) => q(`[data-qe="sepmode"][data-axis="${axis}"][data-v="${v}"]`).click();
  try {
    T.ok(q('[data-f="Erow"]') && q('[data-f="Ecol"]'), 'shown with nothing selected');
    type('Erow', '1');
    T.eq(head(), '\\begin{quantikz}[row sep=1cm]');
    mode('row', 'pitch');
    const m = /row sep=\{([\d.]+)cm,between origins\}/.exec(head());
    T.ok(m, 'between origins: ' + head());
    const before = L(wrap(body, 'row sep=1cm')).geo, after = L(wrap(body, `row sep={${m[1]}cm,between origins}`)).geo;
    near(after.cy[1] - after.cy[0], before.cy[1] - before.cy[0], 0.05 * PX, 'the wires stay put');
    mode('row', 'gap');
    T.eq(head(), '\\begin{quantikz}[row sep=1cm]', 'and back');
    type('Ecol', '0.3');
    T.eq(head(), '\\begin{quantikz}[row sep=1cm, column sep=0.3cm]');
    type('Erow', '');
    T.eq(head(), '\\begin{quantikz}[column sep=0.3cm]', 'an empty field removes the option');
    q('[data-qe="undo"]').click();
    T.eq(head(), '\\begin{quantikz}[row sep=1cm, column sep=0.3cm]', 'undo');
  } finally {
    q('[data-qe="done"]').click();
  }
  T.ok(got && /column sep=0\.3cm/.test(got.src), 'Done hands the options back');
});

T.test('quantikz: multi-wire gates at the bottom boundary have finite geometry', () => {
  for (const gate of ['\\gate[8]{U}', '\\gate[2,swap]{}', '\\meter[8]{}']) {
    for (const body of [gate, `& \\\\\n${gate} &`]) {
      const src = wrap(body), drawing = svg(src), layout = L(src);
      T.ok(!/NaN|Infinity/.test(drawing.replace(/href="[^"]*"/g, '')), `${gate}: valid SVG at circuit boundary`);
      T.ok(Number.isFinite(layout.bb.w) && Number.isFinite(layout.bb.h), 'finite bounds');
    }
  }
});

T.test('quantikz editor: span drag grows wires downward and stops at the top', async () => {
  TD.qcEditor.open(qc(wrap('\\gate[2]{U} & \\\\\n &')), () => {});
  await new Promise((r) => setTimeout(r, 50));
  const root = document.querySelector('#qcModal');
  const q = (s) => root.querySelector(s);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  const handle = q('.qe-span[data-e="b"]');
  T.ok(handle, 'gate has span handle');
  const svg = handle.ownerSVGElement, capture = svg.setPointerCapture;
  svg.setPointerCapture = () => {};
  const pointer = (target, type, x, y) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y }));
  try {
    let b = handle.getBoundingClientRect();
    pointer(handle, 'pointerdown', b.x + b.width / 2, b.y + b.height / 2);
    pointer(svg, 'pointermove', b.x + b.width / 2, b.y + 150);
    pointer(svg, 'pointerup', b.x + b.width / 2, b.y + 150);
    let src = q('.cz-code textarea').value;
    T.ok(QC.grid(QC.unwrap(src).inner).length > 2, 'downward drag adds wires');
    T.ok(Number(q('[data-f="span"]').value) > 2, 'gate extends onto added wires');
    const top = q('.qe-span[data-e="t"]'); b = top.getBoundingClientRect();
    pointer(top, 'pointerdown', b.x + b.width / 2, b.y);
    pointer(svg, 'pointermove', b.x + b.width / 2, b.y - 500);
    pointer(svg, 'pointerup', b.x + b.width / 2, b.y - 500);
    src = q('.cz-code textarea').value;
    T.ok(QC.grid(QC.unwrap(src).inner)[0][0].includes('\\gate'), 'upward drag stays on first wire');
  } finally {
    svg.setPointerCapture = capture;
    q('[data-qe="done"]').click();
  }
});

T.test('quantikz editor: nothing is placed over any wire of a tall gate (a gate over two wires, a permutation, a swap gate); a CNOT\'s wires take one each', async () => {
  TD.qcEditor.open(qc(wrap('\\gate[2]{U} & \\permute{2,1} & \\ctrl{1} & \\gate[2,swap]{} \\\\\n & & \\targ{} &')), () => {});
  await new Promise((r) => setTimeout(r, 50));
  const root = document.querySelector('#qcModal'), q = (s) => root.querySelector(s), code = () => q('.cz-code textarea').value;
  const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  const selH = () => Number(q('.qe-sel').getAttribute('height'));
  try {
    const start = code();
    key('ArrowUp'); const tall = selH();
    for (const [move, what] of [[null, 'the gate'], ['ArrowDown', 'the wire under the gate'], ['ArrowRight', 'the wire under the permutation'], ['ArrowUp', 'the permutation'], ['ArrowRight', 'the control (moving on)'], ['ArrowRight', 'the swap gate'], ['ArrowDown', 'the wire under the swap gate']]) {
      if (move) key(move);
      if (what.includes('moving on')) continue;
      key('x');
      T.eq(code(), start, `nothing placed on ${what}`);
    }
    T.ok(/multi-wire gate/.test(q('.cz-tip').textContent), 'the tip says why');
    key('ArrowUp'); key('ArrowLeft'); key('ArrowLeft');
    T.eq(selH(), tall, 'a permutation is as tall as the wires it orders');
    key('ArrowDown'); key('ArrowRight'); key('x');
    T.ok(/\\gate\{X\}/.test(code()) && !/\\targ/.test(code()), 'the target of a CNOT is replaced');
  } finally {
    q('[data-qe="done"]').click();
  }
});

T.test('quantikz: library math inherits ink outside the isolated label image', () => {
  const host = document.createElement('div');
  host.style.color = 'rgb(230, 225, 215)';
  host.innerHTML = TD.qcMini('\\gate{H}');
  document.body.append(host);
  try {
    const mask = host.querySelector('mask');
    T.ok(mask && mask.querySelector('image.svg-label'), 'math image supplies alpha mask');
    const label = host.querySelector('rect[mask]');
    T.eq(getComputedStyle(label).fill, 'rgb(230, 225, 215)', 'dark theme ink');
    host.style.color = 'rgb(28, 27, 25)';
    T.eq(getComputedStyle(label).fill, 'rgb(28, 27, 25)', 'theme change recolors existing label');
  } finally { host.remove(); }
});

T.test('quantikz editor: dragging a tall gate previews the actual full gate at canvas scale', async () => {
  TD.qcEditor.open(qc(wrap('\\gate[3][2cm]{U} & \\\\\n & \\\\\n &')), () => {});
  await new Promise((r) => setTimeout(r, 50));
  const root = document.querySelector('#qcModal'), q = (s) => root.querySelector(s);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  const box = q('.qe-gbox'), b = box.getBoundingClientRect(), svg = box.ownerSVGElement;
  const capture = svg.setPointerCapture; svg.setPointerCapture = () => {};
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  const pointer = (target, type, cx, cy) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: cx, clientY: cy }));
  try {
    pointer(box, 'pointerdown', x, y);
    pointer(svg, 'pointermove', x + 20, y + 20);
    const preview = q('.qe-drag-preview');
    T.ok(preview, 'move preview shown');
    const gate = preview.querySelector('rect');
    T.ok(preview.getBoundingClientRect().height >= b.height, 'full three-wire height preserved');
    T.ok(preview.getBoundingClientRect().width >= b.width, 'custom width preserved');
    T.ok(gate && preview.querySelector('[aria-label="$U$"]'), 'actual gate and label included');
    pointer(svg, 'pointerup', x, y);
  } finally {
    svg.setPointerCapture = capture;
    q('[data-qe="done"]').click();
  }
});

T.test('quantikz editor: vertical wires replace each other and imported last wire wins', async () => {
  TD.qcEditor.open(qc(wrap('\\gate{H}\\vqw{1}\\vcw{1} & \\\\ &')), () => {});
  await new Promise(r => setTimeout(r, 50));
  const root = document.querySelector('#qcModal'), q = s => root.querySelector(s);
  const src = () => q('.cz-code textarea').value;
  const choose = name => {
    const item = q(`[data-item="${name}"]`);
    item.setPointerCapture = () => {};
    for (const type of ['pointerdown', 'pointerup']) item.dispatchEvent(new PointerEvent(type, {bubbles:true, button:0, pointerId:1}));
  };
  const key = k => window.dispatchEvent(new KeyboardEvent('keydown', {key:k, bubbles:true}));
  try {
    T.ok(!src().includes('\\vqw') && src().includes('\\vcw'), 'last imported wire wins');
    key('ArrowUp');
    choose('vqw');
    T.ok(src().includes('\\gate{H}') && src().includes('\\vqw') && !src().includes('\\vcw'), 'quantum replaces classical without removing gate');
    key('ArrowLeft');
    choose('vcw');
    T.ok(src().includes('\\vcw') && !src().includes('\\vqw'), 'classical replaces quantum');
    q('[data-qe="undo"]').click();
    T.ok(src().includes('\\vqw') && !src().includes('\\vcw'), 'undo restores previous wire');
  } finally { q('[data-qe="done"]').click(); }
});

T.test('quantikz editor: context label direction checks boundaries and the whole selection', async () => {
  const cases = [
    {body:' & \\\\ & \\\\ &', row:0, bottom:false},
    {body:' & \\\\ & \\\\ &', row:2, bottom:true},
    {body:' & \\\\ & \\\\ &', row:1, bottom:false},
    {body:' & \\gate{X} \\\\ & \\\\ &', row:1, range:true, bottom:true},
    {body:'\\gate{X} & \\\\ & \\\\ & \\gate{Y}', row:1, range:true, bottom:false},
    {body:'\\gate[2]{U} & \\\\ & \\\\ & \\\\ &', row:2, bottom:true},
  ];
  for (const test of cases) {
    TD.qcEditor.open(qc(wrap(test.body)), () => {});
    await new Promise(r => setTimeout(r, 50));
    const root = document.querySelector('#qcModal'), q = s => root.querySelector(s);
    const key = (k, shiftKey=false) => window.dispatchEvent(new KeyboardEvent('keydown', {key:k, shiftKey, bubbles:true}));
    try {
      key('ArrowUp');
      for (let i=0; i<test.row; i++) key('ArrowDown');
      if (test.range) key('ArrowRight', true);
      const b = q('.qe-sel').getBoundingClientRect();
      q('.qe-sel').dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true, clientX:b.x+b.width/2, clientY:b.y+b.height/2}));
      const action = document.querySelector(`.qe-ctx:not(.leaving) [data-act="${test.bottom ? 'glabelbelow' : 'glabel'}"]`);
      T.ok(action && action.textContent.includes(test.bottom ? 'Below' : 'Above'), 'menu direction: '+JSON.stringify(test));
      T.eq(action.querySelector('svg text').textContent, 'A', 'label icon uses A');
      T.eq(action.querySelector('svg path').getAttribute('d'), test.bottom ? 'M3 4h14' : 'M3 16h14', 'icon matches direction');
      action.click();
      T.ok(Array.from(q('.cz-props').querySelectorAll('button')).some(b => b.textContent === 'Above'), 'label position says Above');
      T.eq(q('.cz-code textarea').value.includes('label position=below'), test.bottom, 'insert matches menu');
    } finally { q('[data-qe="done"]').click(); }
  }
});

T.test('quantikz editor: focused code stays unwrapped and shows edits while scrolling', async () => {
  const long = '\\lstick{$q_0$} & ' + Array(24).fill('\\gate{H}').join(' & ');
  TD.qcEditor.open(qc(wrap(long)), () => {});
  await new Promise(r => setTimeout(r, 50));
  const root = document.querySelector('#qcModal'), q = s => root.querySelector(s);
  try {
    const code = q('.cz-code textarea');
    code.focus();
    await new Promise(r => requestAnimationFrame(r));
    let overlay = q('.tx-hl');
    T.eq(code.wrap, 'off');
    T.eq(getComputedStyle(overlay).whiteSpace, 'pre', 'focus preserves whitespace');
    code.value = code.value.replace('q_0', 'changed_0');
    code.dispatchEvent(new Event('input', {bubbles:true}));
    await new Promise(r => requestAnimationFrame(r));
    overlay = q('.tx-hl');
    T.ok(overlay.textContent.includes('changed_0'), 'highlighted copy shows the edit');
    T.ok(code.scrollWidth > code.clientWidth, 'long lines scroll horizontally');
    code.scrollLeft = 150;
    await new Promise(r => requestAnimationFrame(r));
    T.ok(Math.abs(overlay.scrollLeft-code.scrollLeft) <= 1, 'horizontal scroll stays aligned');
  } finally { q('[data-qe="done"]').click(); }
});

T.test('quantikz editor: label offset sliders update code and preview with undo', async () => {
  for (const annotation of ['\\gategroup[1,steps=1,style={draw=none}]{offsetlabel}', '\\slice{offsetlabel}']) {
    TD.qcEditor.open(qc(wrap('\\gate{H}' + annotation + ' & \\\\ &')), () => {});
    await new Promise(r => setTimeout(r, 50));
    const root = document.querySelector('#qcModal'), q = s => root.querySelector(s);
    const src = () => q('.cz-code textarea').value;
    const label = () => L(src()).ops.find(o => o.k === 'text' && o.t === 'offsetlabel');
    try {
      window.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowUp', bubbles:true}));
      const before = label();
      for (const [axis, value] of [['x','0.5'], ['y','0.25']]) {
        const slider = q(`input[data-f^="offset${axis}:"]`);
        T.ok(slider && slider.type === 'range', 'offset slider exists');
        slider.dispatchEvent(new FocusEvent('focusin', {bubbles:true}));
        slider.value = value; slider.dispatchEvent(new Event('input', {bubbles:true}));
        q(`input[data-f^="offset${axis}:"]`).dispatchEvent(new FocusEvent('focusout', {bubbles:true}));
      }
      T.ok(src().includes('xshift=0.5cm') && src().includes('yshift=0.25cm'), 'exports standard TikZ shifts');
      const after = label();
      near(after.x-before.x, 0.5*PX, 0.01, 'positive X moves right');
      near(after.y-before.y, -0.25*PX, 0.01, 'positive Y moves up');
      q('[data-qe="undo"]').click();
      near(label().y, before.y, 0.01, 'undo restores vertical offset');
    } finally { q('[data-qe="done"]').click(); }
  }
});

T.test('quantikz editor: a stick label is maths by default (the palette writes $…$, its box opens as maths and writes $…$ back); one in text stays text', async () => {
  T.ok(/\\lstick\{\$\\ket\{0\}\$\}/.test(TD.QC_DEFAULT), 'the default circuit: ' + TD.QC_DEFAULT);
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // the editor fits its view again on the next frame, and maths still in the queue may change its labels: both waited
  // for (up to 5 s), as fixed waits of 300 and 400 ms were too short for a loaded runner
  const settle = async () => { for (const end = Date.now() + 5000; ;) { await TD.math.whenReady(); await frame(); if ((!TD.math.pending && !document.querySelector('#qcModal .math-pending')) || Date.now() > end) return; } };
  TD.qcEditor.open(qc(wrap('\\lstick{$\\ket{0}$} & \\gate{H} \\\\\n\\lstick{in} & ')), () => {});
  await settle();
  const stage = [...document.querySelectorAll('#qcModal svg')].sort((a, b) => { const A = a.getBoundingClientRect(), B = b.getBoundingClientRect(); return B.width * B.height - A.width * A.height; })[0];
  const code = () => document.querySelector('#qcModal .cz-code textarea').value;
  // the input labels, top to bottom (the leftmost of each wire)
  const sticks = () => { const all = [...stage.querySelectorAll('image.svg-label, foreignObject')].map((i) => i.getBoundingClientRect()), x0 = Math.min(...all.map((r) => r.x)); return all.filter((r) => r.x < x0 + 20).sort((a, b) => a.y - b.y); };
  const labels = sticks();
  // synthetic pointers are not active pointers: capturing one throws in Firefox (as in the other editors' tests)
  const capture = stage.setPointerCapture; stage.setPointerCapture = () => {};
  // (a double-click: two presses in quick succession, as the editor reads them)
  const open = async (r) => {
    const at = { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0, bubbles: true, pointerId: 1 };
    for (let k = 0; k < 2; k++) { stage.dispatchEvent(new PointerEvent('pointerdown', at)); stage.dispatchEvent(new PointerEvent('pointerup', at)); }
    await frame();
    return document.querySelector('.td-pop-ta:not(.leaving)');
  };
  const close = async (box) => { box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await frame(); };
  try {
    T.eq(labels.length, 2, 'both input labels are drawn');
    let box = await open(labels[0]);
    if (!box) return; // the MathLive editor
    T.eq(box.value, '\\ket{0}', 'the stick opens as its maths, without the $');
    box.value = '\\small \\ket{1}'; box.dispatchEvent(new Event('input', { bubbles: true })); await frame();
    T.ok(code().includes('\\lstick{\\small $\\ket{1}$}'), 'written back in $…$, a size switch before it: ' + code());
    await close(box);
    await settle(); // (redrawn at the new label's size)
    box = await open(sticks()[1]);
    T.ok(box && box.value === 'in', 'a stick in text opens as its text: ' + box?.value);
    box.value = 'end'; box.dispatchEvent(new Event('input', { bubbles: true })); await frame();
    T.ok(code().includes('\\lstick{end}'), 'and stays text: ' + code());
    await close(box);
  } finally { stage.setPointerCapture = capture; document.querySelector('#qcModal [data-qe="done"]')?.click(); await frame(); }
});

T.test('quantikz editor: a control\'s line down is Auto (classical from a classical wire), Quantum or Classical', async () => {
  const start = '\\meter{} & \\setwiretype{c} \\ctrl{1} & \\gate{U} \\\\\n & \\targ{} & \\targ{}';
  TD.qcEditor.open(qc(wrap(start)), () => {});
  await new Promise(r => setTimeout(r, 50));
  const root = document.querySelector('#qcModal'), q = s => root.querySelector(s);
  const src = () => q('.cz-code textarea').value;
  const key = k => window.dispatchEvent(new KeyboardEvent('keydown', {key:k, bubbles:true}));
  const on = () => q('[data-qe="vw"].on')?.dataset.v;
  const lines = () => (src().match(/vertical wire=\w/g) || []).join(' ');
  try {
    T.ok(!/vertical wire/.test(src()), 'opening leaves the code as written');
    key('ArrowUp'); key('ArrowRight');
    T.eq(on(), 'q', 'a quantum line from a classical wire, as written, shows Quantum');
    q('[data-qe="vw"][data-v="auto"]').click();
    T.eq(lines(), 'vertical wire=c', 'Auto: a classical line from a classical wire');
    q('[data-qe="vw"][data-v="q"]').click();
    T.eq(lines(), 'vertical wire=q', 'Quantum is written');
    q('[data-qe="vw"][data-v="auto"]').click();
    key('ArrowRight'); key('c');
    T.eq(QC.grid(QC.unwrap(src()).inner)[0][2].trim(), '\\ctrl[vertical wire=c]{1}', 'a control placed on a classical wire draws a classical line');
    T.eq(lines(), 'vertical wire=c vertical wire=c', 'both Auto controls are classical');
    key('ArrowLeft'); key('ArrowLeft'); // placing stepped on
    q('[data-qe="wt"][data-v="q"]').click();
    T.ok(!/vertical wire/.test(src()), 'the wire turned quantum: Auto controls follow');
    q('[data-qe="undo"]').click();
    T.eq(lines(), 'vertical wire=c vertical wire=c', 'undo brings the classical lines back');
    key('ArrowRight');
    q('[data-qe="vw"][data-v="c"]').click();
    key('ArrowLeft');
    q('[data-qe="wt"][data-v="q"]').click();
    T.eq(lines(), 'vertical wire=c', 'a chosen Classical stays when the wire turns quantum');
  } finally { q('[data-qe="done"]').click(); }
});
