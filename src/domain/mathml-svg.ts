// Temml remains the TeX parser. Lay out its MathML once in JavaScript rather
// than asking each browser's MathML implementation to choose geometry.
import { mathjax } from '@mathjax/src/js/mathjax.js';
import { MathML } from '@mathjax/src/js/input/mathml.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/js/svg.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import { CommonWrapper } from '@mathjax/src/js/output/common/Wrapper.js';
import { ITALIC_10 } from './mathjax-cm-italic';

const REFERENCE_EM = 16;
const adaptor = liteAdaptor({ fontSize: REFERENCE_EM });
RegisterHTMLHandler(adaptor);

// Sizes and designs as TeX's, in Computer Modern. MathJax draws every size from the 10pt glyphs, shrinking a script by
// 1/√2 a level; LaTeX sets a formula's scripts at the sizes of its table (\DeclareMathSizes: at 10pt, 7pt and 5pt; at
// \small's 9pt, 6pt and 5pt …) and each size in TeX's design for it (cmr7, cmmi7, cmsy7 for 7pt; cmr12 for 12pt …),
// wider per em the smaller it is: about 9% wider scripts at 10pt. Each node's size is LaTeX's for its formula's size
// (the text's: Temml writes \small as mathsize 0.9em) and its script level, and its characters are drawn from that
// size's design (math-fonts/cm-designs.js, loaded with Temml: src/index.html; those MathJax takes from cmr, cmmi and cmsy).
// [the text's size, then its formula's size at each script level], and the ratios a size not in the table takes
type SizeTable = { rows: [number, number, number, number][]; ratios: [number, number, number] };
const MATH_SIZES: SizeTable = { ratios: [1, 0.7, 0.5], rows: [[5, 5, 5, 5], [6, 6, 5, 5], [7, 7, 5, 5], [8, 8, 6, 5], [9, 9, 6, 5],
  [10, 10, 7, 5], [10.95, 10.95, 8, 6], [12, 12, 8, 6], [14.4, 14.4, 10, 7], [17.28, 17.28, 12, 10], [20.74, 20.74, 14.4, 12],
  [24.88, 24.88, 20.74, 17.28]] };
// The other maths fonts' packages have tables of their own (newtxmath.sty, newpxmath.sty, newtxsf.sty), with scripts at
// 73% and 55% of the size: \small's are 6.6pt in Times and 7.3pt in Palatino and Sans, \footnotesize's 6pt and 6.2pt
const newSizes = (eight: number, nine: number): SizeTable => ({ ratios: [1, 0.73, 0.55], rows: [[5, 5.5, 5.5, 5.5], [6, 6.5, 5.5, 5.5],
  [7, 7.3, 5.5, 5.5], [8, 8, eight, 5.5], [9, 9, nine, 5.5], [10, 10, 7.3, 5.5], [10.95, 10.95, 8, 6.1], [11, 10.95, 8, 6.1],
  [12, 12, 8.8, 6.6], [14.4, 14.4, 10.5, 7.9], [17.28, 17.28, 12.5, 9.4], [20.74, 20.74, 16.1, 11.4], [24.88, 24.88, 18.2, 13.7]] });
