# How closely LaTeX matches the canvas

You draw in DiagramTeX, copy the code, paste it into Overleaf or your own `.tex` file and compile. This page
answers how close the result comes to what you saw, with measured numbers, side-by-side samples, and the
differences that are still there.

**In short:** across 52 test figures, **99.7 % of the ink lands within 0.5 mm** of where the canvas drew it
(median 100 %), and **99.9 % lands within 1 mm**. Every figure type scores at least 97 % within 0.5 mm.
Shapes, arrows, symbols, plots, 3D figures and every block (quantum circuits, trees, commutative diagrams,
xymatrix, circuits, automata, graphs, networks, timing diagrams, Karnaugh maps, chemistry, the chemistry
laboratory, UML class and sequence diagrams, 2D geometry, bit fields, physics) are drawn in the same places.
What is left is mostly the font: the canvas draws letters a little heavier than pdflatex does.

TikZ written elsewhere is checked too: 92 import fixtures average 99.9 % within 0.5 mm, and a held-out
sample of 1,971 real snippets from arXiv, TeX.SE, DaTikZ and CTAN is scored below.

The test setup and every image are in [docs/latex-parity/](docs/latex-parity/README.md).

## How it was measured

1. Each test figure is exported with the same code the **Code** dialog and `.tex` export produce (standalone).
   It is compiled with **pdflatex** (TeX Live 2026, pgf 3.1, pgfplots 1.18) and rasterised by Ghostscript at
   100 px per cm.
2. The app's own PNG export of the same shapes is made at the same scale (headless Chrome).
3. Both are cropped to two registration dots placed at the figure's corners, so they share one frame.
4. **Match score**: the share of all inked pixels, from both pictures, that have ink from the other picture
   within a given distance. 100 % means every line, letter and fill drawn by one is also drawn by the other,
   within that tolerance.

The 0.2 mm column is close to an exact pixel overlap, so anti-aliasing and the heavier canvas font pull it
down (text-heavy figures score lowest there). **Read the 0.5 mm column** as "looks the same on paper" and the
1 mm column as "same layout, maybe nudged".

Measured on 1.63.0 with the changes after it (14 December 2026). 175 figures were run in all, and every export compiled; the
main table shows the 52 scored ones and the harder cases follow it.

## Scores

| Figure type | Test figures | ≤ 0.2 mm | ≤ 0.5 mm | ≤ 1 mm | ≤ 0.5 mm in 1.60.5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lines, arrow tips, dashes, ticked shafts | 5 | 99.6 % | 100 % | 100 % | 99.9 % |
| Shapes, fills, translucent shapes | 2 | 97.5 % | 98.9 % | 100 % | 98.9 % |
| Text and maths labels | 2 | 95.8 % | 100 % | 100 % | 99.7 % |
| Symbol library (basic, electrical, flowchart, physics) | 4 | 99.9 % | 100 % | 100 % | 100 % |
| Pie chart | 1 | 99.1 % | 99.9 % | 100 % | 99.9 % |
| 2D plots: function, line, scatter, area, bar, contour, heatmap | 7 | 99.6 % | 99.9 % | 99.9 % | 99.5 % |
| 3D plots: function, surface, mesh, parametric, curve, scatter | 6 | 97.6 % | 99.5 % | 99.8 % | 99.5 % |
| 3D solids and revolve | 4 | 99.5 % | 99.7 % | 99.8 % | 99.7 % |
| Quantum circuit (quantikz) | blk_qc | 99.3 % | 100 % | 100 % | 100 % |
| Tree (forest) | blk_forest | 94.2 % | 100 % | 100 % | 100 % |
| Commutative diagram (tikz-cd) | blk_cd | 92.4 % | 100 % | 100 % | 100 % |
| XyMatrix | blk_xy | 90.4 % | 99.9 % | 100 % | 99.9 % |
| Karnaugh map | blk_kmap | 99.9 % | 100 % | 100 % | 96.0 % |
| Timing diagram (tikz-timing) | blk_timing | 99.1 % | 99.4 % | 99.7 % | 99.4 % |
| Automaton | blk_automata | 99.9 % | 100 % | 100 % | 99.7 % |
| Graph (TikZ `\graph`) | blk_graph | 99.9 % | 100 % | 100 % | 99.7 % |
| Network (tikz-network) | blk_network | 99.3 % | 100 % | 100 % | 100 % |
| Circuit (circuitikz) | blk_cz | 99.8 % | 100 % | 100 % | 98.1 % |
| Chemistry (chemfig) | blk_chem | 100 % | 100 % | 100 % | 100 % |
| Chemistry laboratory (tikz-chemlab) | blk_chemlab | 100 % | 100 % | 100 % | 100 % |
| ZX calculus | blk_zx | 100 % | 100 % | 100 % | 100 % |
| Bloch sphere | blk_bloch | 94.1 % | 97.7 % | 99.2 % | 97.7 % |
| Feynman diagram | blk_feynman | 99.9 % | 100 % | 100 % | 100 % |
| 3D geometry (tikz-3dplot) | blk_geo3d | 90.0 % | 98.1 % | 100 % | 98.0 % |
| UML class diagram (pgf-umlcd) | blk_uml | 99.8 % | 100 % | 100 % | 98.2 % |
| UML sequence diagram (pgf-umlsd) | blk_umlsd | 96.7 % | 100 % | 100 % | 100 % |
| 2D geometry | blk_geo2d | 88.6 % | 99.6 % | 100 % | 99.6 % |
| Bit field (bytefield) | blk_bytefield | 96.8 % | 99.9 % | 100 % | 99.9 % |
| Physics diagram | blk_physics | 99.6 % | 100 % | 100 % | 100 % |
| Pictures (PNG, JPEG, SVG via `\includesvg`, rotated and translucent) | 4 | 100 % | 100 % | 100 % | 100 % |
| **All 52 figures** (mean / median, pictures not counted) | | 98.2 / 99.6 % | **99.7 / 100 %** | 99.9 / 100 % | 99.5 / 99.9 % |

