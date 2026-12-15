// Palettes for colour-blind readers (src/domain/palettes.ts) on a plot: its series take the colours in turn, a tinted
// fill stays a tint, what is not a series keeps its colour, and the export writes plain RGB colours.
{
  const plot = (o) => ({ ...TD.TYPES.plot.create({ x: 0, y: 0 }, {}, 'plot:line'), id: 'p', ...o });
  const { recolour, seriesColours, newSeries, PALETTES, paletteOf } = TD.plotPalettes;

  T.test('palettes: every set has at least seven different colours, written #rrggbb', () => {
    for (const p of PALETTES) {
      T.ok(p.colours.length >= 7 && new Set(p.colours).size === p.colours.length, p.key);
      T.ok(p.colours.every((c) => /^#[0-9a-f]{6}$/.test(c)), p.key);
    }
    T.eq(paletteOf('nope'), null);
    T.eq(paletteOf(undefined), null);
  });

  T.test('palettes: a plot\'s series take the colours in turn; fills and marks follow', () => {
    const s = plot({ series: [newSeries({ color: '#111111' }), newSeries({ color: '#222222', mark: '*', markFill: '#222222' }), newSeries({ kind: 'area', color: '#333333', fill: '#cccccc' })] });
    recolour(s, 'okabe-ito');
    T.eq(s.palette, 'okabe-ito');
    T.eq(s.series.map((q) => q.color), ['#0072b2', '#d55e00', '#009e73']);
    T.eq(s.series[1].markFill, '#d55e00', 'a mark filled as its line still is');
    T.ok(s.series[2].fill !== '#009e73' && s.series[2].fill !== '#cccccc', 'a fill of another colour is a tint of the new one: ' + s.series[2].fill);
    recolour(s, '');
    T.eq(s.palette, undefined);
    T.eq(s.series[0].color, seriesColours(s)[0], 'and back to the app\'s own');
  });

  T.test('palettes: more series than colours start over, and a surface is left to its colour map', () => {
    const s = plot({ series: Array.from({ length: 9 }, () => newSeries({})) });
    recolour(s, 'tol-bright');
    T.eq(s.series[7].color, s.series[0].color);
    const h = { ...TD.TYPES.plot.create({ x: 0, y: 0 }, {}, 'plot:heatmap'), id: 'h' }, was = h.series[0].color;
    recolour(h, 'tol-bright');
    T.eq(h.series[0].color, was);
  });

  T.test('palettes: the export holds the colours themselves and compiles', () => {
    const s = plot({});
    recolour(s, 'tol-vibrant');
    const tex = TD.toTikz([s], { standalone: true });
    T.ok(/0077BB/i.test(tex), tex);
    T.tex('plot-palette', tex);
  });
}