const SIZE_TABLES: Record<string, SizeTable> = { cm: MATH_SIZES, times: newSizes(6, 6.6), palatino: newSizes(6.2, 7.3), sans: newSizes(6.2, 7.3) };
// TeX's design for a size (as src/domain/shapes.ts designOf; at 12pt and 17pt a family without one of its own is in the
// table as its 10pt one: MathJax's)
const designOf = (pt: number) => (pt < 9.75 ? Math.max(5, Math.round(pt)) : pt < 11.5 ? 10 : pt < 16 ? 12 : 17);
const designs = (): Record<number, Record<string, Record<number, any>>> | undefined => (globalThis as any).TDCmDesigns;
const wrapper = CommonWrapper.prototype as any;
const getVariantChar = wrapper.getVariantChar, getScale = wrapper.getScale;
wrapper.getVariantChar = function (variant: string, n: number) {
  if (this.font.tdScripts) {
    let pt = 10;
    for (let x = this; x; x = x.parent) if (x.tdPt) { pt = x.tdPt; break; }
    const design = designOf(pt), table = design !== 10 && designs()?.[design];
    // (a variant that takes the character from "normal", as -tex-variant does the prime, takes its design too)
    const own = table && (table[variant]?.[n] || (variant !== 'normal' && table.normal?.[n] && this.font.getChar(variant, n) === this.font.getChar('normal', n) ? table.normal[n] : null));
    if (own) return own;
  }
  return getVariantChar.call(this, variant, n);
};
wrapper.getScale = function () {
  getScale.call(this);
  const a = this.node.attributes;
  const table: SizeTable | undefined = this.font.tdSizes;
  if (!table || !a || a.hasExplicit('scriptsizemultiplier')) return;
  // the formula's size (as MathJax's getScale reads it) and LaTeX's size at this script level; a size not in the maths
  // package's table shrinks its scripts by the package's ratios (Computer Modern: 7/10 and 5/10)
  const level = Math.max(0, Math.min(+a.get('scriptlevel') || 0, 2));
  const ms = this.node.isToken || this.node.isKind('mstyle') ? a.get('mathsize') : a.getInherited('mathsize');
  const base = 10 * (ms && ms !== '1' ? this.length2em(ms, 1, 1) : 1);
  const row = table.rows.find(([pt]) => Math.abs(pt - base) < 0.03) ?? table.rows.find(([pt]) => Math.abs(pt - base) < 0.3);
  const pt = row ? row[level + 1] : base * table.ratios[level];
  if (!(pt > 0)) return;
  this.tdPt = pt;
  this.bbox.scale = pt / 10;
  this.bbox.rscale = this.bbox.scale / (this.parent ? this.parent.bbox.scale : 1);
};
// TeX's spaces between atoms are in mu, 1/18 of the quad of cmsy at the size: of its design below 10pt (cmsy5's quad is
// 1.47em), not of the size's em as MathJax has them
const QUAD: Record<number, number> = { 5: 1.472241, 6: 1.277771, 7: 1.170641, 8: 1.062515, 9: 1.027771 };
const quadAt = (w: any) => { const pt = w.tdPt || 10; return pt < 9.75 ? QUAD[Math.max(5, Math.round(pt))] : 1; };
// Temml's mu lengths (\, \: \; \! and \bmod's 5mu) are written in em: as mu at the size
const MU = /^-?0\.(?:1667|2222|2778)em$/;
const getTeXSpacing = wrapper.getTeXSpacing, getMathMLSpacing = wrapper.getMathMLSpacing;
wrapper.getTeXSpacing = function (isTop: boolean, hasSpacing: boolean) {
  getTeXSpacing.call(this, isTop, hasSpacing);
  if (!this.font.tdScripts || hasSpacing || !this.bbox.L || this.node.coreMO?.()?.attributes?.isSet('lspace')) return;
  this.bbox.L *= quadAt(this);
};
wrapper.getMathMLSpacing = function () {
  getMathMLSpacing.call(this);
  const a = this.font.tdScripts && this.node.coreMO?.()?.attributes;
  if (!a) return;
  if (MU.test(String(a.getExplicit('lspace') ?? ''))) this.bbox.L *= quadAt(this);
  if (MU.test(String(a.getExplicit('rspace') ?? ''))) this.bbox.R *= quadAt(this);
};
// Two more of TeX's rules MathJax sets its own way (Computer Modern only, with the rest): a superscript goes past its
// base's italic correction and no further (MathJax adds 5% of it and 0.05em); a fraction's bar is as wide as the wider of
// its parts (MathJax's runs 0.1em past them at each end). The wrappers' classes are found by their kind, once.
function texRules(outputJax: any) {
  for (const kind of ['msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mmultiscripts']) {
    for (let p = outputJax.factory.getNodeClass(kind)?.prototype; p; p = Object.getPrototypeOf(p)) {
      if (Object.prototype.hasOwnProperty.call(p, 'getAdjustedIc') && !p.tdIc) {
        const own = p.getAdjustedIc;
        p.getAdjustedIc = function () { return this.font.tdScripts ? this.baseIc : own.call(this); };
        p.tdIc = true;
      }
      // TeX's \scriptspace is 0.5pt at any size (MathJax's 0.05em is in the em of the script's own size: less after a
      // script of a script, more in a \Huge formula); a size's em is its scale of the formula's 10pt box
      if (Object.prototype.hasOwnProperty.call(p, 'appendScripts') && !p.tdSpace) {
        const own = p.appendScripts;
        p.appendScripts = function (bbox: any) {
          const out = own.call(this, bbox), s = this.bbox.scale;
          if (this.font.tdScripts && s > 0 && s !== 1) bbox.w += this.font.params.scriptspace * (1 / s - 1);
          return out;
        };
        p.tdSpace = true;
      }
    }
  }
  const space = outputJax.factory.getNodeClass('mspace')?.prototype;
  if (space && !space.tdMu) {
    const own = space.computeBBox;
    space.computeBBox = function (bbox: any, recompute?: boolean) {
      own.call(this, bbox, recompute);
      if (this.font.tdScripts && MU.test(String(this.node.attributes.getExplicit('width') ?? ''))) bbox.w *= quadAt(this);
    };
    space.tdMu = true;
  }
  const frac = outputJax.factory.getNodeClass('mfrac')?.prototype;
  if (frac && !frac.tdFrac) {
    const box = frac.getFractionBBox, make = frac.makeFraction, compute = frac.computeBBox, uvq = frac.getUVQ;
    // a fraction with no bar (\binom) clears its parts by their depth and height in its own em: MathJax's getUVQ takes
    // them at the parts' size in the whole formula's (the same only in a formula at its normal size)
    frac.getUVQ = function (display: boolean) {
      if (!this.font.tdScripts) return uvq.call(this, display);
      const nbox = this.childNodes[0].getOuterBBox(), dbox = this.childNodes[1].getOuterBBox(), tex = this.font.params;
      let [u, v] = display ? [tex.num1, tex.denom1] : [tex.num3, tex.denom2];
      const p = (display ? 7 : 3) * tex.rule_thickness;
      let q = u - nbox.d * nbox.rscale - (dbox.h * dbox.rscale - v);
      if (q < p) { u += (p - q) / 2; v += (p - q) / 2; q = p; }
      return { u, v, q, nbox, dbox };
    };
    // \binom is \atopwithdelims: its brackets are the fraction's own, with no null delimiter space inside them (Temml
    // writes them as fences round a fraction with no bar, which MathJax would pad as \left( \atop \right))
    frac.computeBBox = function (bbox: any, recompute?: boolean) {
      const node = this.node, row = node.parent, i = row ? row.childNodes.indexOf(node) : -1;
      const fence = (n: any) => n?.isKind?.('mo') && n.attributes.get('fence');
      if (this.pad && /^0(?:\.0*)?(?:px|pt|em)?$/.test(String(node.attributes.get('linethickness'))) && i > 0 && fence(row.childNodes[i - 1]) && fence(row.childNodes[i + 1])) {
        node.setProperty('withDelims', true); this.pad = 0;
      }
      // and the null delimiter space is 1.2pt at any size, as \scriptspace is
      if (this.font.tdScripts && this.pad && this.bbox.scale > 0) this.pad = this.font.params.nulldelimiterspace / this.bbox.scale;
      return compute.call(this, bbox, recompute);
    };
    frac.getFractionBBox = function (bbox: any, display: boolean, t: number) {
      box.call(this, bbox, display, t);
      if (this.font.tdScripts) bbox.w -= 0.2;
    };
    // MathJax's makeFraction (output/svg/Wrappers/mfrac.ts) with no 0.1em at the bar's ends
    frac.makeFraction = function (display: boolean, t: number) {
      if (!this.font.tdScripts) return make.call(this, display, t);
      const svg = this.dom, { numalign, denomalign } = this.node.attributes.getList('numalign', 'denomalign');
      const [num, den] = this.childNodes, nbox = num.getOuterBBox(), dbox = den.getOuterBBox();
      const tex = this.font.params, a = tex.axis_height, pad = this.pad;
      const W = Math.max((nbox.L + nbox.w + nbox.R) * nbox.rscale, (dbox.L + dbox.w + dbox.R) * dbox.rscale);
      const { T, u, v } = this.getTUV(display, t);
      num.toSVG(svg);
      num.place(this.getAlignX(W, nbox, numalign) + pad, a + T + Math.max(nbox.d * nbox.rscale, u));
      den.toSVG(svg);
      den.place(this.getAlignX(W, dbox, denomalign) + pad, a - T - Math.max(dbox.h * dbox.rscale, v));
      this.adaptor.append(svg[0], this.svg('rect', { width: this.fixed(W), height: this.fixed(t), x: this.fixed(pad), y: this.fixed(a - t / 2) }));
    };
    frac.tdFrac = true;
  }
}

