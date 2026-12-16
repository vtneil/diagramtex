import { runtime as TD } from '../runtime';
import { unbrace } from './tex-groups';
// The pieces a pgfplots axis is drawn from, as pgf and pgfplots draw them (src/domain/plots.ts puts them together):
// plot marks, dash patterns, smoothed lines, error bars, tick positions and tick numbers on linear and logarithmic
// axes, and the axis options a plot keeps as written (s.opts), read for what they change in the drawing. No DOM.
const { r2 } = TD.util;
const K = TD.PT_PER_PX;

// ---------- marks (pgflibraryplotmarks.code.tex) ----------
/** [name, caption]: every mark the panel offers, in its order. The captions are the marks themselves and TikZ's names. */
export const MARKS: [string, string][] = [['none', 'None'], ['*', '● filled'], ['o', '○ circle'], ['square*', '■ square'], ['square', '□ square'], ['triangle*', '▲ triangle'],
  ['triangle', '△ triangle'], ['diamond*', '◆ diamond'], ['diamond', '◇ diamond'], ['pentagon*', '⬟ pentagon'], ['pentagon', '⬠ pentagon'], ['x', '× cross'], ['+', '+ plus'],
  ['star', '★ star'], ['asterisk', '✱ asterisk'], ['otimes*', '● otimes*'], ['otimes', '⊗ otimes'], ['oplus*', '● oplus*'], ['oplus', '⊕ oplus'], ['|', '| bar'], ['-', '– dash'],
  ['halfcircle*', '◓ half circle'], ['halfcircle', '◒ half circle']];
const pol = (a: number): [number, number] => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
type Seg = [number, number][];
const POLY: Record<string, Seg> = {
  square: [[-1, -1], [1, -1], [1, 1], [-1, 1]], triangle: [[0, 1], pol(-30), pol(-150)], diamond: [[0, 1], [0.75, 0], [0, -1], [-0.75, 0]],
  pentagon: [[0, 1], pol(18), pol(-54), pol(234), pol(162)],
};
const H = Math.SQRT1_2;
const CROSS: Record<string, Seg[]> = { oplus: [[[-1, 0], [1, 0]], [[0, 1], [0, -1]]], otimes: [[[-H, -H], [H, H]], [[-H, H], [H, -H]]] };
const LINES: Record<string, Seg[]> = {
  x: [[[-H, -H], [H, H]], [[-H, H], [H, -H]]], '+': CROSS.oplus, '|': [[[0, 1], [0, -1]]], '-': [[[1, 0], [-1, 0]]],
  asterisk: [[[0, -1], [0, 1]], [pol(30), pol(210)], [pol(-30), pol(-210)]], star: [90, 18, -54, 234, 162].map((a) => [[0, 0], pol(a)] as Seg),
};
/** Whether `m` is a mark drawn here. */
export const isMark = (m: string) => MARKS.some((q) => q[0] === m);
/**
 * A mark at (x, y) px: `size` is pgfplots' mark size in pt (2 by default), `fill` the filled marks' inside (the
 * line's colour by default), `dash` the outline's dash attribute.
 */
export function markSvg(m: string, x: number, y: number, col: string, w: number, size = 2, fill?: string, dash = '') {
  const R = size / K, c = TD.css(col), base = m.replace(/\*$/, ''), solid = m.endsWith('*') || m === '*';
  const P = (q: number[]) => `${r2(x + R * q[0])},${r2(y - R * q[1])}`, path = (segs: Seg[], close = false) => segs.map((g) => 'M' + g.map(P).join('L') + (close ? 'Z' : '')).join('');
  const fs = `stroke="${c}" stroke-width="${w}"${dash ? ' ' + dash : ''}`, inner = solid ? TD.css(fill || col) : 'none';
  if (m === '*' || m === 'o') return `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(R)}" fill="${inner}" ${fs}/>`;
  if (POLY[base]) return `<path d="${path([POLY[base]], true)}" fill="${inner}" ${fs}/>`;
  if (CROSS[base]) return `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(R)}" fill="${inner}" ${fs}/><path d="${path(CROSS[base])}" fill="none" ${fs}/>`;
  if (LINES[m]) return `<path d="${path(LINES[m])}" fill="none" ${fs}/>`;
  if (base === 'halfcircle') { // the upper half filled (halfcircle*: in the mark's colour, the other white)
    const half = (up: boolean, paint: string) => `<path d="M${r2(x - R)},${r2(y)}A${r2(R)},${r2(R)} 0 0 ${up ? 1 : 0} ${r2(x + R)},${r2(y)}Z" fill="${paint}" stroke="none"/>`;
    return (solid ? half(true, inner) + half(false, '#fff') : half(false, '#fff') + `<path d="${path([[[-1, 0], [1, 0]]])}" fill="none" ${fs}/>`) + `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(R)}" fill="none" ${fs}/>`;
  }
  return '';
}

