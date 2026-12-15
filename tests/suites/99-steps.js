// The steps of a Beamer slide (s.steps, src/domain/steps.ts): the specification, the code written for it, the same
// code without it for a document that isn't a slide, and what a pasted picture's overlays come in as.
{
  const S = TD.steps, count = () => ({ n: 1 });
  const line = (y, o) => ({ id: 'l' + y, type: 'line', x1: 0, y1: y, x2: 40, y2: y, stroke: '#000000', width: 1, dash: 'solid', ...o });
  const pic = (body) => TD.importLatex(`\\begin{tikzpicture}\n${body}\n\\end{tikzpicture}`).blocks.flatMap((b) => b.shapes || []);
  const steps = (body) => pic(body).map((s) => s.steps || '');
  const code = (L, o) => { const t = TD.toTikz(L, o); return t.slice(t.indexOf('\\begin{tikzpicture}')).trim(); };

  T.test('steps: a specification is tidied, and says when it shows', () => {
    for (const [a, b] of [['<2->', '2-'], ['2 – 4, 3-6', '2-6'], ['1-', ''], ['', ''], ['4,2', '2,4'], ['-3', '-3'], ['1-3', '-3'], ['abc', null], ['3-2', null], ['0', null], ['2-}x', null]]) T.eq(S.tidySteps(a), b, a);
    T.eq([1, 2, 3, 4, 5].filter((n) => S.onStep('-2,4', n)), [1, 2, 4]);
    T.eq([1, 2, 3].filter((n) => S.onStep(undefined, n)), [1, 2, 3], 'none: always');
    T.eq(S.stepCount([line(0, { steps: '2-' }), line(1, { steps: '-3' }), line(2)]), 3);
    T.eq(S.bothSteps('2-', '-3'), '2-3'); T.eq(S.bothSteps('2', '3-'), '0'); T.eq(S.otherSteps('-2,5'), '3-4,6-');
    const c = count();
    T.eq(['+-', '+-', '.-', '+(1)-'].map((x) => S.readSteps(x, c)), ['', '2-', '2-', '4-'], 'the running count');
    T.eq(['alert@2', 'beamer:3|handout:0', '2-| alert@3'].map((x) => S.readSteps(x, count())), ['', '3', '2-']);
  });

  T.test('steps: the export wraps neighbours on the same steps once, and everything else is as before', () => {
    const L = [line(0), line(40, { steps: '2-' }), line(80, { steps: '2-' }), line(120, { steps: '3' })];
    const tex = code(L);
    T.eq((tex.match(/\\visible<2->\{/g) || []).length, 1, tex);
    T.eq((tex.match(/\\visible<3>\{/g) || []).length, 1, tex);
    const none = L.map(({ steps: _, ...s }) => s);
    T.eq(code(L, { steps: 'none' }), code(none), 'without steps: the same code as a picture that has none');
    T.eq(TD.toTikz(none, { standalone: true }).includes('beamer'), false);
  });

  T.test('steps: a Beamer slide, and a page for each step without Beamer, compile', () => {
    const L = [line(0), line(40, { steps: '2-' }), { id: 't', type: 'text', x: 60, y: 60, text: '$x^2$ and text', tw: 0, size: 'normalsize', font: 'default', color: '#000000', steps: '3-' },
      { ...TD.TYPES.table.create({ x: 0, y: 120 }, {}), id: 'tb', steps: '2' }];
    const slide = TD.toTikz(L, { standalone: true });
    T.ok(/\\documentclass\[10pt\]\{beamer\}/.test(slide) && /\\begin\{frame\}\[fragile\]/.test(slide), slide);
    T.ok(/\\begin\{visibleenv\}<2>/.test(slide), 'a table’s & needs the environment: ' + slide);
    T.tex('steps-slide', slide);
    const pages = TD.toTikz(L, { standalone: true, steps: 'pages' });
    T.eq((pages.match(/\\begin\{tikzpicture\}/g) || []).length, 3, 'three steps, three pages');
    T.ok(!/beamer\}/.test(pages));
    T.tex('steps-pages', pages);
  });

  T.test('steps: the in-browser pdfLaTeX compiles the Beamer slide, a page for each step', async () => {
    const s = await TD.texEngine.support('pdflatex');
    if (!s.ok) return; // no bundle on this site (made locally by scripts/tex-bundle.mjs)
    const L = [line(0), line(40, { steps: '2-' }), { id: 't', type: 'text', x: 60, y: 60, text: '$x^2$ and text', tw: 0, size: 'normalsize', font: 'default', color: '#000000', steps: '3-' },
      { ...TD.TYPES.table.create({ x: 0, y: 120 }, {}), id: 'tb', steps: '2' }];
    const r = await TD.texEngine.compile(TD.toTikz(L, { standalone: true }), {}, { engine: 'pdflatex' });
    T.ok(r.ok, r.errors.map((e) => e.line + ': ' + e.message).join('\n') + ' missing: ' + r.missing.join(', '));
    T.ok(/Output written on [^ ]+ \(3 pages/.test(r.log), 'three steps, three slides: ' + (/Output written[^\n]*/.exec(r.log) || [''])[0]);
  });

  T.test('steps: Beamer’s overlays in a pasted picture are steps of its shapes', () => {
    for (const [tex, want] of [
      ['\\draw (0,0) -- (1,0);\n\\visible<2->{\\draw (0,1) -- (1,1); \\node at (2,1) {B};}\n\\draw (0,2) -- (1,2);', ['', '2-', '2-', '']],
      ['\\only<2>{\\draw (0,1) -- (1,1);}\\uncover<3->{\\draw (0,2) -- (1,2);}', ['2', '3-']],
      ['\\draw (0,0) -- (1,0);\\onslide<2->\\draw (0,1) -- (1,1);\\onslide\\draw (0,2) -- (1,2);', ['', '2-', '']],
      ['\\draw<2-> (0,0) -- (1,0);\\draw<3>[red] (0,1) -- (1,1);\\node<2> at (3,0) {N};', ['2-', '3', '2']],
      ['\\draw (0,0) -- (1,0);\\pause\\draw (0,1) -- (1,1);\\pause\\draw (0,2) -- (1,2);', ['', '2-', '3-']],
      ['\\visible<+->{\\draw (0,0) -- (1,0);}\\visible<+->{\\draw (0,1) -- (1,1);}', ['', '2-']],
      ['\\draw[visible on=<2->, blue] (0,1) -- (1,1);\\node (z) at (0,0) [visible on={<3>}] {x};', ['2-', '3']],
      ['\\begin{scope}[visible on=<2->]\\draw (0,1) -- (1,1);\\end{scope}\\draw (0,0) -- (1,0);', ['2-', '']],
      ['\\begin{visibleenv}<2->\\draw (3,0) -- (4,0);\\end{visibleenv}\\draw (0,0) -- (1,0);', ['2-', '']],
      ['\\alt<2>{\\draw[red] (0,0) -- (1,0);}{\\draw (0,0) -- (1,0);}\\draw (0,1) -- (1,1);', ['2', '1,3-', '']],
      ['\\visible<2->{\\draw (0,0) -- (1,0);\\only<3>{\\draw (0,1) -- (1,1);}}\\draw (0,2) -- (1,2);', ['2-', '3', '']],
      ['\\foreach \\i in {1,2,3} {\\visible<\\i->{\\draw (\\i,0) -- (\\i,1);}}\\draw (0,1) -- (1,1);', ['', '2-', '3-', '']],
    ]) {
      const L = pic(tex);
      T.eq(L.map((s) => s.steps || ''), want, tex);
      T.eq(L.filter((s) => s.type === 'tikz').length, 0, 'every one a shape: ' + tex);
      T.ok(TD.toTikz(L).includes(tex), 'and written back as it was: ' + tex);
      T.ok(!/visible|only|uncover|onslide|pause|<\d/.test(code(L, { steps: 'none' })), 'or without its overlays: ' + code(L, { steps: 'none' }));
    }
    T.eq(steps('\\draw[->] (0,0) -- (1,0);\\draw[<->] (0,1) -- (1,1);'), ['', ''], 'arrow tips are not steps');
  });

  T.test('steps: a pasted statement keeps its text when its steps change, and only they change', () => {
    const L = pic('\\draw (0,0) -- (1,0); % base\n\\visible<2->{\\draw[very thick] (0,1) -- (1,1);}\n\\node<3>[draw] at (2,0) {N};');
    L[1].steps = '4-'; delete L[2].steps;
    const tex = code(L);
    T.ok(/\\visible<4->\{\s*\\draw\[very thick\] \(0,1\) -- \(1,1\);\s*\}/.test(tex), tex);
    T.ok(/\\node\[draw\] at \(2,0\) \{N\};/.test(tex), 'always: without its <3>: ' + tex);
    T.tex('steps-changed', TD.toTikz(L, { standalone: true }));
  });

  T.test('steps: overlays it can’t read stay code, whole', () => {
    const L = pic('\\visible<foo>{\\draw (0,0) -- (1,0);}\\draw (0,1) -- (1,1);');
    T.eq(L.map((s) => s.type), ['tikz', 'line']);
    T.eq(L[0].code, '\\visible<foo>{\\draw (0,0) -- (1,0);}');
  });

  T.test('steps: a Document, which is no slide, shows everything at once', () => {
    const id = TD.app.newDoc('steps doc', null, null, [{ type: 'diagram', shapes: [line(0), line(40, { steps: '2-' })] }, { type: 'diagram', shapes: pic('\\draw (0,0) -- (1,0);\\visible<2->{\\draw (0,1) -- (1,1);}') }], null, 'classic');
    const tex = TD.docToLatex(TD.state.doc);
    T.ok(!/\\visible|<2->/.test(tex), tex);
    T.tex('steps-document', tex);
    TD.app.cmd.docAction?.('del', id);
  });
}
