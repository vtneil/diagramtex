// TikZ's arrow tips from before arrows.meta, which most code still names: stealth, latex and to (what -> draws in a
// document that does not load arrows.meta), and stealth' and latex' of the arrows library. Smaller than Stealth, Latex
// and To (stealth is 4.2pt long at 0.8pt where Stealth is 6.6pt), in units of t = 0.28pt + 0.3 line widths
// (pgfcorearrows.code.tex, pgflibraryarrows.code.tex).
import { runtime as TD } from '../runtime';

/** The name TikZ has for a tip → the canvas's key for it. The names differ from arrows.meta's in their case only. */
export const CLASSIC_TIPS: Record<string, string> = { stealth: 'stealthc', latex: 'latexc', to: 'toc', "stealth'": 'stealthp', "latex'": 'latexp' };
export const isClassic = (kind: unknown) => Object.values(CLASSIC_TIPS).includes(kind as string);

// each tip as a path, [behind its point, beside it] in t: where it starts (its point unless it says), then lines ([p])
// and curves ([c, c, p])
type P = [number, number];
const PATHS: Record<string, { from?: P; to: P[][]; back: number; len: number }> = {
  toc: { from: [3, 4], to: [[[2.75, 2.5], [0, 0.25], [-0.75, 0]], [[0, -0.25], [2.75, -2.5], [3, -4]]], back: 0, len: 3 },
  stealthc: { to: [[[8, 4]], [[5, 0]], [[8, -4]]], back: 5, len: 8 },
  latexc: { to: [[[2.6667, 0.5], [7, 2], [10, 3.75]], [[10, -3.75]], [[7, -2], [2.6667, -0.5], [0, 0]]], back: 9, len: 10 },
  latexp: { to: [[[2.5, 0.5], [7, 1.5], [10, 3.75]], [[7.5, 1], [7.5, -1], [10, -3.75]], [[7, -1.5], [2.5, -0.5], [0, 0]]], back: 6, len: 10 },
  stealthp: { to: [[[2.5, 0.5], [5, 1.5], [8, 3.25]], [[5, 1], [5, -1], [8, -3.25]], [[5, -1.5], [2.5, -0.5], [0, 0]]], back: 2, len: 8 },
};
/** A tip for a line `w` wide (px): its outline (`path`, with `at` placing a point so far behind the tip's point and
 *  beside it), how far back the line stops, how long it is, and how the outline is drawn: `stroke` is its line's width
 *  (0: filled only), `open` that it is not filled (to). */
export function classicTip(kind: string, w: number) {
  const T = PATHS[kind], t = 0.28 / TD.PT_PER_PX + 0.3 * w, open = kind === 'toc';
  // (the drawn point is this far behind the end of the line: half the width of its own line; to's own measure)
  const edge = open ? 0.21 / TD.PT_PER_PX + 0.625 * w : kind === 'stealthp' ? w / 2 : 0, [a0, b0] = T.from || [0, 0];
  return {
    path: (at: (behind: number, beside: number) => string) => `M${at(edge + a0 * t, b0 * t)}${T.to.map((q) => (q.length > 1 ? 'C' : 'L') + q.map(([a, b]) => at(edge + a * t, b * t)).join(' ')).join('')}${open ? '' : 'Z'}`,
    back: T.back * t + edge, len: T.len * t + 2 * edge, half: 4 * t, open, stroke: open ? 0.8 * w : kind === 'stealthp' ? w : 0,
  };
}
/** The canvas's key for a tip as TikZ's options name it (braces and […] left out; > stands for `gt`); an arrow with a
 *  name it doesn't know is drawn as Stealth, the nearest. */
export function tipKind(name: string, gt = 'to'): string {
  const t = String(name).trim().replace(/^\{|\}$/g, '').replace(/\[.*\]$/, '').trim();
  if (!t) return 'none';
  if (t === '>' || t === '<') return gt;
  if (t === 'To') return 'to';
  return CLASSIC_TIPS[t] || ({ latex: 'latex', triangle: 'latex', 'triangle 45': 'latex', '|': 'bar', bar: 'bar' } as Record<string, string>)[t.toLowerCase()] || 'stealth';
}
