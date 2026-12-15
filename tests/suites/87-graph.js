// Graph block (src/domain/graph.ts): the TikZ graphs parser and writer, the readers for the usual graph
// formats, auto layout, drawing and compiling.
const G = TD.graph;
const gb = (src) => ({ type: 'graph', x: 0, y: 0, src, color: '#000000' });

T.test('graph: the default parses and writes back the same graph', () => {
  const M = G.parse(TD.GRAPH_DEFAULT);
  T.eq(M.nodes.length, 4, 'nodes');
  T.eq(M.edges.length, 5, 'edges');
  T.eq(M.nodes[1].x, 2, 'b at x=2');
  const w = G.parse(G.write(M));
  T.eq(JSON.stringify(w.nodes.map((n) => [n.name, n.text, n.x, n.y])), JSON.stringify(M.nodes.map((n) => [n.name, n.text, n.x, n.y])), 'nodes round trip');
  T.eq(JSON.stringify(w.edges.map((e) => [e.a, e.b, e.op, e.t, e.sw])), JSON.stringify(M.edges.map((e) => [e.a, e.b, e.op, e.t, e.sw])), 'edges round trip');
  T.eq(M.edges[4].sw, true, "quote with ' swaps");
});

T.test('graph: chains, groups and -!- in the graphs syntax', () => {
  const M = G.parse('\\begin{tikzpicture}\\graph[simple] { a -> {b, c} -> d; a -!- b; };\\end{tikzpicture}');
  T.eq(G.parse('\\begin{tikzpicture}\\graph { a -> {b, c} -> d; a -!- b; };\\end{tikzpicture}').edges.length, 4, '-!- takes an edge out of a simple graph only');
  T.eq(M.nodes.map((n) => n.name).join(','), 'a,b,c,d', 'nodes');
  T.eq(M.edges.map((e) => e.a + e.b).sort().join(','), 'ac,bd,cd', 'edges after removal');
  const L = G.layout(gb('\\begin{tikzpicture}\\graph { a -> b -> c; };\\end{tikzpicture}'));
  T.ok(L.nodes.get('b').x > L.nodes.get('a').x, 'a chain grows right');
});

