// KaTeX in a maths font other than Computer Modern (newtxmath's Times, newpxmath's Palatino): its faces, metrics, font parameters and sizes,
// made from the package's own fonts by scripts/generate-math-font-katex.py into katex-font-<font>.ts, served as math-fonts/katex-<font>.js (scripts/compile.js), which sets
// globalThis.TDKatexFonts.<font>. KaTeX draws one font at a time: the page and the maths worker each switch theirs to the
// open file's before drawing (useKatexFont), and every formula drawn in one is marked td-<font> so its stylesheet
// (the data's css) draws it in that font's faces. Computer Modern is KaTeX's own, with TeX's kerns (katex-cm-kerns.ts),
// its boxes for the composites KaTeX draws as one glyph (CM_METRICS) and LaTeX's own definitions of them (CM_MACROS).
// Shared by src/domain/mathengine.ts and math-render-worker.ts.

import { CM_KEEP, CM_KERNS } from './katex-cm-kerns';

/** The maths fonts KaTeX can draw; the others are drawn by Temml. */
export const KATEX_FONTS = new Set(['times', 'palatino']);

export interface KatexFontData {
  /**
   * KaTeX's metrics tables (face → code point → [depth, height, italic, skew, width]) for the faces the font changes;
   * 'Math-Italic@7' and the like: a smaller design's, where they differ from its 10pt design's
   */
  metrics: Record<string, Record<string, number[]>>;
  /** TeX's kerns between two symbols of a face (and design): face → code point → next code point → em */
  kerns?: Record<string, Record<string, Record<string, number>>>;
  /**
   * the symbols of a face (and design) whose italic correction TeX adds after each, being a maths font's (newtx's upright
   * Greek): KaTeX doesn't run them together with the next
   */
  keep?: Record<string, number[]>;
  /** KaTeX's font parameters, each at text, script and scriptscript designs */
  sigmas: Record<string, number[]>;
  /** KaTeX's size multipliers with the font's maths sizes added */
  sizes: number[];
  /**
   * KaTeX's size table: for each size a formula's text can be at, the sizes its text, script and scriptscript styles
   * are set at (rows for KaTeX's eleven, and for the sizes textSizes adds)
   */
  styles: number[][];
  /** for each of KaTeX's eleven text sizes (\tiny … \Huge), the size its maths is set at (newtx's \tiny: 5.5pt) */
  textSizes?: number[];
  /** the script and scriptscript sizes of 10pt maths (KaTeX sizes a \sqrt's sign in a script from them) */
  baseSizes?: number[];
  /** each size's column in the parameters (its design) */
  columns: number[];
  /**
   * \sqrt's signs as TeX takes them from the font: advances (small, KaTeX's four large sizes, the extensible one) and
   * heights; outlines ([x, y, the rest relative], 1000 an em, y down from the box's top) of the five fixed ones and of
   * the extensible one's top and bottom (with their heights), the ink of its repeated piece (and its height), and the
   * rule's thickness
   */
  sqrt?: { w: number[]; h: number[]; t: number; paths: [number, number, string][]; top: [number, number, string, number]; bot: [number, number, string, number]; rep: number[] };
  /**
   * the repeated pieces of stacked delimiters (\left|, a tall \left( …): code point → [width in em, its bars' x ranges
   * in 1000ths of an em]
   */
  inner?: Record<string, [number, number[][]]>;
  /** \vec's arrow: its advance and height in em, and its outline (1000 an em, y down from its top) */
  vec?: [number, number, string];
  /** commands drawn with the font's own glyph where KaTeX puts symbols together (\neq: newtx's ≠, not \not over =) */
  macros?: Record<string, string>;
  /** @font-face rules (faces as data: URLs) and the rules that draw a .katex.td-<font> in them */
  faces: string;
  css: string;
  /** outline tables for src/domain/vector-label.ts, as src/domain/label-glyphs.ts has KaTeX's */
  glyphs: { fonts: Record<string, any>; derived: Record<string, [string, Record<string, any>]>; aliases: Record<string, string> };
}

