// The steps of a Beamer slide a shape shows on (s.steps): Beamer's own overlay specification, "2-" (from step 2 on),
// "3" (on step 3 only), "1-2,4"; none: always. Shown one at a time on the canvas (app.ts, state.step), written round
// the shape as \visible<2->{…} (src/domain/shapes.ts), and read from a pasted picture (src/domain/tikzimport.ts).
// \visible keeps the room of what it hides, so a picture stays where it is from step to step. No DOM.
import { groupEnd, skipSpace } from '../core/tex-scan';
type Range = [number, number];
const MAX = 999;

/** The ranges of a specification of plain numbers, or null when it is not one. */
export function stepRanges(spec: unknown): Range[] | null {
  const out: Range[] = [];
  for (const part of String(spec ?? '').split(',')) {
    const m = /^\s*(\d{1,3})?\s*(-?)\s*(\d{1,3})?\s*$/.exec(part);
    if (!m || (!m[1] && !m[3]) || (!m[2] && m[3] && m[1])) return null;
    const a = m[1] ? +m[1] : 0, b = m[3] ? +m[3] : m[2] ? Infinity : a;
    if (b < a) return null;
    out.push([a, b]);
  }
  return out;
}
/** Ranges as a specification, joined and in order; '' for always. */
export function stepSpec(ranges: Range[]): string {
  const L = ranges.map(([a, b]) => [Math.max(a, 1), b] as Range).filter(([a, b]) => b >= a).sort((p, q) => p[0] - q[0]);
  const out: Range[] = [];
  for (const r of L) { const last = out[out.length - 1]; if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]); else out.push([...r]); }
  if (!out.length) return '0'; // on no step
  if (out[0][0] === 1 && out[0][1] === Infinity) return '';
  return out.map(([a, b]) => (a === b ? `${a}` : b === Infinity ? `${a}-` : a === 1 ? `-${b}` : `${a}-${b}`)).join(',');
}
/** What someone types for a shape's steps, tidied ("<2->", "2 – 4"): '' for always, null when it can't be read. */
export function tidySteps(text: unknown): string | null {
  const t = String(text ?? '').replace(/[–—]/g, '-').replace(/[<>\s]/g, '');
  if (!t || t === '-' || t === '*') return '';
  const r = stepRanges(t);
  return r && r.some(([, b]) => b >= 1) ? stepSpec(r) : null;
}
/** Whether a shape with these steps shows on step n. */
export function onStep(spec: unknown, n: number): boolean {
  const r = spec ? stepRanges(spec) : null;
  return !r || r.some(([a, b]) => n >= a && n <= b);
}
/** How many steps the shapes make: the highest number any of them names, as Beamer counts a frame's slides. */
export function stepCount(shapes: any[]): number {
  let n = 1;
  for (const s of shapes || []) for (const [a, b] of (s?.steps && stepRanges(s.steps)) || []) n = Math.max(n, a, b === Infinity ? 0 : b);
  return Math.min(n, MAX);
}
/** On both. */
export function bothSteps(a: string, b: string): string {
  if (!a || !b) return a || b || '';
  const A = stepRanges(a) || [], B = stepRanges(b) || [], out: Range[] = [];
  for (const [p, q] of A) for (const [r, s] of B) if (Math.max(p, r) <= Math.min(q, s)) out.push([Math.max(p, r), Math.min(q, s)]);
  return stepSpec(out);
}
/** On the steps the specification leaves out (what \alt<…>{…}{…} shows otherwise). */
export function otherSteps(spec: string): string {
  if (!spec) return '0';
  const out: Range[] = [];
  let at = 1;
  for (const [a, b] of [...(stepRanges(spec) || [])].sort((p, q) => p[0] - q[0])) { if (a > at) out.push([at, a - 1]); at = Math.max(at, b + 1); }
  if (at !== Infinity) out.push([at, Infinity]);
  return stepSpec(out);
}
/**
 * A specification as a source writes it, in plain numbers: + is the frame's running count (`count.n`, which goes up
 * by one after a specification with a +), . is one less, +(2) two more; beamer: is the mode meant, and an action
 * (alert@2) shows nothing or hides nothing. Null when it can't be read.
 */
export function readSteps(spec: string, count: { n: number }): string | null {
  const parts = String(spec).split('|').map((p) => p.trim()).filter((p) => !p.includes('@') && !/^(handout|article|trans|second|presentation)\s*:/.test(p)).map((p) => p.replace(/^(beamer|all)\s*:/, ''));
  if (!parts.length) return '';
  let plus = false;
  const text = parts.join(',').replace(/([+.])\s*(?:\((-?\d+)\))?/g, (_, c, k) => { if (c === '+') plus = true; return String(Math.max(0, count.n - (c === '.' ? 1 : 0) + (+k || 0))); });
  if (plus) count.n++;
  return tidySteps(text);
}