// node centres (cm) pdflatex gives these graphs (graphs library placement, \pgfpointanchor{…}{center})
T.test("graph: nodes are where TikZ's placement puts them (Cartesian, sep, circular, groups and their options)", () => {
  const cases = [
    ['', 'a -> {b -> c, d -> {e, f}} -> g', { a: [0, 0], b: [1, 0], c: [2, 0], d: [1, -1], e: [2, -1], f: [2, -2], g: [3, 0] }],
    ['', 'a -> {b, a, c}; d', { a: [0, 0], b: [1, 0], c: [1, -1], d: [0, -2] }],
    ['', 'a -> {b -> c -> d, e} -> f; g', { d: [3, 0], e: [1, -1], f: [4, 0], g: [0, -2] }],
    ['grow down, branch right', 'a -> {b, c} -> d', { b: [0, -1], c: [1, -1], d: [0, -2] }],
    ['grow right=2cm, branch down=1.5cm', 'a -> {b,c}', { b: [2, 0], c: [2, -1.5] }],
    ['', 'a -> { [grow down] b -> c } -> d', { b: [1, 0], c: [1, -1], d: [1, 0] }],
    ['grow up, branch left=2', 'a -> {b -> c, d}', { b: [0, 1], c: [0, 2], d: [-2, 1] }],
    ['clockwise=4, radius=1.5cm', 'a, b, c, d', { a: [0, 1.5], b: [1.5, 0], c: [0, -1.5], d: [-1.5, 0] }],
    ['counterclockwise=3, phase=0', 'a -> b, c', { a: [1, 0], b: [2, 0], c: [-0.5, 0.86603] }],
    ['', 'a -> b[at={(5,5)}] -> c', { b: [6, 5], c: [2, 0] }],
    ['grow right sep, branch down sep', 'a -> {b, c}', { a: [0.21204, -0.19983], b: [0.99733, -0.2462], c: [0.9778, -1.0437] }],
    ['nodes={circle,draw}, grow right sep=7.5mm', 'a -> bb -> c', { a: [0.28767, 0], bb: [1.7244, 0], c: [3.15509, 0] }],
    // graphs.standard's subgraphs: a node per value of V, a bare clockwise turning by 360/(their number)
    ['clockwise, radius=2cm', 'subgraph C_n [n=5,name=A]', { 'A 1': [0, 2], 'A 2': [1.90213, 0.61804], 'A 4': [-1.17557, -1.61804] }],
    ['clockwise, radius=1cm, n=4', 'subgraph C_n [name=inner] -- subgraph C_n [name=outer]', { 'inner 2': [1, 0], 'outer 1': [0, 2], 'outer 4': [-2, 0] }],
    ['radius=1.5cm, counterclockwise, phase=60', 'subgraph C_n[n=6]', { 1: [0.75, 1.29904], 3: [-1.5, 0], 6: [1.5, 0] }],
    ['clockwise, n=3, V={i, j, k}', 'subgraph C_n', { i: [0, 1], j: [0.86603, -0.5], k: [-0.86603, -0.5] }],
    ['', 'a -> subgraph P_n [n=3] -> b', { 1: [1, 0], 3: [1, -2], b: [2, 0] }],
    // I_nm and K_nm: the shores side by side (measured), named plainly from V= and W=, as V 1 … and W 1 … from n= and m=
    ['', 'subgraph I_nm [V={a, b}, W={1,2}]', { a: [0, 0], b: [0, -1], 1: [1, 0], 2: [1, -1] }],
    ['nodes={draw, circle}, empty nodes, branch down=1 cm, grow right sep=4cm', 'subgraph I_nm [V={a, b, c, d, e}, W={1,...,4}]; a -- {1}; b -- {1, 2}',
      { a: [0.1727, 0], e: [0.1727, -4], 1: [4.5181, 0], 4: [4.5181, -3] }],
    ['', 'subgraph K_nm [n=2, m=2]', { 'V 1': [0, 0], 'V 2': [0, -1], 'W 1': [1, 0], 'W 2': [1, -1] }],
  ];
  for (const [go, body, want] of cases) {
    const L = G.layout(gb(`\\begin{tikzpicture}\\graph[${go}]{${body}};\\end{tikzpicture}`));
    T.eq(L.warnings.length, 0, `[${go}] ${body}: no warnings (${L.warnings.join(' | ')})`);
    for (const [n, [x, y]] of Object.entries(want)) {
      const q = L.nodes.get(n);
      T.ok(Math.abs(q.x / TD.PX_PER_CM - x) < 0.006 && Math.abs(-q.y / TD.PX_PER_CM - y) < 0.006, `[${go}] ${body}: ${n} at (${x}, ${y}), drawn at (${(q.x / TD.PX_PER_CM).toFixed(3)}, ${(-q.y / TD.PX_PER_CM).toFixed(3)})`);
    }
  }
  const edges = (go, body) => G.parse(`\\begin{tikzpicture}\\graph[${go}]{${body}};\\end{tikzpicture}`).edges.length;
  T.eq(edges('', 'subgraph C_n [n=5, ->]'), 5, 'a cycle'); T.eq(edges('', 'subgraph K_n [n=4]'), 6, 'a clique');
  T.eq(edges('n=4', 'subgraph C_n [name=inner] -- subgraph C_n [name=outer]'), 12, 'two cycles and a spoke from each node to its twin (matching and star, the default join)');
  // (compiled: which edges `new --` is called with)
  const pairs = (body, go = '') => G.parse(`\\begin{tikzpicture}\\graph[${go}]{${body}};\\end{tikzpicture}`).edges.map((e) => e.a + e.b).join(' ');
  T.eq([pairs('{a,b} -- {c,d}'), pairs('{a,b,c} -- {d,e}'), pairs('{a,b} -- {c,d,e}')], ['ac bd', 'ad be ce', 'ac bd be'], 'matching and star');
  T.eq([pairs('{a,b} --[complete bipartite] {c,d}'), pairs('{a,b} --[matching] {c,d,e}'), pairs('a -- {b,c -- d} -- e')], ['ac ad bc bd', 'ac bd', 'cd ab ac be de'], 'joins by name');
  T.eq(edges('', 'subgraph K_nm [V={a,b}, W={1,2,3}]'), 6, 'complete bipartite'); T.eq(edges('', 'subgraph I_nm [V={a,b}, W={1,2}]; a -- 1'), 1, 'no edges of its own');
  // a picture with its own x and y units is placed by them: drawn roughly, and said
  T.ok(G.layout(gb('\\begin{tikzpicture}[x=15mm]\\graph{a -> b};\\end{tikzpicture}')).warnings.some((w) => /x and y units/.test(w)), 'x and y units warn');
});

