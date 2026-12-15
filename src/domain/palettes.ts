// Colour sets that stay apart for colour-blind readers, for the colour picker and a plot's series: Okabe and Ito's
// (jfly.uni-koeln.de/color) and Paul Tol's qualitative schemes (personal.sron.nl/~pault), in an order that keeps
// neighbours apart and the palest last. No DOM.
export interface Palette { key: string; name: string; colours: string[] }
export const PALETTES: Palette[] = [
  { key: 'okabe-ito', name: 'Okabe–Ito', colours: ['#0072b2', '#d55e00', '#009e73', '#e69f00', '#cc79a7', '#56b4e9', '#f0e442', '#000000'] },
  { key: 'tol-bright', name: 'Tol Bright', colours: ['#4477aa', '#ee6677', '#228833', '#ccbb44', '#66ccee', '#aa3377', '#bbbbbb'] },
  { key: 'tol-vibrant', name: 'Tol Vibrant', colours: ['#0077bb', '#ee7733', '#009988', '#cc3311', '#33bbee', '#ee3377', '#bbbbbb'] },
  { key: 'tol-muted', name: 'Tol Muted', colours: ['#332288', '#cc6677', '#117733', '#ddcc77', '#88ccee', '#882255', '#44aa99', '#999933', '#aa4499'] },
];
export const paletteOf = (key: unknown) => PALETTES.find((p) => p.key === key) ?? null;
/** A colour mixed towards white: `part` of it, the rest white. */
export function tint(hex: string, part: number) {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return n.some(Number.isNaN) ? hex : '#' + n.map((v) => Math.round(255 - (255 - v) * part).toString(16).padStart(2, '0')).join('');
}
