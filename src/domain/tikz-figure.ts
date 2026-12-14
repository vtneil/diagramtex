// Export as TikZ Code (the canvas's right-click menu): the selection's tikzpicture as it is, or set in a figure
// environment (where it floats, how it is aligned, its caption and label), at its drawn size, scaled, or resized to a
// width and/or height. figureTex writes the LaTeX; figurePreview works out where LaTeX would put it on a page, for the
// dialog's A4 sheet. The page is the article class's at 10pt on A4 (the defaults a fresh \documentclass{article}
// gives), and LaTeX's float rules are its defaults (\topfraction .7, \bottomfraction .3, \textfraction .2), so
// the sheet shows the usual case; the note under it says which.

import { escapeSpecials } from '../core/tex-scan';

export type FigureWrap = 'plain' | 'figure';
export type FigureSize = 'natural' | 'scale' | 'fit';
export type WidthUnit = 'pt' | 'cm' | 'mm' | 'in' | 'textwidth' | 'linewidth' | 'columnwidth';
export type HeightUnit = 'pt' | 'cm' | 'mm' | 'in' | 'textheight';
export type FigureAlign = 'left' | 'center' | 'right';
/** Where the float may go: LaTeX's letters (h t b p), H for exactly here (the float package), '' for the class's own default. */
export type FigurePlacement = 'htbp' | 'h' | 't' | 'b' | 'p' | 'ht' | 'H' | '';

export interface FigureOpts {
  wrap: FigureWrap;
  placement: FigurePlacement;
  /** `!`: LaTeX's limits on how much of a page floats may take are lifted */
  force: boolean;
  align: FigureAlign;
  size: FigureSize;
  scale: number;
  /** a width and/or a height (null: worked out from the other); a percentage for the relative units */
  width: number | null;
  widthUnit: WidthUnit;
  height: number | null;
  heightUnit: HeightUnit;
  /** both given: keep the picture's proportions (adjustbox), else it is stretched to both */
  keepRatio: boolean;
  caption: string;
  captionAt: 'below' | 'above';
  label: string;
}

export const FIGURE_DEFAULTS: FigureOpts = {
  wrap: 'figure', placement: 'htbp', force: false, align: 'center', size: 'natural', scale: 1,
  width: null, widthUnit: 'textwidth', height: null, heightUnit: 'cm', keepRatio: true,
  caption: '', captionAt: 'below', label: '',
};

export const RELATIVE: Record<string, string> = { textwidth: '\\textwidth', linewidth: '\\linewidth', columnwidth: '\\columnwidth', textheight: '\\textheight' };
const PT: Record<string, number> = { pt: 1, cm: 72.27 / 2.54, mm: 72.27 / 25.4, in: 72.27 };

// ---------------------------------------------------------------- the page (article, 10pt, A4), in TeX points
// (as pdflatex gives them: 1in + \oddsidemargin, 1in + \topmargin + \headheight + \headsep; 49 lines of 12pt and
// \topskip 10pt; \footskip 30pt, \intextsep 12pt, \textfloatsep 20pt, \abovecaptionskip 10pt, \parindent 15pt)
export const PAGE = (() => {
  const w = 597.50787, h = 845.04684, textW = 345, textH = 598, left = 125.27, top = 126.27;
  return { w, h, textW, textH, left, top, baseline: 12, parindent: 15, intextsep: 12, textfloatsep: 20, floatsep: 12, captionSkip: 10, foot: top + textH + 30 };
})();
const REL_PT: Record<string, number> = { textwidth: PAGE.textW, linewidth: PAGE.textW, columnwidth: PAGE.textW, textheight: PAGE.textH };