// ---------- dashes (tikz.code.tex) ----------
// on/off lengths in pt; w stands for the line width
const DASH: Record<string, (number | 'w')[]> = {
  dashed: [3, 3], 'densely dashed': [3, 2], 'loosely dashed': [3, 6], dotted: ['w', 2], 'densely dotted': ['w', 1], 'loosely dotted': ['w', 4],
  dashdotted: [3, 2, 'w', 2], 'densely dashdotted': [3, 1, 'w', 1], 'loosely dashdotted': [3, 4, 'w', 4],
  dashdotdotted: [3, 2, 'w', 2, 'w', 2], 'densely dashdotdotted': [3, 1, 'w', 1, 'w', 1], 'loosely dashdotdotted': [3, 4, 'w', 4, 'w', 4],
};
/** TikZ's other spellings of the dash-dot patterns. */
export const dashName = (k: string) => (k === 'solid' || DASH[k] ? k : DASH[k.replace(/dash dot dot$/, 'dashdotdotted').replace(/dash dot$/, 'dashdotted')] ? k.replace(/dash dot dot$/, 'dashdotdotted').replace(/dash dot$/, 'dashdotted') : null);
export const DASHES = ['solid', ...Object.keys(DASH)];
export const dashOf = (d: string, w: number) => (DASH[d] ? `stroke-dasharray="${DASH[d].map((v) => r2(v === 'w' ? w : v / K)).join(' ')}"` : '');

// ---------- lines through points ----------
/**
 * The path through px points (null: the pen is lifted). Smoothed as pgf's curveto plot handler does it
 * (pgflibraryplothandlers.code.tex): a point's support vector is 0.2775 × tension × (next − previous), the tension
 * 0.5 unless the plot sets one (TikZ's smooth sets none).
 */
export function linePath(pts: (number[] | null)[], smooth = false, tension = 0.5) {
  let d = '';
  const run = (P: number[][]) => {
    if (!P.length) return;
    d += `M${r2(P[0][0])},${r2(P[0][1])}`;
    if (!smooth || P.length < 3) { for (let i = 1; i < P.length; i++) d += `L${r2(P[i][0])},${r2(P[i][1])}`; return; }
    const t = 0.2775 * tension;
    let sup = P[0];
    for (let i = 1; i < P.length; i++) {
      const p = P[i], n = P[i + 1], o = P[i - 1], vx = n ? t * (n[0] - o[0]) : 0, vy = n ? t * (n[1] - o[1]) : 0;
      d += `C${r2(sup[0])},${r2(sup[1])} ${r2(p[0] - vx)},${r2(p[1] - vy)} ${r2(p[0])},${r2(p[1])}`;
      sup = [p[0] + vx, p[1] + vy];
    }
  };
  let cur: number[][] = [];
  for (const p of pts) { if (p) cur.push(p); else { run(cur); cur = []; } }
  run(cur);
  return d;
}

/**
 * The corners of a line in steps through points (const plot: level from each point to the next one's x; mark right:
 * level up to it; mark mid: changing halfway).
 */
export function stepped(pts: number[][], how: string) {
  const out: number[][] = [];
  pts.forEach((p, i) => {
    const n = pts[i + 1];
    out.push(p);
    if (!n) return;
    if (how === 'right') out.push([p[0], n[1]]);
    else if (how === 'mid') { const m = (p[0] + n[0]) / 2; out.push([m, p[1]], [m, n[1]]); }
    else out.push([n[0], p[1]]);
  });
  return out;
}

// ---------- error bars (pgfplots.errorbars.code.tex) ----------
/**
 * How long a series' error bars are in one direction. by: 'fixed' (v, in axis units), 'percent' (v % of the value),
 * 'data' (one column of the data: the same both ways) or 'data2' (two columns: up/right, then down/left).
 * dir: both ways unless it says one.
 */
export interface ErrorSpec { by: 'fixed' | 'percent' | 'data' | 'data2'; v?: string; dir?: 'both' | 'plus' | 'minus' }
/** One point's bar ends, in axis units: [minus, plus] for x and y, NaN where there is none. */
export interface ErrorEnds { x: [number, number]; y: [number, number] }
/** How many columns of a series' data its error bars take, one way. */
export const errCols = (e?: ErrorSpec | null) => (e ? (e.by === 'data' ? 1 : e.by === 'data2' ? 2 : 0) : 0);
/** How many data columns a series' error bars read, after x and y: y's first, then x's. */
export const errorColumns = (ser: any) => errCols(ser.yerr) + errCols(ser.xerr);
export const hasErrors = (ser: any) => !!(ser.xerr || ser.yerr) && ['line', 'scatter', 'area', 'bar'].includes(ser.kind);
/** The ends of the bars at (x, y), `row` being the numbers of its line of data. */
export function errorEnds(ser: any, x: number, y: number, row: number[], num: (v: any) => number): ErrorEnds {
  const one = (e: ErrorSpec | undefined | null, v: number, at: number): [number, number] => {
    if (!e) return [NaN, NaN];
    const amount = e.by === 'fixed' ? [num(e.v), num(e.v)] : e.by === 'percent' ? [v * num(e.v) / 100, v * num(e.v) / 100] : e.by === 'data' ? [row[at], row[at]] : [row[at + 1], row[at]];
    return [e.dir === 'plus' ? NaN : v - amount[0], e.dir === 'minus' ? NaN : v + amount[1]];
  };
  return { y: one(ser.yerr, y, 2), x: one(ser.xerr, x, 2 + errCols(ser.yerr)) };
}
/** The bars from a point (px) to their ends, each with its cap: a line as long as the mark size either way. */
export function errorPath(p: number[], ends: { x: number[]; y: number[] }, cap: number) {
  let d = '';
  for (const X of ends.x) if (isFinite(X)) d += `M${r2(p[0])},${r2(p[1])}L${r2(X)},${r2(p[1])}M${r2(X)},${r2(p[1] - cap)}v${r2(2 * cap)}`;
  for (const Y of ends.y) if (isFinite(Y)) d += `M${r2(p[0])},${r2(p[1])}L${r2(p[0])},${r2(Y)}M${r2(p[0] - cap)},${r2(Y)}h${r2(2 * cap)}`;
  return d;
}