T.test('graph: readers for common formats', () => {
  const m = G.fromText('0 1 1\n1 0 1\n1 1 0');
  T.eq(m.kind, 'matrix'); T.eq(m.nodes, 3); T.eq(m.edges, 3); T.eq(m.directed, false);
  const d = G.fromText('0 1 0\n0 0 1\n1 0 0');
  T.eq(d.edges, 3); T.eq(d.directed, true, 'unsymmetric matrix is directed');
  const w = G.fromText('0 4 0\n4 0 2\n0 2 0');
  T.ok(w.M.edges.some((e) => e.t === '$4$'), 'weights as labels: ' + w.kind + ' ' + JSON.stringify(w.M.edges));
  const al = G.fromText('a: b c\nb: c\nc: a');
  T.eq(al.kind, 'adjlist'); T.eq(al.nodes, 3); T.eq(al.edges, 4);
  const el = G.fromText('1 2\n2 3\n3 1\n3 4');
  T.eq(el.kind, 'edges'); T.eq(el.nodes, 4); T.eq(el.edges, 4);
  const ea = G.fromText('a -> b\nb -> c');
  T.eq(ea.directed, true); T.eq(ea.edges, 2);
  const ew = G.fromText('A B 5\nB C 3');
  T.ok(ew.M.edges.some((e) => e.t === '$5$'), 'weighted edge list');
  const dot = G.fromText('digraph G { a -> b; b -> c [label="x"]; c -> a }');
  T.eq(dot.kind, 'dot'); T.eq(dot.edges, 3); T.eq(dot.directed, true);
  const mm = G.fromText('graph TD\n  A[Start] --> B\n  B --- C');
  T.eq(mm.kind, 'mermaid'); T.eq(mm.nodes, 3);
  const js = G.fromText('{"nodes":["x","y","z"],"edges":[["x","y"],["y","z"]]}');
  T.eq(js.kind, 'json'); T.eq(js.edges, 2);
  const jm = G.fromText('[[0,1],[1,0]]');
  T.eq(jm.edges, 1);
  T.eq(G.fromText('hello world, this is prose.'), null, 'prose is not a graph');
});

T.test('graph: imported graphs are placed and drawn', () => {
  const r = G.fromText('a b\nb c\nc d\nd a\na c');
  T.ok(r.M.nodes.every((n) => n.x != null && n.y != null), 'every node placed');
  const s = G.draw(gb(r.src), { export: true, paper: '#ffffff' });
  T.ok(s.includes('<path') || s.includes('<circle'), 'drawn');
  for (const mode of ['spring', 'circle', 'layers', 'grid']) {
    const M = G.parse(r.src); G.autoLayout(M, mode);
    const ps = new Set(M.nodes.map((n) => n.x + ',' + n.y));
    T.eq(ps.size, M.nodes.length, mode + ' gives distinct places');
  }
});

T.test('graph: the code compiles', () => {
  T.tex('graph-default', TD.toTikz([{ ...gb(TD.GRAPH_DEFAULT), id: 'g' }], { standalone: true }));
  const r = G.fromText('digraph { a -> b [label=3]; b -> a; b -> c; c -> c }');
  T.tex('graph-dot', TD.toTikz([{ ...gb(r.src), id: 'g' }], { standalone: true }));
  T.tex('graph-styled', TD.toTikz([{ ...gb('\\begin{tikzpicture}[>=Stealth]\\graph[no placement, nodes={draw, rectangle, rounded corners}] { a/$x_1$ [at={(0,0)}, fill=red!20, label=above:{note}]; b/Text [at={(2,0)}, draw=none]; p/ [at={(1,-1)}, circle, fill, inner sep=0pt, minimum size=4pt]; a ->["w"\', bend left, dashed] b; a -- p; };\\end{tikzpicture}'), id: 'g' }], { standalone: true }));
});