const registry = () => ((globalThis as any).TDKatexFonts ??= {}) as Record<string, KatexFontData>;
export const katexFontData = (key: string): KatexFontData | undefined => registry()[key];
export const hasKatexFont = (key: string) => key === 'cm' || !!registry()[key];
/** The faces of a maths font KaTeX draws are named after its package (scripts/generate-math-font-katex.py PREFIX). */
const FACE_PREFIX: Record<string, string> = { times: 'TDNewtx', palatino: 'TDNewpx' };
/**
 * The text faces of a maths font KaTeX draws (TDNewtx_Main: newtx's Termes, the glyphs newtxtext sets, then its faces
 * of the other licences), for a \text in a text whose own font is the same; '' for one it hasn't.
 */
export const katexTextFace = (key: string) => {
  const p = KATEX_FONTS.has(key) ? FACE_PREFIX[key] : '';
  return p ? `${p}_Main, ${p}OFL_Main, ${p}GPL_Main` : '';
};
// LaTeX's pieces of long arrows (fontmath.ltx), which KaTeX lacks, for every maths font
const LATEX_MACROS: Record<string, string> = { '\\relbar': '\\mathrel{\\smash-}', '\\Relbar': '\\mathrel=', '\\joinrel': '\\mathrel{\\mkern-3mu}' };
// Computer Modern's commands as LaTeX puts them together (fontmath.ltx, latex.ltx, amsmath), where KaTeX draws a glyph of
// its own: as wide, tall and deep as TeX sets them, and each piece in TeX's design for its size (katex-scripts-td3.css).
// The MathML keeps the one character (\html@mathml). Another maths font's data has its own (KatexFontData.macros).
type Macro = string | ((context: any) => string);
const rel = (html: string, cp: number): string => `\\html@mathml{${html}}{\\mathrel{\\char"${cp.toString(16)}}}`;
const INTKERN = '\\mkern-6mu\\mathchoice{\\mkern-3mu}{}{}{}';
const INTDOTS = '\\mathchoice{\\@cdots}{{\\cdotp}\\mkern1.5mu{\\cdotp}\\mkern1.5mu{\\cdotp}}{{\\cdotp}\\mkern1mu{\\cdotp}\\mkern1mu{\\cdotp}}{{\\cdotp}\\mkern1mu{\\cdotp}\\mkern1mu{\\cdotp}}';
// amsmath's \MultiIntegral: \intop\intkern@\intop\nolimits, its scripts on the last; with \limits after it, one operator
const multiInt = (n: number) => (context: any) => {
  const ints = n ? Array(n).fill('\\int').join(INTKERN) : '\\int' + INTDOTS + '\\int';
  const next = context.future().text;
  return next === '\\limits' || next === '\\displaylimits' ? `\\mkern-7mu\\mathchoice{\\mkern-2mu}{}{}{}\\mathop{\\mkern7mu\\mathchoice{\\mkern2mu}{}{}{}${ints}}` : ints;
};
const CM_MACROS: Record<string, Macro> = {
  '\\iint': multiInt(2), '\\iiint': multiInt(3), '\\iiiint': multiInt(4), '\\idotsint': multiInt(0),
  '\\longrightarrow': rel('\\relbar\\joinrel\\rightarrow', 0x27f6),
  '\\longleftarrow': rel('\\leftarrow\\joinrel\\relbar', 0x27f5),
  '\\longleftrightarrow': rel('\\leftarrow\\joinrel\\rightarrow', 0x27f7),
  '\\Longrightarrow': rel('\\Relbar\\joinrel\\Rightarrow', 0x27f9),
  '\\Longleftarrow': rel('\\Leftarrow\\joinrel\\Relbar', 0x27f8),
  '\\Longleftrightarrow': rel('\\Leftarrow\\joinrel\\Rightarrow', 0x27fa),
  '\\bowtie': rel('\\mathrel\\triangleright\\joinrel\\mathrel\\triangleleft', 0x22c8),
  '\\models': rel('\\mathrel|\\joinrel=', 0x22a8),
  '\\doteq': rel('\\mathrel{\\mathop{\\kern0pt =}\\limits^{\\textstyle.}}', 0x2250),
  // the slash over \in as deep as \in (\ooalign: a \vtop as deep as its last row)
  '\\notin': rel('\\mathrel{{\\in}\\mathllap{\\smash[b]{/}\\mskip1mu}}', 0x2209),
  // three full stops or centred dots with TeX's spacing between punctuation (a thin space, none in a script)
  '\\mathellipsis': '\\html@mathml{\\mathinner{\\ldotp\\ldotp\\ldotp}}{\\mathinner{\\char"2026}}',
  '\\ldots': '\\TextOrMath{\\textellipsis}{\\mathellipsis}',
  '\\@cdots': '\\html@mathml{\\mathinner{\\cdotp\\cdotp\\cdotp}}{\\mathinner{\\char"22ef}}',
  // 15pt tall (a \vbox with a 6pt or 7pt kern over its dots), so a matrix row with them is as tall as LaTeX's
  '\\vdots': '\\html@mathml{{\\smash[b]{\\varvdots}\\vphantom{\\raisebox{14pt}{.}}}}{\\varvdots}',
  '\\ddots': '\\html@mathml{\\mathinner{\\mkern1mu\\raisebox{7pt}{.}\\vphantom{\\raisebox{14pt}{.}}\\mkern2mu\\raisebox{4pt}{.}\\mkern2mu\\raisebox{1pt}{.}\\mkern1mu}}{\\mathinner{\\char"22f1}}',
};
/**
 * The macros for a formula KaTeX draws in a maths font: the font's own (\neq as its ≠; Computer Modern's composites)
 * under the file's, which win.
 */
