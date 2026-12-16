// Cross-feature regressions from the December 2026 behavioural audit.
{
  const shapes = body => TD.importLatex('\\begin{tikzpicture}\n' + body + '\n\\end{tikzpicture}').blocks.flatMap(b => b.shapes || []);
  const plot = body => shapes(body).find(s => s.type === 'plot');

  T.test('audit: factorial overflow returns the fallback promptly', () => {
    T.eq(TD.pgfEval('5!', -1), 120);
    for (const expr of ['(1/0)!', 'factorial(1000000000)', 'factorial(-1)']) T.eq(TD.pgfEval(expr, -1), -1);
  });

  T.test('audit: foreach replaces the loop variable with the evaluated value', () => {
    const nodes = shapes('\\foreach \\x [evaluate=\\x as \\x using \\x*2] in {1,2,3} {\\node at (\\x,0) {\\x};}');
    T.eq(nodes.filter(s => s.text).map(s => Number(s.text)), [2, 4, 6]);
  });

  T.test('audit: font switches and resets apply in order', () => {
    const n = shapes('\\node[font=\\bf\\it\\sf] {A}; \\node[font=\\bf\\it\\sf\\normalfont\\tt] at (2,0) {B};').filter(s => s.text);
    T.eq(n.map(s => [!!s.bold, !!s.italic, s.font]), [[true, true, 'cmss'], [false, false, 'cmtt']]);
  });

  T.test('audit: plain Beamer output chooses active balanced branches', () => {
    const out = TD.steps.plainSteps('\\alt<1>{\\textbf{A}}{B}\\temporal<2>{C}{\\invisible<1>{D}}{E}\\begin{invisibleenv}<3> F\\end{invisibleenv}');
    T.ok(out.includes('\\textbf{A}') && out.includes('D') && out.includes('F') && !/invisible|temporal|alt|[BCE]/.test(out), out);
  });

  T.test('audit: pasted prose, escaped dollars and PGFPlots libraries', () => {
    T.eq(TD.pasteIn.kind('$a$ and $b$'), 'text');
    T.eq(TD.pasteIn.kind('$a+\\$b$'), 'math');
    const doc = '\\documentclass{article}\\usepackage{pgfplots}\\usepgfplotslibrary{groupplots}\\begin{document}\\begin{groupplot}\\nextgroupplot\\end{groupplot}\\end{document}';
    T.ok(!TD.lint(doc).some(x => /groupplots/.test(x.msg)));
    T.ok(TD.lint('cost \\$5 and $\\unknownAuditMacro$').some(x => x.msg.includes('unknownAuditMacro')));
  });

  T.test('audit: hidden diagrams leave no picture in document export', () => {
    const doc = { name: 'Hidden', page: {}, blocks: [{ type: 'diagram', shapes: [{ type: 'rect', x: 0, y: 0, w: 1000, h: 500, hidden: true }] }] };
    T.ok(!TD.docToLatex(doc).includes('\\begin{tikzpicture}'));
  });

  T.test('audit: TeX row endings before comments and literal percent signs', () => {
    const { inner } = TD.qc.unwrap('\\gate{H} \\\\% ignored & \\gate{X}\n\\gate{50\\%}');
    T.ok(!inner.includes('ignored') && inner.includes('50\\%') && inner.includes('\\\\'), inner);
  });

  T.test('audit: graph labels with colons retain their whole text', () => {
    const m = TD.graph.parse('\\begin{tikzpicture}\\graph { a [label=above:{left:right}]; };\\end{tikzpicture}');
    const out = TD.graph.write(m);
    T.ok(out.includes('above:'), out);
    T.eq(TD.graph.parse(out).nodes[0].labs[0].t, 'left:right');
  });

  T.test('audit: error bar directories, colour and axis styles stay separate', () => {
    const s = plot('\\begin{axis}[no marks]\\addplot[mark=*,blue,error bars/.cd,y dir=both,y fixed=0.5,error bar style={black}] coordinates {(0,1) (1,2)};\\end{axis}');
    const q = s.series[0];
    T.eq(q.mark, 'none'); T.eq(q.errColor, '#000000'); T.eq(q.yerr.by, 'fixed');
    T.ok(!String(q.opts).includes('error bars/mark'));
    const axis = plot('\\begin{axis}[error bars/.cd,y dir=both,y fixed=1]\\addplot[red] coordinates {(0,1)(1,2)};\\end{axis}');
    T.eq(axis.series[0].yerr.by, 'fixed');
  });

  T.test('audit: malformed group dimensions and gaps yield finite panels', () => {
    for (const size of ['0 by 1', '2 by 1']) {
      const panels = TD.pgfplotsImport.fromGroup('group style={group size=' + size + ',horizontal sep=unknown}', '\\nextgroupplot \\addplot coordinates {(0,1)(1,2)};\\nextgroupplot \\addplot coordinates {(0,2)(1,1)};', {}).shapes;
      T.ok(panels.length && panels.every(s => Number.isFinite(s.x) && Number.isFinite(s.y)));
    }
  });

  T.test('audit: log stacks have finite SVG and a lower log origin in both directions', () => {
    for (const across of [false, true]) {
      const s = TD.TYPES.plot.create({ x: 0, y: 0 }, null, 'plot:scatter');
      s.stack = true; s[across ? 'xlog' : 'ylog'] = true;
      s.series = [1, 2].map(() => TD.newSeries({ kind: 'bar', source: 'data', across, data: '1 1\n2 2' }));
      const svg = TD.TYPES.plot.svg(s, { export: true });
      T.ok(!/NaN|Infinity/.test(svg));
      T.ok(TD.toTikz([s]).includes('log origin=infty'));
    }
  });

  T.test('audit: space-separated decimals and clearing sideways categories', async () => {
    const read = async text => TD.table.readCells(new File([text], 'data.dat'));
    T.eq(await read('x y\n0,5 1,2\n1,5 2,3'), [['x','y'],['0,5','1,2'],['1,5','2,3']]);
    T.eq((await read('Run, 1\n1 2\n3 4'))[1], ['1','2']);
    const s = TD.TYPES.plot.create({ x: 0, y: 0 }, null, 'plot:scatter');
    TD.plotData.putSheet(s, TD.plotData.readSheet('a.csv', [['Group','Mean'],['A','4'],['B','6']]));
    TD.panels.plot.apply(s, { dataset: { p: 'bars' }, value: 'across', type: 'select-one' });
    T.eq(s.ysym, ['A', 'B']);
    for (const role of ['skip', 'y']) { s.sheet.roles[1] = role; TD.plotData.applySheet(s); }
    T.ok(!s.ysym && !s.ytick);
  });

  T.test('audit: outer table rules survive appending and removing cells', () => {
    const t = TD.table, m = t.create(2, 2, 'plain');
    m.preset = 'custom'; m.hr[2][0] = 1; m.vr[0][2] = 1;
    t.insertRows(m, 2); t.insertCols(m, 2);
    T.eq([m.hr[3][0], m.vr[0][3], m.hr[2][0], m.vr[0][2]], [1,1,0,0]);
    t.deleteRows(m, 2, 2); t.deleteCols(m, 2, 2);
    T.eq([m.hr[2][0], m.vr[0][2]], [1,1]);
  });

  T.test('audit: numeric cells retain siunitx under custom vertical rules', () => {
    const t = TD.table, m = t.create(3, 1, 'plain');
    m.head = 0; m.preset = 'custom';
    ['1.23e-4','2','3'].forEach((v,i) => m.cells[i][0].t = v);
    m.cols[0].num = t.typedNum(m.cells.map(r => r[0].t)); m.vr[0][0] = 1;
    const { code } = t.toLatex(m);
    T.ok(/\\multicolumn\{1\}\{\|S/.test(code), code);
    T.tex('numeric custom rules', '\\documentclass{article}\\usepackage{siunitx}\\begin{document}\n' + code + '\n\\end{document}');
  });

  T.test('audit: a split wire has one label and two outer poles', () => {
    const code = TD.cz.code([{ id: 'x', part: 'wires:jump-crossing', p: [0,0], name: 'X', rot: 0 },
      { id: 'h', part: 'short', a: [-2,0], b: [2,0], l: 'label', name: 'wire', poles: '*-o', i: 'I' }], '');
    for (const token of ['l=', 'n=wire', 'i=', '*-', '-o']) T.eq(code.split(token).length, 2, code);
    T.ok(!code.includes('*-o'), code);
  });

  T.test('audit: quoted edge labels keep umlauts', () => {
    const line = shapes('\\draw (0,0) to["Schr\\"odinger"] (3,0);');
    T.ok(line.some(s => (s.label || s.text || '').includes('odinger')), JSON.stringify(line).slice(0,500));
  });

  T.test('audit: scaled elbow rotates around its unscaled midpoint', () => {
    const s = { ...TD.TYPES.line.create({ x: 0, y: 0 }, { width: 1, dash: 'solid' }, 'elbow'), x1: 0, y1: 0, x2: 200, y2: 100, dir: 'hh', mc: 160 };
    const scaled = { ...s, objectScale: 2 };
    for (const q of [s, scaled]) TD.rotateShape(q, 100, 50, 90);
    T.ok(Number.isFinite(s.mc)); T.eq(scaled.mc, s.mc);
  });

  T.test('audit: document undo keeps newer page fields from the canvas', () => {
    TD.app.newDoc('Field history', []); TD.app.setMode('document'); TD.docview.render();
    const page = TD.state.doc.page, before = page.numbered;
    page.numbered = !before; TD.docview.changed();
    page.macros = '\\newcommand{\\testmacro}{a}'; page.boundary = true;
    for (const back of [true, false]) {
      T.ok(TD.docview.applyUndo(back));
      T.eq(TD.state.doc.page.macros, '\\newcommand{\\testmacro}{a}');
      T.eq(TD.state.doc.page.boundary, true);
      T.eq(TD.state.doc.page.numbered, back ? before : !before);
    }
  });

  T.test('audit: changing shared macros invalidates stale diagram steps', () => {
    TD.app.newDoc('Shared history', null, null, [0,1].map(i => ({ type: 'diagram', shapes: [{ type: 'rect', id: 'r'+i, x: 0, y: 0, w: 10, h: 10 }] })));
    TD.app.setMode('diagram');
    TD.app.begin(); TD.state.doc.page.macros = '\\newcommand{\\testmacro}{a}'; TD.app.commit();
    TD.app.setActiveBlock(1);
    TD.app.begin(); TD.state.doc.page.macros = '\\newcommand{\\testmacro}{b}'; TD.app.commit();
    TD.app.setActiveBlock(0); TD.app.cmd.undo();
    T.eq(TD.state.doc.page.macros, '\\newcommand{\\testmacro}{b}');
  });

  T.test('audit: quantum editor preserves replacement separators and field keyboard events', async () => {
    let result;
    TD.qcEditor.open({ type:'qc', src: '\\begin{quantikz}[ampersand replacement=\\&]\n\\gate{H} \\& \\meter{}\n\\end{quantikz}', size: 'small', font: 'default' }, r => result = r);
    await new Promise(r => setTimeout(r, 60));
    const field = document.querySelector('[data-f="Erow"]');
    try {
      let reached = false;
      field.addEventListener('keydown', () => reached = true, { once: true });
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      T.ok(reached);
      field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      field.value = '1'; field.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-f="Erow"]').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    } finally { document.querySelector('[data-qe="done"]').click(); }
    T.ok(result.src.includes('ampersand replacement=\\&') && result.src.includes(' \\& '), result.src);
  });
}

T.test('audit: two-stop gradient offsets affect coordinates only', async () => {
  for (const kind of ['linearGradient', 'radialGradient']) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><' + kind + ' id="g"><stop offset="20%" stop-color="red"/><stop offset="80%" stop-color="blue"/></' + kind + '></defs><rect width="100" height="100" fill="url(#g)"/></svg>';
    const pdf = await TD.app.svgVectorPdf(svg, 100, 100);
    T.ok(pdf);
    const domains = new TextDecoder().decode(pdf).match(/\/Domain \[[^\]]+\]/g);
    T.eq(domains, ['/Domain [0 1]', '/Domain [0 1]']);
  }
});

