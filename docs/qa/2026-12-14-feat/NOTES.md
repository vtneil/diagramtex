# Feature Roadmap & Strengthening Opportunities — DiagramTeX (2026-12-14)

Feature review at commit `11ae8d2` (`v1.63.0`), checked against the code, the measured gaps in
[PARITY.md](../../../PARITY.md) and the offline snippet corpus (`ext/snippets`). Items are in the order to build them.

**About the numbers.** Import scores quoted as reasons below are from the held-out run on 1.60.5; step 1 has the rerun. Reasons for failures come from the dev run `dev-step4x`. Demand is counted in 8,959 arXiv papers
and 88,860 TeX.SE posts. It is rough: the corpus favours TikZ users, arXiv has few talks, theses or grant proposals,
and neither source says anything about Typst.

## Order

| Step | What | Size |
| --- | --- | --- |
| 1 | Fix the scorer's colour cutoff, rerun the corpus | Small |
| 2 | Plots: data files, error bars, axes that import as plots | Medium |
| 3 | Colourblind-safe palettes, personal macros | Small |
| 4 | Beamer overlays | Medium |
| 5 | `groupplots` editing, venue presets, circuitikz and `\graph` import | Medium to large |
| – | Gantt charts | Owner's decision |

---

## 1. Fix the measurement first

**Done (2026-12-14).**

- **Colour cutoff.** The scorer counts a pixel as ink when its channels spread by more than a cutoff
  (`scripts/snippets/ink.mjs`; the same rule is in `tests/ink-match.js`). pgf-umlcd's default `yellow!20` fill spreads by 51 on
  the canvas (RGB) and 42 in LaTeX's PDF (CMYK yellow), so at the old cutoff of 45 the whole background counted as ink on one
  side only. It is now 40, below both.
- **Rerun on 1.63.0.** Held-out mean 90.8 % → 91.3 % (1,971 cases), pgf-umlcd's median 54 % → 100 %, the other libraries as
  before. `PARITY.md` has the new table.

## 2. Plots

**Done (2026-12-14).** A CSV, TSV or XLSX file dropped on a plot becomes its series, with a use for each column (a drop
anywhere else is still a Table). Error bars, bars lying down, stacked bars and areas, log axes, minor ticks, regions between
series, a right-hand y axis and an **Other options** field are new. An axis with options the plot can't draw but that only
change its look comes in as a plot, and the options go back out on export. Dev axes: mean 62.6 → 72.3 % (132 cases). The
held-out pgfplots median moved 62 → 86 % in the final run (end of step 5). What still stays code is mostly 3D, TikZ drawn inside 3D axes and one-off features.

The notes below are from before the work.

### 2.1 Data files in a Plot
- Drop a CSV, TSV or XLSX on a plot and map its columns to series, reusing the table parser (`src/domain/table/import.ts`).
- Demand: 95 of the 603 arXiv papers with pgfplots axes plot from a data file.
- To decide: a spreadsheet dropped on the canvas becomes a Table block today, so a drop on a plot needs its own rule.

### 2.2 Error bars
- Not supported, and dropped with a warning on import (`src/domain/pgfplots-import.ts:884`).
- Demand: 17 of the 436 arXiv papers with axes in the diagram corpus. Box plots are rarer (5 of 436) and curve-fit overlays
  rarer still, so both can wait.

### 2.3 Axes that import as plots
- pgfplots scores a 62 % median on import (34 cases), mostly because axes stay as code: 129 of 139 dev cases.
- Any single unsupported feature turns the whole axis into code (`src/domain/tikzimport.ts:2951`), and 79 of those 129 cases
  have five or more. Adding features one at a time will be slow.
- Better: let a plot keep the options it can't draw and write them back on export, with a warning. "Axis option not held" is
  the most common reason (84 of the 129).

## 3. Small additions

**Done (2026-12-14).** The colour picker offers Okabe–Ito and Tol Bright, Vibrant and Muted beside the presets, and a plot can
take one for all its series. **My Macros…** keeps a set on the device; **Add My Macros** copies it into a file.

### 3.1 Colourblind-safe palettes
- Add Okabe–Ito and Tol sets to the colour picker, whose 16 presets can already be edited and are remembered.
- Offer them for plot series too: those colours are a fixed list (`SERIES_COLORS` in `src/domain/plots.ts`).
- Viridis is already a plot colour map.

