// Export as TikZ Code (the canvas's right-click menu): the selection's tikzpicture as it is, or set in a figure
// environment (where it floats, how it is aligned, its caption and label), at its drawn size, scaled, or resized to a
// width and/or height. figureTex writes the LaTeX; figurePreview works out where LaTeX would put it on a page, for the
// dialog's sheet. The page is one of PAGES: the article class's at 10pt on A4 (the defaults a fresh
// \documentclass{article} gives), or a journal's or conference's own, with its columns, text size and float rules.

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
  /** the page it is for (PAGES' key) */
  page: string;
  /** on a page of two columns: across both, \begin{figure*} */
  span: boolean;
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
  wrap: 'figure', page: 'article', span: false, placement: 'htbp', force: false, align: 'center', size: 'natural', scale: 1,
  width: null, widthUnit: 'textwidth', height: null, heightUnit: 'cm', keepRatio: true,
  caption: '', captionAt: 'below', label: '',
};

export const RELATIVE: Record<string, string> = { textwidth: '\\textwidth', linewidth: '\\linewidth', columnwidth: '\\columnwidth', textheight: '\\textheight' };
const PT: Record<string, number> = { pt: 1, cm: 72.27 / 2.54, mm: 72.27 / 25.4, in: 72.27 };

// ---------------------------------------------------------------- the pages, in TeX points
// Measured from the real classes in TeX Live 2026 (\textwidth, 1in + \oddsidemargin, 1in + \topmargin + \headheight +
// \headsep and so on, as pdflatex gives them); NeurIPS and ICML from their 2024 style files (neurips_2024.sty,
// icml2024.sty).
export interface PageSpec {
  key: string; name: string;
  /** the paper and the class, as the sheet's caption says them */
  paper: string; cls: string;
  w: number; h: number; left: number; top: number;
  /** \textwidth and \textheight; a column's width (\columnwidth) and the gap between two */
  textW: number; textH: number; cols: 1 | 2; colW: number; colSep: number;
  /** the text's size and \baselineskip */
  size: number; baseline: number; parindent: number;
  intextsep: number; textfloatsep: number; floatsep: number; captionSkip: number; foot: number;
  /** \topfraction and \bottomfraction */
  topMax: number; bottomMax: number;
  /** a slide: figures don't float. `room` is the height under its title (\textheight counts the title too) */
  slide?: boolean; room: number;
}
const page = (p: Pick<PageSpec, 'key' | 'name' | 'paper' | 'cls' | 'w' | 'h' | 'left' | 'top' | 'textW' | 'textH'> & Partial<PageSpec> & { footskip?: number }): PageSpec => {
  const { footskip = 30, ...q } = p, cols = q.cols ?? 1, colSep = q.colSep ?? 10;
  return { cols, colSep, colW: cols === 2 ? (q.textW - colSep) / 2 : q.textW, size: 10, baseline: 12, parindent: 15, intextsep: 12, textfloatsep: 20, floatsep: 12, captionSkip: 10, topMax: 0.7, bottomMax: 0.3, foot: q.top + q.textH + footskip, room: q.textH, ...q };
};
const LETTER = { paper: 'US Letter', w: 614.295, h: 794.96999 };
const IEEE = { ...LETTER, left: 49.1475, textW: 516, cols: 2 as const, colSep: 12, parindent: 10, intextsep: 10.2, textfloatsep: 18.6, floatsep: 10.2, captionSkip: 6, topMax: 0.9, bottomMax: 0.4 };
export const PAGES: PageSpec[] = [
  page({ key: 'article', name: 'Article', paper: 'A4', cls: 'article', w: 597.50787, h: 845.04684, left: 125.27, top: 126.27, textW: 345, textH: 598 }),
  page({ key: 'ieee-conf', name: 'IEEE Conference', cls: 'IEEEtran', ...IEEE, top: 47.13125, textH: 672, footskip: 40.58 }),
  page({ key: 'ieee-journal', name: 'IEEE Journal', cls: 'IEEEtran', ...IEEE, top: 52.68001, textH: 696, footskip: 25.81 }),
  page({ key: 'acm', name: 'ACM Conference', cls: 'acmart', ...LETTER, left: 54, top: 84, textW: 506.295, textH: 626, cols: 2, colSep: 24, size: 9, baseline: 11, parindent: 10, textfloatsep: 15, captionSkip: 12, footskip: 12, topMax: 0.97, bottomMax: 0.97 }),
  page({ key: 'neurips', name: 'NeurIPS', cls: 'neurips_2024', ...LETTER, left: 108.405, top: 72.27, textW: 397.485, textH: 650.43, baseline: 11, parindent: 0, captionSkip: 7, topMax: 0.85, bottomMax: 0.4 }),
  page({ key: 'icml', name: 'ICML', cls: 'icml2024', ...LETTER, left: 55.64822, top: 67.31219, textW: 487.8225, textH: 650.43, cols: 2, colSep: 18.0675, baseline: 11, parindent: 0, footskip: 25 }),
  page({ key: 'lncs', name: 'Springer LNCS', cls: 'llncs', ...LETTER, left: 135.27, top: 116.27, textW: 347.12354, textH: 549.13828, intextsep: 22.76, textfloatsep: 22.76 }),
  page({ key: 'beamer', name: 'Beamer Slide', paper: '16:9', cls: 'beamer', w: 455.24408, h: 256.0748, left: 28.45275, top: 27.9, textW: 398.3386, textH: 252.0748, room: 213.8, size: 10.95, baseline: 13.6, parindent: 0, captionSkip: 7, slide: true }),
];
export const PAGE = PAGES[0];
export const pageOf = (key: unknown): PageSpec => PAGES.find((p) => p.key === key) ?? PAGE;
/** Across both columns: figure*. */
const spans = (o: FigureOpts) => o.wrap === 'figure' && o.span && pageOf(o.page).cols === 2;
/** figure* goes to the top of a page or a page of its own, nowhere else. */
const spanPlaces = (p: string) => p.replace(/[^tp]/g, '') || 't';