export const katexFontMacros = (key: string | undefined, macros: Record<string, string>): Record<string, Macro> => {
  const data = key && key !== 'cm' ? registry()[key] : undefined;
  return { ...LATEX_MACROS, ...(data ? data.macros : CM_MACROS), ...macros };
};
/** The script that holds a font's data (relative to the page or the worker). */
export const katexFontScript = (key: string) => `math-fonts/katex-${key}.js`;

// LaTeX's \baselineskip at each of KaTeX's text sizes, \tiny to \Huge (size10.clo; 7pt for \fontsize{6}{7})
const BASELINESKIP = [6, 7, 8, 9.5, 11, 12, 14, 18, 22, 25, 30];
type Tables = { metrics: Record<string, any>; sigmas: Record<string, number[]>; styles: number[][]; sizes: number[] & { tdCol?: (size: number) => number; tdMu?: number[]; tdFace?: (face: string, size: number) => string; tdKern?: (groups: any[]) => void; tdSize?: (size: number) => number; tdBase?: number[]; tdSqrt?: { w: number[]; h: number[]; tall(height: number): number }; tdSqrtPath?: (name: string, extra: number, height: number) => string; tdInner?: Record<string, [number, number[][]]>; tdVec?: [number, number, string]; tdKeep?: (node: any) => boolean; tdSkip?: (size: number) => number }; reset(): void };
const state = new WeakMap<object, { font: string; original: { metrics: Record<string, any>; sigmas: Record<string, number[]>; styles: number[][]; sizes: number[] } }>();

// Computer Modern's boxes for the composites KaTeX draws as one glyph of its own and LaTeX puts together of pieces it
// has no glyph of (cmsy's \mapstochar, cmmi's \lhook): [depth, height, italic, skew, width] as TeX sets them, the
// italic correction negative where its glyph is wider (\longmapsto: 1.611em, KaTeX's glyph 1.638em). \cong is \sim over
// = lowered 0.5pt; \rightleftharpoons a \vcenter.
const CM_METRICS: Record<string, Record<number, number[]>> = {
  'Main-Regular': {
    0x21a6: [-0.13313, 0.36687, 0, 0, 1], 0x27fc: [-0.13313, 0.36687, -0.02688, 0, 1.638],
    0x21aa: [-0.03625, 0.46375, -0.01488, 0, 1.126], 0x21a9: [-0.03625, 0.46375, -0.01488, 0, 1.126],
    0x2245: [0.05, 0.63375, 0, 0, 0.778], 0x21cc: [0.01354, 0.52239, 0, 0, 1],
  },
};
// TeX's maths , . and / are the letters' font's (their mathcodes name its family: cmmi), drawn in KaTeX's Main faces:
// kerned as the maths italic face's
const PUNCT_FACE: Record<string, string> = { 'Main-Regular': 'Math-Italic', 'Main-Bold': 'Math-BoldItalic' };
// faces of fonts with an interword space (cmr, cmti, cmss; newtx's Termes), whose glyphs drop their italic correction
// before another of their font (tex.web §755), unless a glyph is a maths font's (keep: cmmi's \partial in Main)
const TEXT_FACE = /^(Main|SansSerif)-/;
/**
 * TeX's make_ord: a symbol with no scripts, followed by a symbol of the same font, is kerned by the font's table
 * (\mathrm{AV}: cmr10's -0.111em; $df$: cmmi10's -0.167em), drawn as more italic correction (KaTeX's margin-right)
 */