// ---------- ticks ----------
const norm = (raw: number) => { const e = Math.floor(Math.log10(raw)), m = raw / 10 ** e; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * 10 ** e; };
/**
 * pgfplots' automatic ticks of a logarithmic axis (\pgfplots@ticks@compute@tick@distance), as exponents of 10:
 * whole decades, every j-th one, and fractions of a decade where too few would show. `uniform`: a tick at every
 * decade, the only case with minor ticks.
 */
export function logTicks(lo: number, hi: number, lenPt: number, space = 35): { exps: number[]; uniform: boolean } {
  if (!(hi > lo) || !isFinite(lo) || !isFinite(hi)) return { exps: [], uniform: false };
  const want = Math.max(3, Math.trunc(lenPt / space) + 1), raw = (hi - lo) / (want - 1), step = raw < 2 ? 1 : Math.floor(raw);
  // pgfplotsticks.code.tex truncates and then subtracts one for every negative
  // minimum, even an exact decade. Math.floor would change the preview at 0.01..0.1.
  const floorAt = (v: number) => Math.trunc(v) - (v < 0 ? 1 : 0), end = hi + 1e-4;
  let from = floorAt(lo), st = step;
  if (step !== 1 && 2 * (lo - from) - step < 0) from += 1;
  let uniform = step === 1;
  if (end < from + 2 * st) {
    const n = want - 1 > 2 ? want - 2 : want - 1;
    st = norm((hi - lo) / n); from = floorAt(lo / st) * st; uniform = false;
  }
  const exps: number[] = [];
  for (let k = 0; k < 1000; k++) { const v = +(from + k * st).toPrecision(12); if (v > end) break; if (v >= lo - 1e-4) exps.push(v); }
  return { exps, uniform };
}
/** The minor ticks of an axis with `n` between two major ones (minor tick num), within the limits. */
export function minorTicks(major: number[], n: number, min: number, max: number) {
  const out: number[] = [];
  if (!(n >= 1) || n > 200 || major.length < 2) return out; // (past 200 between two numbers they are a solid band)
  const d = (major[1] - major[0]) / (n + 1), eps = (max - min) * 1e-6;
  for (let k = 1; k < major.length - 1; k++) if (Math.abs(major[k + 1] - major[k] - (major[1] - major[0])) > Math.abs(d) * 1e-3) return out; // (only evenly spaced ticks have them)
  for (let k = -1; k < major.length; k++) for (let j = 1; j <= n; j++) { const v = (k < 0 ? major[0] - (n + 1) * d : major[k]) + j * d; if (v >= min - eps && v <= max + eps) out.push(+v.toPrecision(12)); }
  return out;
}
/** 2, 3 … 9 times each decade, as exponents: a log axis' minor ticks. */
export function logMinor(lo: number, hi: number) {
  const out: number[] = [];
  for (let e = Math.floor(lo); e <= Math.ceil(hi) && out.length < 2000; e++) for (let i = 2; i < 10; i++) { const v = e + Math.log10(i); if (v >= lo - 1e-6 && v <= hi + 1e-6) out.push(v); }
  return out;
}

// ---------- tick numbers ----------
/** The power of 10 pgfplots takes out of an axis' tick numbers (scaled ticks): 0 from 0.1 up to 9999. */
export function tickScale(min: number, max: number) {
  const e = (v: number) => (v === 0 ? null : Math.floor(Math.log10(Math.abs(v)) + 1e-12)), a = e(min), b = e(max), E = a == null ? b ?? 0 : b == null ? a : Math.max(a, b);
  return E > 3 || E < -1 ? E : 0;
}
/** How tick numbers are written (pgf's number format): decimals, all of them kept, what stands between thousands, never 10^e. */
export interface NumberFormat { precision?: number; zerofill?: boolean; sep?: string; comma?: boolean; fixed?: boolean; sci?: boolean; int?: boolean }
/** A number as \pgfmathprintnumber writes it in a tick label (two decimals, thousands apart, 10^e outside 0.1 … 99999), without its $. */
export function printNumber(v: number, F: NumberFormat = {}) {
  const precision = F.int ? 0 : F.precision ?? 2, sep = F.sep ?? (F.comma ? '.' : '{,}'), point = F.comma ? '{,}' : '.';
  const fixed = (x: number) => {
    const s0 = Math.abs(x).toFixed(precision), [i, d] = s0.split('.'), frac = F.zerofill ? d || '' : (d || '').replace(/0+$/, '');
    const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, () => sep) + (frac ? point + frac : '');
    return (x < 0 && /[1-9]/.test(s) ? '-' : '') + s;
  };
  if (!isFinite(v)) return '';
  if (Math.abs(v) < 1e-12) return fixed(0);
  let e = Math.floor(Math.log10(Math.abs(v)) + 1e-12);
  if (F.fixed || F.int || (!F.sci && e >= -1 && e <= 4)) return fixed(v);
  let m = +(v / 10 ** e).toFixed(precision);
  if (Math.abs(m) >= 10) { m /= 10; e++; }
  return `${fixed(m)} \\cdot 10^{${e}}`;
}

