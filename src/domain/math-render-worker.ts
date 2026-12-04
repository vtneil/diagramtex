import { mathmlSvg, hasMathFont } from './mathml-svg';
import type { MathJob, MathResult } from './math-render-protocol';
import { defineFunctions } from './math-functions';
import { escapeHtml } from '../core/html';
const scope = globalThis as unknown as {
  importScripts(...urls: string[]): void;
  katex: { renderToString(tex: string, options: object): string };
  temml: { renderToString(tex: string, options: object): string };
  onmessage: (event: MessageEvent<MathJob | MathJob[]>) => void;
  postMessage(result: MathResult | MathResult[]): void;
};
scope.importScripts('vendor/temml/temml.min.js', 'vendor/temml/contrib/mhchem.min.js', 'vendor/katex/katex-td3.min.js', 'vendor/katex/contrib/mhchem.min.js');
// Computer Modern at each size, for Temml's formulas (mathml-svg.ts); without it they are drawn from the 10pt design
try { scope.importScripts('math-fonts/cm-designs.js'); } catch { /* the 10pt design */ }
// the tests and look-aheads the page's engines have too (\ifthenelse, \nonscript …)
defineFunctions(scope.katex); defineFunctions(scope.temml);
// (the page asks for a font once it has loaded it, so it is there to read; one that can't be is drawn in Computer Modern)
const tried = new Set<string>();
function loadFont(font: string) {
  if (hasMathFont(font) || tried.has(font)) return;
  tried.add(font);
  try { scope.importScripts(`math-fonts/${font}.js`); } catch { /* Computer Modern */ }
}
function compile(job: MathJob): MathResult {
  if (job.font) loadFont(job.font);
  const options = { displayMode: job.display, macros: { ...job.macros }, throwOnError: true, ...(job.engine === 'katex' ? { strict: 'ignore' } : {}) }; // as mathengine.ts
  try {
    const html = scope[job.engine].renderToString(job.tex, options);
    return { id: job.id, html: job.engine === 'temml' ? mathmlSvg(html, job.font) : html };
  } catch (error) {
    // Keep Temml's ordinary error preview and the parse message for editors.
    const html = scope[job.engine].renderToString(job.tex, { ...options, throwOnError: false });
    const escaped = escapeHtml(job.tex);
    return { id: job.id, html: (html.includes('temml-error') || html.includes('katex-error')) ? html : `<i>${escaped}</i>`, error: String((error as Error).message || error) };
  }
}
// a batch comes back in one message, so the page isn't woken once per formula
scope.onmessage = ({ data }) => { scope.postMessage(Array.isArray(data) ? data.map(compile) : compile(data)); };