const kernBy = (kerns: Record<string, Record<string, Record<string, number>>>, keep: (node: any) => boolean) => (groups: any[]) => {
  const face = (n: any) => ((n.text === ',' || n.text === '.' || n.text === '/') && PUNCT_FACE[n.tdF]) || n.tdF;
  for (let i = 0; i < groups.length - 1; i++) {
    const a = groups[i], b = groups[i + 1];
    // (tdKd: done once, as a size change hands its symbols on to the expression around it, which is kerned too)
    if (a?.tdKd || !a?.tdF || !b?.tdF || a.classes?.[0] !== 'mord' || !b.classes?.[0] || [...a.text].length !== 1 || [...b.text].length !== 1) continue;
    const f = face(a);
    const k = f === face(b) && kerns[f]?.[a.text.codePointAt(0)]?.[b.text.codePointAt(0)];
    if (!k) continue;
    a.italic = (TEXT_FACE.test(f) && !keep(a) ? 0 : a.italic) + k;
    a.tdKd = a.tdK = true;
  }
};
const CM_KEEP_SET = Object.fromEntries(Object.entries(CM_KEEP).map(([face, cps]) => [face, new Set(cps)]));
const cmKern = kernBy(CM_KERNS, (node) => !!CM_KEEP_SET[node.tdF]?.has(node.text.codePointAt(0)));

/**
 * Switches a KaTeX (the page's or the worker's) to draw in a maths font: 'cm' for its own (with TeX's kerns and boxes). A font whose data hasn't
 * loaded is drawn in Computer Modern.
 */
