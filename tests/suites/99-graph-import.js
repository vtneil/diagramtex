// A \graph read into shapes: loops, joins, options on a node for its edges, unnamed nodes, nodes the picture has, and
// the plain TikZ it is written out as (src/domain/graph.ts asTikz); a node's labels and pins where TikZ puts them, and
// the distance they keep (src/domain/node-features.ts). Against pdflatex's drawing: tests/import-parity/graph-*.tex
{
  const pic = (body, opt = '') => `\\documentclass{article}\\usepackage{tikz}\\usetikzlibrary{graphs,graphs.standard,quotes,positioning}\\begin{document}\\begin{tikzpicture}${opt && `[${opt}]`}\n${body}\n\\end{tikzpicture}\\end{document}`;
  const read = (body, opt) => TD.importLatex(pic(body, opt)).blocks.flatMap((b) => b.shapes || []);
  const why = (shapes) => shapes.filter((s) => s.type === 'tikz' && s.kind !== 'defs').flatMap((s) => s.issues || []).join('; ');
  const asTikz = (g, host = {}) => TD.graph.asTikz(`\\begin{tikzpicture}\n${g}\n\\end{tikzpicture}`, { has: () => false, box: () => ({ hw: 0.2, hh: 0.2, shape: 'rectangle' }), every: () => false, ...host });
  const edges = (g) => TD.graph.parse(`\\begin{tikzpicture}\n${g}\n\\end{tikzpicture}`, { loose: true }).edges.map((e) => e.a + e.op + e.b);

  T.test('graph: loops are written out, with count, evaluate, letters and one inside another', () => {
    T.eq(edges('\\graph{ \\foreach \\x in {1,...,3} { a -> \\x } };'), ['a->1', 'a->2', 'a->3']);
    T.eq(edges('\\graph{ \\foreach \\x in {a,...,c} { \\foreach \\y in {1,2} { \\x -- \\y } } };'), ['a--1', 'a--2', 'b--1', 'b--2', 'c--1', 'c--2']);
    T.eq(edges('\\graph{ \\foreach \\x [evaluate=\\x as \\y using int(mod(\\x+1,3))] in {0,1,2} { \\x -> \\y } };'), ['0->1', '1->2', '2->0']);
    T.eq(edges('\\graph{ \\foreach \\x [count=\\i from 5] in {p,q} { \\x -- \\i } };'), ['p--5', 'q--6']);
    const t0 = performance.now();
    TD.graph.parse('\\begin{tikzpicture}\\graph{ ' + '\\foreach \\x in {1,...,99} { '.repeat(7) + 'a -- \\x' + ' }'.repeat(7) + ' };\\end{tikzpicture}', { loose: true });
    T.ok(performance.now() - t0 < 2000, 'loops that would never end are not read');
  });

  T.test('graph: nodes join as TikZ joins them', () => {
    T.eq(edges('\\graph{ {a,b} -- {c,d} };'), ['a--c', 'b--d'], 'matching and star');
    T.eq(edges('\\graph{ {a,b} --[complete bipartite] {c,d} };'), ['a--c', 'a--d', 'b--c', 'b--d']);
    T.eq(edges('\\graph{ a -- {b,c,d} };').length, 3, 'one to each');
  });

  T.test('graph: commas in a quoted label, options on a node for the edges that reach it, unnamed nodes', () => {
    const code = asTikz('\\graph[no placement]{ a -> b[x=2, >"$1, 2$", >red] };').code;
    T.ok(/"\$1, 2\$"/.test(code) && /red/.test(code), code);
    const anon = asTikz('\\graph[grow right=1cm]{ / -> a };');
    T.ok(anon && anon.nodes.length === 2, 'an unnamed node is one');
    T.eq(asTikz('\\graph[layered layout]{ a -> b };'), null, 'what only LuaLaTeX places is not guessed');
  });

  T.test('graph: between nodes the picture has, with its styles, its edges are shapes', () => {
    const nodes = '\\node[draw] (a) at (0,0) {a}; \\node[draw] (b) at (3,1) {b}; ';
    const s = read(nodes + '\\graph[use existing nodes]{ a ->["x", hv] b -- a };', 'hv/.style={to path={-| (\\tikztotarget) \\tikztonodes}}');
    T.eq(why(s), ''); T.eq(s.map((x) => x.type), ['rect', 'rect', 'poly', 'text', 'line']);
    const t = read(nodes + '\\graph{ (a) ->[red, "$w$" near start] (b) };', 'every edge quotes/.append style={font=\\footnotesize}');
    T.eq(why(t), ''); T.eq(t.find((x) => x.type === 'line').stroke, '#ff0000');
  });

  T.test('graph: one with only its own nodes stays a Graph block', () => {
    T.eq(read('\\graph[nodes={draw, circle}]{ a -> b -> {c, d} };').map((s) => s.type), ['graph']);
  });

  T.test('graph: a loop\'s letters, tests and \\ifnum are worked out, as pgfmath and TeX do', () => {
    const of = (g) => { const M = TD.graph.parse('\\begin{tikzpicture}' + g + '\\end{tikzpicture}'); T.eq(M.warnings, [], g); return M; };
    T.eq(of('\\graph{ \\foreach \\x [evaluate={\\i=alpha(\\x); \\j=Alpha(mod(\\x,3)+1);}] in {1,...,3} { \\i -- \\j } };').nodes.map((n) => n.name), ['a', 'B', 'b', 'C', 'c', 'A']);
    const M = of('\\graph{ \\foreach \\x in {0,1} { \\foreach \\y [evaluate=\\y as \\z using {int(ifthenelse(\\x==1 || \\y==3,1,0))}] in {2,3} { \\x --["\\ifnum \\z=0 {\\x\\y}\\else no\\fi"] \\y; } } };');
    T.eq(M.edges.map((e) => e.t), ['{02}', 'no', 'no', 'no']);
    T.ok(TD.graph.parse('\\begin{tikzpicture}\\graph{ \\foreach \\x [evaluate={\\i=zork(\\x);}] in {1,2} { \\i } };\\end{tikzpicture}').warnings.length, 'one that can\'t be is said');
  });

  T.test('node labels: the distance they keep is read, set and written; older drawings keep theirs', () => {
    const node = (o, opt) => read(`\\node[draw, ${o}] at (0,0) {a};`, opt).find((s) => s.type === 'rect');
    T.eq(node('label=above:x').nodeLabelDistance, 0, 'TikZ\'s own is 0');
    T.ok(Math.abs(node('label={[label distance=2mm]above:x}').nodeLabelDistance - 8) < 0.01, 'one label\'s');
    T.ok(Math.abs(node('label=above:x', 'label distance=2mm').nodeLabelDistance - 8) < 0.01, 'the picture\'s');
    const s = node('label={[label distance=2mm]above:x}'), written = (q) => { const { tex, ...own } = q; return TD.toTikz([own]); }, code = written(s); // (from the shape, not its source)
    T.ok(/label distance=0\.2cm/.test(code), code);
    T.ok(!/label distance/.test(written(node('label=above:x'))), 'none is not written');
    const old = { ...s }; delete old.nodeLabelDistance;
    T.ok(/label distance=0\.15cm/.test(written(old)), 'without one it is the 6 px drawings have always had');
    // (a file can hold anything)
    for (const bad of ['1"/><img src=x>', NaN, {}, -5, 1e999]) { const q = { ...s, nodeLabelDistance: bad }; T.ok(!/<img|NaN|Infinity/.test(TD.TYPES.rect.svg(q, {}) + written(q)), String(bad)); }
  });

  T.test('graph: one with an option only LaTeX places exactly is a Graph block, not code with nothing drawn', () => {
    for (const g of ['\\graph[left anchor=east, right anchor=west] { a -- { b, c } };', '\\graph[nodes={circle, draw, anchor=mid, text height=1.5ex, text depth=.25ex}] { a -- { f -- c } , e -- b };']) {
      const L = read(g);
      T.eq(L.map((s) => s.type), ['graph'], g + ' ' + why(L));
    }
    // (a style of the document's on every node: shapes, when they hold it all)
    const L = TD.importLatex(pic('\\graph[no placement] { a[x=0] -- b[x=2] };').replace('\\begin{document}', '\\tikzset{every node/.style={draw}}\\begin{document}')).blocks.flatMap((b) => b.shapes || []).filter((s) => s.kind !== 'defs');
    T.ok(L.filter((s) => s.type === 'rect').length === 2, L.map((s) => s.type).join());
  });
}