const trimNum = (n: number) => { const s = (Math.round(n * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
/** A length as LaTeX takes it: 8cm, 0.8\textwidth (from 80 %). */
export function lengthTex(v: number, unit: string) {
  return RELATIVE[unit] ? `${trimNum(v / 100)}${RELATIVE[unit]}` : `${trimNum(v)}${unit}`;
}
/** A length in TeX points on a page (\linewidth: the column's, or the text's in a figure across both). */
export function lengthPt(v: number, unit: string, P: PageSpec = PAGE, across = false) {
  const rel: Record<string, number> = { textwidth: P.textW, linewidth: across ? P.textW : P.colW, columnwidth: P.colW, textheight: P.textH };
  return rel[unit] != null ? (rel[unit] * v) / 100 : v * (PT[unit] ?? 1);
}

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
  if (o.wrap === 'figure' && o.placement === 'H' && !spans(o) && !pageOf(o.page).slide) p.push('float');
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
  // (a slide's figure stays where it is; one across both columns goes to the top of a page or a page of its own)
  const across = spans(o), env = across ? 'figure*' : 'figure', letters = across && o.placement ? spanPlaces(o.placement) : o.placement;
  const where = pageOf(o.page).slide ? '' : letters === 'H' ? '[H]' : letters ? `[${o.force ? '!' : ''}${letters}]` : o.force ? '[!]' : '';
  const cap = captionTex(o.caption), lab = labelTex(o.label);
  const capLines = [cap ? `\\caption{${cap}}` : '', lab ? `\\label{${lab}}` : ''].filter(Boolean);
  const align = o.align === 'left' ? '\\raggedright' : o.align === 'right' ? '\\raggedleft' : '\\centering';
  const inner = [align, ...(o.captionAt === 'above' ? capLines : []), ...body, ...(o.captionAt === 'below' ? capLines : [])];
  return [...head, `\\begin{${env}}${where}`, ...pad(inner, '  '), `\\end{${env}}`, ''].join('\n');
}

/** A standalone document's picture at the size `o` gives it, with the package that takes: what Compile compiles. */
export function sizedPicture(doc: string, o: FigureOpts) {
  const a = doc.indexOf('\\begin{tikzpicture}'), end = '\\end{tikzpicture}', z = doc.lastIndexOf(end) + end.length, start = doc.indexOf('\\begin{document}');
  if (a < 0 || z < a || start < 0 || start > a) return doc;
  const pic = doc.slice(a, z), plain: FigureOpts = { ...o, wrap: 'plain' }, packages = figurePackages(plain, pic);
  if (!packages.length) return doc;
  // (a drawing that builds up is written once for each of its steps: every one at the size)
  const sized = pic.split(/(\n\\TDstep=\d+\n)/).map((p, i) => (i % 2 ? p : figureTex(p, plain).split('\n').filter((l) => !l.startsWith('% Requires:')).join('\n').trimEnd())).join('');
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
  at: 'here' | 'top' | 'bottom' | 'page' | 'held' | 'inline' | 'slide';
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
  const P = pageOf(o.page), across = spans(o), W = across ? P.textW : P.colW;
  let w = nat.w, h = nat.h;
  const Wp = ok(o.width) ? lengthPt(o.width, o.widthUnit, P, across) : 0, Hp = ok(o.height) ? lengthPt(o.height, o.heightUnit, P, across) : 0;
  if (s.kind === 'scale') { w *= o.scale; h *= o.scale; }
  else if (s.kind === 'width') { h *= Wp / nat.w; w = Wp; }
  else if (s.kind === 'height') { w *= Hp / nat.h; h = Hp; }
  else if (s.kind === 'both') { w = Wp; h = Hp; }
  else if (s.kind === 'both-ratio') { const k = Math.min(Wp / nat.w, Hp / nat.h); w *= k; h *= k; }
  const right = P.left + W, bottom = P.top + P.textH;
  // how big the picture's own text comes out (the page's \normalsize, scaled with the picture), when that is not the page's
  const k = w / nat.w;
  if (s.kind !== 'none' && Math.abs(h / nat.h - k) < 1e-6 && Math.abs(k - 1) > 0.02) notes.push({ kind: k * P.size < 6 ? 'warn' : 'info', key: 'textSize', vars: { pt: Math.round(k * P.size * 10) / 10, page: Math.round(P.size * 10) / 10 } });
  // the text: paragraphs of 5, 4, 6, 5 … lines, the first line of each indented, the last short
  const PARAS = [5, 6, 4, 7, 5, 6, 4, 5, 6, 5, 4, 6];
  const flow: { para: number; first: boolean; last: boolean }[] = [];
  for (let c = 0; c < P.cols; c++) PARAS.forEach((n, p) => { for (let i = 0; i < n; i++) flow.push({ para: p, first: i === 0, last: i === n - 1 }); });
  const lineBar = (y: number, l: { para: number; first: boolean; last: boolean }, n: number, col = 0) => {
    const x0 = P.left + col * (P.colW + P.colSep), x = x0 + (l.first ? P.parindent : 0), wLast = P.colW * (0.35 + ((n * 37) % 50) / 100);
    return { x, y, w: l.last ? Math.min(wLast, x0 + P.colW - x) : x0 + P.colW - x };
  };
  const over = Math.max(0, w - W);
  if (over > 0.5) notes.push({ kind: 'warn', key: P.cols === 2 && !across ? 'widerColumn' : 'wider', vars: { pt: Math.round(over) } });
  const text: FigurePreview['text'] = [];
  let at0 = 0, y = P.top;
  // lines down a column, as far as there is room
  const fill = (to: number, col = 0) => { for (; at0 < flow.length && y + P.baseline <= to + 0.5; at0++) { text.push(lineBar(y, flow[at0], at0, col)); y += P.baseline; } };
  const secondColumn = (from = P.top) => { if (P.cols === 2) { y = from; fill(bottom, 1); } };
  const HERE_AFTER = PARAS[0] + PARAS[1]; // lines before the spot the figure is asked for
  // the caption: "Figure 1: …", one line centred if it fits, else filling the text width
  const cap = o.wrap === 'figure' ? o.caption.trim() : '', chars = cap ? capChars(cap) + 10 : 0, perChar = 0.47 * P.size;
  const capLines = cap ? Math.max(1, Math.ceil((chars * perChar) / W)) : 0;
  const capH = capLines ? capLines * P.baseline : 0, capW = capLines === 1 ? Math.min(W, chars * perChar) : W;
  const total = h + (capLines ? P.captionSkip + capH : 0);
  const ax = (bw: number) => (o.align === 'left' ? P.left : o.align === 'right' ? right - bw : P.left + (W - bw) / 2);
  // a box wider than the text starts at the left margin whatever the alignment (an overfull line)
  const px = w > W ? P.left : ax(w);
  const place = (top: number) => {
    let v = top, caption: FigurePreview['caption'] = null;
    if (capLines && o.captionAt === 'above') { v += P.captionSkip; caption = { x: P.left + (W - capW) / 2, y: v, w: capW, lines: capLines }; v += capH; }
    const pic = { x: px, y: v, w, h }; v += h;
    if (capLines && o.captionAt === 'below') { v += P.captionSkip; caption = { x: P.left + (W - capW) / 2, y: v, w: capW, lines: capLines }; v += capH; }
    return { pic, caption, box: { x: Math.min(px, P.left), y: top, w: Math.max(w, W), h: v - top } };
  };
  if (P.slide) {
    // a slide: under its title, a little above the middle of the room left, as Beamer shares it out (1 : 1.5)
    const r = place(P.top + Math.max(0, (P.room - total) * 0.4));
    if (total > P.room) notes.push({ kind: 'warn', key: 'tallerSlide' });
    if (o.wrap === 'plain') r.pic.x = w > W ? P.left : P.left + P.parindent;
    return { ...r, at: 'slide', text: [{ x: P.left, y: 10, w: P.textW * 0.35 }], notes, over };
  }
  if (o.wrap === 'plain') {
    // a paragraph of its own (indented by \parindent), the picture on its baseline
    fill(P.top + HERE_AFTER * P.baseline);
    const pic = { x: P.left + P.parindent, y, w, h };
    y += Math.max(h, P.baseline) + 3;
    if (h > P.textH) notes.push({ kind: 'warn', key: 'taller' });
    fill(bottom); secondColumn();
    if (P.parindent) notes.push({ kind: 'info', key: 'indent' });
    return { pic, caption: null, box: { ...pic }, at: 'inline', text, notes, over };
  }
  // where it may go, in LaTeX's order of trying: here, top, bottom, page
  let letters = o.placement === '' ? 'tbp' : o.placement;
  if (across) { letters = spanPlaces(letters); notes.push({ kind: 'info', key: 'span' }); }
  else if (letters === 'h') { notes.push({ kind: 'info', key: 'hToHt' }); letters = 'ht'; }
  const force = o.force, H = letters === 'H';
  const hereY = P.top + HERE_AFTER * P.baseline;
  let at: FigurePreview['at'] = 'held';
  if (H) at = 'here';
  else for (const c of letters) {
    if (c === 'h' && hereY + P.intextsep + total + P.intextsep <= bottom) { at = 'here'; break; }
    if (c === 't' && total <= (force ? P.textH : P.topMax * P.textH) && total + P.textfloatsep <= P.textH * (force ? 1 : Math.max(0.8, P.topMax))) { at = 'top'; break; }
    if (c === 'b' && total <= (force ? P.textH : P.bottomMax * P.textH)) { at = 'bottom'; break; }
    if (c === 'p') { at = 'page'; break; }
  }
  if (H && hereY + P.intextsep + total > bottom) notes.push({ kind: 'warn', key: 'Hnext' });
  if (at === 'held') notes.push({ kind: 'warn', key: 'held' });
  if (total > P.textH) notes.push({ kind: 'warn', key: 'taller' });
  let r: ReturnType<typeof place>;
  if (at === 'page' || at === 'held') {
    // alone on a page (or in a column), centred top to bottom: a float page; a held float comes out on one at
    // \clearpage or the end
    r = place(P.top + Math.max(0, (P.textH - total) / 2));
    if (!across) secondColumn();
  } else if (at === 'top') {
    r = place(P.top); y = P.top + total + P.textfloatsep; const from = y;
    fill(bottom); secondColumn(across ? from : P.top);
  } else if (at === 'bottom') {
    r = place(bottom - total); fill(bottom - total - P.textfloatsep); secondColumn();
  } else {
    fill(P.top + HERE_AFTER * P.baseline);
    r = place(y + P.intextsep); y += P.intextsep + total + P.intextsep; fill(bottom); secondColumn();
  }
  return { ...r, at, text, notes, over };
}