T.test('graph and automata: parallel edges fan out, any number of them', () => {
  const bends = (es, a) => es.map((e) => { const it = e.o.find((x) => /^bend (left|right)/.test(x)); if (!it) return 0; const m = /^bend (left|right)(?:=(\d+))?/.exec(it); const t = (m[1] === 'left' ? 1 : -1) * (m[2] ? +m[2] : 30); return e.a === a ? t : -t; }).sort((p, q) => p - q);
  const mk = (n, rev) => Array.from({ length: n }, (_, i) => ({ a: rev && i % 2 ? 'b' : 'a', b: rev && i % 2 ? 'a' : 'b', o: [] }));
  let es = mk(2); G.fan(es, 'a'); T.eq(bends(es, 'a'), [-30, 30], 'two: ±30°');
  es = mk(3, true); G.fan(es, 'a'); T.eq(bends(es, 'a'), [-49, 0, 49], 'three, either way: one straight between');
  es = mk(5); G.fan(es, 'a'); T.eq(bends(es, 'a'), [-60, -26, 0, 26, 60], 'five: the outermost at 60°');
  // a new edge joins the left end, the others keep their order
  es = mk(2); G.fan(es, 'a'); const n = { a: 'a', b: 'b', o: [] }; es.push(n); G.fan(es, 'a', n);
  T.eq(bends([n], 'a'), [49], 'the new one on the left');
  T.eq(bends(es, 'a'), [-49, 0, 49], 'all three spread');
  // auto layout fans bundles in both blocks
  const M = G.parse('\\begin{tikzpicture}\\graph { a -- b; a -- b; a -- b; b -- c; };\\end{tikzpicture}');
  G.autoLayout(M, 'circle');
  T.eq(bends(M.edges.filter((e) => e.b === 'b'), 'a'), [-49, 0, 49], 'graph auto layout');
  const F = TD.fsm.parse('\\begin{tikzpicture}[->]\\node[state] (p) {}; \\node[state] (q) [right of=p] {}; \\path (p) edge (q) (p) edge (q) (q) edge (p);\\end{tikzpicture}');
  TD.fsm.autoLayout(F);
  T.eq(bends(F.edges, 'p'), [-49, 0, 49], 'automata auto layout');
});

T.test('graph and automata: labels of several lines', () => {
  const src = '\\begin{tikzpicture}\\graph[no placement] { a/ [at={(0,0)}]; b/ [at={(3,0)}]; };\\end{tikzpicture}';
  const M = G.parse(src);
  M.nodes[0].text = 'top \\\\ $x_1$';
  M.nodes[1].labs = [{ t: 'one \\\\ two', side: 'below' }];
  M.edges.push({ a: 'a', b: 'b', op: '->', o: [], t: '$p$ \\\\ $q$', sw: false, lo: [] });
  const code = G.write(M);
  T.ok(/align=center/.test(code), 'node gets align=center');
  T.ok(code.includes('label={[align=center]below:one \\\\ two}'), 'note written with its alignment');
  T.ok(/"\$p\$ \\\\ \$q\$"[^;]*align=center/.test(code), 'edge label gets align=center');
  const W = G.parse(code);
  T.eq(W.nodes[0].text, 'top \\\\ $x_1$', 'node text back');
  T.eq(JSON.stringify(W.nodes[1].labs), JSON.stringify([{ t: 'one \\\\ two', side: 'below' }]), 'note back');
  T.eq(W.edges[0].t, '$p$ \\\\ $q$', 'edge label back');
  T.eq(W.warnings.length, 0, 'no warnings');
  T.eq(G.lines('a \\\\ b\\\\[2pt]c'), 'a\nb\nc', 'lines split at \\\\ with or without a length');
  // drawn taller than one line
  const one = TD.textBox('top', { size: 10 }), two = TD.textBox(G.lines('top \\\\ x'), { size: 10 });
  T.ok(two.h > one.h * 1.5, 'two lines are taller');
  T.ok(G.draw(gb(code), { export: true, paper: '#ffffff' }).length > 0, 'drawn');
  T.tex('graph-multiline', TD.toTikz([{ ...gb(code), id: 'g' }], { standalone: true }));
  // automata
  const A = TD.fsm.parse('\\begin{tikzpicture}[->]\\node[state] (p) at (0,0) {}; \\node[state] (q) at (3,0) {}; \\path (p) edge node {$a$} (q);\\end{tikzpicture}');
  A.states[0].text = '$p$ \\\\ $1$';
  A.edges[0].t = '$a$ \\\\ $b$';
  const ac = TD.fsm.write(A);
  T.ok((ac.match(/align=center/g) || []).length === 2, 'state and transition get align=center');
  const B = TD.fsm.parse(ac);
  T.eq(B.states[0].text, '$p$ \\\\ $1$', 'state text back');
  T.eq(B.edges[0].t, '$a$ \\\\ $b$', 'transition label back');
  T.tex('fsm-multiline', TD.toTikz([{ type: 'automata', x: 0, y: 0, src: ac, color: '#000000', id: 'f' }], { standalone: true }));
});