T.test('audit: accepting a quantum command without a placeholder leaves the caret at its end', () => {
  const field = document.createElement('textarea');
  field.className = 'td-pop-ta code';
  document.body.append(field);
  try {
    field.focus(); field.value = '\\targ'; field.setSelectionRange(5, 5);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    T.eq(field.value, '\\targ{}'); T.eq(field.selectionStart, field.value.length);
  } finally { TD.texComplete.close(); field.remove(); }
});

T.test('audit: cancelling formula entry restores the saved table', async () => {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  TD.app.cmd.setTable(true);
  try {
    await pause(60);
    TD.tableWs.importText('a,b\nc,d'); TD.tableWs.select([0, 0]);
    const fx = document.querySelector('.tb-fxin');
    fx.focus(); fx.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    fx.value = 'cancel me'; fx.dispatchEvent(new Event('input', { bubbles: true }));
    await pause(300);
    const saved = () => JSON.parse(localStorage.getItem('diagramtex.table')).table.cells[0][0].t;
    T.eq(saved(), 'cancel me');
    fx.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await pause(300);
    T.eq(saved(), 'a');
  } finally { TD.app.cmd.setTable(false); }
});

T.test('audit: table grid leaves MathLive paste alone', async () => {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const previous = TD.input.mode;
  await TD.input.load(); TD.input.set('mathlive'); TD.app.cmd.setTable(true);
  try {
    await pause(60);
    TD.tableWs.importText('a,b\nc,d'); TD.tableWs.select([0, 0]);
    const grid = document.querySelector('.tb-gridwrap');
    grid.focus(); grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
    await pause(100);
    const field = grid.querySelector('math-field, .td-pop-ml');
    T.ok(field, 'cell editor opened');
    const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', 'one\ttwo');
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    T.eq(TD.tableWs.model.cells[0][1].t, 'b');
  } finally { TD.app.cmd.setTable(false); TD.input.set(previous); }
});