const PATHS = 'draw|fill|filldraw|path|shade|shadedraw|node|coordinate|matrix|pic|clip|pattern|graph';
const KEY = /(,?)\s*(?:visible|uncover) on\s*=\s*(?:\{\s*<([^<>]*)>\s*\}|<([^<>]*)>)\s*(,?)/;
/** The key `visible on=<2->` in a list of options (the overlay-beamer-styles library's, and everyone's own before it). */
export const stepKey = (opts: string) => { const m = KEY.exec(opts); return m ? { at: m.index, length: m[0].length, spec: m[2] ?? m[3], keep: m[1] && m[4] ? ',' : '' } : null; };
const USED = new RegExp(`\\\\(?:visible|uncover|only|onslide|invisible|alt|temporal|pause)(?![A-Za-z@])|\\\\(?:${PATHS})\\s*<|\\\\begin\\s*\\{(?:visible|uncover|only|invisible)env\\}|(?:visible|uncover) on\\s*=`);
export const hasOverlays = (tex: string) => USED.test(tex);
/** Code without Beamer's overlays, everything showing at once: what a document that isn't a slide can hold. */
export function plainSteps(tex: string): string {
  if (!hasOverlays(tex)) return tex;
  // Keep the active branch, consuming the other balanced arguments as a unit.
  const branch = /\\(alt|temporal)\s*<[^<>]*>\s*/g;
  let t = tex;
  for (let m; (m = branch.exec(t)); ) {
    let end = branch.lastIndex;
    const args: string[] = [];
    const count = m[1] === 'alt' ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const start = skipSpace(t, end), close = t[start] === '{' ? groupEnd(t, start) : -1;
      if (close < 0) break;
      args.push(t.slice(start, close + 1)); end = close + 1;
    }
    if (args.length !== count) continue;
    t = t.slice(0, m.index) + args[count - 2] + t.slice(end);
    branch.lastIndex = m.index;
  }
  t = t
    .replace(/\\(?:visible|uncover|only|onslide|invisible)\s*[*+]?\s*<[^<>]*>[ \t]*/g, '').replace(/\\onslide(?![A-Za-z@])\s*[*+]?[ \t]*/g, '').replace(/\\pause(?![A-Za-z@])[ \t]*/g, '')
    .replace(/\\begin\s*\{(visible|uncover|only|invisible)env\}\s*(?:<[^<>]*>)?/g, '\\begingroup').replace(/\\end\s*\{(visible|uncover|only|invisible)env\}/g, '\\endgroup')
    .replace(new RegExp(`(\\\\(?:${PATHS})(?![A-Za-z@]))\\s*<[^<>]*>`, 'g'), '$1');
  for (let k; (k = stepKey(t)) && hasOverlays(t); ) t = t.slice(0, k.at) + k.keep + t.slice(k.at + k.length);
  return t;
}
/** Statements shown on some steps only: \visible<2->{…}, or its environment round what an argument can't hold (a matrix's &, a block's own environment). */
export function wrapSteps(code: string, spec: string): string {
  const body = '\n  ' + code.replace(/\n/g, '\n  ') + '\n';
  return /(?<!\\)&|\\begin\s*\{(?!scope\})/.test(code) ? `\\begin{visibleenv}<${spec}>${body}\\end{visibleenv}` : `\\visible<${spec}>{${body}}`;
}
/**
 * Beamer's \visible and visibleenv for a page without Beamer (a picture alone, compiled as standalone): what is hidden
 * on the step \TDstep keeps its room, as in Beamer. One page per step, the picture written once for each.
 */
export const STEP_PAGES = String.raw`% Beamer's \visible on a page of its own for each step
\makeatletter
\newcount\TDstep
\newif\ifTDon
\def\TDcheck#1{\TDonfalse\edef\TDspec{#1}\expandafter\TDeach\TDspec,\relax,}
\def\TDeach#1,{\ifx\relax#1\else\TDrange#1--\relax\expandafter\TDeach\fi}
\def\TDrange#1-#2-#3\relax{\edef\TDa{\ifx\relax#1\relax0\else#1\fi}%
  \edef\TDb{\ifx\relax#3\relax#1\else\ifx\relax#2\relax9999\else#2\fi\fi}%
  \ifnum\TDstep<\TDa\relax\else\ifnum\TDstep>\TDb\relax\else\TDontrue\fi\fi}
\newenvironment{visibleenv}{}{}
\def\visibleenv<#1>{\TDcheck{#1}\ifTDon\else\pgfsys@begininvisible\fi}
\def\endvisibleenv{\ifTDon\else\pgfsys@endinvisible\fi}
\long\def\visible<#1>#2{\begin{visibleenv}<#1>#2\end{visibleenv}}
\makeatother`;