Rows with several figures show the mean. The last column is the previous full round (1.60.5, 27 November). 50 of the 52
figures score at least 98 % within 0.5 mm; the two below that are the Bloch sphere (97.7 %) and the shapes figure
(97.8 %). Both are tones, not places: the sphere's shading, and TikZ's patterns lining up with the page.

What moved most is text. The canvas now kerns plain text as TeX does ("We", "To", "AV"), knows how tall and deep TeX makes
each letter and formula, and puts labels on edges where TikZ anchors them. That is the Karnaugh map's captions
(96.0 → 100 %), the circuit (98.1 → 100 %) and the class diagram (98.2 → 100 %).

Harder cases, scored separately (0.5 mm / 1 mm; the last column is 1.60.5 at 0.5 mm):

| Case | ≤ 0.5 mm | ≤ 1 mm | 1.60.5 |
| --- | ---: | ---: | ---: |
| Quantum: gate over several wires | 99.6 % | 100 % | 99.6 % |
| Quantum: gate groups with labels | 97.4 % | 100 % | 97.3 % |
| Quantum: classical wires | 99.0 % | 99.7 % | 98.8 % |
| tikz-cd: tall and deep cells (∏, ∑) | 98.5 % | 100 % | 98.6 % |
| tikz-cd: bends and shifts | 97.3 % | 100 % | 97.3 % |
| xymatrix: exact sequences over two rows | 99.0 % | 100 % | 98.8 % |
| xymatrix: curves, shifts, hooks, `\|` labels | 100 % | 100 % | 99.8 % |
| xymatrix: tips (`->>`, `>->`, `=>`, `\|->`, `=`) | 100 % | 100 % | 100 % |
| xymatrix: mixed styles with `@C=3pc` | 99.7 % | 100 % | 99.7 % |
| xymatrix: turning arrow (`` `[ul] `[l] ``…) | 98.2 % | 100 % | 98.2 % |
| tikz-cd: custom `to path` with rounded corners | 99.8 % | 100 % | 84.1 % |
| tikz-cd: `from=` arrows, `bend`, `crossing over` | 99.8 % | 100 % | 99.9 % |
| tikz-cd: trailing `\\` before `\end{tikzcd}` | 100 % | 100 % | 100 % |
| forest: probability tree (per-node `grow`) | 100 % | 100 % | 100 % |
| forest: syntax tree with roofs | 100 % | 100 % | 100 % |
| forest: org chart (forked edges) | 100 % | 100 % | 93.5 % |
| forest: folder tree | 100 % | 100 % | 99.9 % |
| Automata: two state machines | 100 % | 100 % | 99.7–99.8 % |
| circuitikz: voltage arrows (`v=`) | 100 % | 100 % | 100 % |
| circuitikz: labels and currents on one part | 100 % | 100 % | 96.5 % |
| circuitikz: `v^= v<= v^<=`, straight, American, raised voltages, `voltage=american` | 100 % | 100 % | 100 % |
| circuitikz: voltages on sources, current directions, part colour, `++`, `-\|`, `\coordinate` | 100 % | 100 % | 100 % |
| circuitikz: amplifiers, logic ports, MOS/FET, sources, inductors, diodes (33 parts), crossings, switches, tubes, antennas | 99.8–100 % | 100 % | 100 % |
| circuitikz: ground and supply nodes with labels | 100 % | 100 % | 99.1 % |
| circuitikz: a node with text beside the circuit | 100 % | 100 % | 94.2 % |
| chemfig: submolecules, Cram bonds, `cram width` (disaccharide) | 100 % | 100 % | 100 % |
| chemfig: `\chemmove` curve, lone pairs, `@{db,.5}`, anchored arrow | 99.9 % | 100 % | 100 % |
| chemfig: nitro resonance, two `\chemmove` curves | 99.9 % | 100 % | 99.9 % |
| chemfig: `\hreac`, submols with arguments, `!0`, `\|`, fixed length | 100 % | 100 % | 100 % |
| chemfig: text between molecules (`\quad or \quad`) | 99.9 % | 100 % | 100 % |
| pgf-umlsd: threads, `sdblock`, `\setthreadbias`, delays, `callself`, `messcall`, shaded instances | 99.9–100 % | 100 % | 99.9–100 % |
| Patterns (Lines, Hatch, Grid, Dots, Bricks…) | 75.6 % | 100 % | 75.6 % |

