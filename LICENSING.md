# DiagramTeX licensing

Copyright © 2026 Vivatsathorn Thitasirivit.

SPDX-License-Identifier: AGPL-3.0-or-later

The DiagramTeX application is licensed under the GNU Affero General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE) for the full terms.

### Licensing of generated content

DiagramTeX is licensed under the GNU Affero General Public License v3.0.

Diagrams, LaTeX code, images, PDFs, and other content created using DiagramTeX are not subject to the AGPL solely because they were produced with DiagramTeX. Users may use their original creations in academic publications, commercial projects, proprietary documents, and other works without additional licensing obligations imposed by DiagramTeX.

Third-party assets or content incorporated into an output may remain subject to their own licenses.

### Third-party software and assets

Bundled third-party software and fonts retain their own licenses and copyright notices, shipped beside them in `public/vendor/`, `public/fonts/` and `public/tex/` (or `vendor/`, `fonts/` and `tex/` in the built distribution). All are compatible with AGPL-3.0-or-later.

| Component | Where | License | License file |
|---|---|---|---|
| Svelte (compiled into the app script) | `vendor/svelte/` | MIT | `LICENSE.txt` |
| MathJax 4.1.3 and TeX font data (parts bundled into the app script) | `vendor/mathjax/` | Apache-2.0 | `LICENSE.txt`, `NOTICE.txt` |
| MathJax font data for the maths fonts (4.1.3: Termes, Pagella and Fira, `times.js`, `palatino.js` and `sans.js`), loaded when a file uses one | `math-fonts/` | Apache-2.0 (MathJax's data); outlines of TeX Gyre Termes Math and Pagella Math (GUST Font License) and Fira Math (SIL OFL 1.1) | `../vendor/mathjax/` (`LICENSE.txt`, `NOTICE.txt`, `FONTS-LICENSE.txt`) |
| Times maths for KaTeX (`katex-times.js`, made by `scripts/generate-math-font-katex.py` from newtxmath's Type 1 fonts at its 10pt, 7pt and 5pt designs, with its TFM metrics, kerns and font parameters; loaded when a file uses Times maths). The script bundles separate fonts, each holding glyphs of one licence only (sorted by each source font's own notice); characters they lack are drawn by KaTeX's own fonts, which are not copied | `math-fonts/` | `TDNewtx_*` (the TeX Gyre Termes glyphs newtx sets): GUST Font License, LPPL 1.3c. `TDNewtxGPL_*` (newtx's maths glyphs made from txfonts and GNU FreeFont, and txfonts' own), the radical signs and `\vec`'s arrow: GPL 3 with the font exception. KaTeX's metrics tables: MIT | `fonts/katex-times-LICENSE.txt`: each font's source files and notices, what was changed, where the originals are, and the licences' full texts |
| Palatino maths for KaTeX (`katex-palatino.js`, made as `katex-times.js` is, from newpxmath's fonts) | `math-fonts/` | `TDNewpx_*` (newpx's glyphs made from TeX Gyre Pagella): GUST Font License and LPPL 1.3c. `TDNewpxGPL_*` (newpx's and newtx's glyphs made from pxfonts, txfonts and GNU FreeFont, txfonts' own, two from cm-super), the radical signs and `\vec`'s arrow: GPL 3 with the font exception. KaTeX's metrics tables: MIT | `fonts/katex-palatino-LICENSE.txt` |
| Computer Modern at each size for Temml's formulas (`cm-designs.js`: the AMS Type 1 cmr, cmmi and cmsy fonts' 5pt to 17pt glyphs and TFM metrics in MathJax's form, `scripts/generate-mathjax-script-fonts.py`) | `math-fonts/` | SIL OFL 1.1 | `../vendor/katex/FONTS-LICENSE.txt` |
| Computer Modern's kerns for KaTeX's formulas (compiled into the app script: the kern amounts, in em, between pairs of letters in the cmr, cmbx, cmti, cmmi and cmss TFM files, `scripts/generate-katex-cm-kerns.py`; no font file is copied) | `js/` | Computer Modern's metrics, by Donald Knuth: free to use | — |
| KaTeX (script and stylesheet; `katex-td4.min.js` is `katex.min.js` with DiagramTeX's layout patches, `scripts/patch-katex.js`) | `vendor/katex/` | MIT | `LICENSE` |
| KaTeX fonts | `vendor/katex/fonts/` | SIL OFL 1.1 | `FONTS-LICENSE.txt` |
| TDScript fonts (KaTeX's fonts with the AMS Computer Modern 7pt and 5pt glyphs, for scripts; `katex-scripts-td3.css` picks them) | `vendor/katex/fonts/` | SIL OFL 1.1 | `FONTS-LICENSE.txt` |
| TDScript sans serif and typewriter fonts (KaTeX's fonts with the AMS Computer Modern cmss, cmssi and cmtt glyphs at each size, for text; `katex-text-td1.css` picks them) | `vendor/katex/fonts/` | SIL OFL 1.1 | `FONTS-LICENSE.txt` |
| Temml | `vendor/temml/` | MIT | `LICENSE` |
| mhchem extensions for KaTeX and Temml (`\ce`, `\pu`) | `vendor/katex/contrib/`, `vendor/temml/contrib/` | Apache-2.0 (the mhchem parser), MIT | `LICENSE.txt` |
| Latin Modern Math (Temml's font) | `vendor/temml/` | GUST Font License (LPPL 1.3c or later) | `FONTS-LICENSE.txt` |
| Temml.woff2 (clone of KaTeX_Script) | `vendor/temml/` | SIL OFL 1.1 | `../katex/FONTS-LICENSE.txt` |
| MathLive 0.111.1 | `vendor/mathlive/` | MIT | `LICENSE.txt` |
| pdf.js 5.7.284 (legacy build), which draws the in-browser LaTeX's PDFs on the canvas | `tex/pdfjs/` | Apache-2.0 | `LICENSE` |
| Atkinson Hyperlegible Next and Mono | `fonts/` | SIL OFL 1.1 | `AtkinsonHyperlegible*-LICENSE.txt` |
| Sarabun (Thai) | `fonts/` | SIL OFL 1.1 | `Sarabun-LICENSE.txt` |
| TLWG Garuda, Kinnari, Laksaman (v0.7.4, converted from WOFF to WOFF2) | `fonts/` | GPL-2.0-or-later with the font-embedding exception, used here under GPL-3.0 terms | `TLWG-LICENSE.txt` |
| SwiftLaTeX engines (release v20022022: `swiftlatexpdftex`, `swiftlatexxetex` and `swiftlatexdvipdfm`, `.js` and `.wasm`: pdfTeX 1.40.21, XeTeX 0.999992, dvipdfmx) | `tex/` | AGPL-3.0 (SwiftLaTeX); pdfTeX, XeTeX and dvipdfmx themselves GPL-2.0-or-later | `LICENSE-swiftlatex.txt` |
| TeX Live files for the engines (`tex/bundle/pdftex/`, `tex/bundle/xetex/`, made by `scripts/tex-bundle.mjs`, kept out of the repository and published as a GitHub release archive pinned in `scripts/tex-bundle.lock.json`; downloaded only on a first compile or with Download TeX engine; the cm-super fonts both share in `tex/bundle/fonts/` only when a document uses one) | `tex/bundle/` | Each file under its own free license, mostly LPPL 1.3c, with GPL, OFL, GUST Font License (Latin Modern, the TeX Gyre fonts), GPL with the font exception (the TLWG Thai fonts) and public-domain files; all are free software under the TeX Live licensing rules | each bundle's `manifest.json` names every file |

The interface kit (`packages/kit`, `@diagramtex/kit`) is the one exception: it is licensed under the MIT License (`packages/kit/LICENSE`), so other apps can use it under any licence. The application, which builds on it, stays AGPL-3.0-or-later. The UI fonts above (Atkinson Hyperlegible Next and Mono, and Sarabun) live in it (`packages/kit/src/fonts/`) and are served from `fonts/` as before. See `packages/kit/LICENSING.md`.

The fonts are separate data files served alongside the application, not part of its combined work; `katex-times.js` and `katex-palatino.js` are aggregates of separate fonts, each under its own licence. The TLWG fonts' exception, and the font exceptions of the GPL maths fonts, mean documents and exports that embed these fonts are not covered by the GPL. No fonts or scripts are loaded from third-party servers.
