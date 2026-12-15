// The 2026-12-13 audit's findings (docs/qa/2026-12-13-audit/NOTES.md) replayed in the browser, numbered as there. The
// figure wrapping, Spread Out and snapping ones are in tests/tikz-figure.mjs and tests/smart-snap.mjs, the parsers' in
// tests/parser-hangs.mjs.
{
  const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const $ = (q, el = document) => el.querySelector(q);
  const near = (a, b, msg, eps = 0.02) => T.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
  const fire = (el, t, o = {}) => el.dispatchEvent(new Event(t, { bubbles: true, ...o }));
  const type = (el, v) => { el.focus(); el.value = v; fire(el, 'input'); };
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  const shapes = () => TD.state.doc.shapes;
  const board = (list) => { TD.app.newDoc('Audit', list, null, null, null, 'board'); TD.app.render(); return shapes(); };
  const picked = (...list) => { TD.state.sel = new Set(list.map((s) => s.id)); TD.app.render(); TD.app.renderProps(); };
  const rect = (x, y, w, h, o = {}) => ({ ...T.make('rect'), x, y, w, h, radius: 0, ...o });
  // a block editor open on some code, closed again without saving
  const inEditor = async (editor, modal, action, block, fn) => {
    const root = document.getElementById(modal), confirm = TD.confirm;
    TD[editor].open(block, () => {}); await wait(80);
    const ta = $('.cz-code textarea', root), svg = $('.cz-svg', root);
    const press = (x, y, o = {}) => { for (const t of ['pointerdown', 'pointerup']) svg.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, button: 0, buttons: t === 'pointerdown' ? 1 : 0, pointerId: 1, bubbles: true, cancelable: true, ...o })); };
    const cap = svg.setPointerCapture; svg.setPointerCapture = () => {}; // (a synthetic pointer cannot be captured)
    // the middle of a label drawn in the stage, by its text (a formula's picture has its LaTeX as its name)
    const label = (s) => { const el = [...svg.querySelectorAll('foreignObject, text, image')].find((f) => (f.getAttribute('aria-label') ?? f.textContent).replace(/^\$|\$$/g, '').trim() === s); T.ok(el, `“${s}” is drawn: ${[...svg.querySelectorAll('foreignObject, text, image')].map((f) => f.getAttribute('aria-label') ?? f.textContent)}`); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    try {
      await fn({ root, svg, press, label, code: () => ta.value, act: (a) => $(`[data-${action}="${a}"]`, root), field: (f) => $(`[data-f="${f}"]`, root) });
    } finally {
      svg.setPointerCapture = cap;
      TD.confirm = async () => true; document.activeElement?.blur();
      for (let i = 0; i < 3 && !root.hidden; i++) { $(`[data-${action}="cancel"]`, root).click(); await wait(40); }
      TD.confirm = confirm;
      T.ok(root.hidden, 'the editor closes');
    }
  };

  T.test('audit 2: undoing the page away from a diagram drops the canvas steps that were its', () => {
    TD.app.newDoc('Undo', [rect(0, 0, 60, 40)]); TD.app.setMode('document');
    const doc = TD.state.doc, first = doc.blocks.find((b) => b.type === 'diagram'), keep = JSON.stringify(first.shapes);
    TD.docview.render();
    doc.blocks.push({ id: 'audit2', type: 'diagram', name: 'Second', shapes: [] }); TD.docview.changed();
    TD.app.setActiveBlock(doc.blocks.length - 1); TD.app.setMode('diagram');
    TD.app.begin(); shapes().push(rect(0, 0, 10, 10), rect(20, 0, 10, 10)); TD.app.commit();
    TD.app.begin(); shapes().reverse(); TD.app.commit();
    T.ok(TD.state.undo.length >= 2, 'the second diagram has steps');
    TD.app.setMode('document');
    for (let i = 0; i < 6 && TD.state.doc.blocks.some((b) => b.id === 'audit2'); i++) TD.docview.applyUndo(true);
    T.ok(!TD.state.doc.blocks.some((b) => b.id === 'audit2'), 'it is undone away');
    T.eq(TD.state.undo.length, 0, 'and so are its steps');
    TD.app.setMode('diagram'); TD.app.cmd.undo();
    T.eq(JSON.stringify(TD.state.doc.blocks.find((b) => b.type === 'diagram').shapes), keep, 'the first diagram is as it was');
  });

  T.test('document undo: what is drawn in a diagram outlasts the page\'s own steps', () => {
    const blocks = () => TD.state.doc.blocks, last = () => blocks().length - 1, count = () => blocks().map((b) => (b.type === 'diagram' ? b.shapes.length : b.type)).join(',');
    const start = () => { TD.app.newDoc('Steps', [rect(0, 0, 60, 40)]); TD.app.setMode('document'); TD.docview.render(); };
    const step = (fn) => { fn(); TD.docview.changed(); TD.docview.render(); };
    const draw = (i) => { TD.app.setActiveBlock(i); TD.app.setMode('diagram'); TD.app.begin(); shapes().push(rect(90, 0, 10, 10)); TD.app.commit(); TD.app.setMode('document'); };
    const undo = () => TD.docview.applyUndo(true), redo = () => TD.docview.applyUndo(false);
    // added, drawn in, undone and redone
    start(); step(() => blocks().push({ type: 'diagram', name: 'B', shapes: [] })); draw(last());
    undo(); T.eq(count(), '1', 'the new diagram is undone'); redo(); T.eq(count(), '1,1', 'redone, it has what was drawn in it');
    undo(); redo(); T.eq(count(), '1,1', 'and again');
    // deleted, brought back, drawn in, deleted again by redo and brought back again
    step(() => blocks().pop()); undo(); draw(last()); T.eq(count(), '1,2');
    redo(); T.eq(count(), '1', 'deleted again'); undo(); T.eq(count(), '1,2', 'back with the later drawing');
    // a step that changed a diagram where it stands takes back that change alone, and the canvas keeps its steps
    start(); const i = blocks().findIndex((b) => b.type === 'diagram'); step(() => { blocks()[i].note = 'n'; }); draw(i);
    const steps = TD.state.undo.length; T.ok(steps, 'the canvas has a step');
    undo(); T.eq([blocks()[i].note, blocks()[i].shapes.length, TD.state.undo.length], [undefined, 2, steps]);
    redo(); T.eq([blocks()[i].note, blocks()[i].shapes.length], ['n', 2]);
    // a text block is put back as before
    start(); step(() => blocks().push({ type: 'text', text: 'a' })); step(() => { blocks()[last()].text = 'b'; });
    undo(); T.eq(blocks()[last()].text, 'a'); redo(); T.eq(blocks()[last()].text, 'b'); undo(); undo(); T.eq(count(), '1'); redo(); T.eq(blocks()[last()].text, 'a', 'redone as that step left it'); redo(); T.eq(blocks()[last()].text, 'b');
  });

  T.test('audit 3: a whiteboard made from diagrams keeps their parameters and guides', () => {
    const g = [{ id: 'g1', axis: 'x', position: 10 }];
    TD.app.newDoc('Vars', null, null, [{ id: 'b1', type: 'diagram', name: 'D', shapes: [rect(0, 0, 40, 20)], vars: { a: 2 }, guides: g }], null, 'board');
    const b = TD.state.doc.blocks.find((q) => q.type === 'diagram');
    T.eq(b.shapes.length, 1, 'its shapes'); T.eq(b.vars, { a: 2 }, 'its parameters'); T.eq(b.guides, g, 'its guides');
    const back = TD.app.parseProject(TD.app.projectJson(TD.state.doc)).blocks.find((q) => q.type === 'diagram');
    T.eq([back.vars, back.guides], [{ a: 2 }, g], 'and so does its file, read again');
  });

  T.test('audit 4: Enter on a question\'s third button gives that button\'s answer', async () => {
    const asked = TD.ask('Audit', 'Which?', { ok: 'Replace', alt: 'Keep both' }); await wait(80);
    const b = $('[data-r="2"]'); T.ok(b && b.textContent.trim() === 'Keep both', 'the third button');
    b.focus(); key(b, 'Enter');
    T.eq(await Promise.race([asked, wait(1000).then(() => 'no answer')]), 'alt');
    await wait(200);
  });

  T.test('audit 5: a flyout shut and opened again while it fades can be used', async () => {
    board([]);
    const b = $('[data-fly="shapes"]'), fly = () => $('#fly-shapes')?.closest('.popover, .kit-pop') || $('#fly-shapes');
    b.click(); await wait(300); T.ok(fly(), 'it opens');
    b.click(); await wait(40); b.click(); await wait(350);
    T.ok(fly(), 'it is open again'); T.ok(!fly().classList.contains('leaving') && getComputedStyle(fly()).pointerEvents !== 'none', 'and takes the pointer: ' + fly().className);
    b.click(); await wait(300);
  });

  T.test('audit 6: pages chosen before all but one were deleted do not stop the export', async () => {
    const mode = TD.state.mode, C = TD.app.cmd, panel = async () => { C.runCmd('export'); await wait(250); return $('.exp-fmt')?.closest('.popover'); }, shut = async () => { key(document.body, 'Escape'); await wait(250); };
    try {
      TD.app.newDoc('Audit pages'); TD.app.setMode('page'); await wait(60); C.addPage(); await wait(60);
      T.eq(C.pageCount(), 2, 'two pages');
      T.ok(await panel(), 'the panel opens'); type($('#expPages'), '2'); fire($('#expPages'), 'change'); await wait(); await shut();
      C.undo(); await wait(60); T.eq(C.pageCount(), 1, 'one page');
      const p = await panel(); T.ok(p, 'the panel opens'); T.ok(!$('#expPages', p), 'with no Pages row'); T.ok($('[data-ego]', p) && !$('[data-ego]', p).disabled, 'and it can export');
      await shut();
    } finally { TD.app.setMode(mode); }
  });

  T.test('audit 7: hidden layers are in no page\'s export; a diagram of hidden ones alone has no file to give', async () => {
    const url = URL.createObjectURL, click = HTMLAnchorElement.prototype.click, blobs = [], auto = TD.state.mode;
    URL.createObjectURL = (b) => { blobs.push(b); return url.call(URL, b); }; HTMLAnchorElement.prototype.click = function () {};
    const saved = async () => { for (let i = 0; i < 40 && !blobs.length; i++) await wait(50); return blobs.length ? await blobs.pop().text() : null; };
    try {
      TD.app.newDoc('Audit page'); TD.app.setMode('page'); // (its page is a sheet of its own)
      shapes().push(rect(40, 40, 60, 40, { stroke: '#654321' }), rect(200, 200, 60, 40, { hidden: true, stroke: '#123456' })); TD.app.render(); await TD.math.whenReady(); await wait(60);
      TD.app.cmd.runCmd('svg');
      const page = await saved();
      T.ok(page && page.includes('#654321'), 'the page has the rectangle shown'); T.ok(!page.includes('#123456'), 'and not the hidden one');
      blobs.length = 0;
      TD.app.setMode('diagram'); shapes().splice(0, Infinity, rect(0, 0, 60, 40, { hidden: true })); TD.app.render(); await wait();
      TD.app.cmd.runCmd('svg'); await wait(300);
      T.eq(blobs.length, 0, 'nothing shown: no file');
    } finally { URL.createObjectURL = url; HTMLAnchorElement.prototype.click = click; TD.app.setMode(auto); }
  });

  T.test('audit 8: a preset replaced while No Colour is on is the colour shown; an empty one kept before is its default', async () => {
    const LS = 'diagramtex.presets', was = localStorage.getItem(LS), open = () => TD.openColorPicker(document.body, { value: null, nullable: true, fills: true, onInput: () => {}, onChange: () => {} });
    try {
      open(); await wait(60);
      $('.popover.cp .cp-edit').click(); await wait();
      $('.popover.cp .cp-presets [data-i="0"]').click(); await wait();
      const kept = JSON.parse(localStorage.getItem(LS));
      T.ok(/^#[0-9a-f]{6}/i.test(kept[0]), 'a colour is stored: ' + JSON.stringify(kept[0]));
      $('.popover.cp .cp-edit').click(); await wait();
      $('.popover.cp [data-tab="grad"]').click(); await wait();
      T.ok($('.popover.cp [data-pane="grad"]'), 'the Gradient pane opens');
      $('.popover.cp [data-tab="basic"]').click(); await wait();
      // put back as it was, so the next suites see the presets they know
      $('.popover.cp .cp-presets [data-i="0"]').click(); await wait();
    } finally { TD.closeColorPicker(); await wait(160); if (was == null) localStorage.removeItem(LS); else localStorage.setItem(LS, was); }
  });

  T.test('audit 54: Esc drops a half-typed colour and gives the focus back to its control', async () => {
    const b = document.createElement('button'); document.body.append(b);
    const got = [];
    try {
      b.focus();
      TD.openColorPicker(b, { value: '#c62828', onInput: (v) => got.push(v), onChange: (v) => got.push(v) }); await wait(60);
      const hex = [...document.querySelectorAll('.popover.cp input')].find((i) => /c62828/i.test(i.value));
      T.ok(hex, 'the hex field'); hex.focus(); hex.value = '00ff00'; key(hex, 'Escape');
      T.ok(!got.some((v) => /00ff00/i.test(v || '')), 'what was typed is dropped: ' + JSON.stringify(got));
      T.ok(document.activeElement === b, 'the focus is on the control');
    } finally { TD.closeColorPicker(); await wait(160); b.remove(); }
  });

  T.test('audit 9: a side handle of a scaled rectangle moves that side only', () => {
    const s = rect(0, 0, 100, 50, { objectScale: 2 }), R = TD.TYPES.rect, h = (k) => { const q = R.handles(s).find((x) => x.k === k); T.ok(q, 'handle ' + k); return { x: q.x, y: q.y }; };
    const nw = h('nw'), se = h('se'), e = h('e');
    R.setHandle(s, 'e', { x: e.x + 40, y: e.y + 17 }, {}, { ...s });
    near(h('nw').x, nw.x, 'the left side'); near(h('nw').y, nw.y, 'the top'); near(h('se').x, se.x + 40, 'the right side'); near(h('se').y, se.y, 'the bottom');
  });

  T.test('audit 10: a scaled connector still ends on the object it is attached to', () => {
    const a = rect(0, 0, 60, 40), l = { ...T.make('line'), x1: 60, y1: 20, x2: 200, y2: 120, link1: { id: a.id, u: 1, v: 0.5 } };
    board([a, l]);
    TD.app.begin(); shapes()[1].objectScale = 2; shapes()[0].x += 30; shapes()[0].y -= 10; TD.app.commit(); TD.app.render();
    const s = shapes()[1], e = TD.TYPES.line.handles(s).find((q) => q.k === 'p1');
    T.ok(s.link1, 'still attached'); near(e.x, 90, 'its end, across', 0.05); near(e.y, 10, 'and down', 0.05);
  });

  T.test('audit 11: a connector flipped, turned, aligned or spaced out without its objects lets go of them', () => {
    for (const act of ['r:fliph', 'r:cw', 'l:left']) {
      const a = rect(0, 0, 60, 40), b = rect(200, 120, 60, 40), o = rect(-100, 300, 60, 40);
      const c = { ...T.make('curve'), x1: 60, y1: 20, x2: 200, y2: 140, cx1: 120, cy1: 20, cx2: 140, cy2: 140, link1: { id: a.id, u: 1, v: 0.5 }, link2: { id: b.id, u: 0, v: 0.5 } };
      board([a, b, o, c]); picked(c, ...(act === 'l:left' ? [o] : []));
      const before = { ...shapes()[3] };
      TD.app.cmd.ctxAct(act);
      const q = shapes()[3];
      T.ok(!q.link1 && !q.link2, `${act} lets go of both`); T.ok(JSON.stringify([q.x1, q.y1, q.x2, q.y2]) !== JSON.stringify([before.x1, before.y1, before.x2, before.y2]), `${act} moved it`);
      T.eq([shapes()[0].x, shapes()[1].x], [0, 200], 'what it joined stays');
    }
  });

  T.test('audit 13: text and cells starting with [ or *, and trailing empty cells, compile', () => {
    const tx = (text, y) => T.make('text', { y, set: { text } });
    const list = [tx('a\n[b] c', 0), tx('a\n* b', 2), tx('50% & #1\n% x', 4), tx('[x]', 6)];
    const tex = TD.toTikz(list, { standalone: true });
    T.tex('audit 13 text', tex);
    const t = TD.table.fromLatex('\\begin{tabular}{lll}\na & b & c \\\\\n{[}x] & y & \\\\\n{*} & & \\\\\n\\end{tabular}').table;
    T.eq(t.cells[1][0].t, '[x]', 'read back without its guard');
    const out = TD.table.toLatex(t), code = typeof out === 'string' ? out : out.code ?? out.tex;
    T.ok(!/\\\\\s*(?:\\hline\s*)?\[x/.test(code), 'no row starts with [: ' + code);
    T.tex('audit 13 table', `\\documentclass{article}\n\\usepackage{booktabs,array,multirow,colortbl,xcolor}\n\\begin{document}\n${code}\n\\end{document}`);
  });

  T.test('audit 14: \\foreach puts its values in as they are, and leaves a group round a number alone', () => {
    const r = TD.importLatex('\\begin{tikzpicture}\n\\foreach \\x in {1,2} { \\draw (\\x,0) rectangle (\\x+0.5,1); \\node at (\\x,2) {$x_{12}^{\\x}$}; }\n\\end{tikzpicture}');
    const list = r.blocks.flatMap((b) => b.shapes || []);
    T.eq(list.filter((s) => s.type === 'rect').length, 2, 'two rectangles');
    const texts = list.filter((s) => s.type === 'text').map((s) => s.text.replace(/\s/g, ''));
    T.eq(texts, ['$x_{12}^{1}$', '$x_{12}^{2}$'], 'the subscript keeps its braces');
  });

  T.test('audit 15, 16: a header over a merged cell selects the cell shown; a rule colour adds no stripes', async () => {
    const C = TD.app.cmd, W = TD.tableWs, host = $('#tableview');
    C.setTable(true); await wait(80);
    const was = W.model;
    try {
      W.importText('\\begin{tabular}{lll}\n\\multicolumn{2}{c}{Merged} & c \\\\\na & b & d \\\\\n\\end{tabular}'); await wait(60);
      $('[data-ch="1"]', host).dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, cancelable: true })); dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); await wait();
      T.eq($('.tb-fxin', host).value, 'Merged', 'the formula bar has the merged cell\'s text');
      const g = W.range(); T.eq([g.r0, g.r1, g.c1], [0, 1, 1], 'down to the last row');
      type($('.tb-fxin', host), 'Over two'); $('.tb-fxin', host).blur(); await wait();
      T.eq(W.model.cells[0][0].t, 'Over two', 'what is typed goes into the cell shown'); T.eq(W.model.cells[0][1].t || '', '', 'not under it');
      // the rule colour, picked: no stripes come with it
      W.select([1, 0]); await wait();
      const b = $('[data-k="ruleColor"], [data-tk="ruleColor"], [data-col="ruleColor"]') || [...document.querySelectorAll('button')].find((q) => Object.values(q.dataset).includes('ruleColor'));
      T.ok(b, 'a rule colour button'); b.click(); await wait(60);
      $('.popover.cp .cp-presets [data-i="0"]').click(); await wait(); TD.closeColorPicker(); await wait(160);
      T.ok(/^#/.test(W.model.ruleColor || ''), 'the rules take it: ' + W.model.ruleColor);
      T.eq([W.model.stripe || '', W.model.stripe2 || ''], ['', ''], 'no stripes');
    } finally { TD.closeColorPicker(); W.model = was; C.setTable(false); await wait(60); }
  });

  T.test('audit 17, 18: ZX fractions and [amp] separators survive an edit', async () => {
    const zx = (o, sep) => ({ ...T.make('zx'), src: `\\begin{ZX}${o}\n  \\zxFracZ{\\pi}{4} \\rar ${sep} \\zxX{\\beta}\n\\end{ZX}` });
    for (const [o, sep] of [['', '&'], ['[ampersand replacement=\\&]', '\\&']]) await inEditor('zxEditor', 'zxModal', 'ze', zx(o, sep), async (E) => {
      E.press(...E.label('\\boldsymbol{\\beta}')); await wait();
      const f = E.field('phase') || $('.cz-props input', E.root);
      T.ok(f, 'the phase field'); type(f, '\\gamma'); await wait(); document.activeElement.blur(); await wait();
      const c = E.code();
      T.ok(/\\zxFracZ\{\\pi\}\{4\}/.test(c), 'the fraction is kept: ' + c); T.ok(/\\gamma/.test(c), 'the edit is in: ' + c);
      T.ok(sep === '&' ? /[^\\]&/.test(c) : /\\&/.test(c.replace(/\[.*?\]/, '')) && !/[^\\]&/.test(c), `its ${sep}: ${c}`);
    });
  });

  T.test('audit 19: a tree of phantoms has a size', () => {
    const L = TD.ft.layout({ src: '\\begin{forest}\n[a, phantom [b, phantom] [c, phantom]]\n\\end{forest}' });
    for (const [k, v] of Object.entries(L)) if (typeof v === 'number') T.ok(isFinite(v), `${k} is ${v}`);
    for (const b of [L.box, L.bb].filter(Boolean)) for (const v of Object.values(b)) T.ok(isFinite(v), 'its box is finite: ' + JSON.stringify(b));
  });

  T.test('audit 20: Reverse on an arrow past the last column makes its cell; between two labels the ends change places', async () => {
    const cd = (body) => ({ ...T.make('cd'), src: `\\begin{tikzcd}\n${body}\n\\end{tikzcd}` });
    // the i-th arrow of cell A, picked from the cell's list (one past the last column isn't drawn)
    const from = async (E, i) => { E.press(...E.label('A')); await wait(); const b = E.root.querySelectorAll('.cz-props .ze-wires button')[i]; T.ok(b, 'the cell lists its arrows'); b.click(); await wait(); };
    await inEditor('cdEditor', 'cdModal', 'ce', cd('A \\arrow[rr, "f"] & B'), async (E) => {
      await from(E, 0);
      T.ok(E.act('reverse'), 'the arrow is selected'); E.act('reverse').click(); await wait();
      T.ok(/B\s*&\s*(?:\{\}\s*)?\\arrow\[ll, "f"'\]/.test(E.code()), E.code());
    });
    await inEditor('cdEditor', 'cdModal', 'ce', cd('A \\arrow[r, "f"{name=U}, bend left=60] \\arrow[r, "g"\'{name=D}, bend right=60] \\arrow[Rightarrow, from=U, to=D, "h"] & B'), async (E) => {
      await from(E, 2);
      T.ok(E.act('reverse'), 'the arrow between them is selected'); E.act('reverse').click(); await wait();
      T.ok(/\\arrow\[Rightarrow, to=U, from=D, "h"'\]/.test(E.code()), E.code());
    });
  });

  T.test('audit 21: an \\xymatrix keeps the empty last cell an arrow points to', () => {
    const out = TD.xy.fromCd('\\begin{tikzcd}\nA \\arrow[r] & \\\\\nB &\n\\end{tikzcd}'), rows = out.split('\n').slice(1, -1);
    T.ok(/\\ar\S*\s*&/.test(rows[0]), 'the first row: ' + out); T.ok(!/&/.test(rows[1]), 'the second loses its own: ' + out);
  });

  T.test('audit 24: a press on the circuit keeps what a field has and starts a step of its own', async () => {
    const root = $('#czModal'), M = TD.cz.parse('\\draw (0,0) to[R, l=$R_1$] (2,0);');
    M.items.forEach((q) => { q.id = 'r'; });
    TD.czEditor.open({ items: M.items, raw: M.raw || '' }, () => {}); await wait(80);
    const svg = $('.cz-svg', root), cap = svg.setPointerCapture, code = () => $('.cz-code textarea', root).value; svg.setPointerCapture = () => {};
    try {
      const at = (q) => { const r = q.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, ev = (el, t, x, y) => el.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1, pointerId: 1, bubbles: true, cancelable: true }));
      const g = () => $('[data-id="r"]', svg); let [x, y] = at(g()); ev(g(), 'pointerdown', x, y); ev(svg, 'pointerup', x, y); await wait();
      const was = code(), f = $('.cz-props input[type="text"]', root); T.ok(f, 'the resistor\'s fields');
      type(f, '$R_9$'); await wait(); const typed = code(); T.ok(typed !== was, 'the code follows: ' + typed);
      [x, y] = at(g()); await wait(400); ev(g(), 'pointerdown', x, y); ev(svg, 'pointermove', x + 60, y); ev(svg, 'pointermove', x + 80, y); ev(svg, 'pointerup', x + 80, y); await wait();
      T.ok(code() !== typed, 'the drag moves it');
      const undo = () => $('[data-cz="undo"]', root).click();
      undo(); await wait(); T.eq(code(), typed, 'one undo takes back the drag alone'); undo(); await wait(); T.eq(code(), was, 'the next, what was typed');
    } finally { svg.setPointerCapture = cap; const c = TD.confirm; TD.confirm = async () => true; document.activeElement?.blur(); $('[data-cz="cancel"]', root).click(); await wait(60); TD.confirm = c; }
  });

  T.test('audit 25: moving a step inside a group keeps the group round both; a gate\'s top handle makes no wires', async () => {
    const qc = (body) => ({ ...T.make('qc'), src: `\\begin{quantikz}\n${body}\n\\end{quantikz}` });
    await inEditor('qcEditor', 'qcModal', 'qe', qc('& \\gate{X}\\gategroup[1,steps=2]{g} & \\gate{Y} & \\gate{Z} &'), async (E) => {
      const [x, y] = E.label('X'); E.press(x, y); await wait();
      E.svg.dispatchEvent(new MouseEvent('contextmenu', { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 2 })); await wait(60);
      const b = [...document.querySelectorAll('[role="menuitem"]')].find((q) => /Move Step Right/.test(q.textContent)); T.ok(b, 'Move Step Right'); b.click(); await wait(60);
      const c = E.code(); T.ok(/steps=2/.test(c) && !/steps=0/.test(c), c);
      T.ok(c.indexOf('gategroup') > c.indexOf('gate{Y}') && c.indexOf('gategroup') < c.indexOf('gate{X}'), 'it starts at the step that is first now: ' + c);
    });
  });

  T.test('audit 22: Enter on a break leaves its time alone', async () => {
    const src = '\\begin{tikztimingtable}\nA & 10H \\\\\nB & 10L \\\\\n\\end{tikztimingtable}';
    await inEditor('timingEditor', 'tmModal', 'te', { ...T.make('timing'), src }, async (E) => {
      $('[data-item*="brk"]', E.root).click(); await wait();
      const r = [...E.svg.querySelectorAll('g[transform]')].find((g) => g.querySelector('path')).getBoundingClientRect(), x = r.left + r.width * 0.6;
      for (const f of [0.2, 0.4, 0.6]) { E.press(x, r.top + r.height * f); await wait(); if (E.code() !== src) break; }
      const was = E.code(); T.ok(was !== src, 'a break is placed: ' + was);
      for (const f of [0.2, 0.3, 0.4, 0.5, 0.6]) { if (E.field('bt')) break; E.press(x, r.top + r.height * f); await wait(); }
      T.ok(E.field('bt'), 'the break is selected');
      document.activeElement?.blur(); key(window, 'Enter'); await wait(60);
      const pop = $('.text-pop', E.root) || $('.text-pop'); if (pop) { type(pop, '5'); await wait(); key(pop, 'Enter'); await wait(); }
      T.eq(E.code(), was, 'the break is as it was'); T.ok(!pop, 'it has no label to type in');
    });
  });

  T.test('audit 23: a resistor mirrored either way keeps the wires on the ends they came to', async () => {
    const it = (id, part, a, b) => ({ id, part, a, b, opts: '', name: '' }), root = $('#czModal'), parts = (x, y) => [it('r', 'R', [0, 0], [x, y]), it('p', 'short', [0, 0], [-y, x]), it('q', 'short', [x, y], [x - y, y + x])];
    for (const k of ['x', 'y']) for (const [x, y] of [[2, 0], [0, 2]]) {
      let out = null; const items = parts(x, y);
      TD.czEditor.open({ items, raw: '' }, (r) => { out = r; }); await wait(80);
      const svg = $('.cz-svg', root), cap = svg.setPointerCapture; svg.setPointerCapture = () => {};
      try {
        const g = $('[data-id="r"]', svg); T.ok(g, 'the resistor is drawn');
        const r = g.getBoundingClientRect(); for (const t of ['pointerdown', 'pointerup']) g.dispatchEvent(new PointerEvent(t, { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, pointerId: 1, bubbles: true, cancelable: true }));
        await wait(); key(window, k); await wait();
        $('[data-cz="done"]', root).click(); await wait(60);
        T.ok(/mirror|invert/.test(out.items.find((q) => q.id === 'r' || q.part === 'R').opts), `${k} mirrors it`); // (circuitikz's invert: along the part)
        T.eq(out.items.filter((q) => q.part === 'short').map((q) => [q.a, q.b]), items.slice(1).map((q) => [q.a, q.b]), `${k}, along ${x},${y}: both wires where they were`);
      } finally { svg.setPointerCapture = cap; if (!root.hidden) { $('[data-cz="cancel"]', root).click(); await wait(60); } }
    }
  });

  T.test('audit 34: shapes copied from the context menu paste with ⌘V', async () => {
    const clip = navigator.clipboard.writeText, sent = []; navigator.clipboard.writeText = async (t) => { sent.push(t); };
    try {
      const [r] = board([rect(0, 0, 60, 40)]); picked(r);
      TD.app.cmd.ctxAct('copy'); await wait(60);
      T.ok(sent.length, 'code goes on the clipboard, as ⌘C puts it');
      const dt = new DataTransfer(); dt.setData('text/plain', sent.at(-1));
      key(document.body, 'v', navigator.platform.includes('Mac') ? { metaKey: true } : { ctrlKey: true }); document.body.dispatchEvent(T.clipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); await wait(80);
      T.eq(shapes().map((s) => s.type), ['rect', 'rect'], 'the shape is pasted, not its code');
    } finally { navigator.clipboard.writeText = clip; }
  });

  T.test('audit 35: the search keeps what is typed when the field loses the focus, and Esc still shuts it', async () => {
    TD.palette.open(); await wait(60);
    try {
      const inp = document.activeElement; T.eq(inp.tagName, 'INPUT', 'the field has the focus');
      type(inp, 'circle'); await wait(); inp.blur(); await wait(60);
      T.eq(inp.value, 'circle', 'the query stays');
      key(document.body, 'Escape'); await wait(60); T.ok(!TD.palette.isOpen, 'Esc shuts it');
    } finally { if (TD.palette.isOpen) TD.palette.close(); await wait(200); }
  });

  T.test('audit 26: a Karnaugh map\'s second label alone stays the second label', async () => {
    const K = TD.kmap, src = '\\begin{karnaugh-map}[4][4][1]\n\\end{karnaugh-map}';
    await inEditor('kmapEditor', 'kmModal', 'ke', { ...T.make('kmap'), src }, async (E) => {
      type(E.field('l1'), 'B'); await wait();
      T.ok(E.field('l1') && E.field('l3'), 'the four fields stay after the first letter');
      E.field('l1').blur(); await wait();
      const L = K.labelsOf(K.parse(E.code())); T.ok(!L.old && L.names[1] === '$B$' && L.names[0] === '$X_0$', E.code());
      T.tex('audit 26', `\\documentclass{article}\n\\usepackage{karnaugh-map}\n\\begin{document}\n${E.code()}\n\\end{document}`);
    });
  });

  T.test('audit 27: widening \\bitboxes takes as many bits from its neighbour as the row has', async () => {
    const ED = TD.bytefieldEditor, src = '\\begin{bytefield}{16}\n  \\bitboxes{1}{ABCD} & \\bitbox{12}{Rest}\n\\end{bytefield}';
    await inEditor('bytefieldEditor', 'bfModal', 'be', { ...T.make('bytefield'), src }, async (E) => {
      const st = ED._state(), boxes = () => ED._lay().boxes.filter((b) => st.M.items[b.ii].k === 'bitboxes'), R = E.svg.getBoundingClientRect(), q = ED._scr(boxes().at(-1)), bit = q.w, x = R.left + q.x + q.w, y = R.top + q.y + q.h / 2;
      const ev = (t, X) => E.svg.dispatchEvent(new PointerEvent(t, { clientX: X, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1, pointerId: 1, bubbles: true, cancelable: true }));
      ev('pointermove', x - 1); ev('pointerdown', x - 1); ev('pointermove', x + 2 * bit); ev('pointermove', x - 1 + 4 * bit); ev('pointerup', x - 1 + 4 * bit); await wait();
      T.ok(/\\bitboxes\{2\}\{ABCD\} & \\bitbox\{8\}\{Rest\}/.test(E.code()), '2 × 4 + 8 = 16: ' + E.code());
    });
  });

  T.test('audit 28: Feynman vertices with no name survive a deletion and take a name', async () => {
    const src = '\\begin{feynman}\n  \\vertex at (0,0) {A};\n  \\vertex at (2,0) {B};\n  \\vertex at (4,0) {C};\n\\end{feynman}';
    await inEditor('feynEditor', 'fyModal', 'fe', { ...T.make('feynman'), src }, async (E) => {
      E.press(...E.label('A')); await wait(); E.act('vdel').click(); await wait();
      T.ok(!/\{A\}/.test(E.code()) && /\{B\}/.test(E.code()), 'the first is gone: ' + E.code());
      E.press(...E.label('C')); await wait();
      T.ok(E.field('name'), 'another can still be selected'); T.eq(E.field('name').value, '', 'with no name shown');
      type(E.field('name'), 'c'); await wait(); document.activeElement.blur(); await wait();
      T.ok(/\\vertex \(c\) at \(4,0\) \{C\}/.test(E.code()), 'it takes one: ' + E.code());
      T.ok(/\\vertex at \(2,0\) \{B\}/.test(E.code()), 'the other is still without: ' + E.code());
      T.ok(!E.code().includes('\u0001'), 'no placeholder in the code');
    });
  });

  T.test('audit 29: a ChemFig atom cleared while typing takes the next letter', async () => {
    await inEditor('chemEditor', 'cfModal', 'ce', { ...T.make('chemfig'), src: '\\chemfig{O-H}' }, async (E) => {
      E.press(...E.label('\\mathrm{O}')); await wait();
      T.ok(E.field('label'), 'the label field');
      type(E.field('label'), ''); await wait(); T.ok(E.field('label'), 'it stays when emptied');
      type(E.field('label'), 'N'); await wait(); document.activeElement.blur(); await wait();
      T.ok(/\\chemfig\{N-H\}/.test(E.code()), E.code());
    });
  });

  T.test('audit 30: a geometry shape\'s fill and width clear, and a label keeps one colour', async () => {
    const src = '\\tdplotsetmaincoords{70}{110}\n\\begin{tikzpicture}[tdplot_main_coords]\n\\draw[fill=red!20, thick] (0,0,0) -- (3,0,0) -- (0,3,0) -- cycle;\n\\node[text=red] at (0,0,2) {A};\n\\end{tikzpicture}';
    await inEditor('geo3dEditor', 'g3Modal', 'ge', { ...T.make('geo3d'), src }, async (E) => {
      const put = async (f, v) => { const el = E.field(f); T.ok(el, 'the field ' + f); fire(el, 'focusin'); el.value = v; fire(el, 'input'); fire(el, 'change'); if (E.field(f)) fire(E.field(f), 'focusout'); await wait(); };
      E.press(...E.label('A')); await wait();
      await put('tcolor', 'blue'); await put('tcolor', 'green');
      T.ok(/\\node\[text=green\]/.test(E.code()), 'one colour: ' + E.code());
      // the triangle: pressed in its middle
      const p = [...E.svg.querySelectorAll('path, polygon')].find((q) => q.getAttribute('fill') && !/none|transparent/.test(q.getAttribute('fill')) && !/cz-/.test(q.getAttribute('class') || ''));
      T.ok(p, 'the filled triangle'); const r = p.getBoundingClientRect();
      for (const [u, v] of [[0.5, 0.5], [0.5, 0.6], [0.6, 0.5], [0.4, 0.6], [0.5, 0.35]]) { E.press(r.left + r.width * u, r.top + r.height * v); await wait(); if (E.field('fill')) break; }
      await put('fill', ''); T.ok(!/fill=/.test(E.code()), 'no fill: ' + E.code());
      await put('width', ''); T.ok(!/thick/.test(E.code()), 'the normal width: ' + E.code());
    });
  });

  T.test('audit 31: Bring to Front moves the item picked, whatever order the layers are written in', () => {
    const N = TD.network, M = N.parse('\\begin{tikzpicture}[multilayer=3d]\n\\Vertex[x=0,layer=1]{A}\n\\Vertex[x=1,layer=1]{B}\n\\Vertex[x=0,layer=2]{C}\n\\Vertex[x=1,layer=2]{D}\n\\end{tikzpicture}');
    N.arrange(M, [M.items.findIndex((i) => i.id === 'A')], 'front');
    const o = M.items.map((i) => i.id).filter(Boolean).join('');
    T.ok(o.indexOf('A') > o.indexOf('B'), 'A in front of B: ' + o); T.ok(o.indexOf('C') < o.indexOf('D'), 'the other layer as it was: ' + o);
  });

  T.test('audit 32: \\def\\umldrawcolor is written back as TeX takes it, and a label before its line is drawn', () => {
    const src = '\\begin{tikzpicture}\n\\def\\umldrawcolor{blue}\n\\begin{class}{A}{0,0}\n\\end{class}\n\\begin{class}{B}{6,0}\n\\end{class}\n\\draw (A) -- node[pos=-0.2]{x} (B);\n\\end{tikzpicture}';
    const out = TD.uml.write(TD.uml.parse(src));
    T.ok(/\\def\\umldrawcolor\{blue\}/.test(out), out); T.eq(TD.uml.parse(out).items.filter((i) => i.k === 'color').length, 1, 'read again');
    T.ok(TD.uml.layout({ src }), 'laid out');
    T.tex('audit 32', `\\documentclass{article}\n\\usepackage[simplified]{pgf-umlcd}\n\\begin{document}\n${out}\n\\end{document}`);
  });

  T.test('audit 36: a percentage the slider can have is one its box accepts', async () => {
    const box = document.createElement('div'); box.innerHTML = '<input type="range" min="0.1" max="1" step="0.05" value="0.55"><span class="slider-value">55%</span>'; document.body.append(box);
    try {
      for (const v of ['0.55', '0.35', '0.7', '0.15', '0.95']) {
        const r = $('input', box); r.value = v; $('.slider-value', box).textContent = `${Math.round(v * 100)}%`;
        $('.slider-value', box).click(); const f = $('.slider-value-editor'); T.ok(f, 'the box opens');
        T.ok(f.checkValidity(), `${f.value} is valid (min ${f.min}, step ${f.step})`); key(f, 'Enter'); await wait(10);
        T.ok(!$('.slider-value-editor'), 'and Enter takes it'); T.eq(r.value, v, 'unchanged');
      }
    } finally { box.remove(); }
  });

  T.test('audit 37: a \\left( suggestion takes its own closer, never one further out', async () => {
    const ta = document.createElement('textarea'); ta.dataset.tx = 'text'; document.body.append(ta);
    try {
      const paired = (v, at, shut) => { ta.value = v; return TD.texMath.pairedAt(ta, at, shut); };
      T.eq(paired('$(\\left()$', 8, ')'), false, 'the outer bracket\'s'); T.eq(paired('$(\\left())$', 8, ')'), true, 'its own');
      T.eq(paired('$\\left[]$', 7, ']'), true, 'a square one'); T.eq(paired('$\\{\\left\\{\\}$', 10, '\\}'), false, 'an outer \\}'); T.eq(paired('$\\left\\{\\}$', 8, '\\}'), true, 'its own \\}');
    } finally { ta.remove(); }
  });

  T.test('audit 38: accents over \\i in braces, and what a bare \\i eats', async () => {
    const html = (text) => { const el = document.createElement('div'); el.innerHTML = TD.textHtml(text); return el.textContent; };
    for (const s of ['na\\"{\\i{}}ve', 'na\\"\\i ve', 'na\\"\\i{}ve', 'na\\"{\\i}ve', 'na\\"{i}ve']) T.eq(html(s), 'naïve', s);
    const was = TD.math.engine;
    try { TD.math.set('katex'); await TD.math.whenReady(); T.ok(/\./.test(TD.math.render('\\text{\\d{}}').replace(/<annotation[\s\S]*?<\/annotation>/g, '').replace(/<[^>]*>/g, '')), 'a dot under nothing is drawn'); }
    finally { TD.math.set(was); await TD.math.whenReady(); }
  });

  T.test('audit 40: a hidden shape takes no connector and no snapping', () => {
    const snap = TD.state.snap, svg = $('#canvas'), cap = svg.setPointerCapture; svg.setPointerCapture = () => {};
    const run = (hidden) => {
      const [, l] = board([rect(300, 300, 60, 40, { hidden }), { ...T.make('line'), x1: 100, y1: 100, x2: 200, y2: 103 }]); picked(l);
      const h = $('#overlay [data-handle="p2"]'); T.ok(h, 'the line\'s end has a handle');
      const r = h.getBoundingClientRect(), z = TD.state.view.zoom, x = r.left + r.width / 2, y = r.top + r.height / 2, X = x + 101 * z, Y = y + 198 * z; // to 1px from its top left corner
      const ev = (el, t, u, v) => el.dispatchEvent(new PointerEvent(t, { clientX: u, clientY: v, button: 0, buttons: t === 'pointerup' ? 0 : 1, bubbles: true, pointerId: 1 }));
      ev(h, 'pointerdown', x, y); ev(svg, 'pointermove', X - 8, Y - 8); ev(svg, 'pointermove', X, Y); ev(svg, 'pointerup', X, Y);
      const q = shapes()[1]; return [!!q.link2, q.x2 === 300 && q.y2 === 300];
    };
    try { TD.state.snap = true; T.eq(run(false), [true, true], 'one that is shown takes it'); T.eq(run(true)[0], false, 'a hidden one does not'); }
    finally { svg.setPointerCapture = cap; TD.state.snap = snap; }
  });

  T.test('audit 42: a line hops over a turned rectangle\'s sides and an ellipse\'s edge', () => {
    const count = (o) => {
      const l = { ...T.make('line'), x1: -200, y1: 13, x2: 200, y2: 13, cross: 'hop' }, len = (list) => TD.TYPES.line.svg(l, { zoom: 1, export: true, scene: list });
      return (len([o, l]).match(/A/g) || []).length;
    };
    T.eq(count(rect(-40, -40, 80, 80)), 2, 'a rectangle'); T.eq(count(rect(-40, -40, 80, 80, { angle: 30 })), 2, 'the same turned 30°');
    T.eq(count({ ...T.make('ellipse'), cx: 0, cy: 0, rx: 60, ry: 30 }), 2, 'an ellipse');
  });

  T.test('audit 43: combining a scaled rectangle uses it as it is drawn', () => {
    const a = rect(0, 0, 40, 40, { objectScale: 2, fill: '#ff0000' }), b = rect(55, 0, 40, 40, { fill: '#ff0000' });
    const pts = []; const walk = (v) => { if (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number')) pts.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(TD.combineGeom([a, b], 'unite'));
    T.ok(pts.length, 'one outline'); near(Math.min(...pts.map((p) => p[0])), -20, 'its left', 0.1); near(Math.max(...pts.map((p) => p[0])), 95, 'its right', 0.1); near(Math.min(...pts.map((p) => p[1])), -20, 'its top', 0.1);
  });

  T.test('audit 44: a size of nothing or less becomes a small one', async () => {
    const [r] = board([rect(0, 0, 60, 40)]); picked(r); await wait(60);
    const f = $('[data-geom="w"]'); T.ok(f, 'a width field');
    for (const v of ['-2', '0']) { const g = $('[data-geom="w"]'); type(g, v); fire(g, 'change'); await wait(); T.ok(shapes()[0].w > 0, `${v} gives ${shapes()[0].w}`); g.blur(); }
  });

  T.test('audit 45: a drag taken away by the system puts the shape back', () => {
    const [r] = board([rect(100, 100, 80, 60, { fill: '#cccccc' })]); picked(r);
    const svg = $('#canvas'), cap = svg.setPointerCapture; svg.setPointerCapture = () => {};
    try {
      const el = $(`#canvas [data-id="${r.id}"]`) || svg, b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, steps = TD.state.undo.length;
      const ev = (t, X, Y) => (t === 'pointerdown' ? el : svg).dispatchEvent(new PointerEvent(t, { clientX: X, clientY: Y, button: 0, buttons: 1, bubbles: true, cancelable: true, pointerId: 1 }));
      ev('pointerdown', x, y); ev('pointermove', x + 40, y + 30); ev('pointermove', x + 60, y + 50);
      T.ok(shapes()[0].x !== 100, 'it moves with the pointer');
      ev('pointercancel', x + 60, y + 50);
      T.eq([shapes()[0].x, shapes()[0].y], [100, 100], 'back where it was'); T.eq(TD.state.undo.length, steps, 'no undo step');
      ev('pointermove', x + 90, y); T.eq(shapes()[0].x, 100, 'nothing is being dragged');
    } finally { svg.setPointerCapture = cap; }
  });

  T.test('audit 46: a block being edited is let go when another file opens', async () => {
    const text = (t) => [{ id: 'x' + t, type: 'text', src: t, text: t }, { id: 'y' + t, type: 'diagram', name: 'D', shapes: [] }];
    TD.app.newDoc('B', null, null, text('Bee')); const id = TD.state.docId;
    TD.app.newDoc('A', null, null, text('Ay')); TD.app.setMode('document'); await wait(60);
    const view = $('#docview'), block = [...view.querySelectorAll('.block, [data-i]')].find((b) => /Ay/.test(b.textContent)); T.ok(block, 'the block is shown');
    const in_ = block.querySelector('p, .tx, .txt, [data-src]') || block;
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) in_.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, button: 0 })); await wait(80);
    T.ok($('.editing', view), 'and edited');
    TD.app.cmd.openDoc(id); await wait(80);
    T.ok(/Bee/.test(view.textContent), 'the other file is open'); T.ok(!$('.editing', view), 'with nothing being edited');
  });

  T.test('audit 47: a share link opens on its file, not behind Quick or Table', async () => {
    const was = Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])), frame = document.createElement('iframe');
    try {
      const shared = btoa(JSON.stringify({ app: 'diagramtex', version: 3, kind: 'board', name: 'Shared', blocks: [{ type: 'diagram', shapes: [rect(0, 0, 60, 40)] }] })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      TD.app.cmd.setQuick(true); await wait(80); T.ok(TD.app.cmd.inQuick(), 'Quick is on');
      frame.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:600px'; frame.src = `${location.pathname}?audit47#share=0.${shared}`; document.body.append(frame);
      for (let i = 0; i < 100 && !frame.contentWindow?.TD?.app; i++) await wait(100);
      await frame.contentWindow.TD.ready; await wait(300);
      T.eq([frame.contentWindow.TD.app.cmd.inQuick(), frame.contentWindow.TD.app.cmd.inTable()], [false, false], 'the file is what shows');
      T.eq(frame.contentWindow.TD.state.doc.shapes.length, 1, 'the shared one');
    } finally {
      frame.remove(); TD.app.cmd.setQuick(false);
      for (const k of Object.keys(localStorage)) if (!(k in was)) localStorage.removeItem(k);
      for (const [k, v] of Object.entries(was)) localStorage.setItem(k, v);
      await wait(60);
    }
  });

  T.test('audit 49: a timing band\'s background changes where the code changes it, with no crossing; a value after a labelled one crosses', () => {
    const row = (s) => TD.timing.layout({ src: `\\begin{tikztimingtable}\nA & ${s} \\\\\n\\end{tikztimingtable}` }).rows[0].R;
    const one = row('L 4U H'), two = row('L 2U {[timing/u/background/.style={fill=yellow}]2U} H');
    T.eq([one.fills.length, two.fills.length], [1, 2], 'a fill for each background');
    const mid = two.spans[2].a, pts = two.fills.flatMap((f) => f.pts).filter(([, y]) => Math.abs(y - 0.5) < 1e-9).map(([x]) => x);
    T.ok(pts.every((x) => Math.abs(x - mid) > 0.5), 'no crossing where they meet (pdflatex draws none)');
    const apex = (s) => row(s).lines.flatMap((l) => l.pts).filter(([, y]) => Math.abs(y - 0.5) < 1e-9).length;
    T.ok(apex('L 2D{X} 2D H') > apex('L 2D 2D H'), 'D{X} then D is a new value, D then D is not');
  });

  T.test('audit 50: reversing an edge turns its arrow round, however it is written', async () => {
    for (const [from, to] of [['a -> b', /b\s*->\s*a/], ['a <- b', /b\s*<-\s*a/]]) {
      const src = `\\begin{tikzpicture}\n\\graph { a[x=0,y=0]; b[x=3,y=0]; ${from}; };\n\\end{tikzpicture}`;
      await inEditor('graphEditor', 'graphModal', 'ge', { ...T.make('graph'), src }, async (E) => {
        const [ax, ay] = E.label('a'), [bx, by] = E.label('b');
        E.press((ax + bx) / 2, (ay + by) / 2); await wait();
        T.ok(E.act('rev'), 'the edge is selected'); E.act('rev').click(); await wait();
        T.ok(to.test(E.code()), `${from} reversed: ${E.code()}`);
      });
    }
  });

  T.test('audit 51: an initial arrow from the right stays there when the state accepts', async () => {
    const src = '\\begin{tikzpicture}\n\\node[state, initial right] (a) {$a$};\n\\end{tikzpicture}';
    await inEditor('fsmEditor', 'fsmModal', 'fe', { ...T.make('automata'), src }, async (E) => {
      E.press(...E.label('a')); await wait();
      T.ok(/initial right/.test(E.code()), 'as written');
      key(window, 'a'); await wait();
      T.ok(/accepting/.test(E.code()), 'accepting: ' + E.code()); T.ok(/initial right/.test(E.code()), 'from the right still: ' + E.code());
    });
  });
}