The two cases that had moved the wrong way in the last round are right again. **Org charts** with `forked edges` were pushed
sideways by capitals the canvas didn't kern (93.5 → 100 %), and the **custom `to path`** figure now follows the path's own
corners and ends (84.1 → 99.8 %).

### Scale

On 16 November (1.48), `objectScale = 1.5` was added to one shape scene and one quantum-circuit scene. Both
exported TikZ `scale around` scopes and compiled: the scaled shape scored 99.4 % within 0.5 mm and the
scaled circuit 100 %. Two import fixtures cover scaled circuits now (below). This does not establish parity
for every scalable object type.

## The new blocks' own comparisons

The three blocks added since 1.40.0 each have a fuller comparison than one figure in the table:

- **Network (tikz-network):** all 92 examples from the package manual (with its data files), drawn by the block
  and by pdflatex at the same scale: **99.9 % within 0.5 mm** on average (median 100 %, lowest 95.7 %), 99.0 %
  within 0.2 mm and 100 % within 1 mm. Mean colour agreement is 90.7 % (median 95.5 %). The lowest colour
  scores are the text-only examples (`\Text` at several sizes), where the heavier canvas font is what
  differs, not the colour. `node scripts/network-parity.mjs` (offline).
- **Chemistry laboratory (tikz-chemlab):** every command in several variants, every drawing macro and
  composite set-ups, 222 pictures. The 213 that aren't random (bubbles and filings use pgfmath's random
  numbers) average **99.9 % matched within 0.25 mm, colour included** (median 100 %, lowest 94.3 %), and all
  222 are within their limits. `node tests/chemlab-parity.mjs`.
- **Graph (TikZ `\graph`):** five import fixtures (basic, multiline labels, scaled, scaled around, shapes and
  fans) score 98.3–100 % within 0.5 mm.

Most block libraries now also have position checks in the test suite (`tests/suites/99-*-parity.js`). They
compare node and anchor positions with numbers measured from pdflatex (`\pgfpointanchor`, `\pdfsavepos` or box
sizes, in pt), to tolerances from a hundredth of a point to about half a point. The libraries covered are chemfig, circuitikz, tikz-feynman, forest
and tikz-qtree, pgfplots, quantikz, tikz-timing, tkz-euclide, xymatrix, zx-calculus, tikz-network, and the
formula engine (box widths of maths set by pdflatex).