T.test("graph editor: a Text node is as big as its text, not the graph's 7mm minimum size; another kind takes that off", async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const key = (k, mod = false) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: mod, metaKey: mod, bubbles: true, cancelable: true }));
  TD.graphEditor.open({ src: TD.GRAPH_DEFAULT }, () => {});
  await frame();
  try {
    const code = () => document.querySelector('#graphModal .cz-code textarea').value;
    T.ok(code().includes('minimum size=7mm'), 'the default graph gives its nodes a 7mm minimum size');
    key('a', true); key('t'); await frame();
    T.ok(/a\/\$a\$ \[[^\]]*draw=none[^\]]*minimum size=0pt/.test(code()), 'Text adds minimum size=0pt: ' + code().split('\n')[2]);
    const a = TD.graph.layout({ src: code() }).nodes.get('a');
    T.ok(a.hw < 0.25 * TD.PX_PER_CM && a.hh < 0.25 * TD.PX_PER_CM, `the node fits its text (${Math.round(a.hw)} × ${Math.round(a.hh)} px half-size)`);
    key('c'); await frame();
    T.ok(!code().includes('minimum size=0pt'), 'Circle takes it off again');
    T.eq(TD.graph.layout({ src: code() }).nodes.get('a').r, 0.35 * TD.PX_PER_CM, 'back to the 7mm circle');
  } finally { document.querySelector('#graphModal [data-ge="done"]')?.click(); await frame(); }
});

T.test('graph: a node keeps every label= (notes on several sides), drawn and written back', () => {
  const src = '\\begin{tikzpicture}\n  \\graph[no placement, nodes={draw, circle}] {\n    a/$a$ [at={(0,0)}, label=right:$h=a+b$, label=below:$x$, label=30:far];\n  };\n\\end{tikzpicture}';
  const M = TD.graph.parse(src);
  T.eq(M.nodes[0].labs.map((q) => q.side + ':' + q.t).join(' | '), 'right:$h=a+b$ | below:$x$ | 30:far', 'all three read');
  const out = TD.graph.write(M);
  T.ok(out.includes('label=right:{$h=a+b$}, label=below:$x$, label=30:far'), 'all three written back: ' + out);
  T.eq(TD.graph.layout({ src }).nodes.get('a').labels.length, 3, 'and all three drawn');
});

T.test('graph editor: Note above, below, left and right are a field each, written as a label= each', async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const src = '\\begin{tikzpicture}[>=Stealth]\n  \\graph[no placement, nodes={draw, circle, minimum size=7mm}] {\n    a/$a$ [at={(0,0)}, label=right:$h$];\n  };\n\\end{tikzpicture}';
  TD.graphEditor.open({ src }, () => {});
  await frame();
  try {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, metaKey: true, bubbles: true, cancelable: true })); await frame();
    const fld = (sd) => document.querySelector(`#graphModal .cz-props [data-f="note-${sd}"]`);
    const code = () => document.querySelector('#graphModal .cz-code textarea').value;
    T.ok(['above', 'below', 'left', 'right'].every((sd) => fld(sd)), 'four note fields');
    T.ok(!document.querySelector('#graphModal .cz-props [data-fs="nside"]'), 'no Note side switch');
    T.eq(fld('right').value, '$h$', 'the label= on the right shows in Note right');
    const type = async (sd, v) => { const f = fld(sd); f.focus(); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); f.blur(); await frame(); };
    await type('below', '$x$');
    T.ok(/label=right:\$h\$, label=below:\$x\$/.test(code()), 'Note below adds a second label=: ' + code());
    await type('right', '');
    T.ok(!code().includes('label=right') && code().includes('label=below:$x$'), 'emptying Note right takes only that one off');
  } finally { document.querySelector('#graphModal [data-ge="done"]')?.click(); await frame(); }
});

