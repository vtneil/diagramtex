// A size switch typed in a block editor's maths field (src/editors/math-label.ts): \small x is written \small $x$ (or
// \small \(x\)), not $\small x$, which TeX skips; the field shows it back as \small x, and the block draws it at 9pt.
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const type = async (f, v) => { f.focus(); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); f.blur(); await frame(); };
const done = async (modal) => { [...document.querySelectorAll(`${modal} button`)].find((b) => b.textContent.trim() === 'Done')?.click(); await frame(); };

T.test('maths fields: \\small in a K-map label goes before its formula and shows back as typed', async () => {
  TD.kmapEditor.open({ src: TD.KMAP_DEFAULT }, () => {});
  await frame();
  try {
    const fld = () => document.querySelector('#kmModal [data-f="l0"]');
    const code = () => document.querySelector('#kmModal textarea').value;
    await type(fld(), '\\small x');
    T.ok(code().includes('[\\small $x$]'), 'written \\small $x$: ' + code().split('\n')[0]);
    T.eq(fld().value, '\\small x', 'shown back');
    await type(fld(), 'y');
    T.ok(code().includes('[$y$]'), 'a label with no switch as before');
  } finally { await done('#kmModal'); }
});

T.test('maths fields: \\small in a state label (Automata) is written before its formula', async () => {
  const src = '\\begin{tikzpicture}[->, >=Stealth]\n  \\node[state] (a) at (0,0) {$q_0$};\n\\end{tikzpicture}';
  TD.fsmEditor.open({ src }, () => {});
  await TD.math.whenReady(); await frame();
  const svg = document.querySelector('#fsmModal .fsm-svg'), capture = svg.setPointerCapture;
  svg.setPointerCapture = () => {};
  try {
    const im = [...svg.querySelectorAll('image, foreignObject')].find((x) => /q_0/.test(x.getAttribute('aria-label') || x.textContent));
    const r = im.getBoundingClientRect(), at = { bubbles: true, pointerId: 1, button: 0, buttons: 1, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    svg.dispatchEvent(new PointerEvent('pointerdown', at)); svg.dispatchEvent(new PointerEvent('pointerup', { ...at, buttons: 0 })); await frame();
    const fld = document.querySelector('#fsmModal [data-f="text"]');
    T.ok(fld, 'the state is selected');
    await type(fld, '\\small x');
    const code = document.querySelector('#fsmModal textarea').value;
    T.ok(code.includes('{\\small $x$}'), 'written \\small $x$: ' + code);
    T.eq(document.querySelector('#fsmModal [data-f="text"]').value, '\\small x', 'shown back');
  } finally { svg.setPointerCapture = capture; await done('#fsmModal'); }
});

T.test('maths fields: blocks with \\small before a label compile (Automata, K-map, Timing, 3D)', () => {
  const g3 = '\\tdplotsetmaincoords{70}{110}\n\\begin{tikzpicture}[tdplot_main_coords]\n  \\draw[->] (0,0,0) -- (2,0,0) node[above]{\\small $x$};\n\\end{tikzpicture}';
  const blocks = [
    ['automata', TD.FSM_DEFAULT.replace('{$q_1$}', '{\\small $q_1$}').replace('node {$a$} (q1)', 'node {\\small $a$} (q1)')],
    ['kmap', TD.KMAP_DEFAULT.replace('[$D$]', '[\\small $D$]')],
    ['timing', TD.TIMING_DEFAULT.replace('{$t_{su}$}', '{\\small $t_{su}$}')],
    ['geo3d', g3],
  ];
  for (const [type, src] of blocks) T.tex('small-label-' + type, TD.toTikz([{ type, x: 0, y: 0, src, color: '#000000', id: 'b' }], { standalone: true }));
});