function layout(fontData: any, sizes?: SizeTable) {
  const outputJax = new SVG({ fontData, fontCache: 'none', linebreaks: { inline: false } });
  // A font's less common characters come as additions MathJax would fetch when first met, and stop to wait for: all of
  // them are in the font's script, and are put in now.
  const font = outputJax.font as any;
  font.tdSizes = sizes;
  texRules(outputJax);
  if (fontData === MathJaxTexFont) {
    font.tdScripts = true;
    // a script follows its base at the base's own italic correction, as TeX places it, with no extra 0.033em; the
    // maths italic letters' corrections and skews are cmmi10's (MathJax's own are made for its own placement)
    font.params.extra_ic = 0;
    for (const [v, chars] of Object.entries(ITALIC_10)) for (const [n, [ic, sk]] of Object.entries(chars)) {
      const c = font.variant[v]?.chars[+n];
      if (!c) continue;
      const data = { ...(c[3] || {}) };
      if (ic) data.ic = ic; else delete data.ic;
      if (sk) data.sk = sk; else delete data.sk;
      font.variant[v].chars[+n] = [c[0], c[1], c[2], data];
    }
  }
  for (const part of Object.values<any>(font.CLASS.dynamicFiles)) if (part.setup) { part.promise = Promise.resolve(); part.setup(font); }
  // TeX Gyre's combining accents (the arrow of \vec) have their place as a skew, taken back as an offset: the same
  // place, but MathJax makes room for the skew before the letter. As one offset there is none.
  for (const variant of Object.values<any>(font.variant)) for (let c = 0x20D0; c <= 0x20DC; c++) {
    const o = variant.chars[c]?.[3];
    if (o?.sk && o.dx) { o.dx -= o.sk; o.sk = 0; }
  }
  // (MathJax's own variants, -tex-calligraphic for \mathcal, are taken as a mathvariant: it checks MathML's only)
  return { outputJax, document: mathjax.document('', { InputJax: new MathML({ verify: { checkMathvariants: false } }), OutputJax: outputJax }) };
}
// The other maths fonts are scripts of their own (src/math-fonts/, built to public/math-fonts/), loaded when a file uses
// one: each puts its MathJax font here. Computer Modern is in the app.
const fonts = (): Record<string, unknown> => (globalThis as any).TDMathFonts || {};
export const hasMathFont = (key: string): boolean => key === 'cm' || key in fonts();
const layouts = new Map<string, ReturnType<typeof layout>>();
function layoutFor(key: string) {
  let made = layouts.get(key);
  if (!made) layouts.set(key, made = layout(key === 'cm' ? MathJaxTexFont : fonts()[key], SIZE_TABLES[key]));
  return made;
}
const cache = new Map<string, string>();