T.test('graph editor: \\small typed in a maths label goes before its $…$, and notes and edge labels draw it as a size', async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const src = '\\begin{tikzpicture}\n  \\graph[no placement, nodes={draw, circle, minimum size=7mm}] {\n    a/$a$ [at={(0,0)}, label=\\small note];\n    b/$b$ [at={(3,0)}];\n    a ->["\\small lab"] b;\n  };\n\\end{tikzpicture}';
  const L = TD.graph.layout({ src }), note = L.nodes.get('a').labels[0];
  T.ok(Math.abs(note.b.w - TD.textBox('note', { size: 'small' }).w) < 0.05, `the note is drawn as "note" at 9pt, not "\\small note": ${note.b.w}`);
  const lab = L.edges[0].label;
  T.ok(lab && Math.abs(lab.b.w - TD.textBox('lab', { size: 'small' }).w) < 0.05, 'and the edge label');
  TD.graphEditor.open({ src }, () => {});
  await frame();
  try {
    const svg = document.querySelector('#graphModal .cz-stage svg') || document.querySelector('#graphModal svg');
    const c = [...svg.querySelectorAll('circle')].filter((x) => !x.closest('.ze-knob') && x.getBoundingClientRect().width > 12).sort((p, q) => p.getBoundingClientRect().left - q.getBoundingClientRect().left)[1].getBoundingClientRect();
    const at = { clientX: c.left + c.width / 2, clientY: c.top + c.height / 2, button: 0, pointerId: 1, bubbles: true };
    // (a double-click: two presses in quick succession, as the editor reads them)
    for (let k = 0; k < 2; k++) { svg.dispatchEvent(new PointerEvent('pointerdown', at)); svg.dispatchEvent(new PointerEvent('pointerup', at)); }
    await frame();
    const code = () => document.querySelector('#graphModal .cz-code textarea').value;
    const box = document.querySelector('textarea.td-pop-ta');
    T.ok(box, 'the label box opens (as text with maths colouring)');
    box.value = '\\small x'; box.dispatchEvent(new Event('input', { bubbles: true })); await frame();
    T.ok(code().includes('b/\\small $x$'), 'written \\small $x$, not $\\small x$: ' + code());
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await frame();
  } finally { document.querySelector('#graphModal [data-ge="done"]')?.click(); await frame(); }
  const M = TD.graph.parse('\\begin{tikzpicture}\\graph { b/\\small $x$ [at={(0,0)}]; };\\end{tikzpicture}');
  T.eq(M.nodes[0].text, '\\small $x$', 'read back');
  T.tex('graph-small', TD.toTikz([{ type: 'graph', x: 0, y: 0, src, color: '#000000', id: 'g' }], { standalone: true }));
});

T.test("graph editor: a colour's name follows the selection after a pick (the picker keeps Svelte's text node)", async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const src = '\\begin{tikzpicture}\n  \\graph[no placement, nodes={draw, circle, minimum size=7mm}] {\n    a/$a$ [at={(0,0)}];\n    b/$b$ [at={(3,0)}];\n  };\n\\end{tikzpicture}';
  TD.graphEditor.open({ src }, () => {});
  await frame();
  try {
    const svg = document.querySelector('#graphModal .cz-stage svg') || document.querySelector('#graphModal svg');
    // the two node circles, left to right
    const nodes = [...svg.querySelectorAll('circle')].filter((c) => !c.closest('.ze-knob') && c.getBoundingClientRect().width > 12).sort((p, q) => p.getBoundingClientRect().left - q.getBoundingClientRect().left);
    const centres = nodes.map((c) => { const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    const click = async ([x, y]) => { const at = { clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true }; svg.dispatchEvent(new PointerEvent('pointerdown', at)); svg.dispatchEvent(new PointerEvent('pointerup', at)); await frame(); };
    const fill = () => document.querySelector('#graphModal .cz-props [data-f="nfill"]').parentElement;
    T.eq(centres.length, 2, 'two nodes drawn');
    await click(centres[0]);
    T.eq(fill().querySelector('.cval').textContent, 'Default', 'a: Fill is Default');
    fill().querySelector('button[data-tc]').click(); await frame();
    const picked = 'orange'; // xcolor's presets: red, orange, …
    [...document.querySelectorAll('.cp-presets button[data-i="1"]')].pop().click(); await frame();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await frame();
    T.ok(document.querySelector('#graphModal .cz-code textarea').value.includes('fill=' + picked), 'a gets fill=' + picked);
    T.eq(fill().querySelector('.cval').textContent, picked, 'a: Fill names the picked colour');
    await click(centres[1]);
    T.eq(fill().querySelector('.cval').textContent, 'Default', 'b: Fill is Default again, not a\'s ' + picked);
    await click(centres[0]);
    T.eq(fill().querySelector('.cval').textContent, picked, 'a again: ' + picked);
  } finally { document.querySelector('#graphModal [data-ge="done"]')?.click(); await frame(); }
});