const trimNum = (n: number) => { const s = (Math.round(n * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
/** A length as LaTeX takes it: 8cm, 0.8\textwidth (from 80 %). */
export function lengthTex(v: number, unit: string) {
  return RELATIVE[unit] ? `${trimNum(v / 100)}${RELATIVE[unit]}` : `${trimNum(v)}${unit}`;
}
/** A length in TeX points on the sample page. */
export function lengthPt(v: number, unit: string) { return REL_PT[unit] != null ? (REL_PT[unit] * v) / 100 : v * (PT[unit] ?? 1); }

const ok = (v: number | null | undefined): v is number => typeof v === 'number' && isFinite(v) && v > 0;
/** The size in use: what of width and height is set, and the scale. */
function sizing(o: FigureOpts) {
  if (o.size === 'scale') return ok(o.scale) && Math.abs(o.scale - 1) > 1e-9 ? { kind: 'scale' as const } : { kind: 'none' as const };
  if (o.size === 'fit') {
    const w = ok(o.width), h = ok(o.height);
    if (w && h) return { kind: o.keepRatio ? 'both-ratio' as const : 'both' as const };
    if (w) return { kind: 'width' as const };
    if (h) return { kind: 'height' as const };
  }
  return { kind: 'none' as const };
}

// text with $math$ as the caption field takes it: %, & and # outside maths escaped unless already
export function captionTex(s: string) {
  // (\$ is a dollar sign, not where maths starts or ends)
  return s.split(/((?<!\\)(?:\\\\)*\$(?:\\[^]|[^\\$])*\$)/).map((part, i) => (i % 2 ? part : escapeSpecials(part))).join('').trim();
}
/** A label as \label takes it: no braces, backslashes, commas or spaces at its ends. */
export function labelTex(s: string) { return s.replace(/[{}\\%#,]/g, '').trim(); }
/** A label made from a name: fig:my-diagram. */
export function labelFor(name: string) {
  const slug = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return 'fig:' + (slug || 'diagram');
}

/** Whether the picture has columns (a \matrix, tikz-cd, quantikz, ZX): its & must be TikZ's own, and \scalebox and
 *  \resizebox read what they scale first, when & is still a plain table's, which stops LaTeX. \adjustbox sets it as
 *  it reads it. */
const hasColumns = (pic: string) => /(?:^|[^\\])(?:\\\\)*&/.test(pic);
/** The packages the wrapping needs beyond the picture's own. */
export function figurePackages(o: FigureOpts, snippet = '') {
  const k = sizing(o).kind, p: string[] = [];
  if (k === 'both-ratio' || (k !== 'none' && hasColumns(snippet))) p.push('adjustbox');
  else if (k !== 'none') p.push('graphicx');
  if (o.wrap === 'figure' && o.placement === 'H') p.push('float');
  return p;
}

/**
 * The LaTeX: `snippet` is what TD.toTikz gives for a picture (comment lines naming the packages, then the
 * tikzpicture); the comment lines stay first, with the wrapping's own packages added to the "% Requires:" line.
 */
export function figureTex(snippet: string, o: FigureOpts) {
  const lines = snippet.replace(/\s+$/, '').split('\n');
  let k = 0;
  while (k < lines.length && /^\s*%/.test(lines[k])) k++;
  const head = lines.slice(0, k), pic = lines.slice(k);
  const need = figurePackages(o, pic.join('\n')).map((p) => `\\usepackage{${p}}`);
  if (need.length) {
    const r = head.findIndex((l) => l.startsWith('% Requires:'));
    if (r < 0) head.unshift('% Requires: ' + need.join(' '));
    else {
      const add = need.filter((p) => !head[r].includes(p));
      if (add.length) head[r] = head[r].replace(/\s+$/, '') + ' ' + add.join(' ');
    }
  }
  // the size: the picture inside a box that scales it (its lines end in % so no space slips in)
  const s = sizing(o), W = ok(o.width) ? lengthTex(o.width, o.widthUnit) : '!', H = ok(o.height) ? lengthTex(o.height, o.heightUnit) : '!';
  const both = W !== '!' && H !== '!';
  const box = s.kind === 'none' ? ''
    : s.kind === 'both-ratio' ? `\\adjustbox{width=${W}, height=${H}, keepaspectratio}{%`
    : hasColumns(pic.join('\n')) ? `\\adjustbox{${s.kind === 'scale' ? `scale=${trimNum(o.scale)}` : both ? `width=${W}, height=${H}` : s.kind === 'width' ? `width=${W}` : `height=${H}`}}{%`
    : s.kind === 'scale' ? `\\scalebox{${trimNum(o.scale)}}{%` : `\\resizebox{${W}}{${H}}{%`;
  const pad = (ls: string[], by: string) => ls.map((l) => (l ? by + l : l));
  let body = pic;
  if (box) {
    const last = body.length - 1;
    body = [box, ...pad(body.map((l, i) => (i === last ? l + '%' : l)), '  '), '}'];
  }
  if (o.wrap === 'plain') return [...head, ...body, ''].join('\n');
  const where = o.placement === 'H' ? '[H]' : o.placement ? `[${o.force ? '!' : ''}${o.placement}]` : o.force ? '[!]' : '';
  const cap = captionTex(o.caption), lab = labelTex(o.label);
  const capLines = [cap ? `\\caption{${cap}}` : '', lab ? `\\label{${lab}}` : ''].filter(Boolean);
  const align = o.align === 'left' ? '\\raggedright' : o.align === 'right' ? '\\raggedleft' : '\\centering';
  const inner = [align, ...(o.captionAt === 'above' ? capLines : []), ...body, ...(o.captionAt === 'below' ? capLines : [])];
  return [...head, `\\begin{figure}${where}`, ...pad(inner, '  '), '\\end{figure}', ''].join('\n');
}

/** A standalone document's picture at the size `o` gives it, with the package that takes: what Compile compiles. */
export function sizedPicture(doc: string, o: FigureOpts) {
  const a = doc.indexOf('\\begin{tikzpicture}'), end = '\\end{tikzpicture}', z = doc.lastIndexOf(end) + end.length, start = doc.indexOf('\\begin{document}');
  if (a < 0 || z < a || start < 0 || start > a) return doc;
  const pic = doc.slice(a, z), plain: FigureOpts = { ...o, wrap: 'plain' }, packages = figurePackages(plain, pic);
  if (!packages.length) return doc;
  const sized = figureTex(pic, plain).split('\n').filter((l) => !l.startsWith('% Requires:')).join('\n').trimEnd();
  return doc.slice(0, start) + packages.map((p) => `\\usepackage{${p}}\n`).join('') + doc.slice(start, a) + sized + doc.slice(z);
}

// ---------------------------------------------------------------- the preview
export interface FigurePreview {
  /** the picture's drawn size and where it sits (pt, from the page's top left) */
  pic: { x: number; y: number; w: number; h: number };
  /** the caption's lines (pt boxes), short ones centred */
  caption: { x: number; y: number; w: number; lines: number } | null;
  /** the float's whole box (picture and caption) */
  box: { x: number; y: number; w: number; h: number };
  /** where it went: here (in the text), top, bottom, its own page, or nowhere it was allowed (held to the end) */
  at: 'here' | 'top' | 'bottom' | 'page' | 'held' | 'inline';
  /** lines of text above and below it (bars), each as its top in pt */
  text: { y: number; w: number; x: number }[];
  /** what to tell: a placement LaTeX changes, a picture wider or taller than the text */
  notes: { kind: 'info' | 'warn'; key: string; vars?: Record<string, string | number> }[];
  /** how much wider than the text it is (pt), if it is */
  over: number;
}

/** Characters of the caption, roughly, as set at 10pt (about 4.7pt a character). */
const capChars = (s: string) => s.replace(/\$([^$]*)\$/g, '$1').replace(/\\[a-zA-Z]+\*?/g, 'x').replace(/[{}\\]/g, '').length;

/**
 * Where LaTeX would put the figure on the sample page, for a picture of natural size `nat` (pt). The text is
 * paragraphs of bars; the figure is asked for after the second paragraph.
 */
export function figurePreview(nat: { w: number; h: number }, o: FigureOpts): FigurePreview {
  const s = sizing(o), notes: FigurePreview['notes'] = [];
  let w = nat.w, h = nat.h;
  const Wp = ok(o.width) ? lengthPt(o.width, o.widthUnit) : 0, Hp = ok(o.height) ? lengthPt(o.height, o.heightUnit) : 0;
  if (s.kind === 'scale') { w *= o.scale; h *= o.scale; }
  else if (s.kind === 'width') { h *= Wp / nat.w; w = Wp; }
  else if (s.kind === 'height') { w *= Hp / nat.h; h = Hp; }
  else if (s.kind === 'both') { w = Wp; h = Hp; }
  else if (s.kind === 'both-ratio') { const k = Math.min(Wp / nat.w, Hp / nat.h); w *= k; h *= k; }
  const P = PAGE, right = P.left + P.textW, bottom = P.top + P.textH;
  // the text: paragraphs of 5, 4, 6, 5 … lines, the first line of each indented, the last short
  const PARAS = [5, 6, 4, 7, 5, 6, 4, 5, 6, 5, 4, 6];
  const flow: { para: number; first: boolean; last: boolean }[] = [];
  PARAS.forEach((n, p) => { for (let i = 0; i < n; i++) flow.push({ para: p, first: i === 0, last: i === n - 1 }); });
  const lineBar = (y: number, l: { para: number; first: boolean; last: boolean }, k: number) => {
    const x = P.left + (l.first ? P.parindent : 0), wLast = P.textW * (0.35 + ((k * 37) % 50) / 100);
    return { x, y, w: l.last ? Math.min(wLast, right - x) : right - x };
  };
  const over = Math.max(0, w - P.textW);
  if (over > 0.5) notes.push({ kind: 'warn', key: 'wider', vars: { pt: Math.round(over) } });
  const HERE_AFTER = PARAS[0] + PARAS[1]; // lines before the spot the figure is asked for
  if (o.wrap === 'plain') {
    // a paragraph of its own (indented by \parindent), the picture on its baseline
    const text: FigurePreview['text'] = [];
    let y = P.top, k = 0;
    for (; k < HERE_AFTER; k++) { text.push(lineBar(y, flow[k], k)); y += P.baseline; }
    const pic = { x: P.left + P.parindent, y: y, w, h };
    y += Math.max(h, P.baseline) + 3;
    if (h > P.textH) notes.push({ kind: 'warn', key: 'taller' });
    for (; k < flow.length && y + P.baseline <= bottom + 0.5; k++) { text.push(lineBar(y, flow[k], k)); y += P.baseline; }
    notes.push({ kind: 'info', key: 'indent' });
    return { pic, caption: null, box: { ...pic }, at: 'inline', text, notes, over };
  }
  // the caption: "Figure 1: …", one line centred if it fits, else filling the text width
  const cap = o.caption.trim(), chars = cap ? capChars(cap) + 10 : 0;
  const capLines = cap ? Math.max(1, Math.ceil((chars * 4.7) / P.textW)) : 0;
  const capH = capLines ? capLines * P.baseline : 0, capW = capLines === 1 ? Math.min(P.textW, chars * 4.7) : P.textW;
  const total = h + (capLines ? P.captionSkip + capH : 0);
  // where it may go, in LaTeX's order of trying: here, top, bottom, page
  let letters = o.placement === '' ? 'tbp' : o.placement;
  if (letters === 'h') { notes.push({ kind: 'info', key: 'hToHt' }); letters = 'ht'; }
  const force = o.force, H = o.placement === 'H';
  const hereY = P.top + HERE_AFTER * P.baseline;
  let at: FigurePreview['at'] = 'held';
  if (H) at = 'here';
  else for (const c of letters) {
    if (c === 'h' && hereY + P.intextsep + total + P.intextsep <= bottom) { at = 'here'; break; }
    if (c === 't' && total <= (force ? P.textH : 0.7 * P.textH) && total + P.textfloatsep <= P.textH * (force ? 1 : 0.8)) { at = 'top'; break; }
    if (c === 'b' && total <= (force ? P.textH : 0.3 * P.textH)) { at = 'bottom'; break; }
    if (c === 'p') { at = 'page'; break; }
  }
  if (H && hereY + P.intextsep + total > bottom) notes.push({ kind: 'warn', key: 'Hnext' });
  if (at === 'held') notes.push({ kind: 'warn', key: 'held' });
  if (total > P.textH) notes.push({ kind: 'warn', key: 'taller' });
  // the float's box, from its top
  const ax = (bw: number) => (o.align === 'left' ? P.left : o.align === 'right' ? right - bw : P.left + (P.textW - bw) / 2);
  // a box wider than the text starts at the left margin whatever the alignment (an overfull line)
  const px = w > P.textW ? P.left : ax(w);
  const place = (top: number) => {
    let y = top, caption: FigurePreview['caption'] = null;
    if (capLines && o.captionAt === 'above') { y += P.captionSkip; caption = { x: P.left + (P.textW - capW) / 2, y, w: capW, lines: capLines }; y += capH; }
    const pic = { x: px, y, w, h }; y += h;
    if (capLines && o.captionAt === 'below') { y += P.captionSkip; caption = { x: P.left + (P.textW - capW) / 2, y, w: capW, lines: capLines }; y += capH; }
    return { pic, caption, box: { x: Math.min(px, P.left), y: top, w: Math.max(w, P.textW), h: y - top } };
  };
  const text: FigurePreview['text'] = [];
  let k = 0, y = P.top;
  const fill = (to: number) => { for (; k < flow.length && y + P.baseline <= to + 0.5; k++) { text.push(lineBar(y, flow[k], k)); y += P.baseline; } };
  let r: ReturnType<typeof place>;
  if (at === 'page' || at === 'held') {
    // alone on a page, centred top to bottom (a float page; a held float comes out on one at \clearpage or the end)
    r = place(P.top + Math.max(0, (P.textH - total) / 2));
  } else if (at === 'top') {
    r = place(P.top); y = P.top + total + P.textfloatsep; fill(bottom);
  } else if (at === 'bottom') {
    const b = place(bottom - total); fill(bottom - total - P.textfloatsep); r = b;
  } else {
    for (; k < HERE_AFTER; k++) { text.push(lineBar(y, flow[k], k)); y += P.baseline; }
    r = place(y + P.intextsep); y += P.intextsep + total + P.intextsep; fill(bottom);
  }
  return { ...r, at, text, notes, over };
}