// the script capitals (U+1D49C …, and the letterlike ℬ ℰ ℱ ℋ ℐ ℒ ℳ ℛ in its gaps) as the letters they are
const CALLIGRAPHIC = new Map<number, string>(Array.from({ length: 26 }, (_, i) => {
  const gap: Record<string, number> = { B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B };
  const letter = String.fromCharCode(65 + i);
  return [gap[letter] ?? 0x1D49C + i, letter] as [number, string];
}));
// one to four primes, as single characters
const PRIMES = ['\u2032', '\u2033', '\u2034', '\u2057'];
const retext = (node: any, text: string) => { for (const child of [...adaptor.childNodes(node)]) adaptor.remove(child as any); adaptor.append(node, adaptor.text(text)); };
export function mathmlSvg(source: string, fontKey = 'cm'): string {
  const key = hasMathFont(fontKey) ? fontKey : 'cm', cacheKey = key + '\u0000' + source;
  const known = cache.get(cacheKey); if (known) return known;
  const { outputJax, document } = layoutFor(key);
  const parsed = adaptor.parse(source, 'text/html');
  const root = adaptor.tags(adaptor.body(parsed), 'math')[0];
  if (!root) throw new Error('The maths parser did not produce MathML');
  // Classes supplied by Temml implement native-browser presentation corrections.
  // They are not part of the MathML semantics and must not style the SVG output.
  const visit = (node: any) => {
    if (adaptor.kind(node).startsWith('#')) return;
    if (adaptor.kind(node) === 'mtable') {
      // Temml expresses column gaps as CSS cell padding. SVG layout consumes
      // MathML columnspacing instead; translate the declared gaps once and remove
      // the CSS padding so it cannot be counted again during cell placement.
      const rows = adaptor.childNodes(node).filter((child): child is ReturnType<typeof adaptor.node> => ['mtr', 'mlabeledtr'].includes(adaptor.kind(child)));
      const cells = rows.map(row => adaptor.childNodes(row).filter((child): child is ReturnType<typeof adaptor.node> => adaptor.kind(child) === 'mtd'));
      const columns = Math.max(0, ...cells.map(row => row.length));
      const padding = (cell: any, side: string) => {
        const style = String(adaptor.getAttribute(cell, 'style') || '');
        const value = style.split(';').map(part => part.split(':')).find(([name]) => name.trim() === `padding-${side}`)?.[1] || '';
        const match = /^\s*([\d.]+)(em|pt|px)\s*$/.exec(value);
        if (!match) return 0;
        return Number(match[1]) * (match[2] === 'pt' ? (96 / 72) / REFERENCE_EM : match[2] === 'px' ? 1 / REFERENCE_EM : 1);
      };
      if (cells.some(row => row.some(cell => /padding-(left|right)/.test(adaptor.getAttribute(cell, 'style') || '')))) {
        const gaps = Array.from({ length: Math.max(0, columns - 1) }, (_, column) =>
          Math.max(0, ...cells.filter(row => row.length > column + 1).map(row => padding(row[column], 'right') + padding(row[column + 1], 'left'))));
        // one column has no gap to give (an empty columnspacing is an error in Firefox)
        if (gaps.length) adaptor.setAttribute(node, 'columnspacing', gaps.map(gap => `${gap}em`).join(' '));
        for (const row of cells) for (const cell of row) {
          const style = String(adaptor.getAttribute(cell, 'style') || '');
          adaptor.setAttribute(cell, 'style', style.replace(/(?:^|;)\s*padding-(?:left|right)\s*:[^;]*/g, ''));
        }
      }
    }
    if (adaptor.kind(node) === 'mtd') {
      if (adaptor.hasClass(node, 'tml-right')) adaptor.setAttribute(node, 'columnalign', 'right');
      if (adaptor.hasClass(node, 'tml-left')) adaptor.setAttribute(node, 'columnalign', 'left');
    }
    // Spaces as TeX's, by MathJax's TeX rules: \mid is a relation (Temml gives it 0.22em at each side, in a script too);
    // \bmod has 5mu at each side (Temml's 0.2222em is 4mu); and an operator name (\cos, \lim) is an operator to MathJax,
    // spaced as one (a thin space before x, none before a bracket or at the end), so Temml's own thin space after it goes
    if (adaptor.kind(node) === 'mo' && adaptor.getAttribute(node, 'lspace') === '0.22em' && /^[|∣]$/.test(adaptor.textContent(node))) {
      adaptor.removeAttribute(node, 'lspace'); adaptor.removeAttribute(node, 'rspace');
      adaptor.setAttribute(node, 'data-mjx-texclass', 'REL');
    }
    // \binom (amsmath's, in a group: an ordinary atom), not \left( … \right), which TeX spaces as an inner one
    if (adaptor.kind(node) === 'mrow') {
      const kids = adaptor.childNodes(node).filter((n: any) => !adaptor.kind(n).startsWith('#')) as any[];
      if (kids.length === 3 && adaptor.kind(kids[1]) === 'mfrac' && /^0(?:\.0*)?(?:px|pt|em)?$/.test(adaptor.getAttribute(kids[1], 'linethickness') || '')
        && [kids[0], kids[2]].every((k) => adaptor.kind(k) === 'mo' && adaptor.getAttribute(k, 'fence') === 'true')) adaptor.setAttribute(node, 'data-mjx-texclass', 'ORD');
    }
    if (adaptor.kind(node) === 'mo' && adaptor.textContent(node) === 'mod' && adaptor.getAttribute(node, 'lspace') === '0.2222em') {
      adaptor.setAttribute(node, 'lspace', '0.2778em'); adaptor.setAttribute(node, 'rspace', '0.2778em');
    }
    if (adaptor.kind(node) === 'mspace' && adaptor.getAttribute(node, 'width') === '0.1667em' && !adaptor.getAttribute(node, 'height')) {
      const before = adaptor.previous(node) as any;
      if (before && adaptor.kind(before) === 'mo' && adaptor.textContent(before) === '⁡') { adaptor.remove(node); return; }
    }
    // \mathcal: Temml writes script letters (𝒜, ℱ) and leaves the calligraphic shape to its stylesheet's class; in Computer
    // Modern they are TeX's, cmsy's capitals (MathJax's -tex-calligraphic)
    if (key === 'cm' && adaptor.kind(node) === 'mi' && adaptor.hasClass(node, 'mathcal')) {
      const plain = [...adaptor.textContent(node)].map((ch) => CALLIGRAPHIC.get(ch.codePointAt(0)!)).join('');
      if (plain.length === [...adaptor.textContent(node)].length && plain) { retext(node, plain); adaptor.setAttribute(node, 'mathvariant', '-tex-calligraphic'); }
    }
    if (key !== 'cm') {
      // Two of Temml's characters sit well in Computer Modern's data only. The overline it draws \bar with is an accent's
      // bar in the others; f'' is one character of two primes, which MathJax then sets as TeX's (in a script of its own,
      // or before what else is in it: f''^2).
      if (adaptor.kind(node) === 'mo' && adaptor.textContent(node) === '\u203E' && adaptor.getAttribute(node, 'stretchy') === 'false') retext(node, '\u0304');
      const isPrime = (n: any) => adaptor.kind(n) === 'mo' && adaptor.hasClass(n, 'tml-prime');
      const row = adaptor.kind(node) === 'mrow' ? adaptor.childNodes(node) : [];
      let primes = 0;
      while (primes < row.length && primes < PRIMES.length && isPrime(row[primes])) primes++;
      if (primes) {
        const first = row[0] as any;
        retext(first, PRIMES[primes - 1]);
        for (const extra of row.slice(1, primes)) adaptor.remove(extra as any);
        if (primes === row.length) { adaptor.replace(first, node); visit(first); return; }
        adaptor.setAttribute(first, 'data-mjx-alternate', 'true');
      }
    }
    adaptor.removeAttribute(node, 'class');
    const style = adaptor.getAttribute(node, 'style');
    if (style) adaptor.setAttribute(node, 'style', style.replace(/(?:^|;)\s*(?:transform|position)\s*:[^;]*/g, ''));
    for (const child of [...adaptor.childNodes(node)]) visit(child);
  };
  visit(root);
  const output = document.convert(adaptor.outerHTML(root), { em: REFERENCE_EM, ex: REFERENCE_EM / 2, containerWidth: 80 * REFERENCE_EM });
  const roots = adaptor.childNodes(output).filter(node => adaptor.kind(node) === 'svg');
  if (roots.length !== 1) throw new Error('A formula must have one complete SVG viewport');
  const svg = roots[0] as ReturnType<typeof adaptor.node>;
  if (!svg) throw new Error('The maths layout did not produce SVG');
  // MathJax's viewBox is in thousandths of an em. Express its intrinsic size and
  // baseline directly in em, avoiding the browser's font-dependent ex conversion.
  const [, top, width, height] = adaptor.getAttribute(svg, 'viewBox').split(/\s+/).map(Number);
  adaptor.setAttribute(svg, 'width', `${width / 1000}em`);
  adaptor.setAttribute(svg, 'height', `${height / 1000}em`);
  adaptor.setStyle(svg, 'vertical-align', `${-(top + height) / 1000}em`);
  adaptor.setAttribute(svg, 'aria-hidden', 'true');
  adaptor.setAttribute(svg, 'lang', 'en');
  adaptor.setAttribute(svg, 'xml:lang', 'en');
  const style = adaptor.node('style', {}, [adaptor.text(adaptor.cssText(outputJax.styleSheet(document) as ReturnType<typeof adaptor.node>))], 'http://www.w3.org/2000/svg');
  adaptor.append(svg, style);
  const result = adaptor.outerHTML(svg);
  cache.set(cacheKey, result);
  if (cache.size > 512) cache.delete(cache.keys().next().value!);
  return result;
}