## Importing TikZ written by hand

The scores above cover TikZ the app writes. TikZ written elsewhere (pasted, imported from a `.tex` file) is
checked the other way round. `npm run test:import-parity` imports each fixture in
[tests/import-parity/](tests/import-parity/), draws it on the canvas, compiles the same source with pdflatex,
aligns the two drawings on registration dots and scores them like the table above. It has 92 fixtures (20
in 1.40.0):

- positioning, including the old `right of=` and diagonal placement;
- chains, labels, `calc`, units, `every node`, picture options;
- path nodes and their borders, anchors and separation;
- edges and grids, matrices of nodes (placed, with maths and with code cells);
- scopes, their options and names, `x`/`y` scaling;
- 3D coordinates and unit vectors;
- automata (basic, fanned edges with multiline labels, scaled);
- graphs (basic, multiline, scaled, scaled around, shapes and fans);
- networks (basic and multilayer);
- circuits drawn at a scale;
- plots: bars, stacked bars, two y axes, log axes with error bars, a group plot;
- lines: `to` curves from every mix of `bend`, `out=` and `in=`, closed and shortened paths, polylines with rounded corners,
  the old and new arrow tips, `double`, dashes under a scale;
- what a node takes from round it: `every node`, `every path`, `transform shape`, a preamble's `\tikzset`, labels and pins at
  their distance, `fit`;
- shadings, and matrices with borders, `between origins` and scaled cells;
- text written over several lines of source, a path's own `rotate`, `scale` and `shift` round named points, `sloped` on a path
  or an edge, circuitikz parts placed beside each other by their sides.

All 92 pass, and on average **99.9 % of the ink lands within 0.5 mm**. The lowest are formulas with limits or braces in
boxes (97.1 %: the canvas centres what it draws, LaTeX the box TeX gives it), the group plot (98.4 %) and nodes with several
labels (99.0 %).

### Real snippets (held-out corpus)

The snippet corpus (`scripts/snippets/`, run offline) holds 9,915 formulas, TikZ pictures and library
snippets from arXiv, TeX.SE, DaTikZ and CTAN, each compiled by real LaTeX in a container. A fifth is held out
and only used to report numbers. Each case goes through the app the way a user brings it in (the Import
dialog, or a formula in a text object), and the canvas is scored against the LaTeX picture. Unlike the
figures above there are no registration dots, so the app's picture is shifted to where the two agree best.
These scores measure shape and size, not where on the page the picture lands.

Held-out run on 1.63.0 with the changes after it (15 December 2026), 1,971 cases; the last column is 1.63.0's:

| Class | Cases | Drawn | 0.5 mm median | Cases ≥ 90 % at 0.5 mm | Export compiles | ≥ 90 % in 1.63.0 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Formulas | 600 | 94 % | 100 % | 91 % | 97 % | 91 % |
| TikZ pictures | 800 | 99 % | 100 % | 94 % | 98 % | 91 % |
| Library snippets | 571 | 94 % | 96 % | 60 % | 98 % | 57 % |
| **All** | 1,971 | 96 % | 100 % | 84 % | 98 % | 82 % |

"Drawn" means a formula set without an engine error, or a picture with native objects or code kept as
written. "Export compiles" means the app's own export of that case compiles with LaTeX. Formulas that need
the source document's macros (168 of 600) are the weaker part: 90 % drawn, against 96 % for the rest. (TikZ pictures
drawn: 794 of 800, against 795 in 1.63.0, which rounded to 100 %.)

Counting a case the app couldn't draw as 0, the mean went from 88.7 % to 89.8 % (84 cases better, 7 worse). Most of it is in
the libraries: `\graph` 50.9 → 69.9 %, pgfplots 58.5 → 73.1 %, automata 79.9 → 87.6 %, circuitikz 60.7 → 63.3 % and
TikZ pictures 95.6 → 96.5 %. Fewer automata come in as the Automaton block (18 → 6 %): one with options the block doesn't
draw now comes in as separate shapes, which draw them.

