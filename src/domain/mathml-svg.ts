// Temml remains the TeX parser. Lay out its MathML once in JavaScript rather
// than asking each browser's MathML implementation to choose geometry.
import { mathjax } from '@mathjax/src/js/mathjax.js';
import { MathML } from '@mathjax/src/js/input/mathml.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/js/svg.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';

const REFERENCE_EM = 16;
const adaptor = liteAdaptor({ fontSize: REFERENCE_EM });
RegisterHTMLHandler(adaptor);
function layout(fontData: any) {
  const outputJax = new SVG({ fontData, fontCache: 'none', linebreaks: { inline: false } });
  // A font's less common characters come as additions MathJax would fetch when first met, and stop to wait for: all of
  // them are in the font's script, and are put in now.
  const font = outputJax.font as any;
  for (const part of Object.values<any>(font.CLASS.dynamicFiles)) if (part.setup) { part.promise = Promise.resolve(); part.setup(font); }
  // TeX Gyre's combining accents (the arrow of \vec) have their place as a skew, taken back as an offset: the same
  // place, but MathJax makes room for the skew before the letter. As one offset there is none.
  for (const variant of Object.values<any>(font.variant)) for (let c = 0x20D0; c <= 0x20DC; c++) {
    const o = variant.chars[c]?.[3];
    if (o?.sk && o.dx) { o.dx -= o.sk; o.sk = 0; }
  }
  return { outputJax, document: mathjax.document('', { InputJax: new MathML(), OutputJax: outputJax }) };
}
// The other maths fonts are scripts of their own (src/math-fonts/, built to public/math-fonts/), loaded when a file uses
// one: each puts its MathJax font here. Computer Modern is in the app.
const fonts = (): Record<string, unknown> => (globalThis as any).TDMathFonts || {};
export const hasMathFont = (key: string): boolean => key === 'cm' || key in fonts();
const layouts = new Map<string, ReturnType<typeof layout>>();
function layoutFor(key: string) {
  let made = layouts.get(key);
  if (!made) layouts.set(key, made = layout(key === 'cm' ? MathJaxTexFont : fonts()[key]));
  return made;
}
const cache = new Map<string, string>();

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