### 3.2 Personal macros
- Files already keep their own macros (`page.macros`). Add a personal set, stored on the device, that is **copied into** a
  file, so shared files and exports still work on their own.
- Macros only. Shared `\tikzset` styles and journal colours would go against the decision to keep styles per file.
- This is a convenience and won't improve formula import (96 % drawn without document macros, 90 % with them). That test
  already supplies each document's macros; the failures are mostly one-off unsupported commands (`\inferrule`, `\shuffle`,
  TeX primitives).

## 4. Beamer overlays

**Done (2026-12-14).** Right-click → **Slide Steps** gives a shape, a selection or a group its steps in Beamer's own form
(`2-`, `3`, `1-2,4`). **‹ ›** beside the zoom shows one step at a time, and Export can save one step as a picture. The code uses
`\visible`, or `visibleenv` round anything with a `&`. The LaTeX window's standalone document is a Beamer slide. A pasted
picture's `\visible`, `\uncover`, `\only`, `\onslide`, `\alt`, `\pause`, `\draw<2->` and `visible on=` come in as steps.

The TeX bundle built after 1.64.0 holds Beamer (`scripts/tex-bundle.mjs`), so Compile in the LaTeX window compiles the slide as
written, a slide for each step. A picture alone with steps still compiles as a standalone page for each step, with a
stand-in for `\visible`.

The notes below are from before the work.

- Give shapes and groups an overlay specification (`<1->`, `<2>`, `<3-4>`), a step scrubber on the canvas, and
  overlay commands in the exported TikZ.
- Demand: about 500 of 1,626 TeX.SE posts with both beamer and TikZ use overlays.
- The Layers panel lists shapes and groups with a hidden flag; there are no named layers to map steps to.
- Prefer `\visible` or `\onslide` to `\only`, which changes the picture's size between steps.
- The in-browser LaTeX has no `beamer.cls`, so Compile can't check these exports until it is added to the bundle.

## 5. Next

### 5.1 `groupplots` editing
**Done (2026-12-14).** A `groupplot` comes in as a group of ordinary plots, one a panel, and its code is kept until something
changes. Plots standing on a grid in one group are written as one `groupplot`, otherwise as separate axes that draw the same
picture. A plot's right-click menu has **Add Panel** (To the Right, Below). pgfplots' `small`, `footnotesize` and `tiny` sizes and
`max space between ticks` are read too. Of 158 development documents with a `groupplot`, 49 are now fully editable and 21
partly (none before); the rest stay code for many separate reasons. Dev axes: mean 72.3 → 72.8 %.

- Group plots import as a preview and are always kept as code (`fromGroup` in `src/domain/pgfplots-import.ts`). What is missing
  is a multi-panel plot that can be edited.
- Demand: 61 of the 603 arXiv papers with axes.

### 5.2 Venue presets
**Done (2026-12-14).** The figure panel has a Page section: Article (A4), IEEE Conference, IEEE Journal, ACM Conference,
NeurIPS, ICML, Springer LNCS and Beamer Slide (16:9). Every page was measured from its class with pdflatex (NeurIPS and ICML
from their official 2024 style files). Two columns are drawn as two, `figure*` goes across both, a slide's figure doesn't float,
and a note gives the size the picture's text comes out at. Figures compiled with the real classes land where the preview
puts them: within 4 pt, except `article`'s bottom float (8 pt, as before). NeurIPS and ICML were not compiled.

- Add presets for common widths (IEEE one and two column, NeurIPS/ICML, ACM, Springer LNCS, Beamer 16:9) to the shared figure
  panel (`src/ui/TikzFigure.svelte`, `src/domain/tikz-figure.ts`).
- The panel already sizes to `\columnwidth`, `\linewidth` and `\textwidth`, but its preview page is fixed to `article` at 10pt on
  A4. Each preset needs its page measured from the real class.

### 5.3 circuitikz, `\graph` and smaller parity gaps
**Done (2026-12-14).**
- **circuitikz.** Labels, sizes, flips, voltage and current marks follow the document's settings (`\ctikzset` in its preamble
  too), and every part's node box was measured, so parts placed beside each other or hung by a side land where circuitikz puts
  them. What can't be read shows as TikZ with a preview instead of losing parts.