The closest libraries are pgf-pie, pgf-umlcd, automata, tikz-feynman and tikz-network (median 100 %), chemfig and tkz-euclide
(99 %), `\graph`, pgf-umlsd, Karnaugh maps and zx-calculus (98 %), and bytefield and xymatrix (97 %). The furthest are
circuitikz (76 %), quantikz, forest and tikz-3dplot (85 %) and pgfplots (86 %). pgfgantt and smartdiagram have no block and
aren't drawn. The corpus was frozen on 24 November, before the Network block, so its 10 tikz-network snippets don't reach that
block yet.

The scorer itself changed before this round: it counts a pixel as ink when its colour channels spread by more than a cutoff,
which is now 40 instead of 45. LaTeX writes `yellow!20` in CMYK and the app in RGB, and the old cutoff fell between the two, so
a whole pale background counted as ink on one side only. That is all of pgf-umlcd's move from 54 % to 100 % between the 1.60.5
and 1.63.0 runs.

The development cases (7,914, used to tune) moved the same way: 88.8 → 90.3 %, with `\graph` 50.8 → 71.4 %, automata
74.6 → 86.2 %, circuitikz 70.9 → 78.1 %, pgfplots 60.6 → 71.4 % and TikZ pictures 95.3 → 96.4 %.

## What changed since 1.63.0

- **Circuits:** labels, annotations, voltages and currents sit where circuitikz's own code puts them, on slanted, flipped and
  scaled parts too and with the document's `\ctikzset`. A part with `mirror` or `invert` is drawn the way circuitikz
  turns it (the two were swapped), and an op-amp's bold `+` and `−` are in place. Every part's node box was measured, so a part
  placed beside another (`right=of g0.out`) or hung by a side (`anchor=north west`) lands where circuitikz puts it.
- **Text:** plain text is kerned as TeX kerns it, letters and formulas are as tall and deep as TeX makes them, and text in a
  turned or scaled box turns and scales with it. Typed `<`, `>` and `|` print as themselves; LaTeX's default font used to
  turn them into ¡, ¿ and —.
- **Arrow tips:** `stealth`, `latex`, `to` and the old `stealth'` and `latex'` are tips of their own, at their own sizes, and
  a curve with a tip ends where LaTeX ends it.
- **Plots:** grouped, stacked and horizontal bars, error bars, hatches, colour maps, logarithmic and second axes, text on a
  plot, and group plots that can be edited panel by panel.
- **Graphs:** `\graph` loops, joins, quotes and unnamed nodes are read as TikZ reads them, and a loop's values as pgfmath works
  them out (`alpha(\x)`, `ifthenelse(…)`, `\ifnum` in a label).
- **Import:** nodes placed beside other nodes inside moved, scaled or turned scopes, `transform shape` on nodes, labels and pins at
  their distance, `to` curves, rounded corners on polylines, `fit`, shadings, and more of `\foreach` and `\tikzset`. Three older
  mistakes are gone: a line end inside a node's text was a line break (TeX reads a space), a path with its own `rotate=`,
  `scale=` or `shift=` moved the named points it went through, and `\tikzset{node distance=…}` inside a picture kept everything
  after it as code.

## What changed between 1.40.0 and 1.63.0

- **New blocks:** Graph (any TikZ `\graph`, with fanned parallel edges and multiline labels), Chemistry
  laboratory (tikz-chemlab, every drawing the package defines) and Network (tikz-network, including
  multilayer 2D and 3D). Each was compared with pdflatex case by case (above).
- **Formulas as LaTeX sets them:** each file keeps its own macros (`\newcommand`, `\def`,
  `\DeclareMathOperator`, xparse) from an imported preamble. mhchem, siunitx, physics and about seventy more
  package commands are drawn, and scripts use TeX's 7 pt and 5 pt faces. Texts can hold multi-line maths
  environments (`align*`, `gather*`, `cases`, the matrices), exported so the node compiles.
- **Block libraries measured against pdflatex:** tikz-qtree trees (drawn as forest), exact `\graph` layouts
  with graphs.standard's subgraphs, automata, tikz-feynman, tkz-euclide, tikz-timing, zx-calculus, xymatrix,
  quantikz, chemfig, circuitikz, pgfplots, tikz-3dplot, pgf-pie and tikz-cd now follow pdflatex's positions,
  checked by the position suites above.
