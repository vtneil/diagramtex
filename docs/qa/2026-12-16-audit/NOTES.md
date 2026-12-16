# Behavioral Bug Audit — DiagramTeX (2026-12-16)

Static & code-path behavioral audit at commit `db5c5bb` (`v1.64.5`) across five areas:

1. Core application state, undo/redo, Document mode, Beamer slide steps, clipboard & export orchestration (`src/application/`, `src/core/`, `src/domain/steps.ts`, `src/platform/`)
2. Plots, data files, PGFPlots import, group plots, palettes & TikZ figure export (`src/domain/plots.ts`, `src/domain/plot-data.ts`, `src/domain/plot-parts.ts`, `src/domain/pgfplots-import.ts`, `src/domain/panels.ts`, `src/ui/models/plots.ts`)
3. TikZ/LaTeX import, shapes/transforms, text/math rendering & linter (`src/domain/tikzimport.ts`, `src/domain/pastein.ts`, `src/domain/rotate.ts`, `src/domain/texlint.ts`)
4. UI shell, panels, services & `@diagramtex/kit` (`src/ui/`, `packages/kit/src/`)
5. Specialized block editors, domain models & Table workspace (`src/editors/`, `src/domain/`, `src/domain/table/`)

All 37 findings below were verified directly against source lines.

---

## Summary

| Severity | Count | Focus |
| --- | ---: | --- |
| **Critical** | 1 | Infinite loop freezing the browser tab on `factorial(Infinity)` in `pgfEval` |
| **High** | 9 | Broken keyboard controls in all 18 block editors, cross-mode undo clobbering macros/styles/boundary, uncompilable Beamer/Quantikz LaTeX, broken `\foreach` evaluate, `Infinity` SVG on log stacked bars, `error bars/.cd` option leak, Table MathLive paste hijack |
| **Medium** | 18 | Group drag moving locked/hidden/off-step shapes, hidden shapes inflating `docToLatex` sizing & `Ctrl+C`, PDF Type 2 gradient domain, log `xbar`/`logTicks`/groupplot/`cellsOf` bugs, TikZ quotes/font/elbow-rotate/`texlint` bugs, Quantikz caret jump, dialog focus trap, Table border/`siunitx`, `\\%` comment stripping across 9 parsers, Graph `label=` with `:` |
| **Low** | 9 | Colour picker `#rrggbbaa` truncation, Table formula-bar `Escape` persistence, CircuiTikZ split-wire option duplication, mirrored rotated arc, `texlint` `\$`, `pasteIn` multi-formula prose, stale sideways-bar categories, bar error-bar colour re-import, groupplot panel grid fallback |

---

## Critical

### 1. Infinite loop / browser hang in `pgfEval` on `factorial(Infinity)` (or huge numbers)
- **Location:** `src/domain/tikzimport.ts:40`
- **Root Cause:** `PGF_FN.factorial` is implemented as `let r = 1; for (let i = 2; i <= a; i++) r *= i; return r;`. When `a` is `Infinity` (e.g. from `(1/0)!` or `(10^309)!`), `i <= Infinity` is always true and the loop never terminates. Even for large finite `a` (e.g. `1e9!`), `r` overflows to `Infinity` at `i = 171` while the loop continues spinning for `a` iterations.
- **Repro:** Import `\begin{tikzpicture}\draw (0,0) -- ({(1/0)!}, 0);\end{tikzpicture}` (or evaluate `(1/0)!` via `TD.pgfEval`). The browser tab hangs indefinitely.
- **Suggested Fix:** Guard `if (!Number.isFinite(a) || a > 170) return a < 0 || Number.isNaN(a) ? NaN : Infinity;` (and `if (a < 0) return NaN;`) before the loop.

---

## High

### 2. `editorKeys()` calls `e.stopPropagation()` in window capture phase, breaking keyboard controls in all 18 block editors
- **Location:** `src/editors/editor-keys.ts:39-50`, `packages/kit/src/services/selectmenu.svelte.ts:163-190`, `src/editors/cfeditor.ts:1825-1834, 1910`, and 15 editors' `props` keydown listeners (`bfeditor.ts:1263`, `cdeditor.ts:858`, `cfeditor.ts:1766`, `cleditor.ts:932`, `fsmeditor.ts:654`, `fyeditor.ts:576`, `g3editor.ts:1212`, `grapheditor.ts:947`, `kmeditor.ts:475`, `networkeditor.ts:1360`, `phyeditor.ts:688`, `tmeditor.ts:1056`, `umleditor.ts:949`, `umlsdeditor.ts:657`, `zxeditor.ts:747`)
- **Root Cause:** Every block editor registers `window.addEventListener('keydown', ..., true)` in the capture phase and delegates to `editorKeys()`. Line 41 calls `e.stopPropagation()` *before* checking `inField` (line 50) or whether the key is handled, preventing the event from reaching `document` or any element inside the editor DOM.
- **Repro:**
  1. In any of the 18 block editors, focus a `<select>` in the properties panel and press `Space`, `Enter`, or `ArrowDown` — `SelectMenu` never opens, and if opened by mouse, Arrow/Enter/type-ahead keys do nothing.
  2. In any of the 15 editors listed above, focus a text/number `<input>` in the properties panel and press `Enter` — the `props` keydown handler never runs, so the input does not blur/commit.
  3. In the ChemFig editor, focus a grid-style button (`[data-grid-style]`) and press Arrow keys, `Home`, `End`, or `Space` — the button's listener never runs, and `Space` activates canvas pan mode instead.