T.test('audit: group drag and whole-canvas copy skip locked, hidden and off-step members', () => {
  const members = [{}, { locked: true }, { hidden: true }, { steps: '2' }].map((flags, i) =>
    T.make('rect', { set: { x: 100 + i * 100, y: 100, w: 60, h: 50, fill: '#cccccc', g: 'protected', ...flags } }));
  TD.app.newDoc('Protected members', members, null, null, null, 'board');
  TD.state.step = 1; TD.state.sel.clear(); TD.app.render();
  const svg = document.querySelector('#canvas'), cap = svg.setPointerCapture;
  svg.setPointerCapture = () => {};
  try {
    const list = TD.state.doc.shapes;
    document.activeElement?.blur();
    document.dispatchEvent(new KeyboardEvent('keydown', { key:'c', metaKey:true, ctrlKey:true, bubbles:true }));
    const copied = JSON.parse(localStorage.getItem('diagramtex.clip')).shapes;
    T.eq(copied.map(q => q.id), [list[0].id]);
    const el = svg.querySelector('[data-id="' + list[0].id + '"]'), box = el.getBoundingClientRect();
    for (const [type, dx] of [['pointerdown', 0], ['pointermove', 40], ['pointermove', 60], ['pointerup', 60]]) {
      (dx ? svg : el).dispatchEvent(new PointerEvent(type, { clientX: box.left + box.width/2 + dx, clientY: box.top + box.height/2,
        pointerId: 1, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
    }
    T.ok(list[0].x !== 100);
    T.eq(list.slice(1).map(q => q.x), [200, 300, 400]);
  } finally { svg.setPointerCapture = cap; TD.state.step = null; TD.app.render(); }
});