- **`\graph`.** Loops, joins, quotes, unnamed nodes and `\graph` between the picture's own nodes are read. A loop's
  values are worked out as pgfmath does (`alpha(…)`, `ifthenelse(…)`, `\ifnum` in a label). Layouts that only LuaLaTeX computes stay code.
- **TikZ underneath both.** `to path`, rounded corners on polylines, nodes along a line or arc, an `edge` from the node before
  it, `right=of a` inside a moved, scaled or turned scope, more of `\foreach`, `sloped` on a path or an edge and `\tikzset{node distance=…}` inside a picture come in as shapes. Two
  older import mistakes are fixed: a line end in a node's text was a line break, and a path's own `rotate=`, `scale=` or
  `shift=` moved the named points it went through.
- **Text.** Plain canvas text is kerned as TeX kerns it ("We", "To", "AV"), so it is as wide as LaTeX's. That was what pushed the
  `forked edges` org chart sideways (93.5 → 100 %).
- **tikz-cd `to path`:** 84.1 → 99.8 % at 0.5 mm. **Karnaugh captions:** 96.0 → 100 %.

**Final numbers (steps 1–5, 2026-12-15).** End-to-end mean at 0.5 mm, a case the app couldn't draw counting as 0:

| Run | Cases | 1.63.0 | Now | Better / worse |
| --- | ---: | ---: | ---: | ---: |
| Dev (`dev-fin-c`, used to tune) | 7,914 | 88.8 % | 90.3 % | 372 / 27 |
| Held-out (`heldout-fin`, run once, not tuned on) | 1,971 | 88.7 % | 89.8 % | 84 / 7 |

Held-out by class: `\graph` 50.9 → 69.9 %, pgfplots 58.5 → 73.1 %, automata 79.9 → 87.6 %, circuitikz 60.7 → 63.3 %, TikZ
pictures 95.6 → 96.5 %. Medians: `\graph` 70 → 98 %, pgfplots 62 → 86 %, circuitikz 66 → 76 %. Cases at ≥ 90 % went from 82 to
84 %; export compiles stay at 98 %. Fewer automata come in as the Automaton block (18 → 6 %): one with options the block doesn't
draw now comes in as separate shapes. Three new dev "worse" cases were looked at: compile timeouts under load, and display maths
`\[…\]` losing its line ends (fixed since); run alone they score 1.0, 1.0 and 0.83. `PARITY.md` has the table. Import fixtures: 92, mean 99.9 % within 0.5 mm.

---

## Owner's decision: Gantt charts (`pgfgantt`)

- Blocks for libraries without one have been on hold unless asked for, so this waits for a yes.
- Demand: 59 TeX.SE questions, similar to blocks already built (tikz-timing 70, bytefield 48, Karnaugh maps 25). Only 12 arXiv
  papers, but Gantt charts belong in proposals and theses, which arXiv lacks.
- Cost: recent blocks took about 1,200 to 2,600 lines each, plus tests, the guide and Thai. `pgfgantt` must also be added to the
  in-browser LaTeX bundle.
- It would compete with the blocks already in `ROADMAP.md`: tensor network, string diagram, braid and knot.

## Later

- **Mindmaps and `smartdiagram`:** 172 and 66 TeX.SE questions. Also new blocks, so the same hold applies. `PARITY.md` lists
  `smartdiagram` (not `mindmap`) as having no block.
- **SVG to editable shapes:** dropped SVGs stay pictures today. Paths, rectangles and circles would convert well, but plotting and
  drawing tools often export text as outlines, which would not be editable as text.
- **VS Code extension:** storage (`src/platform/storage.ts`) and disk files (`src/platform/filelink.ts`) are built on browser APIs.
  Start with a trial that only opens and saves one `.diagramtex` file.
- **Neural network diagrams:** no standard package to use as the block's source. Start with templates made of ordinary shapes.

## Not planned

- **Typst (CeTZ, fletcher) export:** needs a second exporter for every shape and block, plus LaTeX maths converted to Typst.
  Reconsider if users ask for it.
- **More interface languages:** `docs/interface-languages.md` says not to add any. Thai is about 5,150 lines, plus its guide and
  screenshots, and every interface change has to update it.