- **Suggested Fix:** Do not call `e.stopPropagation()` in window capture phase for keys that belong to form fields, `SelectMenu`, or focused interactive controls; only stop propagation after matching an editor shortcut (or attach the editor's shortcut handler in the bubble phase / check target controls first).

### 3. Undoing a page-setting change in Document mode silently destroys Macros, Named Styles, and Page Boundary edited in Diagram mode
- **Location:** `src/application/doc-history.ts:103-104`, `src/application/docview.ts:952-975`
- **Root Cause:** `createDocHistory()` uses `takeFields(b, from, to)` (lines 83–88) on diagram blocks so undoing a document step preserves canvas edits. For `d.page`, however, `apply()` overwrites the entire object (`d.page = JSON.parse(p)`). Because `page.macros`, `page.styles`, and `page.boundary` live on `d.page` and are edited from Diagram mode via `documentHistory`, any prior `doc-history` step holds a stale `d.page` snapshot without those later additions. Additionally, `docview.ts:applyUndo()` does not call `syncNamed()`, leaving shapes with dangling `s.style` references.
- **Repro:** In a Classic file, toggle a page setting in Document view (e.g. "Numbered sections") → switch to Diagram view and add a macro (`page.macros`), create a Named Style (`page.styles`), or toggle Page Boundary → return to Document view and press `Ctrl/Cmd+Z`. All macros, named styles, and page boundary changes are silently wiped out.
- **Suggested Fix:** Apply `takeFields(d.page, JSON.parse(otherPage), JSON.parse(p))` (merging only the `d.page` fields that actually changed in the document step) and call `syncNamed()` in `applyUndo()`.

### 4. Per-diagram history cache (`historyMark`) ignores `state.doc.page`, so undoing in another diagram clobbers macros/styles/boundary
- **Location:** `src/application/app.ts:699-714`
- **Root Cause:** `historyMark()` hashes only `state.doc.sheet` or `state.doc.blocks[state.doc.active]`, omitting `state.doc.page`. Yet `createDocumentHistory` (`src/core/history.ts:45-50, 138-149`) records and restores `page.macros`, `page.styles`, and `page.boundary`.
- **Repro:** In a Classic file with two diagrams, add macro `\R` in Diagram 1 → switch to Diagram 2 (or Document view) and add macro `\C` (or a Named Style) → switch back to Diagram 1 (`takeHistory()` restores Diagram 1's old undo stack because `blocks[0]` is unchanged) → press `Ctrl/Cmd+Z`. `page.macros` reverts to `null`, silently deleting `\C`.
- **Suggested Fix:** Include `state.doc.page` (or `page.macros`, `page.styles`, `page.boundary`) in `historyMark()`, or invalidate cached histories for the same document whenever `state.doc.page` changes.

### 5. `plainSteps()` omits `\invisible`, `\temporal`, and `invisibleenv` and corrupts `\alt<...>{A}{B}`
- **Location:** `src/domain/steps.ts:81-92`
- **Root Cause:** `USED` (line 81) checks for `invisible`, `temporal`, and `invisibleenv`, so `hasOverlays()` returns `true` for them. However, `plainSteps()` only strips `visible|uncover|only|onslide|alt` and `(visible|uncover|only)env`. Thus `\invisible<...>`, `\temporal<...>`, and `\begin{invisibleenv}...\end{invisibleenv}` remain verbatim in non-Beamer exports, while stripping `\alt<2>` from `\alt<2>{A}{B}` leaves `{A}{B}` (emitting both alternatives simultaneously).
- **Repro:** Import a Beamer TikZ picture containing `\invisible<2>{...}`, `\begin{invisibleenv}<2>...\end{invisibleenv}`, `\temporal<2>{A}{B}{C}`, or `\alt<2>{A}{B}` (kept as raw TikZ), then export to non-Beamer LaTeX (Document, Page, or TikZ with Slide steps off). Compiling fails with `Undefined control sequence` / `Environment invisibleenv undefined`, or renders both `\alt` branches.
- **Suggested Fix:** Handle `\invisible`, `invisibleenv`, `\alt` (keep first or last branch with balanced brace scanning), and `\temporal` (keep one branch) in `plainSteps()`.

### 6. `\foreach` `[evaluate=\x]` and `[evaluate=\x as \x using ...]` are silently ignored when overwriting a loop variable
- **Location:** `src/domain/tikzimport.ts:2865-2883`
- **Root Cause:** In `expandForeach`, `f.vars.forEach(...)` (lines 2865–2869) substitutes every loop variable `nm` into `body` *before* evaluating the `evaluate=` assignments (lines 2876–2883). When an `evaluate` clause targets a loop variable itself (explicitly intended per the comment on line 2877: `\x on its own works \x itself out`), `put(nm, ...)` finds no remaining `nm` tokens in `body`, while `P.macros.set(...)` *does* update it (so `remember=` sees the evaluated value while `body` uses the unevaluated one).
- **Repro:**
  - Import `\begin{tikzpicture}\foreach \x [evaluate=\x as \x using \x*2] in {1,2,3} {\draw (\x,0) circle (0.1);}\end{tikzpicture}` → circles are drawn at `x = 1, 2, 3` instead of `2, 4, 6`.
  - Import `\begin{tikzpicture}\foreach \x [evaluate=\x] in {1+1, 2+2} {\node at (\x,0) {\x};}\end{tikzpicture}` → labels render as `{1+1}` and `{2+2}` instead of `2` and `4`.
- **Suggested Fix:** Populate `P.macros` with the raw loop variables and `count`/`remember` values first, run all `evaluate=` assignments (updating `P.macros`), and substitute all variables into `body` afterwards.

### 7. Stacked bars (and stacked areas with zero base) on logarithmic axes produce `Infinity` SVG coordinates
- **Location:** `src/domain/plots.ts:978, 1002, 1031`
- **Root Cause:** `stackSeries()` (`src/domain/plots.ts:547-548`) sets `base[j] = 0` for the first stacked series (and whenever prior stacked values sum to `0`). In `render2d()`, stacked bars compute `f0 = r.base ? (across ? mx : my)(r.base[k]) : across ? floorX : floor` (line 1002) without checking `r.first` or `r.base[k] <= 0`. On a log axis, `Math.log10(0)` returns `-Infinity`, emitting `<rect ... height="Infinity"/>` (or `x="-Infinity" width="Infinity"`). `values()` (line 978) and stacked `area` (line 1031) hit the same `Infinity` when `r.base[k] <= 0`.
- **Repro:** Create a 2D plot with two bar series, enable **Stacked**, and set **Axis scale** to **Log y** (or **Sideways** + **Log x**). The first stacked bar series vanishes completely (invalid `Infinity` SVG rect) and **Show values** places labels at `Infinity`.
- **Suggested Fix:** Fall back to `floor` / `floorX` whenever `r.first` is true or `(across ? xl : yl) && r.base[k] <= 0` in bar rects, stacked value labels, and stacked areas.

### 8. `error bars/.cd` in PGFPlots import leaks into `every axis plot post` (e.g. `no marks`) and subsequent plot options
- **Location:** `src/domain/pgfplots-import.ts:494, 696, 744, 760-764`
- **Root Cause:** `fromAxis()` concatenates `[...onAxis, ...cycle, ...everyPre, ...p.opts, ...everyPost]` into a single flat `list` (line 744) and iterates with one `let dir = ''` state (lines 760–764). When `error bars/.cd` appears in `p.opts` (including DiagramTeX's own `errorOpts()` export), `dir` remains `'error bars'` into `everyPost` (which carries `mark=none` from axis-level `no marks`/`no markers` and `every axis plot post`). Those keys are routed to `errorKey()`, ignored, and pushed into `ser.opts` as invalid `error bars/mark={none}`. Similarly, `error bars/.cd` in `every axis plot/.append style` swallows all of `p.opts`, and `error bars/.cd` on `\begin{axis}[...]` (line 494) fails to forward subsequent error-bar keys into `onAxis`.
- **Repro:** Import `\begin{axis}[no marks]\addplot[blue, error bars/.cd, y dir=both, y fixed=0.5] coordinates {(0,1) (1,2)};\end{axis}`. `no marks` is ignored and exported LaTeX contains `error bars/mark={none}`.
- **Suggested Fix:** Reset `dir = ''` at the boundary of each option source (`onAxis`, `cycle`, `everyPre`, `p.opts`, `everyPost`) rather than concatenating them into a single flat array, and track `dir` when forwarding axis-level error-bar options.

### 9. Pasting into a Table cell in MathLive mode is hijacked by the grid paste handler
- **Location:** `src/ui/services/table.ts:354-370, 1181-1191`
- **Root Cause:** `startEdit()` mounts the MathLive popup (`.td-pop-ml` containing `<math-field>`) inside `.tb-gridwrap`. While the grid's `keydown` (L1130), `copy` (L1166), and `cut` (L1173) handlers all guard on `|| editing`, the document-level `paste` listener (L1181–1191) omits `if (editing) return;`. Because `.td-pop-ml` is not `.tb-edit`, sits inside `.tb-gridwrap`, and `<math-field>` is a custom element, the target guard fails; the handler calls `e.preventDefault()` and runs `pasteData(...)` on the underlying grid.
- **Repro:** Set Text input to MathLive, open Table mode, double-click a cell to open the MathLive popup, and press `Ctrl/Cmd+V`. Nothing pastes into MathLive; clipboard contents paste directly into the table grid behind it.
- **Suggested Fix:** Add `if (editing) return;` (and `.td-pop-ml, math-field` to the selector guard) in the document `paste` listener.

### 10. Quantum editor (`qceditor.ts`) rewrites `\&` to `&` while keeping `[ampersand replacement=\&]`, producing uncompilable LaTeX
- **Location:** `src/editors/qceditor.ts:178-181, 212-218` (contrast with `src/domain/quantum.ts:867-869`, `src/editors/cdeditor.ts:89-90, 136`, `src/editors/zxeditor.ts:107`)
- **Root Cause:** `load(src)` calls `Q.grid(inner)` without passing `env` and does not store `g.amp`. `codeOf(M)` (line 215) unconditionally joins cells with `' & '` even though `M.env` retains `ampersand replacement=\&` (line 217).
- **Repro:** Open a Quantum circuit with `\begin{quantikz}[ampersand replacement=\&]` using `\&` separators, make any visual edit, and export/compile. The output keeps `[ampersand replacement=\&]` with bare `&` separators, failing LaTeX compilation.
- **Suggested Fix:** Pass `env` to `Q.grid(inner, env)`, store `amp: g.amp` on `M`, and join cells with ` \` ${M.amp || '&'} \` ` in `codeOf(M)`.

---

## Medium

### 11. Dragging an unlocked member of a group moves locked, hidden, and off-step members of that group
- **Location:** `src/application/app.ts:3110-3124` (`groupIds` at `4704-4707`)
- **Root Cause:** On `pointerdown`, clicking an unlocked group member sets `state.sel = new Set(grp)` where `groupIds(hitId)` returns all members without checking `pickable()`. Lines 3120–3121 snapshot `drag.orig` from `selected()` *before* `renderOverlay()` calls `pruneSel()` on line 3124. Although `state.sel` is pruned, `drag.orig` retains the locked/hidden/off-step IDs and `pointermove` translates and commits them.
- **Repro:** Group two shapes (`Ctrl/Cmd+G`), lock or hide one member (or assign it to Beamer step 2 while viewing step 1), then drag the unlocked/visible member. The locked/hidden/off-step shape moves with it.
- **Suggested Fix:** Filter `groupIds(hitId)` through `pickable()` (or call `pruneSel()` before constructing `drag.orig`).

### 12. `docToLatex()` measures hidden shapes in `diagramSizeCm()`, scaling small visible diagrams up to full `\linewidth` (and emitting empty `tikzpicture`s)
- **Location:** `src/application/docview.ts:333-353` (also `renderSettings()` at `907`)
- **Root Cause:** Line 341 filters `!s.hidden` for `TD.tikzWhole`, but line 346 passes unfiltered `b.shapes` to `diagramSizeCm(b.shapes)`. When a hidden shape is wider than `\linewidth`, `fit < 1` triggers `\resizebox{\linewidth}{!}{\usebox{\dtxbox}}` around the small visible diagram, scaling it *up* to full page width. Line 333 also checks `b.shapes.length` instead of visible shapes, emitting an empty `tikzpicture` when all shapes are hidden.
- **Repro:** In a Classic document diagram, draw a 2 cm circle and a 30 cm wide rectangle, hide the rectangle in Layers, and export Document LaTeX. The 2 cm circle is wrapped in `\resizebox{\linewidth}{!}`.
- **Suggested Fix:** Filter `const vis = (b.shapes || []).filter((s: any) => !s.hidden);` at line 333, return early if `!vis.length`, and pass `vis` to `diagramSizeCm(vis)`.

### 13. `Ctrl+C` with nothing selected copies hidden, locked, and off-step shapes, and `Ctrl+V` pastes them still hidden/locked
- **Location:** `src/application/app.ts:4413-4424, 4380-4394, 4663`
- **Root Cause:** When `state.sel.size === 0`, `copyCode()` uses unfiltered `shapes()`, storing clones with `hidden: true` / `locked: true` in the clipboard. `paste()` inserts them still hidden/locked and `pruneSel()` silently deselects them.
- **Repro:** Hide or lock a shape, click empty canvas to deselect, press `Ctrl/Cmd+C` then `Ctrl/Cmd+V`. Hidden/locked duplicates are silently added to the Layers list.
- **Suggested Fix:** Filter `shapes()` by `pickable()` (or `!s.hidden && !s.locked` and on-step) when copying with no selection.

### 14. `svgVectorPdf()` writes an invalid PDF Type 2 shading `/Domain` for 2-stop gradients with offsets not at `0` and `1`
- **Location:** `src/platform/svgpdf.ts:221-242`
- **Root Cause:** For a 2-stop gradient (`fns.length === 1`) with stops `[a, b]` (e.g. `0.2` and `0.8`), `shading()` already interpolates `/Coords` to `p(0.2)..p(0.8)`, but also rewrites the Type 2 function's `/Domain [0 1]` to `/Domain [0.2 0.8]`. Per ISO 32000-1 §7.10.3, a Type 2 function computes `C0 + x^N (C1 - C0)` directly on `x` without normalizing `x` from `/Domain` to `[0, 1]`, producing `0.8*C0 + 0.2*C1` to `0.2*C0 + 0.8*C1` instead of `C0` to `C1`.
- **Repro:** Insert an SVG with a 2-stop linear/radial gradient at `offset="20%"` and `offset="80%"` and export as LaTeX `.zip` (SVG as PDF) or compile in-browser. The gradient colors are washed out.
- **Suggested Fix:** When `fns.length === 1`, keep both the shading `/Domain` and Type 2 function `/Domain` as `[0 1]` (since `/Coords` already spans `p(domain[0])..p(domain[1])`).

### 15. Horizontal bars (`xbar`) on a logarithmic x-axis omit `log origin=infty` in LaTeX export
- **Location:** `src/domain/plots.ts:1394` (vs. `src/domain/plots.ts:945`)
- **Root Cause:** `render2d()` draws `xbar` on a log x-axis from `floorX = mx(L.xmin)` (matching `log origin=infty`), but `axisCode()` only emits `log origin=infty` when `yl` is true, omitting the `xl && s.series.some(isAcross)` case.
- **Repro:** Create a bar plot with values `0.01, 0.1, 10, 100`, switch **Bars** to **Sideways**, and set **Axis scale** to **Log x**. Canvas draws all bars rightwards from `0.01`, while compiled LaTeX uses pgfplots' default `log origin=0` (`x = 1`), drawing `0.01` and `0.1` backwards to the left.
- **Suggested Fix:** Emit `log origin=infty` when `(yl && s.series.some((q) => (q.kind === 'bar' && !isAcross(q)) || q.kind === 'area')) || (xl && s.series.some((q) => q.kind === 'bar' && isAcross(q)))`.

### 16. `fromGroup()` throws on `columns=0`/`rows=0` and propagates `NaN` panel positions when `horizontal sep`/`vertical sep` is unparsed
- **Location:** `src/domain/pgfplots-import.ts:1317-1322, 1345, 1361-1362`
- **Root Cause:**
  1. Line 1345 indexes `parts[cols * rows - 1]`; when `cols * rows === 0` (`group size=0 by 2`), `last` is `undefined` and `last.body += ...` throws `TypeError`.
  2. Lines 1321–1322 assign `lenPx(...)` to `hsep`/`vsep` without falling back to `PX` when `lenPx` returns `NaN` (e.g. `horizontal sep=0.05\textwidth` without a known document class), propagating `NaN` into panel `x`/`y` on lines 1361–1362.
- **Repro:** Import a `groupplot` with `group size=0 by 1` and `\nextgroupplot` (uncaught `TypeError`), or with `horizontal sep=0.05\textwidth` (panel 2+ vanish with `x = NaN`).
- **Suggested Fix:** Clamp `cols = Math.max(1, cols); rows = Math.max(1, rows);` and fall back to default `PX` when `!isFinite(hsep)` / `!isFinite(vsep)`.

### 17. `logTicks()` miscalculates exact negative integer decade bounds (`floorAt(-2) === -3`)
- **Location:** `src/domain/plot-parts.ts:144` (used by `src/domain/plots.ts:187, 886`)
- **Root Cause:** `floorAt = (v: number) => Math.trunc(v) - (v < 0 ? 1 : 0)` returns `v - 1` instead of `v` for exact negative integers (e.g. `floorAt(-2) === -3`). For `0.01..0.1` (`lo = -2, hi = -1`), `from = -3` causes `end < from + 2 * st` to be false, skipping fractional-decade ticks; for multi-decade ranges with `step >= 2` (e.g. `1e-6..100`), ticks shift off by a decade (`10^-5, 10^-3, ...` instead of `10^-6, 10^-4, ...`).
- **Repro:** Set a Log y plot to `ymin = 0.01, ymax = 0.1` (shows only 2 ticks vs. 6 for `10..100`) or `ymin = 1e-6, ymax = 100` on a compact plot.
- **Suggested Fix:** Use `Math.floor(v)` (with small epsilon tolerance if needed, e.g. `Math.floor(v + 1e-9)`).

### 18. Space-separated data files (`.dat`/`.txt`) with a comma/semicolon in a header or European decimal commas fail to parse for plots
- **Location:** `src/domain/table/import.ts:992-996` (called by `src/domain/plot-data.ts:29`)
- **Root Cause:** `cellsOf()` only splits on whitespace when `!head.some((l) => /[,;\t]/.test(l))`. If any of the first 20 lines contains a comma or semicolon (e.g. a header `Run, 1` or European decimals `0,5 1,2`), it falls through to `parseDelimited(..., guessDelimiter(...))`, which only tests `['\t', ',', ';', '|']` and defaults to `','`.
- **Repro:** Drop a space-separated `.dat`/`.txt` file containing European decimals (`0,5 1,2`) or a comma in the header line onto a plot. It fails with *"No numbers to plot"* or plots mangled values.
- **Suggested Fix:** Detect whitespace-delimited tables when the majority of data rows have consistent whitespace-separated column counts and no consistent `,`/`;`/`\t` delimiter across rows.

### 19. TikZ `quotes` library edge labels truncate at escaped double quotes (`\"` umlauts)
- **Location:** `src/domain/tikzimport.ts:1037`
- **Root Cause:** In `edgeQuotes()`, the comma-splitting loop (lines 1022–1030) skips backslash-escaped characters, keeping `"Schr\"odinger"` intact, but line 1037 finds the closing quote with `it.indexOf('"', 1)`, which stops at the `"` inside `\"o`, truncating the label to `Schr\` and turning `odinger"` into an option.
- **Repro:** Import `\begin{tikzpicture}\draw (0,0) to["Schr\"odinger"] (3,0);\end{tikzpicture}`.
- **Suggested Fix:** Scan for the first unescaped `"` (skipping `\"` / `\\` pairs) instead of `indexOf('"', 1)`.

### 20. Rotating a scaled elbow connector (`objectScale !== 1`) double-scales its middle segment
- **Location:** `src/domain/rotate.ts:129-132`
- **Root Cause:** `t.handles(s)` (line 129) returns the *scaled* mid-handle `mh` (wrapped by `src/domain/scale.ts:72-82`), whereas line 131 rotates the *unscaled* endpoints `t.pts`. Line 132 rotates the scaled `mh` and writes it into unscaled `s.mc` via `TD.placeElbowMid`, causing `s.mc` to be scaled a second time when rendered.
- **Repro:** Create an elbow connector with an offset middle segment, set `objectScale = 2`, and rotate 90°. The middle segment jumps far away from the rotated position.
- **Suggested Fix:** Convert `mh` back to unscaled coordinates before rotating and passing to `TD.placeElbowMid` (or compute the unscaled midpoint handle directly).

### 21. `texlint.ts` ignores `\usepgfplotslibrary{...}` in whole documents, causing false-positive warnings on valid pgfplots documents
- **Location:** `src/domain/texlint.ts:139`
- **Root Cause:** When linting a whole document (`whole === true`), line 139 populates `libs` only from `\usetikzlibrary{...}` and never scans `\usepgfplotslibrary{...}`. `LIBS` (lines 51–59) checks for `pgfplots.groupplots`, `pgfplots.fillbetween`, `pgfplots.polar`, etc. — which DiagramTeX itself exports via `\usepgfplotslibrary{...}` (`src/domain/shapes.ts:2322`).
- **Repro:** Run `TD.lint` on a valid document with `\usepackage{pgfplots}\usepgfplotslibrary{groupplots}` and `\begin{groupplot}...\end{groupplot}`. It falsely warns `needs \usetikzlibrary{pgfplots.groupplots}`.
- **Suggested Fix:** Also scan `\usepgfplotslibrary{...}` and add both `lib` and `pgfplots.${lib}` to `libs`.

### 22. `fontStyle()` in `tikzimport.ts` ignores `\bf`, `\it`, `\sf`, `\tt`, `\rm` and font-reset commands while `unknownKeys()` accepts them as native
- **Location:** `src/domain/tikzimport.ts:771-781` vs. `src/domain/tikzimport.ts:2630`
- **Root Cause:** `unknownKeys()` whitelists `\bf`, `\it`, `\sf`, `\tt`, `\rm`, `\mdseries`, `\upshape`, and `\normalfont` inside `font=...`, importing such nodes as native editable text. `fontStyle()`, however, only checks `\bfseries`/`\textbf`, `\itshape`/`\textit`, and `\rmfamily`/`\sffamily`/`\ttfamily`, silently dropping `\bf`/`\it`/`\sf`/`\tt`/`\rm` and never resetting inherited scope styles on `\mdseries`/`\upshape`/`\normalfont`.
- **Repro:** Import `\node[font=\bf\sf] at (0,0) {Hello};` (bold and sans-serif dropped) or `\begin{scope}[font=\bfseries]\node[font=\normalfont] at (0,0) {Plain};\end{scope}` (stays bold).
- **Suggested Fix:** Handle `\bf`, `\it`, `\sf`, `\tt`, `\rm`, `\mdseries`, `\upshape`, and `\normalfont` in `fontStyle()`.

### 23. Quantikz autocomplete places caret before the backslash for 8 commands without a `|` placeholder
- **Location:** `src/ui/services/texcomplete.svelte.ts:117-139, 155-158, 363-365`
- **Root Cause:** When initializing `QC` at lines 155–158, `c.after = c.ins.length - c.ins.indexOf('|') - 1` does not check for `indexOf('|') === -1` (unlike the main `C` list at line 98). For the 8 entries without `|` (`\control{}`, `\ocontrol{}`, `\targ{}`, `\targX{}`, `\meter{}`, `\qw`, `\cw`, `\ground{}`), `c.after` equals `c.ins.length`, moving the caret back before the `\`.
- **Repro:** In a Quantum Circuit code pane, type `\targ` or `\qw` and accept autocomplete. Caret lands at `|\targ{}` instead of `\targ{}|`.
- **Suggested Fix:** Compute `const m = c.ins.indexOf('|'); c.after = m >= 0 ? c.ins.length - m - 1 : 0;`.

### 24. Clicking non-interactive content inside `openDialog` or Welcome Tour breaks focus trap and `Escape`/`Enter`/arrow handling
- **Location:** `packages/kit/src/services/dialog.ts:83-104`, `src/ui/services/tour.svelte.ts:73-85`
- **Root Cause:** Both attach `keydown` to `root` and only call `e.preventDefault()` on `pointerdown`/`mousedown` when `e.target === root` (the backdrop scrim). Neither `root` nor `.tdd-box` has `tabindex="-1"`. Clicking a heading, paragraph, or padding inside the modal blurs focus to `document.body`, so `root`'s `keydown` handler stops receiving `Escape`, `Enter`, arrows, and `Tab`.
- **Repro:** Open any kit dialog or Welcome Tour, click once on the title or body text, then press `Escape`, `Enter`, or `Tab`. `Escape` leaks to the app behind the dialog, `Enter` does nothing, and `Tab` escapes into the background page.
- **Suggested Fix:** Give `.tdd-box` (or `root`) `tabindex="-1"` and/or listen for modal `Escape`/`Tab` on `document` in capture phase while the dialog/tour is open (matching `command-palette.svelte.ts`).

### 25. Table LaTeX export emits raw `siunitx` number syntax inside a text-mode `\multicolumn{1}{|c|}{...}` cell
- **Location:** `src/domain/table/latex.ts:241-242, 320, 332-334`
- **Root Cause:** For a single-column cell in an `S` column whose vertical rules differ from the column's majority (`!sameRules`), `cellSpec()` returns `${left}c${right}` (text-mode `c`), yet line 320 calls `content(..., !!nums[c] && cs === 1)` with `inS = true`, emitting raw `siunitx` syntax (e.g. `1.23e-4` or `1.23(4)`) inside `\multicolumn{1}{|c|}{1.23e-4}`.
- **Repro:** Create a table with an `S`-aligned numeric column containing `1.23e-4`, toggle a vertical border on one body cell, and export LaTeX. It renders literally as ASCII `1.23e-4` and loses decimal alignment.
- **Suggested Fix:** Use `S` (not `c`) in `cellSpec()` for single-column numeric cells in an `S` column, or pass `inS = false` when `cellSpec()` falls back to a text-mode column.

### 26. Table row/column deletion and insertion at the end of custom-bordered tables wipes out or misplaces outer borders
- **Location:** `src/domain/table/model.ts:288, 308, 326, 347`
- **Root Cause:** `m.hr` has length `nr + 1` (`m.hr[nr]` is the bottom border) and `m.vr[r]` has length `nc + 1` (`m.vr[r][nc]` is the right border). `deleteRows` (`m.hr.splice(r0 + 1, count)`) deletes `m.hr[nr]` when removing the last row; `deleteCols` (`row.splice(c0 + 1, count)`) deletes `row[nc]` when removing the last column; `insertRows`/`insertCols` at `at = nr` / `at = nc` splice *after* the outer border, turning the outer border into an internal rule.
- **Repro:** Import any LaTeX table (or customize any border so `preset === 'custom'`), then delete the last row/column (outer bottom/right border vanishes) or insert a row/column at the end (outer border stays inside).
- **Suggested Fix:** When `r1 === nr - 1` (or `c1 === nc - 1`), splice starting at `r0` (or `c0`) to preserve the outer border; when inserting at `at === nr` (or `at === nc`), splice at `at` (before the outer border) instead of `at + 1`.

### 27. Comment stripping `/(^|[^\\])%.*$/gm` across 9 domain parsers fails on `\\%`
- **Location:** `src/domain/quantum.ts:64`, `src/domain/timing.ts:110`, `src/domain/table/import.ts:353`, `src/domain/automata.ts:50` (shared by `graph.ts:65` & `network.ts:61`), `src/domain/feynman.ts:79`, `src/domain/uml.ts:50`, `src/domain/kmap.ts:36`, `src/domain/bloch.ts:55`, `src/domain/bytefield.ts:953`
- **Root Cause:** The regex checks only the single character before `%` to avoid `\%`. When a LaTeX row break `\\` is immediately followed by `%` (e.g. `\gate{H} & \qw \\% wire 1`), the preceding character is `\`, so the comment is not stripped and leaks into the next row's first cell/signal.
- **Repro:** Paste `\gate{H} & \qw \\% wire 1` followed by `\gate{X} & \qw` in Quantum, `A & B \\% row 1` in Table import, or `CLK & 4{C} \\% clock` in Timing.
- **Suggested Fix:** Match an even number of backslashes before `%` (e.g. `replace(/(^|[^\\])((?:\\\\)*)%.*$/gm, '$1$2')` or a small shared helper).

### 28. Graph domain omits `above:` on default single-line node labels, corrupting labels containing `:` and emitting invalid TikZ
- **Location:** `src/domain/graph.ts:490-491` (write), `src/domain/graph.ts:49-57` (`readLabel`)
- **Root Cause:** For single-line node notes with default `side === 'above'`, `nodeCode` sets `side = ''` and writes `label=${val(lab.t)}` (unlike multiline labels on the same line, which use `side || 'above:'`).
- **Repro:** In the Graph editor, add a note on a node with default side `above` and text `1:2` (re-parses as angle `1°` with text `2`) or `f: A -> B` (fails TikZ compilation: `I do not know the key '/tikz/f'`).
- **Suggested Fix:** Always emit `side || 'above:'` (or when `lab.t.includes(':')`, emit `above:${val(lab.t)}`).

---

## Low

### 29. Colour picker Hex fields have `maxlength={8}`, truncating valid `#rrggbbaa` (9-character) values
- **Location:** `packages/kit/src/ColourPicker.svelte:79`, `src/ui/GradientPane.svelte:66`, `src/ui/PatternPane.svelte:23`
- **Root Cause:** `applyColourField()` (`packages/kit/src/colour-math.ts:60-67`) and `TD.fillPanes.hex()` (`src/domain/fills.ts:181, 192`) support `#rrggbbaa` (9 characters), but all three Hex `<TextField>` inputs set `maxlength={8}`, truncating `#c6282880` to `#c628288` so the parser rejects and reverts it.
- **Repro:** Paste `#c6282880` into the Basic, Gradient stop, or Pattern Hex input and press Enter.
- **Suggested Fix:** Change `maxlength={8}` to `maxlength={9}` in all three components.

### 30. Cancelling a Table formula-bar edit with `Escape` does not revert `localStorage`
- **Location:** `src/ui/services/table.ts:975-985, 996-998`
- **Root Cause:** Typing in `.tb-fxin` calls `save()` on every `input` event (L984). Pressing `Escape` (L997) restores `M` from `fxWas` and calls `paint(); preview();`, but omits `save()`.
- **Repro:** Edit a Table cell via the formula bar, press `Escape` to cancel, then reload the page. The cancelled text reappears.
- **Suggested Fix:** Call `save()` in the `Escape` handler at line 997.

### 31. CircuiTikZ code writer duplicates labels, current/voltage marks, poles, and node name onto every segment of a wire split by a crossing
- **Location:** `src/domain/circuit.ts:699-700`
- **Root Cause:** When a wire with options (`i=...`, `v=...`, `l=...`, `poles`, `n=...`) is split by a crossing node into 2+ segments, line 700 emits `...o` on every segment.
- **Repro:** Draw a wire with a current arrow (`i=I`) or poles (`o-*`) crossing a jumper/crossing node; both segments get `i=I` / `o-*` in the generated code.
- **Suggested Fix:** Emit wire options (or endpoint poles split by start/end) only on the appropriate segment(s) rather than duplicating `o` onto every split segment.

### 32. `scaleAxes()` drops `angle` when mirroring a rotated elliptical arc
- **Location:** `src/domain/tikzimport.ts:2395-2403`
- **Root Cause:** When mirroring an `arc` (`sx < 0 || sy < 0`), `scaleAxes` converts it to a `poly` by sampling `s.cx + s.r * Math.cos(a), s.cy - ry * Math.sin(a)` without applying `s.angle`, leaving a stale `angle` property ignored by `T.poly`.
- **Repro:** Import a rotated elliptical arc inside `\begin{scope}[xscale=-1]`. Its rotation angle is lost.
- **Suggested Fix:** Apply `s.angle` rotation when sampling points and delete `angle` on the resulting `poly`.

### 33. `texlint.ts` math-preview check mis-pairs `$` across escaped `\$`
- **Location:** `src/domain/texlint.ts:215`
- **Root Cause:** `body.matchAll(/\$([^$]+)\$/g)` does not ignore `\$`, so a literal `\$` pairs with the opening `$` of the next math span, scanning prose as math and skipping the real formula.
- **Repro:** Run `TD.lint` on `Cost is \$5 \textbf{hi} and $x = \myunknowncmd$`.
- **Suggested Fix:** Strip or skip escaped `\$` (respecting `\\$`) before matching `$...$` spans.

### 34. `pasteIn.kind()` misclassifies multi-formula prose starting and ending with `$` as a single math formula
- **Location:** `src/domain/pastein.ts:46, 57-61`
- **Root Cause:** `/^(\$\$?)[\s\S]+\1$/` matches `$a$ \\ $b$` or `$a$ & $b$` as a single math formula. `asText` strips the outer `$`, replaces `\\` with `\quad` (invalid outside math mode), and strips `&`.
- **Repro:** Paste `$a$ \\ $b$` or `$a$ & $b$` onto the canvas.
- **Suggested Fix:** Ensure no unescaped closing `$` appears inside the matched `$...$` span before classifying as a single math formula.

### 35. `applySheet()` leaves stale `ysym`/`ytick` category labels when clearing roles on a sideways bar plot
- **Location:** `src/domain/plot-data.ts:74, 101-103`
- **Root Cause:** Clearing all `y` column roles empties `s.series`, flipping `across` to `false` so `applySheet()` writes `s.xsym`/`s.xtick` without deleting the stale `s.ysym`/`s.ytick`.
- **Repro:** Load a CSV with text categories → switch **Bars** to **Sideways** → set the y-column role to **Not used** and back to **Series**. The numeric y-axis shows the text categories.
- **Suggested Fix:** Clear the opposite axis's `sym`/`tick` fields when `applySheet()` assigns category labels.

### 36. Bar `error bar style={black}` is not preserved on PGFPlots re-import
- **Location:** `src/domain/pgfplots-import.ts:1236` vs. `src/domain/plots.ts:1006, 1344`
- **Root Cause:** `errorOpts()` exports `error bar style={black}` for default bars, but `errorKey()` only parses `error bar style={solid}` and keeps `black` in `ser.opts` without setting `ser.errColor`. Because `ser.fill` is set on re-import, `render2d()` draws the error bars in `ser.color` instead of black.
- **Repro:** Export a bar plot with error bars to LaTeX and re-import it; error bars render in the bar's colour instead of black.
- **Suggested Fix:** Parse colour tokens inside `error bar style={...}` in `errorKey()` and assign `err.color`.

### 37. Adding a panel below a non-leftmost panel breaks `groupplot` export while still showing the success toast
- **Location:** `src/application/app.ts:4722-4739`, `src/domain/panels.ts:39, 67-75`
- **Root Cause:** `panelGrid()` requires column lengths to be non-increasing left-to-right (`C[k].length <= C[k - 1].length`). In a 2×1 panel group, selecting the right panel and clicking **Add Panel Below** creates column lengths `[1, 2]`, so `panelGrid()` returns `null` and export silently falls back to three separate `\begin{axis}` blocks while `addPanel()` still shows *"Panel added: the plots of a group export as one groupplot"*.
- **Repro:** Create a plot → **Add Panel Right** → with the right panel selected, click **Add Panel Below** → check LaTeX export.
- **Suggested Fix:** Either allow sparse groupplot grids (emitting `\nextgroupplot[group/empty plot]` for empty cells) or place/warn when the new panel breaks the `groupplot` grid invariant.
