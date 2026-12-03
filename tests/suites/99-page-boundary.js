// A Classic document's page boundary (page.boundary, TD.pageFit): soft. A diagram that fits the text block keeps its
// true size; a bigger one is scaled down to fit the width or the height, whichever is tighter. Off, every diagram
// keeps its true size, in the LaTeX as on the page.
const box = (wcm, hcm) => [{ id: 'r', type: 'rect', x: 0, y: 0, w: wcm * 40, h: hcm * 40, stroke: '#000000', width: 1 }];
const doc = (shapes, page = {}) => ({ name: 'Boundary', page: { title: false, ...page }, blocks: [{ type: 'diagram', shapes }] });

T.test('page boundary: smaller keeps 1:1, bigger fits the tighter of width and height, off keeps 1:1', () => {
  const P = TD.pageSize({}); // A4, 2.5 cm margins: 16 × 24.7 cm
  T.eq(TD.pageFit(P, 10, 5), 1, 'fits');
  T.eq(TD.pageFit(P, 16, 24.7), 1, 'exactly the text block');
  T.eq(TD.pageFit(P, 32, 5), 0.5, 'too wide');
  T.eq(TD.pageFit(P, 10, 49.4), 0.5, 'too tall');
  T.eq(TD.pageFit(P, 32, 30), 0.5, 'both: the width is tighter');
  T.eq(+TD.pageFit(P, 20, 49.4).toFixed(3), 0.5, 'both: the height is tighter');
  T.eq(TD.pageFit(TD.pageSize({ boundary: false }), 32, 49.4), 1, 'boundary off');
});

T.test('page boundary: the LaTeX scales a tall diagram to \\textheight, a wide one to \\linewidth, and off neither', () => {
  const tall = TD.docToLatex(doc(box(4, 40)));
  T.ok(tall.includes('\\resizebox{!}{\\textheight}{\\usebox{\\dtxbox}}'), 'tall: fitted to the height');
  T.ok(tall.includes('\\newsavebox{\\dtxbox}'), 'the box is declared');
  const wide = TD.docToLatex(doc(box(40, 4)));
  T.ok(wide.includes('\\resizebox{\\linewidth}{!}{\\usebox{\\dtxbox}}'), 'wide: fitted to the width');
  const both = TD.docToLatex(doc(box(20, 60)));
  T.ok(both.includes('\\resizebox{!}{\\textheight}'), 'too wide and too tall, the height tighter');
  const small = TD.docToLatex(doc(box(4, 4)));
  T.ok(!/resizebox|dtxbox/.test(small), 'a small diagram is written as it is');
  const off = TD.docToLatex(doc(box(4, 40), { boundary: false }));
  T.ok(!/resizebox|dtxbox/.test(off), 'boundary off: true size');
  // the tall export reads back as the picture it boxed
  T.eq(TD.importLatex(tall).blocks.filter((b) => b.type === 'diagram').length, 1, 'imports back');
  T.tex('page-boundary-tall', tall);
});