// ---------- the options a plot keeps as written ----------
/** One pgfplots option: its key, and its value without the braces round it (null: a key on its own). */
export interface Opt { k: string; v: string | null }
/** Options split at the commas outside groups. */
export function readOpts(src: string): Opt[] {
  const parts: string[] = []; let d = 0, buf = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length) { buf += c + src[++i]; continue; }
    if ('{[('.includes(c)) d++; else if ('}])'.includes(c)) d--;
    if (c === ',' && d <= 0) { parts.push(buf); buf = ''; } else buf += c;
  }
  parts.push(buf);
  return parts.map((p) => p.trim()).filter(Boolean).map((p) => {
    let depth = 0, at = -1;
    for (let i = 0; i < p.length && at < 0; i++) { const c = p[i]; if (c === '\\') i++; else if ('{[('.includes(c)) depth++; else if ('}])'.includes(c)) depth--; else if (c === '=' && !depth) at = i; }
    return at < 0 ? { k: p.replace(/\s+/g, ' '), v: null } : { k: p.slice(0, at).trim().replace(/\s+/g, ' '), v: unbrace(p.slice(at + 1)) };
  });
}
/** Braces and brackets that pair up: options that can stand in an axis' [ … ] without ending it. */
export function balanced(src: string) {
  const st: string[] = [], pair: Record<string, string> = { '}': '{', ']': '[', ')': '(' };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '%') return false;
    if ('{[('.includes(c)) st.push(c); else if (pair[c] && st.pop() !== pair[c]) return false;
  }
  return !st.length;
}