- **Kept TikZ is previewed by pdfLaTeX:** code the canvas can't draw natively is compiled by the in-browser
  pdfLaTeX, so the canvas shows what LaTeX draws for it.
- **Exports compile:** a picture's packages, preamble definitions and scopes come with its export. 98 % of
  exports compile as written (92.4 % before), in the snippet corpus too.
- **Measured gains:** folder trees 87.6 → 99.9 %, xymatrix turning arrows 89.3 → 98.2 %, chemfig text between
  molecules 87.4 → 100 %, Feynman diagrams 97.4 → 100 %, 2D geometry 97.4 → 99.6 %, 3D geometry
  97.0 → 98.0 %, text and maths labels 98.9 → 99.7 % (all within 0.5 mm).
- **Safari:** maths labels fill their box exactly, so left-aligned text no longer drifts right.
- **Times and Palatino maths** are drawn in the packages' own fonts and metrics, as wide, tall and deep as pdfLaTeX
  sets them (above, under Quirks), and every font gets TeX's spacing between `\int`s and around `\iint`, mathtools'
  `rcases` and `dcases`, and big delimiters centred on the axis.
- **Computer Modern maths** is kerned as TeX kerns it, puts `\iint`, long arrows, `\bowtie`, `\models`, `\notin` and
  the dots together as LaTeX does, and its delimiters grow with the text size as amsmath's do. An AMS, Fraktur or
  sans symbol alone at a text size other than 10pt (`\scriptsize\leadsto`) is drawn in its own face again.

The rounds before this one are described in the git history of this file.

## Samples

Each image is three panels: the app, LaTeX, and an overlay. In the overlay, **dark** is drawn by both, **red**
only by the app and **blue** only by LaTeX. A thin red/blue fringe is half-pixel noise or the heavier canvas
font. A doubled shape is a real shift. All images are from this round.

**Network: 100 % within 0.5 mm.** Vertices, edges, the bent arrow and the edge label coincide.

![tikz-network block, app vs LaTeX](docs/latex-parity/blk_network.png)

**Graph: 100 % within 0.5 mm.** Nodes, edges and edge labels coincide.

![TikZ graph block, app vs LaTeX](docs/latex-parity/blk_graph.png)

**Chemistry laboratory: 100 % within 0.5 mm.** The glassware coincides. The test tube shows the colour quirk
described below: xcolor's `cyan` is a CMYK colour, so the PDF shows a deeper blue.

![tikz-chemlab block, app vs LaTeX](docs/latex-parity/blk_chemlab.png)

**Karnaugh map: 100 % within 0.5 mm.** Cells, values, groups and captions coincide.

![Karnaugh map, app vs LaTeX](docs/latex-parity/blk_kmap.png)