export function useKatexFont(katex: any, key: string) {
  const T: Tables | undefined = katex && katex.__tdFonts;
  if (!T) return;
  let s = state.get(T);
  if (!s) state.set(T, s = { font: '', original: { metrics: { ...T.metrics }, sigmas: { ...T.sigmas }, styles: T.styles.slice(), sizes: T.sizes.slice() } });
  const data = key === 'cm' ? undefined : registry()[key];
  const want = data ? key : 'cm';
  if (s.font === want) return;
  // back to KaTeX's own, then the font's over it
  for (const k of Object.keys(T.metrics)) if (!(k in s.original.metrics)) delete T.metrics[k];
  Object.assign(T.metrics, s.original.metrics);
  Object.assign(T.sigmas, s.original.sigmas);
  T.styles.length = 0; T.styles.push(...s.original.styles);
  T.sizes.length = 0; T.sizes.push(...s.original.sizes);
  for (const k of ['tdCol', 'tdMu', 'tdFace', 'tdKern', 'tdSize', 'tdBase', 'tdSqrt', 'tdSqrtPath', 'tdInner', 'tdVec', 'tdKeep', 'tdSkip'] as const) delete T.sizes[k];
  if (data) {
    // a design's table whole: its own metrics over its 10pt design's
    for (const [face, m] of Object.entries(data.metrics)) {
      const at = face.indexOf('@');
      T.metrics[face] = at < 0 ? m : { ...(data.metrics[face.slice(0, at)] || s.original.metrics[face.slice(0, at)]), ...m };
    }
    Object.assign(T.sigmas, data.sigmas);
    T.styles.length = 0; T.styles.push(...data.styles);
    T.sizes.length = 0; T.sizes.push(...data.sizes);
    // a text size's maths at the package's size for it (KaTeX's own sizes past its eleven are as they are)
    const text = data.textSizes;
    if (text) T.sizes.tdSize = (size: number) => (size <= text.length ? text[size - 1] : size);
    // an array's rows as far apart as the text size's \baselineskip (LaTeX's size10.clo), by the size its maths is set at
    if (text) T.sizes.tdSkip = (size: number) => BASELINESKIP[text.indexOf(size)] ?? BASELINESKIP[size - 1] ?? 12;
    if (data.baseSizes) T.sizes.tdBase = data.baseSizes;
    if (data.sqrt) {
      // TeX's extensible sign: its top and bottom, and as many of its repeated piece as reach the height asked for
      const R = data.sqrt, ends = (R.top[3] + R.bot[3]) / 1000, step = R.rep[2] / 1000;
      T.sizes.tdSqrt = { ...R, tall: (h: number) => (h <= ends || !step ? Math.max(h, ends) : ends + Math.ceil((h - ends) / step - 1e-9) * step) };
      T.sizes.tdSqrtPath = sqrtPath(R);
    }
    // stacked delimiters from the font's pieces (KaTeX's own draws them whole in Computer Modern's shapes)
    if (data.inner) T.sizes.tdInner = data.inner;
    if (data.vec) T.sizes.tdVec = data.vec;
    const keep = Object.fromEntries(Object.entries(data.keep || {}).map(([face, cps]) => [face, new Set(cps)]));
    T.sizes.tdKeep = (node: any) => !!node.tdF && !!keep[node.tdF]?.has([...node.text].pop()!.codePointAt(0)!);
    T.sizes.tdCol = (size: number) => data.columns[size - 1] ?? 0;
    T.sizes.tdMu = []; // mu from each size's own parameters (its quad)
    const DESIGN = [10, 7, 5];
    T.sizes.tdFace = (face: string, size: number) => {
      const d = DESIGN[data.columns[size - 1] ?? 0], k = face + '@' + d;
      return d !== 10 && T.metrics[k] ? k : face;
    };
    // as TeX's make_ord: the font's kerns between two of its symbols
    T.sizes.tdKern = kernBy(data.kerns || {}, T.sizes.tdKeep);
  } else {
    // Computer Modern: KaTeX's own, with TeX's kerns and its boxes for the composites KaTeX draws as one glyph
    for (const [face, m] of Object.entries(CM_METRICS)) T.metrics[face] = { ...s.original.metrics[face], ...m };
    T.sizes.tdKern = cmKern;
  }
  T.reset();
  s.font = want;
}

// KaTeX's \sqrt sign paths (its svgGeometry sqrtPath) in a font's radicals: the sign with its box's top at the rule's
// (80 units down: KaTeX's room above it, and lower by any extra rule thickness), and the rule from the sign's advance on
// (400000: as far as KaTeX's slice of the picture shows). The extensible one: its top piece under the rule, its bottom
// piece at the foot of the picture (`height`), and the repeated piece's ink between them.
function sqrtPath(R: NonNullable<KatexFontData['sqrt']>) {
  const at = (p: [number, number, string, ...unknown[]], dy: number) => `M${p[0]},${Math.round((p[1] + dy) * 10) / 10}${p[2]}`;
  return (name: string, extra: number, height: number) => {
    const top = 80 + extra, rule = (w: number) => `M${w * 1000},80H400000v${R.t + extra}H${w * 1000}z`;
    if (name === 'sqrtTall') {
      const below = top + R.top[3], foot = height - R.bot[3];
      return at(R.top, top) + at(R.bot, foot) + (foot > below ? `M${R.rep[0]},${below}H${R.rep[1]}V${foot}H${R.rep[0]}z` : '') + rule(R.w[5]);
    }
    const i = name === 'sqrtMain' ? 0 : +name.slice(8);
    return at(R.paths[i], top) + rule(R.w[i]);
  };
}

/** KaTeX's markup marked as drawn in a maths font (its outermost .katex), for the font's stylesheet. */
export const markKatexFont = (html: string, key: string | undefined) =>
  !key || key === 'cm' ? html : html.replace('class="katex"', `class="katex td-${key}"`);
