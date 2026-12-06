// A maths font's KaTeX data (src/domain/katex-fonts.ts) put to use in the page: its script loaded, its faces registered
// (and loaded, before anything is measured in them), its rules added to the page and the measurement surface, and its
// faces and outlines given to label pictures (label-image.ts, vector-label.ts).
import { katexFontData, katexFontScript } from './katex-fonts';
import { addMeasurementCss } from './measurement';
import { addLabelFaces } from './label-image';
import { addGlyphTables } from './vector-label';

const loads = new Map<string, Promise<void>>();
function script(src: string) {
  return new Promise<void>((done, fail) => {
    const el = document.createElement('script');
    el.src = new URL(src, document.baseURI).href;
    el.onload = () => done();
    el.onerror = () => { el.remove(); fail(new Error('could not load ' + src)); };
    document.head.append(el);
  });
}
/** Loads and installs a maths font for KaTeX once; resolves when formulas can be drawn and measured in it. */
export function installKatexFont(key: string): Promise<void> {
  let load = loads.get(key);
  if (!load) {
    loads.set(key, load = (async () => {
      if (!katexFontData(key)) await script(katexFontScript(key));
      const data = katexFontData(key);
      if (!data) throw new Error('no such font');
      await addLabelFaces(data.faces);
      addGlyphTables(data.glyphs);
      const style = document.createElement('style');
      style.dataset.katexFont = key; style.textContent = data.css;
      document.head.append(style);
      addMeasurementCss(data.css);
    })());
    load.catch(() => loads.delete(key)); // tried again the next time it is asked for
  }
  return load;
}
/** The stylesheet that draws a maths font's formulas, faces included (an HTML export's); '' until it is installed. */
export const katexFontCss = (key: string) => { const d = katexFontData(key); return d && loads.has(key) ? d.faces + '\n' + d.css : ''; };