**UML sequence diagram: 100 % within 0.5 mm** (pgf-umlsd's threads demo: 100 %). Instances, activation bars,
messages and frames coincide.

![pgf-umlsd threads demo, app vs LaTeX](docs/latex-parity/sd_threads.png)

**UML class diagram: 100 % within 0.5 mm.** Boxes, compartments, member text and inheritance arrows coincide.

![pgf-umlcd class diagram, app vs LaTeX](docs/latex-parity/blk_uml.png)

**Quantum circuit: 100 % within 0.5 mm.** Wires, gates and meters coincide.

![Bell circuit, app vs LaTeX](docs/latex-parity/blk_qc.png)

**Tree: 100 % within 0.5 mm.** Levels, edges and labels coincide, including per-node growth.

![forest probability tree, app vs LaTeX](docs/latex-parity/forest_prob.png)

**Circuit voltage arrow: 100 % within 0.5 mm.** The canvas draws circuitikz's curved `v=` arrow.

![circuitikz voltage arrow, app vs LaTeX](docs/latex-parity/cz_v1.png)

**Timing diagram: 99.4 % within 0.5 mm.**

![Timing diagram, app vs LaTeX](docs/latex-parity/blk_timing.png)

**3D plot: 99.2 % within 0.5 mm.** Grey hidden box edges and grid as in pgfplots.

![3D scatter plot, app vs LaTeX](docs/latex-parity/plot_scatter3d.png)

**Arrow tips at 2 pt: 99.8 % within 0.5 mm.** Every tip in the library, thick enough to see its shape.

![Arrow tips at 2pt, app vs LaTeX](docs/latex-parity/tip_w2.png)

**Symbols: 100 % within 0.5 mm.** Every library symbol lands on the same pixels.

![Electrical symbols, app vs LaTeX](docs/latex-parity/sym_elec.png)

**Chemistry: 100 % within 0.5 mm.** Bond angles, double bonds and atom labels coincide.

![chemfig acetic acid and aspirin, app vs LaTeX](docs/latex-parity/blk_chem.png)

## Quirks you may notice

### Everywhere

- **Fonts.** The canvas typesets maths with KaTeX/Temml in Latin Modern-like fonts. LaTeX uses Computer
  Modern, or whatever your preamble loads. Letter shapes are near-identical, but the canvas renders them
  slightly heavier. The canvas sets text and maths (with either renderer) as wide as LaTeX does: TeX's interword
  space (and the extra space after a sentence's `.`, `?`, `!` or `:`), each size in TeX's own design (`\small` is
  cmr9 and cmmi9, with 6pt and 5pt scripts; `\large` is cmr12 with 8pt and 6pt scripts), and the maths spacing of
  each size. Maths is kerned as TeX kerns it (`\mathrm{AV}`, `$df$`, `$V,W$`), and what LaTeX puts together of two or
  more symbols (`\iint`, `\longrightarrow`, `\bowtie`, `\models`, `\notin`, `\doteq`, `\ldots`, `\ddots`) is put
  together the same way, so it is as wide, tall and deep as LaTeX's; `\big`…`\Bigg` and `\left…\right` grow with the
  text size as amsmath's do. What is left: no ligatures are formed in maths (`\mathrm{ff}` is 0.3pt wide). Below 10pt, large operators and big
  delimiters keep the 10pt shapes (a `\tiny` sum runs 2% narrow, a `\tiny` `\binom` up to 6%; their heights and depths
  match), as do `\mapsto`, `\hookrightarrow` and `\cong`, which KaTeX draws whole, and `\mathsf`. latexsym's `\Join` is
  drawn as `\bowtie`, `\surd` sits on the baseline where TeX centres it on the axis, `\xrightarrow` runs 0.6pt
  wide, and mathtools' centred colons (`\coloneqq`) are drawn centred in a box as tall as the plain colon's.
- **Times and Palatino maths.** KaTeX draws them in newtx's and newpx's own glyphs, with the packages' sizes,
  designs, italic corrections, kerns, radicals and delimiters, and the commands TeX builds from two glyphs (`\mapsto`,
  `\longrightarrow`, `\neq`) built the same way. In an overlay of 166 formulas against pdfLaTeX at 1000 dpi, 99.2 %
  (Times) and 99.0 % (Palatino) of the ink lies within 0.08 mm of the other's (Computer Modern: 98.7 %). What is
  left: wide accents (`\widehat`, `\widetilde`) and horizontal braces (`\overbrace`, `\underbrace`) keep Computer
  Modern's shapes, `\mathscr` isn't rsfs, `\boldsymbol{\Gamma}` and `\mathbf{\Gamma}` share one glyph where the
  packages have two, and the packages' `\iiiint` and `\idotsint` aren't drawn (an error). Sans maths (newtxsf) is
  drawn by Temml from one design, scaled to each size.
- **CMYK colour names.** xcolor defines `cyan`, `magenta` and `yellow` as CMYK colours, so a PDF viewer shows
  them as print colours (cyan comes out a deeper blue). The canvas shows the screen colours. Load
  `\usepackage[rgb]{xcolor}` (or pass `rgb` to the document class) if they must look the same.
- **Your preamble wins.** If your document loads another font package (`times`, `libertine`, `fourier`…) or
  changes `\tikzset` defaults, LaTeX follows your document, not the canvas.
- **Packages.** The first lines of every export list what it needs (`% Requires: \usepackage{tikz}
  \usetikzlibrary{...}`). Copy them into your preamble. Older TeX distributions may lack `quantikz2`,
  `tikz-timing`, `chemfig` 1.6, `zx-calculus`, `tikz-chemlab` or `tikz-network`. Update TeX Live, or use
  Overleaf, which is current.
- **Wrapped text.** A text box with a fixed width breaks lines with LaTeX's own rules. The words per line can
  differ from the canvas in a long paragraph.

### Fills

- **Pattern position.** Lines, Hatch, Dots and Bricks have the same spacing and line width in LaTeX, but
  TikZ lines its pattern tiles up with the page corner, so the stripes or dots can be shifted inside the
  shape (the patterns figure scores 75.6 % within 0.5 mm and 100 % within 1 mm for that reason). The canvas
  can't predict where your page puts the picture.
- **Translucent symbols** (library symbols, balls, dots and text with opacity) still fade fill and outline
  separately in LaTeX, so overlaps look slightly darker.

### Plots (pgfplots)

- **3D plots:** axis-label positions were tuned at the default view (25°/30°). At other view angles a label
  can sit up to about 1 mm from where pgfplots puts it.
- **Light grid lines** are drawn by both, but pgfplots' grey comes out a shade different from the canvas's.

### Blocks

- **Quantum circuits (quantikz):** classical double wires show a clearer gap on the canvas. Loading
  `quantikz2` also restyles `tikz-cd` arrows, so put quantum and commutative diagrams in separate documents
  (or separate `standalone` files) if both must look exactly like the canvas.
- **Trees (forest):** `tier`, `fit`, `calign` variants and growth at angles other than multiples of 90° are approximate on the canvas
  (LaTeX still applies them).
- **Bloch sphere:** the ball shading darkens a little sooner at the upper-left rim.
- **Timing diagrams:** timing options the canvas doesn't model are kept in the code, so LaTeX still applies
  them, but the canvas doesn't preview them.
- **Chemistry:** submolecules (`\definesubmol`), `\chemmove` arrows and other code the canvas can't draw stay
  in the export, so LaTeX draws them even though the canvas doesn't.
- **Chemistry laboratory:** bubbles and filings use pgfmath's random numbers, so they are scattered
  differently in the PDF.
- **Feynman diagrams** placed by hand (the editor's vertices) build with pdflatex and match. Automatic layout
  (`\feynmandiagram`, `\diagram*`) needs **LuaLaTeX**, and the canvas doesn't draw it. Give the vertices
  positions to see them on the canvas.
- **Automata and 3D geometry:** extra TikZ in the block source is passed through untouched.

### Documents (Page mode)

- Cross-references, the contents list and citations need **two compiles**, as with any LaTeX document.
- Page breaks are LaTeX's own and may fall in a different place from the canvas preview.

## Reproduce it

The harness is in [docs/latex-parity/tools/](docs/latex-parity/tools/):

- `parity_server.py <site dir> <scratch dir> <port>` serves the built app (`dist/` after `npm run build`)
  and compiles what the page posts.
- `harness.js` composes the three panels, `scenes.js` and `scenes-kit.js` hold the test figures.
- `cdp.mjs` drives a headless Chrome (started with `--remote-debugging-port`) on that page:
  `CDP=<port> node cdp.mjs run blk_qc blk_forest …`.
- `match.py <figure.cmp.png …>` prints the scores at 0, 0.2, 0.5 and 1 mm.
- Figures with pictures (`img_png`, `img_jpg`, `img_svg`, `img_rot`): `harness.js` sends the files the .zip would carry (each picture, and for an SVG the PDF in `svg-inkscape/`) to the server before compiling, so LaTeX sees what a downloaded .zip holds. The pictures land on the same pixels as the canvas; only the anti-aliasing at their edges differs.

The other comparisons on this page:

- `npm run test:import-parity`: the 92 import fixtures.
- `node tests/chemlab-parity.mjs` (`--report-only` to write the evidence without failing): tikz-chemlab.
- `node scripts/network-parity.mjs`: the tikz-network manual's examples (offline; needs `ext/tikz-network-manual/`).
- `node scripts/snippets/compare.mjs --split heldout`: the held-out snippet corpus (offline; needs `ext/snippets/`
  and Docker, see [scripts/snippets/README.md](scripts/snippets/README.md)).

Between measurement rounds, `node tests/run.mjs` guards the same figures: it keeps each one's exported TikZ
as a golden file (so any change to an export shows as a diff), compiles every export with pdflatex, checks
that each re-imports and exports again byte for byte, and runs the LaTeX checks (`TD.lint`) over them.
A change that leaves those golden files untouched cannot move the scores above.