const WIDTHS: Record<string, number> = { 'ultra thin': 0.1, 'very thin': 0.2, thin: 0.4, semithick: 0.6, thick: 0.8, 'very thick': 1.2, 'ultra thick': 1.6 };
const SIZES = ['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge'];
const lenPt = (v: string | null) => {
  const m = /^\s*(-?[\d.]+)\s*(pt|cm|mm|in|em|ex|bp)?\s*$/.exec(v || '');
  return m ? +m[1] * ({ pt: 1, cm: 72.27 / 2.54, mm: 7.227 / 2.54, in: 72.27, em: 10, ex: 4.3, bp: 1.00375 } as Record<string, number>)[m[2] || 'pt'] : NaN;
};
const colour = (v: string | null): string | null => { const c = v && TD.tikzColor ? TD.tikzColor(v.trim()) : null; return typeof c === 'string' ? c : null; };
/** A drawing style: what of a TikZ option list changes a line (colour, width in pt, dash), a fill or a label's text. */
export interface PartStyle {
  color?: string; width?: number; dash?: string; fill?: string; drawNone?: boolean; size?: string; bold?: boolean; italic?: boolean; rotate?: number; text?: string;
  at?: [number, number]; anchor?: string; xshift?: number; yshift?: number; columns?: number; align?: 'left' | 'right' | 'center';
  scale?: number; round?: number; num?: NumberFormat;
  /** a place on the axis: so far along it (ticklabel* cs), past its numbers too (ticklabel cs), or a named one of its box */
  along?: { v: number; past: boolean }; corner?: string;
  /** the style starts afresh (/.style): pgfplots' own place and turn are gone */
  fresh?: boolean;
}
const ALIGN = new Set(['left', 'right', 'center']);
const ANCHORS = new Set(['north', 'south', 'east', 'west', 'center', 'north east', 'north west', 'south east', 'south west']);
const QUIET = /^(?:near (?:x|y|z)?ticklabel|sloped like (?:x|y) axis)$/, SCALED = /^\s*scale\s*=\s*(\d*\.?\d+)\s*(?:,\s*transform shape\s*)?$/;
// a place in the axis' box: (x,y) of a legend, (axis description cs:x,y) or (rel axis cs:x,y)
const AT = /^\(\s*(?:(?:axis description|rel axis) cs\s*:)?\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*\)$/;
const ALONG = /^\(\s*[xy]?ticklabel(\*)? cs\s*:\s*(-?\d*\.?\d+)\s*\)$/, CORNER = /^\(\s*(?:current axis)\.((?:right of|above) origin|(?:north|south)(?: (?:east|west))?|east|west|center)\s*\)$/;
function numberKey(k: string, v: string | null, into: PartStyle) {
  const F = (into.num ||= {});
  if (k === 'fixed' && v == null) { F.fixed = true; F.sci = false; } else if (k === 'sci' && v == null) { F.sci = true; F.fixed = false; }
  else if (k === 'precision' && v && /^\d+$/.test(v)) F.precision = +v;
  else if (k === 'fixed zerofill' || k === 'zerofill') F.zerofill = v !== 'false';
  else if (k === 'int trunc' || k === 'int detect') { if (k === 'int trunc') F.int = true; }
  else if (k === '1000 sep' || k === 'set thousands separator') F.sep = v ?? '';
  else if (k === 'use comma') F.comma = true; else if (k === 'use period') F.comma = false;
  else return false;
  return true;
}
/** Reads a style's options into `into`; gives back the ones the drawing doesn't follow. */
export function partStyle(src: string, into: PartStyle): string[] {
  const left: string[] = [];
  let dir = ''; // (after /pgf/number format/.cd the keys are the number format's)
  for (const o of readOpts(src)) {
    const { v } = o; let k = o.k;
    if (/\/\.cd$/.test(k)) { dir = k.slice(0, -3).replace(/^\/?tikz\//, ''); if (dir !== '/pgf/number format/') { if (dir) left.push(k); dir = ''; } continue; }
    if (dir || k.startsWith('/pgf/number format/') || k.startsWith('number format/')) {
      k = k.replace(/^\/?(pgf\/)?number format\//, '');
      if (numberKey(k, v, into)) continue;
      left.push(v == null ? `number format ${k}` : `number format ${k}=${v}`); continue;
    }
    if (v == null ? QUIET.test(k) : /^(?:align|text depth|text height)$/.test(k)) continue; // nothing to see in a one-line label
    const c = v == null ? colour(k) : null;
    if (v == null && k in WIDTHS) into.width = WIDTHS[k];
    else if (v == null && dashName(k)) into.dash = dashName(k)!;
    else if (v == null && ANCHORS.has(k) && k !== 'center') left.push(k); // (TikZ's `below`, `north` … as a placing key)
    else if (c) { into.color = c; into.text ??= c; }
    else if ((k === 'color' || k === 'draw') && v && colour(v)) { into.color = colour(v)!; if (k === 'color') into.text = colour(v)!; }
    else if (k === 'draw' && v === 'none') into.drawNone = true;
    else if (k === 'draw' && v == null) into.drawNone = false;
    else if (k === 'text' && colour(v)) into.text = colour(v)!;
    else if (k === 'fill' && v === 'none') into.fill = 'none';
    else if (k === 'fill' && colour(v)) into.fill = colour(v)!;
    else if (k === 'line width' && isFinite(lenPt(v))) into.width = lenPt(v);
    else if (k === 'rotate' && v && isFinite(+v)) into.rotate = (into.rotate || 0) + +v;
    else if (k === 'rounded corners' && (v == null || isFinite(lenPt(v)))) into.round = v == null ? 4 : lenPt(v);
    else if ((k === 'scale' && v && +v > 0) || (k === 'nodes' && SCALED.test(v || ''))) into.scale = +(k === 'scale' ? v! : SCALED.exec(v!)![1]);
    else if ((k === 'xshift' || k === 'yshift') && isFinite(lenPt(v))) into[k] = lenPt(v);
    else if (k === 'anchor' && v && ANCHORS.has(v)) into.anchor = v;
    else if (k === 'legend columns' && v && /^-?\d+$/.test(v)) into.columns = +v;
    else if ((k === 'legend cell align' || k === 'cells' || k === 'nodes') && (k === 'legend cell align' ? ALIGN.has(v || '') : /^anchor\s*=\s*(?:mid )?(west|east|center)$/.test(v || ''))) into.align = k === 'legend cell align' ? v as any : /west/.test(v!) ? 'left' : /east/.test(v!) ? 'right' : 'center';
    else if (k === 'at' && v && AT.test(v)) into.at = AT.exec(v)!.slice(1, 3).map(Number) as [number, number];
    else if (k === 'at' && v && ALONG.test(v)) { const m = ALONG.exec(v)!; into.along = { v: +m[2], past: !m[1] }; }
    else if (k === 'at' && v && CORNER.test(v)) into.corner = CORNER.exec(v)![1].trim();
    else if (k === 'font' && v && new RegExp(`^(?:\\s*\\\\(?:${SIZES.join('|')}|bfseries|itshape|normalfont))+\\s*$`).test(v)) {
      for (const m of v.matchAll(/\\([A-Za-z]+)/g)) { if (m[1] === 'bfseries') into.bold = true; else if (m[1] === 'itshape') into.italic = true; else if (m[1] !== 'normalfont') into.size = m[1]; }
    } else left.push(v == null ? k : `${k}=${v}`);
  }
  return left;
}

/** extra x ticks: more ticks, with their labels, and grid lines when their style has grid=major. */
export interface ExtraTicks { at: number[]; labels?: string[]; grid: boolean; look?: AxisLook }
/** What an axis' kept options change in its drawing. */
export interface AxisLook {
  /** every axis title shift, pt (pgfplots' 6pt when not given) */
  titleShift?: number;
  /** max space between ticks (pt) and try min ticks */
  tickSpace?: number; tryTicks?: number;
  legend: PartStyle; title: PartStyle; label: { x: PartStyle; y: PartStyle }; numbers: { x: PartStyle; y: PartStyle };
  major: PartStyle; minor: PartStyle; tick: { x: PartStyle; y: PartStyle }; tickLen: { major?: number; minor?: number }; line: PartStyle; lineOf: { x: PartStyle; y: PartStyle }; background: string | null;
  /** legend to name: the legend is drawn elsewhere; which way the values stand from their points (nodes near coords align) */
  legendAway: boolean; nearAlign: 'horizontal' | 'vertical' | null;
  near: PartStyle; logFloor: boolean | null; scaled: { x: boolean; y: boolean }; tickOut: { x: boolean; y: boolean }; tickOneSide: { x: boolean; y: boolean };
  /** how far the labels are moved out from the numbers (pt), what is written round an axis' numbers, plain numbers on a logarithmic axis */
  labelShift: { x: number; y: number }; extra: { x?: ExtraTicks; y?: ExtraTicks }; around: { x?: [string, string]; y?: [string, string] }; logPlain: boolean;
  /** the options (and the parts of styles) the drawing doesn't follow: LaTeX still applies them */
  undrawn: string[];
}
// \pgfmathprintnumber{\tick} with text round it: xticklabel={\pgfmathprintnumber{\tick}\,\%}
const NUMBER_IN = /^([^\\]*(?:\\(?!pgf)[^\\]*)*)\\pgfmathprintnumber\s*(?:\{\s*\\tick\s*\}|\\tick(?![A-Za-z]))([\s\S]*)$/;
/** A list's items, the braces round them off. */
export function splitList(src: string) {
  const out: string[] = []; let d = 0, buf = '';
  for (let i = 0; i < src.length; i++) { const c = src[i]; if (c === '\\' && i + 1 < src.length) { buf += c + src[++i]; continue; } if (c === '{') d++; else if (c === '}') d--; if (c === ',' && d <= 0) { out.push(buf); buf = ''; } else buf += c; }
  out.push(buf);
  return out.map((q) => unbrace(q.trim()));
}
const looks = new Map<string, AxisLook>();
/** Reads a plot's kept options (s.opts): pgfplots' styles for the legend, labels, numbers, ticks, grid, lines and background. */
// options that change nothing here: how pgfplots works them out, what is above what
const NO_LOOK = /^(?:disabledatascaling|unbounded coords|set layers|filter discard warning|hide obscured [xyz] ticks|trim axis (?:left|right)|baseline|clip mode)$/;
export function axisLook(opts: string | undefined | null): AxisLook {
  const key = String(opts || '');
  const had = looks.get(key);
  if (had) return had;
  if (looks.size > 100) looks.clear();
  const L: AxisLook = { legend: {}, title: {}, label: { x: {}, y: {} }, numbers: { x: {}, y: {} }, major: {}, minor: {}, tick: { x: {}, y: {} }, tickLen: {}, line: {}, background: null, near: {}, legendAway: false, nearAlign: null, logFloor: null,
    scaled: { x: true, y: true }, tickOut: { x: false, y: false }, tickOneSide: { x: false, y: false }, lineOf: { x: {}, y: {} }, labelShift: { x: 0, y: 0 }, extra: {}, around: {}, logPlain: false, undrawn: [] };
  for (const { k, v } of readOpts(key)) {
    const s = v ?? '', full = v == null ? k : `${k}=${v}`;
    const to = (...parts: PartStyle[]) => { let left: string[] = []; for (const p of parts) left = partStyle(s, p); for (const q of left) L.undrawn.push(`${k}: ${q}`); };
    const to2 = (src: string) => { let left: string[] = []; for (const p of [L.numbers.x, L.numbers.y, L.near]) left = partStyle(src, p); L.undrawn.push(...left); };
    const ax = /^(x|y|z)(?= ?(?:tick ?)?label style$| ?tick label style$|ticklabel style$)/.exec(k)?.[1] as 'x' | 'y' | undefined;
    if (k === 'legend style') to(L.legend);
    else if (k === 'legend to name') L.legendAway = !!s;
    else if (k === 'nodes near coords align' && /^(horizontal|vertical)$/.test(s)) L.nearAlign = s as any;
    else if (k === 'legend columns' && /^-?\d+$/.test(s)) L.legend.columns = +s;
    else if (k === 'legend cell align' && ALIGN.has(s)) L.legend.align = s as any;
    else if (k === 'every node near coord/.append style' || k === 'every node near coord/.style') to(L.near);
    else if (k === 'log origin' && (s === 'infty' || s === '0')) L.logFloor = s === 'infty';
    else if (k === 'title style') to(L.title);
    else if (k === 'max space between ticks' && parseFloat(s) > 0) L.tickSpace = parseFloat(s);
    else if (k === 'try min ticks' && parseFloat(s) >= 2) L.tryTicks = Math.round(parseFloat(s));
    else if (k === 'every axis title shift' && isFinite(lenPt(v))) L.titleShift = lenPt(v);
    else if (/^(x |y |x|y)?label style$/.test(k)) to(...(ax ? [L.label[ax]] : [L.label.x, L.label.y]));
    else if (/^(x |y |x|y)?tick ?label style$/.test(k)) to(...(ax ? [L.numbers[ax]] : [L.numbers.x, L.numbers.y]));
    else if (k === 'grid style') to(L.major, L.minor);
    else if (k === 'major grid style') to(L.major);
    else if (k === 'minor grid style') to(L.minor);
    else if (/^([xy]?)tick style$/.test(k)) to(...(k[0] === 'x' ? [L.tick.x] : k[0] === 'y' ? [L.tick.y] : [L.tick.x, L.tick.y]));
    else if ((k === 'major tick length' || k === 'tickwidth') && isFinite(lenPt(v))) L.tickLen.major = lenPt(v);
    else if ((k === 'minor tick length' || k === 'subtickwidth') && isFinite(lenPt(v))) L.tickLen.minor = lenPt(v);
    else if (/^[xy]label shift$/.test(k) && isFinite(lenPt(v))) L.labelShift[k[0] as 'x' | 'y'] = lenPt(v);
    else if (k === 'font') for (const p of [L.legend, L.title, L.label.x, L.label.y, L.numbers.x, L.numbers.y, L.near]) { const left = partStyle(`font={${s}}`, p); if (left.length && !L.undrawn.includes(full)) L.undrawn.push(full); }
    else if (/^\/?(?:pgf\/)?number format\//.test(k)) to2(`${k}${v == null ? '' : `={${s}}`}`);
    else if (/^every axis [xy] label\/\.style$/.test(k)) { const p: PartStyle = L.label[k[11] as 'x' | 'y']; for (const q of Object.keys(p)) delete (p as any)[q]; p.fresh = true; to(p); }
    else if (/^every axis [xy] label\/\.append style$/.test(k)) to(L.label[k[11] as 'x' | 'y']);
    else if (/^extra [xy] ticks$/.test(k) && s.split(',').every((q) => q.trim() && isFinite(+q))) (L.extra[k[6] as 'x' | 'y'] ||= { at: [], grid: false }).at = s.split(',').map(Number);
    else if (/^extra [xy] tick labels$/.test(k)) (L.extra[k[6] as 'x' | 'y'] ||= { at: [], grid: false }).labels = readOpts(s).length || !s ? splitList(s) : [];
    else if (/^extra [xy] tick style$/.test(k)) { const E = (L.extra[k[6] as 'x' | 'y'] ||= { at: [], grid: false }), g = readOpts(s).find((q) => q.k === 'grid'); if (g) E.grid = g.v !== 'none'; E.look = axisLook(readOpts(s).filter((q) => q.k !== 'grid').map((q) => (q.v == null ? q.k : `${q.k}={${q.v}}`)).join(', ')); for (const q of E.look.undrawn) L.undrawn.push(`${k}: ${q}`); }
    else if (k === 'log ticks with fixed point') L.logPlain = s !== 'false';
    else if (/^[xy]ticklabel$/.test(k) && NUMBER_IN.test(s)) { const m = NUMBER_IN.exec(s)!; L.around[k[0] as 'x' | 'y'] = [m[1], m[2]]; }
    else if (k === 'legend image post style' && /^(?:mark size|solid|mark options)/.test(s)) L.undrawn.push(full);
    else if (k === 'axis line style') to(L.line);
    else if (/^[xy] axis line style$/.test(k)) to(L.lineOf[k[0] as 'x' | 'y']);
    else if (k === 'axis background/.style') { const p: PartStyle = {}; to(p); if (p.fill && p.fill !== 'none') L.background = p.fill; }
    else if (/^scaled (x |y )?ticks$/.test(k) && /^(true|false)?$/.test(s)) { const on = s !== 'false', a = /^scaled ([xy])/.exec(k)?.[1]; if (a !== 'y') L.scaled.x = on; if (a !== 'x') L.scaled.y = on; }
    else if (/^([xy]?)tick align$/.test(k) && (s === 'outside' || s === 'inside')) { for (const a of ['x', 'y'] as const) if (k[0] === a || k[0] === 't') L.tickOut[a] = s === 'outside'; }
    else if (/^([xy]?)tick pos$/.test(k) && (s === 'left' || s === 'bottom' || s === 'lower' || s === 'both')) { for (const a of ['x', 'y'] as const) if (k[0] === a || k[0] === 't') L.tickOneSide[a] = s !== 'both'; }
    else if (k === 'ytick pos' && s === 'right') L.tickOneSide.y = true; // (with the numbers on that side too: the plot's yRight)
    else if (!NO_LOOK.test(k)) L.undrawn.push(full);
  }
  looks.set(key, L);
  return L;
}

// ----- hatched bars and areas (TikZ's patterns library): lines 3pt apart, 0.4pt wide -----
const HATCH: Record<string, { p: string; size: number; lw?: number }> = {
  'north east lines': { p: 'ne', size: 3 / Math.SQRT2 }, 'north west lines': { p: 'nw', size: 3 / Math.SQRT2 }, 'horizontal lines': { p: 'hlines', size: 3 }, 'vertical lines': { p: 'vlines', size: 3 },
  grid: { p: 'grid', size: 3 }, crosshatch: { p: 'cross', size: 3 / Math.SQRT2 }, dots: { p: 'dots', size: 3, lw: 0.5 }, bricks: { p: 'bricks', size: 8 },
};
export const HATCHES = Object.keys(HATCH);
/** A hatch as a fill the canvas draws; null for a name it doesn't know. */
export const hatchFill = (h: { name: string; color?: string } | undefined | null, color: string) => { const q = h && HATCH[h.name]; return q ? { p: q.p, size: q.size / K, lw: (q.lw ?? 0.4) / K, color: h!.color || color } : null; };

// ----- a point along a plot (TikZ's pos= after \addplot) -----
const AT_POS: Record<string, number> = { 'at start': 0, 'very near start': 0.125, 'near start': 0.25, midway: 0.5, 'near end': 0.75, 'very near end': 0.875, 'at end': 1 };
/** Where pos puts a node on a plot's points, and which way the plot runs there. A line's share is of its length in the
 *  axis' units (logarithms on a logarithmic one), straight from point to point; marks and bars take the nearest point. */
export function pointAt(pts: number[][], pos: number, how: { points?: boolean; xlog?: boolean; ylog?: boolean }): { p: number[]; dir: [number[], number[]] } | null {
  const u = (p: number[]) => [how.xlog ? Math.log10(p[0]) : p[0], how.ylog ? Math.log10(p[1]) : p[1]], back = (q: number[]) => [how.xlog ? 10 ** q[0] : q[0], how.ylog ? 10 ** q[1] : q[1]];
  const P = pts.map(u).filter((q) => isFinite(q[0]) && isFinite(q[1])), n = P.length;
  if (!n) return null;
  const dir = (k: number): [number[], number[]] => [back(P[Math.max(0, Math.min(n - 2, k))] || P[0]), back(P[Math.max(0, Math.min(n - 1, k + 1))])];
  if (how.points || n === 1) { const k = Math.max(0, Math.min(n - 1, Math.floor(pos * (n - 1) + 0.5))); return { p: back(P[k]), dir: dir(k - 1) }; }
  const L = P.slice(1).map((q, k) => Math.hypot(q[0] - P[k][0], q[1] - P[k][1])), all = L.reduce((a, b) => a + b, 0);
  let left = Math.max(0, Math.min(1, pos)) * all;
  for (let k = 0; k < L.length; k++) {
    if (left <= L[k] || k === L.length - 1) { const f = L[k] > 0 ? Math.min(1, left / L[k]) : 0; return { p: back([P[k][0] + f * (P[k + 1][0] - P[k][0]), P[k][1] + f * (P[k + 1][1] - P[k][1])]), dir: dir(k) }; }
    left -= L[k];
  }
  return null;
}
/** The nodes and named points written after a plot (node[pos=0.3, above]{text} coordinate (A) …), in order; null when
 *  there is anything else. `rest` is the node without where it goes. */
export function nodesAfter(src: string): { pos: number; sloped: boolean; rest: string }[] | null {
  const out: { pos: number; sloped: boolean; rest: string }[] = [];
  const close = (i: number) => { const a = src[i], b = a === '[' ? ']' : a === '{' ? '}' : ')'; let d = 0; for (let k = i; k < src.length; k++) { if (src[k] === '\\') { k++; continue; } if (src[k] === a) d++; else if (src[k] === b && --d === 0) return k; } return -1; };
  let i = 0;
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  for (ws(); i < src.length; ws()) {
    const m = /^(node|coordinate)(?![A-Za-z])/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    const opts: string[] = []; let pos = 1, sloped = false, after = '', text = false;
    for (;;) {
      ws();
      if (src[i] === '[') {
        const e = close(i); if (e < 0) return null;
        for (const o of readOpts(src.slice(i + 1, e))) {
          if (o.k === 'pos') { const v = Number(String(o.v).replace(/^\{|\}$/g, '')); if (!isFinite(v)) return null; pos = v; }
          else if (o.v == null && AT_POS[o.k] != null) pos = AT_POS[o.k];
          else if (o.k === 'sloped') sloped = o.v !== 'false';
          else opts.push(o.v == null ? o.k : `${o.k}={${o.v}}`);
        }
        i = e + 1;
      } else if (src[i] === '(') { const e = close(i); if (e < 0) return null; after += ` ${src.slice(i, e + 1)}`; i = e + 1; }
      else if (/^at\s*\(/.test(src.slice(i))) { i += 2; ws(); const e = close(i); if (e < 0) return null; after += ` at ${src.slice(i, e + 1)}`; i = e + 1; }
      else if (src[i] === '{' && m[1] === 'node') { const e = close(i); if (e < 0) return null; after += ` ${src.slice(i, e + 1)}`; i = e + 1; text = true; break; }
      else break;
    }
    if (m[1] === 'node' && !text) return null;
    out.push({ pos, sloped, rest: `${m[1]}[${opts.join(', ')}]${after}` });
  }
  return out;
}
