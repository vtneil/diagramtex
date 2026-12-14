# Behavioral Bug Audit — DiagramTeX (2026-12-13)

Static & code-path behavioral audit at commit `da51dbb` (`v1.62.0`) across five areas:

1. Core application state, undo/redo, persistence, sharing, clipboard & export orchestration (`src/application/`, `src/platform/`)
2. UI layer & `@diagramtex/kit` components/services (`packages/kit/src/`, `src/ui/`)
3. Canvas geometry, transforms, snapping, layout (`spread.ts`) & Document inline editing (`src/core/`, `src/domain/scale.ts`, `src/application/`)
4. TikZ/LaTeX export, import, text accents & autocomplete (`src/domain/`, `src/core/tex-accents.ts`, `src/ui/services/texcomplete.svelte.ts`)
5. Specialized block editors, domain models & Table workspace (`src/editors/`, `src/domain/`, `src/ui/services/table.ts`)

All findings below were verified directly against source lines (and against `pdflatex` for LaTeX compilation bugs).

---

## Summary

| Severity | Count | Focus |
| --- | ---: | --- |
| **Critical** | 1 | Infinite loop freezing the browser tab on unclosed `{` in Bytefield |
| **High** | 31 | Data loss, wrong destructive dialog action, stuck unclickable popovers, blocked/corrupted exports, uncompilable LaTeX, crashes & broken block-editor operations |
| **Medium** | 19 | Stale math-font export cache, broken clipboard/paste, Command Palette & slider traps, autocomplete/accents/Spread Out regressions, snapping & async export races |
| **Low** | 4 | Caption escaping edge case, menu toggle, Escape/focus-restoration glitches |

---

## Critical

### 1. Infinite loop in Bytefield `closeAt()` on an unclosed `{` inside `[...]`
- **Location:** `src/domain/bytefield.ts:53-65` (specifically `:60`)
- **Root Cause:** When scanning `[...]`, line 60 executes `if (open === '[' && c === '{') { k = closeAt(s, k) - 1; continue; }`. If `{` is unclosed, the recursive `closeAt(s, k)` returns `-1`, assigning `k = -2`. The `for`-loop increments `k` to `-1`, then `0`, restarting from index `0` and hitting the same `{` forever.
- **Repro:** Open the Bytefield editor on the default diagram, select `Version`, and type `boxformatting={` into Properties → **Options** (or type `[...{` in the Code pane).
- **Suggested Fix:** Capture `const next = closeAt(s, k); if (next < 0) return -1; k = next - 1;`.

---

## High

### 2. Document-view Undo/Redo can switch `doc.active` without clearing canvas history, corrupting or wiping another diagram
- **Location:** `src/application/doc-history.ts:81-100`, `src/application/docview.ts:939-974`, `src/core/history.ts:107-130`
- **Root Cause:** Direct diagram deletion (`keepActive`, `docview.ts:969-973`) explicitly clears `app.state.sel` and calls `app.resetHistory()` so the deleted diagram's canvas history cannot apply to the fallback diagram. However, `applyUndo()` (`docview.ts:939-957`) calls `H.undo()`/`H.redo()`, which reassigns `d.active` (`doc-history.ts:94-95`) without resetting `state.undo`, `state.redo`, `documentHistory`, or `state.sel`.
- **Repro:** In a Classic file with Diagram 0, insert Diagram 1 in Document view, open Diagram 1 in Diagram view, draw and reorder two shapes, return to Document view and press `Cmd/Ctrl+Z` (removing Diagram 1 so `doc.active` falls back to Diagram 0), switch to Diagram view, and press `Cmd/Ctrl+Z`. Diagram 1's step applies to Diagram 0; a reorder step wipes all of Diagram 0's shapes.
- **Suggested Fix:** In `applyUndo()`, compare `doc().blocks[doc().active]` before and after `H.undo()`/`H.redo()`; if the active diagram block changed (or was replaced), clear `app.state.sel` and call `app.resetHistory()`.

### 3. Opening, sharing, or pasting a Whiteboard file silently strips `vars` and `guides`
- **Location:** `src/core/project-files.ts:73-76`, `src/application/app.ts:742-751`
- **Root Cause:** `parse()` flattens `board` blocks into `{ type: 'diagram', shapes, ...(guides.length ? { guides } : {}) }` — dropping `vars`. Then `newDoc()` (`app.ts:747`) runs `if (kind === 'board' && blocks) { shapesArr = ...; blocks = null; }`, discarding `blocks` entirely and stripping `guides` as well. When opened from a linked disk file via File System Access (`openText`), the next edit auto-saves over the disk file, permanently destroying the saved guides and variables.
- **Repro:** Create a Whiteboard, add a ruler guide and a parametric variable (e.g. `r = 2`), save `.diagramtex` (or copy a Share Link), and reopen it.
- **Suggested Fix:** Preserve `vars` and `guides` on the flattened diagram block in `project-files.ts:73-76`, and keep them when `newDoc()` merges blocks for `kind === 'board'`.

### 4. `askDialog` (`TD.ask`): Pressing `Enter` on the focused `alt` button executes `ok` instead of `'alt'`
- **Location:** `packages/kit/src/services/dialog.ts:60, 88-92`, `packages/kit/src/Dialog.svelte:33`
- **Root Cause:** Click handling checks `r === '2' ? 'alt' : r === '1'`, but the `keydown` `Enter` handler only queries `okBtn` (`[data-r="1"]`) and `cancelBtn` (`[data-r="0"]`) and executes `finish(e.target === cancelBtn ? false : e.target === okBtn || e.target === inp || !danger ? true : false)`. When `danger` is `false` (all three `TD.ask` disk-conflict dialogs in `app.ts:6223-6225` and `networkeditor.ts:508, 524`), pressing `Enter` while focused on **Open Disk Version** / **Keep These** / **Keep the File** resolves `'ok'` (**Save Over It** / **Use Disk** / **Write Over It**).
- **Repro:** Trigger a disk conflict, `Tab` to the left `alt` button, and press `Enter`.
- **Suggested Fix:** Query `const altBtn = root.querySelector('[data-r="2"]');` and pass `'alt'` when `e.target === altBtn`.

### 5. `Popover.svelte` (and `TextPopup.svelte`): Reopening within the 120ms outro permanently sticks `.leaving` (`pointer-events: none`)
- **Location:** `packages/kit/src/Popover.svelte:33-37, 59-60`, `packages/kit/src/styles/kit.css:345`, `packages/kit/src/Flyout.svelte:87-91`, `packages/kit/src/TextPopup.svelte:80-81, 93-96`
- **Root Cause:** `pop()` adds `.leaving` when `direction === 'out'` (`kit.css:345` sets `pointer-events: none` and `place()` skips repositioning while `.leaving` is set), but never removes `.leaving` when `direction === 'in'`. When `{#if open && btn}` flips `true → false → true` during the 120ms outro, Svelte 5 aborts the outro and reuses the same DOM node back to `opacity: 1` with `.leaving` permanently attached, leaving the visible flyout completely unclickable. (`TextPopup.svelte:94` similarly never clears `done` or `.leaving` on `direction === 'in'`.)
- **Repro:** Click any tool-rail flyout button (e.g. Shapes) to open it, rapidly click it twice within 120ms to close and reopen, then try clicking any tile inside the open flyout.
- **Suggested Fix:** Remove `.leaving` when `direction === 'in'` (and reset `done = false` in `TextPopup.svelte`).

### 6. Page-mode Export permanently disabled when page count drops to 1 after a custom page range
- **Location:** `src/application/app.ts:6476-6483, 6607-6608, 6654-6669, 6708`
- **Root Cause:** `expPages` persists `{ doc, mode, text }` for `state.docId` across page deletions. When `expPages` holds a custom range referencing page ≥2 (e.g. `"2"`) and pages are deleted down to `n === 1`, `chosenPages()` still runs `parsePages(p.text, 1)` → `null` (`badPages = true`), disabling the Export button for PNG, SVG, and PDF. Meanwhile `pagesRows()` returns `[]` whenever `n < 2`, hiding both the Pages input and the error row so the user has no way to clear it.
- **Repro:** In Page mode, create 2 pages, open Export, type `2` in Pages, close Export, delete page 2, and reopen Export.
- **Suggested Fix:** In `chosenPages()`, return `[0]` (or reset `expPages.mode = 'all'`) whenever `n < 2`.

### 7. Hidden layers leak into all Page-mode visual exports & Print, and corrupt Diagram/Whiteboard PNG/PDF bounds and empty SVG export
- **Location:** `src/application/app.ts:6448-6452` (`pageSvgs`), `1982-1988` (`pageThumb`), `6524-6530` (`shapeSources`), `6280` (`exportSvg`)
- **Root Cause:** Unlike canvas painting (`app.ts:2111`), `shapesSvg()` (`app.ts:6260`), and TikZ export (`shapes.ts:2774`), `pageSvgs()` and `pageThumb()` render `shapes()` without filtering `!s.hidden`, leaking hidden shapes into Page-mode PNG, SVG, PDF, HTML, Print, and thumbnails. In Diagram/Whiteboard mode, `shapeSources()` computes bounding box `b` over unfiltered `list` (including hidden shapes) before `shapesSvg()` strips them, inflating exported margins; `exportSvg()` checks `shapes().length` instead of visible shapes, downloading a 0-byte `.svg` when all layers are hidden.
- **Repro:** Hide a shape in Page mode and export PNG/SVG/PDF/HTML or Print; or in Diagram mode, hide a distant shape and export PNG/PDF, or hide all shapes and export SVG.
- **Suggested Fix:** Filter `!s.hidden` in `pageSvgs()`, `pageThumb()`, `shapeSources()`, and `exportSvg()`.

### 8. Colour Picker: Saving a preset while "No Colour" is active stores `null` in `localStorage` and crashes the Gradient pane
- **Location:** `src/ui/services/colorpicker.svelte.ts:32-38, 65-66, 91`, `src/ui/GradientPane.svelte:66, 70`
- **Root Cause:** When opened on an unfilled property, `cur.none` is `true` and `value()` returns `null`. Clicking **Change Preset Colours** and clicking swatch `i` executes `presets[i] = value()` (`null`) and persists it to `localStorage['diagramtex.presets']`. Clicking that swatch in the **Gradient** tab assigns `null` to `g.stops[sel][1]`; re-rendering `GradientPane.svelte:66` evaluates `v.stops[sel][1].replace(...)` and throws an uncaught `TypeError`.
- **Repro:** Select an unfilled shape → Fill colour button → **Change Preset Colours** → click preset 1 → switch to **Gradient** tab → click preset 1.
- **Suggested Fix:** In `colorpicker.svelte.ts:66`, write the current HSVA hex colour (`hexOf(...hsv2rgb(cur.h, cur.s, cur.v), cur.a)`, matching `packages/kit/src/colour-picker.svelte.ts:59`), and sanitize non-string entries when loading presets from `localStorage`.

### 9. Dragging constrained, side, or clamped handles on a scaled object (`objectScale !== 1`) slides the entire shape off its anchor
- **Location:** `src/domain/scale.ts:34-45`
- **Root Cause:** After invoking `original.setHandle` in unscaled coordinates, `scale.ts:40-44` looks up the dragged handle's new scaled position `at` and unconditionally runs `TD.translate(s, q.x - at.x, q.y - at.y)`. That assumes the handle always lands on `(q.x, q.y)` with 2 unconstrained degrees of freedom, which fails for side handles (`e`/`w`/`n`/`s`), `Shift`-constrained drags, elbow `mid` handles, arc angle handles, and minimum-size clamps.
- **Repro:** Draw a Rectangle, set **Scale** (`objectScale`) to `2`, and drag the `e` handle rightward while drifting the cursor vertically (or hold `Shift` and drag a corner handle). The entire shape slides vertically or drags its opposite anchor across the canvas.
- **Suggested Fix:** Translate only to compensate for centre shift (`(c_new - c_old) * (k - 1)`) rather than forcing `at` onto raw `q`, or derive the translation from the unscaled anchor delta.

### 10. `syncLinks()` writes world coordinates into raw unscaled endpoints of scaled connectors (`objectScale !== 1`)
- **Location:** `src/application/app.ts:1769-1781`, `src/domain/scale.ts:46-53`
- **Root Cause:** `linkPoint(s[L])` returns the target anchor in world coordinates `P`. `syncLinks()` assigns `s[X] = P.x; s[Y] = P.y` directly to raw unscaled connector fields without inverting `objectScale(s)`. Because `scale.ts` renders scaled by `k` around `c`, the rendered endpoint jumps to `c + (P - c) * k`.
- **Repro:** Set a Line/Arrow/Curve's **Scale** to `2`, drag one endpoint onto a Rectangle's outline so it attaches, and release. On commit, the attached endpoint jumps far past the Rectangle.
- **Suggested Fix:** Solve raw `(x1, y1)` / `(x2, y2)` through the inverse of `objectScale(s)` (or compute both endpoints in world space and convert back to raw coordinates around the midpoint).

### 11. Rotate 90°, Flip, Align, and Distribute omit `detachFrom()`, snapping back or twisting attached connectors
- **Location:** `src/application/app.ts:4992-5055` (`transformSel`), `5064-5080` (`alignSel`), `5081-5097` (`distributeSel`)
- **Root Cause:** Unlike drag-move, rotate, resize, and nudge, `transformSel()`, `alignSel()`, and `distributeSel()` never call `detachFrom(selected(), state.sel)` before `commit()` runs `syncLinks()`. Endpoints snap back to unselected targets while curve control points and elbow `dir`/`mc` remain transformed, twisting or corrupting the connector.
- **Repro:** Connect two Rectangles with a Curve or Elbow connector, select only the connector, and trigger Flip Horizontal, Rotate 90°, Align, or Distribute.
- **Suggested Fix:** Call `detachFrom(sel, state.sel)` inside `transformSel()`, `alignSel()`, and `distributeSel()`.

### 12. `figureTex()` wraps `tikz-cd` and TikZ `\matrix` inside `\scalebox`/`\resizebox`, generating uncompilable LaTeX
- **Location:** `src/domain/tikz-figure.ts:115-124`, `src/domain/cd.ts:990-997`, `src/application/app.ts:7139-7144`
- **Root Cause:** For **Scale** (`scale !== 1`) and **Fit** (Width-only, Height-only, or Width+Height without aspect ratio), `figureTex()` wraps the picture in `\scalebox` or `\resizebox`. Because those macros read their argument before `\begin{tikzcd}` / `\matrix` executes, `&` is pre-tokenized with catcode 4 instead of active, causing fatal `pdflatex` failure (`! Undefined control sequence \pgf@matrix@last@nextcell@options`). Meanwhile, in-app Compile in the LaTeX dialog (`app.ts:7139-7144`) compiles raw `TD.toTikz` without `figureTex()`, masking the failure.
- **Repro:** Insert a Commutative Diagram (`tikz-cd`), open **Export as TikZ Code…**, choose Scale `0.8` or Fit to Width, copy the code, and compile in `pdflatex`.
- **Suggested Fix:** Use `\adjustbox` (which collects via `\collectbox` and already compiles `tikzcd` cleanly) or emit `ampersand replacement=\&` when wrapping matrices/diagrams inside `\scalebox`/`\resizebox`, and ensure in-app Compile uses the figure output when applicable.

### 13. `tikzText()` and Table `toLatex()` generate uncompilable LaTeX for lines starting with `[`, adjacent/post-`\\` `%&#`, and trailing `\&` cells
- **Location:** `src/domain/shapes.ts:1014-1019` (`tikzText`), `src/domain/table/latex.ts:223, 339, 350`
- **Root Cause:**
  1. Neither `tikzText()` (`shapes.ts:1018`) nor Table `toLatex()` (`latex.ts:223, 350`) guards a leading `[` after `\\` (e.g. `Velocity\n[m/s]` → `Velocity \\ [m/s]`), which LaTeX parses as `\\`'s optional length argument, failing compilation.
  2. `tikzText()` (`shapes.ts:1017`) runs `.replace(/(^|[^\\])([%&#])/g, '$1\\$2')` only once, leaving the second character unescaped in `100%%`, `A&&B`, `##`, or after `\\` (`Line 1\\%Note`).
  3. `table/latex.ts:339` runs `line.replace(/(\s*&\s*)+$/, '')` on unstriped rows, which matches the `&` inside an escaped trailing `\&` cell and turns `Symbol & \&` into `Symbol & \ \\`.
- **Repro:** Export a text box with `Velocity\n[m/s]` or `100%%`, or an unstriped table row ending in `&`, and compile in `pdflatex`.
- **Suggested Fix:** Prefix lines starting with `[` after `\\` with `{}` (e.g. `{[}` or `\relax`); escape `%&#` by counting preceding backslashes (even count → escape); trim trailing empty table cells on the `cells` array before joining with `' & '`.

### 14. TikZ `\foreach` importer globally strips `{number}` braces across loop bodies
- **Location:** `src/domain/tikzimport.ts:2287`
- **Root Cause:** `body.replace(/\{([-\d.]+)\}/g, '$1')` runs over the entire expanded loop body rather than only substituted loop variables, silently corrupting `$x^{10}$` → `$x^10$`, `$\frac{10}{20}$` → `$\frac1020$`, `$2^{-1}$` → `$2^-1$`, and stripping `{0}` node labels (`\node at (\x, 0) {0};` → `\node at (1, 0) 0;`).
- **Repro:** Import `\begin{tikzpicture}\foreach \x in {1,2}{\node at (\x,0) {$x^{10}$};}\end{tikzpicture}` (or `{0}`).
- **Suggested Fix:** Only omit `{...}` around substituted numeric values during the `replace()` call on line 2276 (where appropriate) instead of running a global regex over `body`.

### 15. Table Workspace: Selecting a column/row header over a merged cell crashes on `Shift+Arrow` and writes formula-bar edits to invisible covered cells
- **Location:** `src/ui/services/table.ts:1021-1028, 1065-1071, 316-317, 979`
- **Root Cause:** Clicking or right-clicking a column header sets `act = [0, c]` and a row header sets `act = [r, 0]` without normalizing `act` to its merge anchor via `T.owners(M)`. Because `paint()` omits covered `<td>` elements, `tdAt(act[0], act[1])` is `null`: `Shift+Arrow` calls `tdAt(...)!.getBoundingClientRect()` (`TypeError`), formula-bar edits write into the invisible covered cell, and `Enter` does nothing.
- **Repro:** Merge `A1:B1`, click column header `B`, then press `Shift+ArrowRight` (or type in the cell-text bar).
- **Suggested Fix:** Resolve `act` through `T.owners(M)` (or route through `select()`) on header click and header contextmenu.

### 16. Table Workspace: Picking or clearing Rule Colour on a non-striped table silently turns on zebra row striping
- **Location:** `src/ui/services/table.ts:829-834`
- **Root Cause:** `ruleColor` shares its colour-picker callback with `stripe` and `stripe2`: `const set = (v) => { M[key] = ...; if (!M.stripe && !M.stripe2) M.stripe = '#eef2f7'; ... };`. The stripe fallback runs even when `key === 'ruleColor'`.
- **Repro:** Open Table workspace (Stripes off), expand LaTeX → **More options**, and pick or clear **Rule colour**.
- **Suggested Fix:** Guard the fallback with `if (key !== 'ruleColor' && !M.stripe && !M.stripe2) M.stripe = '#eef2f7';`.

### 17. ZX Editor: Fraction spiders (`\zxFracZ` / `\zxFracX`) are wiped to empty `\zxZ{}` / `\zxX{}` on placement or edit
- **Location:** `src/editors/zxeditor.ts:85-88`, `src/domain/zx.ts:117-119`
- **Root Cause:** Fraction spiders have `n.k = 'Z'` or `'X'` and `n.frac = true`. In `nodeCode()`, line 87 (`if (n.k === 'Z' || n.k === 'X')`) always matches before line 88 (`if (n.frac)`), making line 88 dead code and serializing `\zxZ{}` / `\zxX{}` because `n.phase` is `undefined`.
- **Repro:** Open ZX editor and place `Z π/2` or `X π/2` (or switch a spider's Phase to Fraction).
- **Suggested Fix:** Check `if (n.frac)` before `if (n.k === 'Z' || n.k === 'X')`.

### 18. ZX Editor: `[amp]` / `[ampersand replacement=\&]` diagrams are immediately corrupted on open
- **Location:** `src/editors/zxeditor.ts:77, 108-110, 925`
- **Root Cause:** `load()` parses `M.amp = true` and splits on `\&`, but `codeOf()` hardcodes `&` instead of `M.amp ? '\\&' : '&'`. On `open()`, `snap()` runs `codeOf()`, rewriting every `\&` to `&` while keeping `[amp]` in `\begin{ZX}[amp]`, collapsing every row into one malformed column.
- **Repro:** Open a ZX block containing `\begin{ZX}[amp]\n  \zxZ{} \rar \& \zxX{}\n\end{ZX}`.
- **Suggested Fix:** Use `const sep = M.amp ? '\\&' : '&'` in `codeOf()` and in the trailing-empty-cell check on line 110.

### 19. Forest / Trees: Making every node Phantom yields an `Infinity` bounding box, poisoning `E.view` and export with `NaN`
- **Location:** `src/domain/forest.ts:1212-1222`, `src/editors/fteditor.ts:374, 398-399`
- **Root Cause:** When `T.root` exists but every node has `me.st.phantom`, the bbox loop skips all nodes and `build()` has no `!isFinite(x1)` fallback, returning `bb: { x: Infinity, y: Infinity, w: -Infinity, h: -Infinity }`.
- **Repro:** Open Tree editor → `Cmd/Ctrl+A` → **Show: Phantom** → press `0` (Fit) or click Done.
- **Suggested Fix:** When `!isFinite(x1)`, fall back to the bounding box of all `nodes` (including phantom nodes) or a safe default box.

### 20. Commutative Diagrams: `reverseArrow()` crashes with `TypeError` (and deletes the arrow) on out-of-bounds arrows, and corrupts 2-cell/loop arrows
- **Location:** `src/editors/cdeditor.ts:314-337`
- **Root Cause:** `reverseArrow()` splices the arrow out of `from.arrows` (`:321`) before pushing to `to.arrows` (`:333`) with no null check on `to = at(r2_, c2)`. Out-of-bounds arrows (easily created by pasting a cell onto the last row/column) throw `TypeError` mid-`edit()` leaving `E.pending` stale. For loops/2-cells (`a.dirs === ''`), `[dr, dc] = [0, 0]`, so `from=`/`to=` are not swapped.
- **Repro:** In default 2×2 CD, copy `(1,1)` and paste into `(2,2)`, select the out-of-bounds arrow under **Arrows from here**, and click **Reverse**.
- **Suggested Fix:** Check `if (!to) return;` before mutating (or expand the grid), and handle `a.dirs === ''` by swapping `from=`/`to=` options.

### 21. XyMatrix: `fromCd()` strips trailing empty cells targeted by arrows, making arrows to empty cells vanish
- **Location:** `src/domain/xy.ts:399-409` (specifically `:403`), `src/editors/cdeditor.ts:219`
- **Root Cause:** `fromCd()` unconditionally pops trailing empty cells (`while (p.length > 1 && !p[p.length - 1]) p.pop()`), ignoring arrows targeting those columns.
- **Repro:** Open an XyMatrix block, clear cells `B` and `D`, drag `A`'s arrow handle to empty cell `(1, 2)`, and check the Code pane / click Done.
- **Suggested Fix:** Preserve trailing empty cells up to the furthest column referenced by any arrow in the diagram (as `cdeditor.ts` does).

### 22. Timing Diagrams: Pressing `Enter` or `F2` with a Break selected corrupts its numeric timestamp into a LaTeX string / `NaN`
- **Location:** `src/editors/tmeditor.ts:897-917`, `:1171`
- **Root Cause:** Both annotations (`k: 'annot'`) and breaks (`k: 'brk'`) use selection `{ x: xi }`. `editLabel()` checks `an` without verifying `an.k === 'annot'`, writing `wrapMath(t) || null` into a Break's numeric timestamp `an.t` and emitting `NaN` SVG/TikZ coordinates.
- **Repro:** Open Timing editor, place a **Break** (`B` + click), press `Enter` or `F2`, and type `5`.
- **Suggested Fix:** Restrict `an` in `editLabel()` to `an && an.k === 'annot'`.

### 23. CircuiTikZ: `mirrorSel()` swaps bipole endpoints before `follow(att)`, crossing attached wires across the component
- **Location:** `src/editors/czeditor.ts:296-317` (specifically `:310, :316`)
- **Root Cause:** `attachments(E.sel)` binds connected wire ends to `'start'` (`it.a`) and `'end'` (`it.b`). Line 310 swaps `[it.a, it.b] = [M(it.b), M(it.a)]`, and line 316 calls `follow(att)`, dragging each attached wire to the opposite end and shorting across the bipole.
- **Repro:** Place a horizontal resistor with wires connected to both ends, select only the resistor, and press `Y` (Mirror Top to Bottom).
- **Suggested Fix:** Swap `'start'`/`'end'` in `att` for mirrored non-wire bipoles (or recompute attachments after endpoint swap).

### 24. CircuiTikZ & Forest: Missing active-field `.blur()` on SVG `pointerdown` drops undo snapshots, breaks Quick-mode sync, and can crash mid-drag
- **Location:** `src/editors/czeditor.ts:402-446, 650-651`, `src/editors/fteditor.ts:441-458, 569-570`
- **Root Cause:** Unlike `cdeditor.ts`, `fsmeditor.ts`, and `fyeditor.ts`, `czeditor.ts` and `fteditor.ts` do not blur the focused input before calling `begin()` on SVG `pointerdown`. The subsequent browser `blur`/`focusout` calls `commit()`, clearing `E.pending = null` mid-gesture so the completed drag/edit records no undo entry and skips `dock.changed()`. In `czeditor.ts`, blurring `codeTa` mid-drag also replaces `E.items` with new UIDs, crashing `pointermove`.
- **Repro:** Focus a Properties input (e.g. Label) in CircuiTikZ or Forest, immediately drag a component (or click the `+` child knob in Forest), finish, and press `Cmd/Ctrl+Z`.
- **Suggested Fix:** Blur any active input/textarea inside the editor at the top of the SVG `pointerdown` handler before calling `begin()`.

### 25. Quantum Circuits: Moving a step inside a multi-step `\gategroup` writes invalid `steps=0`, and dragging a multi-wire gate's top handle downward appends phantom empty wires
- **Location:** `src/editors/qceditor.ts:275-279, 293-296` and `:832-837, 472`
- **Root Cause:**
  1. `moveCols()` swaps columns non-monotonically; `remap()` computes `s = colMap(lc) - c1 + 1`, which becomes `0` when moving the first step of a 2-step `\gategroup` rightward (`\gategroup[2,steps=0,...]`).
  2. Dragging `.qe-span[data-e="t"]` down calls `moveCell(d.top, c, top, c)` (`:834`) *before* `setSpan(m, d.bot - d.top + 1)` (`:837`). `moveCell()` calls `ensure(M, r2 + spanAt(r1, c1), ...)` using the old larger span, appending unwanted empty wires.
- **Repro:** (1) Group steps 1–2, select step 1, right-click → **Move Step Right**. (2) On a 2-wire circuit, place a 2-wire gate at wire 1 and drag its top span handle down to wire 2.
- **Suggested Fix:** Compute `\gategroup` span from `[min, max]` of mapped columns in `[c, c + d.steps - 1]` (clamped `>= 1`), and update `setSpan()` before calling `moveCell()` when shrinking from the top.

### 26. Karnaugh Maps: Editing `Bit 1` (3/4-var) or `Bit 2` (5/6-var) on default labels flips into legacy 2-/3-label mode and destroys the focused input mid-typing
- **Location:** `src/editors/kmeditor.ts:466-467`, `src/domain/kmap.ts:176, 271-274`
- **Root Cause:** `kmap.ts:176` treats `M.labels.length === 2` (3/4-var) or `=== 3` (5/6-var) as legacy `[Top][Side]` headers (`old = true`). `kmeditor.ts:467` pads `M.labels` only up to index `k`, so typing into `Bit 1` when `M.labels = []` sets `M.labels = [null, '$B$']` (length 2), flipping `old = true` on the first keystroke and replacing the Bit 0..3 inputs with Top/Side.
- **Repro:** Open a 4×4 map with default labels (`\begin{karnaugh-map}[4][4][1]\end{karnaugh-map}`), click **Bit 1**, and type `B`.
- **Suggested Fix:** Pad `M.labels` to the full bit count (`M.nvars`) when editing per-bit inputs (and serialize with full-length labels rather than trimming down to the legacy count).

### 27. Bytefield: Dragging the right edge of `\bitboxes` adjusts the neighbour by `dw` instead of `dw * step`, overflowing the row
- **Location:** `src/editors/bfeditor.ts:999-1007`
- **Root Cause:** For `\bitboxes`, total bit width changes by `dw * step` (`step = F.tokens(it.text).length`), but line 1002 clamps `dw <= d.nw0 - 1` instead of `Math.floor((d.nw0 - 1) / step)` and line 1006 sets neighbour width to `d.nw0 - dw` instead of `d.nw0 - dw * step`.
- **Repro:** On a 16-bit row with `\bitboxes{1}{ABCD} & \bitbox{12}{Rest}`, drag the right edge of `\bitboxes` right by 4 bits (`\bitboxes{2}{ABCD}`). Neighbour becomes `\bitbox{11}{Rest}` (19 bits total).
- **Suggested Fix:** Clamp `dw <= Math.floor((d.nw0 - 1) / step)` and assign `n.w = nstr(d.nw0 - dw * step)`.

### 28. Feynman: Anonymous vertices crash with `TypeError` after deleting an earlier anonymous vertex, emit `\u0001` in edges, and stay anonymous after rename
- **Location:** `src/domain/feynman.ts:204-205, 616`, `src/editors/fyeditor.ts:180-186, 200-207, 371-372`
- **Root Cause:** Anonymous vertices are named sequentially `\u00011`, `\u00012` (`v.anon = true`) and serialized without names. Deleting `\u00011` leaves `\u00012` in `E.M.vertices`, but `lay()` re-parses and assigns `\u00011`; clicking it looks up `vOf('\u00011')` → `null` → `TypeError` at `:372`. Drawing an edge emits literal `\u00011`, and `rename()` forgets `v.anon = false`.
- **Repro:** Paste two anonymous `\vertex at (0,0) {\(e^-\)};` and `\vertex at (2,0) {\(e^+\)};`, delete the first, and click the second.
- **Suggested Fix:** Re-sync `E.M` after deletions or give anonymous vertices stable editor IDs, assign a real name when adding an edge to an anonymous vertex, and set `v.anon = false` in `rename()`.

### 29. ChemFig: Clearing a root atom's label breaks inline typing and unmounts Properties mid-edit
- **Location:** `src/editors/cfeditor.ts:304-313, 1456-1463, 1688-1692`
- **Root Cause:** `setLabel(v, '')` splices `v.g` out of `v.g.parent.items` while leaving `v.g` truthy on the stale vertex object. Re-locating the vertex checks `!w.g && !w.inBond && x.mol === w.mol && x.root`, which fails because `w.g` is still set. Subsequent inline keystrokes mutate the detached `w.g.raw` and are lost; in Properties, `selV()` becomes `null` and unmounts the Label input mid-edit.
- **Repro:** Open ChemFig on `\chemfig{O-H}`, double-click `O`, press `Backspace`, type `N`, and press `Enter` (stays `\chemfig{-H}`).
- **Suggested Fix:** Clear `v.g = null` in `setLabel()` when the group is removed (or match the root vertex by `w.root && x.mol === w.mol && x.root`).

### 30. 3D/2D Geometry: Empty-value guard breaks clearing Fill / Width / Label Position, and `\node` Colour picker duplicates `text=` options
- **Location:** `src/editors/g3editor.ts:1141, 1078, 1087, 1104, 1171-1197`
- **Root Cause:**
  1. Line 1141 (`if (!val && !/^(label|rest|plabel)$/.test(f)) return null;`) rejects `val === ''`, making the clearing branches unreachable for **Fill → none** (`:1174`), **Width → Normal** (`:1186`), and **Label Position → Centre** (`:1189`).
  2. For `st.k === 'node'`, `f === 'tcolor'` writes `text=<colour>`, but the option matcher (`:1171`) only matches `color` / `COLORK(o)`, omitting `o.k === 'text'` (also missing at `:1078, 1104`), so picking colours appends duplicate `text=...` options and can never reset to black.
- **Repro:** Clear Fill/Width/Label Position on a 3D Geometry shape (silently reverts); or pick `red` then `blue` on a `\node` Label (produces `[text=red, text=blue]`).
- **Suggested Fix:** Allow empty `val` for `fill`, `width`, `lpos`, and `tcolor`; include `o.k === 'text'` in `tcolor`'s matcher and property reader.

### 31. Network Editor: "Through point" (`e:via`) crashes on CSV edges, and `arrange()` selects wrong items when layers are out of order
- **Location:** `src/editors/networkeditor.ts:592`, `src/domain/network.ts:1077-1081`
- **Root Cause:**
  1. Clicking `e:via` with a CSV-sourced `\Edges{...}` edge selected accesses `en.item.o` where `en.item` is `undefined` → uncaught `TypeError`.
  2. `arrange(M, at, how)` saves `const was = M.items.slice()`, runs `layerOrder(M)` (mutating `M.items` in place), and then builds `pick` from `at.map((i) => M.items[i])` instead of `was[i]`.
- **Repro:** (1) Select a CSV edge and click **Through point**. (2) In a multilayer network whose code lists Layer 1 before Layer 2, select an item and choose **Arrange → Bring to Front**.
- **Suggested Fix:** Guard `if (!en.item) return;` in `networkeditor.ts:592`, and index `was[i]` in `network.ts:1080`.

### 32. UML Class Domain: `\def\umldrawcolor` serializes as invalid `\def{\umldrawcolor}{...}`, and negative `pos=` throws `TypeError`
- **Location:** `src/domain/uml.ts:150-154, 335, 729-732`
- **Root Cause:**
  1. Line 335 emits `${it.def ? '\\def' : '\\renewcommand'}{\\uml${it.which}color}{${it.v}}`, putting braces around the macro name after `\def` (illegal TeX and rejected by `parse()` on re-parse, losing the colour).
  2. Line 730 computes `let k = k0 + Math.min(n - 1, Math.floor(T.pos * n))` without clamping `>= 0`; for `pos=-0.2` with `k0 === 0`, `k = -1` and `pts[-1]` is `undefined` → `TypeError`.
- **Repro:** Move any class in a diagram with `\def\umldrawcolor{blue}`, or add `\draw (Shape) -- node[pos=-0.2]{label} (Circle);`.
- **Suggested Fix:** Omit braces around `\uml...color` when `it.def` is true; clamp `Math.max(0, Math.min(n - 1, Math.floor(T.pos * n)))`.

---

## Medium

### 33. PNG and Flattened PDF exports reuse stale cached math-font CSS after switching maths font (CM ↔ Times ↔ Palatino)
- **Location:** `src/application/app.ts:6493-6506` (`rasterStyle`), `src/domain/mathengine.ts:415-417`
- **Root Cause:** `rasterStyle()` caches `TD.inlineMathCss()` keyed only on `TD.math.engine` (`if (!rasterCss || rasterCss[0] !== eng)`). Because CM, Times, and Palatino all use `'katex'`, exporting under CM caches CSS without Times/Palatino `@font-face` rules; subsequent PNG / Flattened PDF exports after switching to Times or Palatino reuse the stale cache.
- **Repro:** Export a formula diagram as PNG under Computer Modern, switch Document Settings → Maths font to Times or Palatino, and export PNG/Flattened PDF again.
- **Suggested Fix:** Include the active math font (`TD.math.font` / `state.doc.page.mathFont`) in the `rasterCss` cache key.

### 34. Context-menu Copy/Cut and "Export as TikZ Code → Copy" break `Ctrl/Cmd+V` shape pasting
- **Location:** `src/application/app.ts:4313-4360, 5181-5187, 5673, 5680`
- **Root Cause:** The `paste` listener pastes internal shapes only when `ownCopy(text)` matches `codeCopied` or `LS_CLIP.code` (set only by `copyCode()`). Right-click **Copy** / **Cut** (`ctxAct`) and **Export as TikZ Code → Copy** (`openTikzExport`, which even comments `copySel(); // ⌘V pastes the shapes too`) call `copySel()` without updating `codeCopied` / `LS_CLIP.code`, so `Ctrl/Cmd+V` pastes stale OS clipboard text or routes the copied TikZ through `takeIn()` / Import instead of pasting shapes.
- **Repro:** Copy `"hello"` in another app, right-click a shape → **Cut**, press `Ctrl/Cmd+V` (pastes `"hello"` instead of the cut shape); or right-click → **Export as TikZ Code…** → **Copy**, then press `Ctrl/Cmd+V`.
- **Suggested Fix:** Have context-menu Copy/Cut call `copyCode()` (matching `Cmd/Ctrl+C`/`X`), and record `codeCopied` / `LS_CLIP.code` when `openTikzExport()` writes to the clipboard.

### 35. Command Palette wipes the typed query on blur via `liveValue` and stops responding to `Escape`
- **Location:** `src/ui/services/palette.svelte.ts:195, 214-230`, `packages/kit/src/command-palette.svelte.ts:83, 127-143`, `packages/kit/src/CommandPalette.svelte:38`, `packages/kit/src/live-value.ts:29-31`
- **Root Cause:** Neither controller updates `model.query` inside `inp`'s `input` listener, so `model.query` stays `''`. Blurring `inp` (clicking the footer, icon, or switching windows) triggers `liveValue`'s blur `setTimeout` to reset `inp.value = ''` while stale filtered results remain shown. Because `keydown` is bound only to `inp`, pressing `Escape` after blur no longer closes the palette.
- **Repro:** Press `Cmd/Ctrl+K`, type `"circle"`, click the footer bar, then press `Escape`.
- **Suggested Fix:** Update `model.query = inp.value` on `input`, attach `keydown` on `root` (or `document` while open), and prevent blur on `.cmdk-box` non-input clicks.

### 36. `%` slider numeric readout editor triggers IEEE-754 `stepMismatch` on unmodified values and traps focus
- **Location:** `packages/kit/src/services/sliders.ts:26-30, 36-44`, `src/ui/DocBlockChrome.svelte:48`
- **Root Cause:** `input.value = String(Number(slider.value) * scale)` evaluates `Number("0.55") * 100` to `55.00000000000001`. Against `min="10"` and `step="5"`, HTML5 validation fails `stepMismatch`, and `finish(true)` on `Enter` or `blur` calls `input.reportValidity(); input.focus(); return;`, trapping focus until the user edits the value or presses `Escape`.
- **Repro:** In Classic Document mode, insert an Image block, move Width from `60%` to `55%`, click the `55%` readout, and press `Enter` or click outside.
- **Suggested Fix:** Round scaled values cleanly (e.g. `Number((Number(v) * scale).toPrecision(12))`) when populating `input.value`, `min`, `max`, and `step`.

### 37. LaTeX autocomplete `\left(` / `\left[` / `\left\{` closer-deduplication deletes enclosing outer brackets
- **Location:** `src/ui/services/texcomplete.svelte.ts:353-354`, `src/ui/services/texhighlight.ts:295`
- **Root Cause:** When typing `\left(` immediately before an existing outer `)` (e.g. inside `$(|)$`), `texhighlight.ts:295` does not auto-insert a second `)`. Accepting `\left( | \right)` unconditionally eats the following `)` via `if (shut && el.value.startsWith(shut, end) && c.text.endsWith(shut)) end += shut.length;`, leaving unmatched `$(\left( | \right)$`.
- **Repro:** In a LaTeX field, type `$(` (auto-closes to `$(|)$`), then type `\left(` and accept the suggestion.
- **Suggested Fix:** Only consume the trailing closer when brackets are currently balanced as if auto-paired (or track the exact auto-inserted closer position from `texhighlight.ts`).

### 38. LaTeX text accents parser fails on `\"{\i{}}`, leaves stray spaces/`{}` after unbraced `\"\i ve` / `\"\i{}ve`, and drops KaTeX `\d{}`
- **Location:** `src/core/tex-accents.ts:50-56`, `src/domain/mathengine.ts:168-175`
- **Root Cause:**
  1. `s.indexOf('}', j)` stops at the inner `}` of `\"{\i{}}`, leaving `base = "i{"` and making `(?:\{\})?` on line 53 unreachable dead code.
  2. Unbraced `\i`/`\j` (`:55`) does not consume trailing spaces or `{}` (unlike `LETTER` on `:42`), rendering `na\"\i ve` as `naï ve` and `na\"\i{}ve` as `naï{}ve` in Document mode.
  3. Empty `\d{}` in KaTeX skips `:170` (`a.base` empty) and strips the combining dot at `:175`, rendering blank.
- **Repro:** Enter `na\"{\i{}}ve`, `na\"\i ve`, `na\"\i{}ve` in canvas/Document text, or `$\text{\d{}}$` under KaTeX.
- **Suggested Fix:** Match balanced braces for `{...}`, consume trailing `{}` or spaces after unbraced `\i`/`\j`, and preserve combining marks for empty-base accents in `mathengine.ts`.

### 39. Spread Out (`spread.ts`) layout edge cases: overlapping isolated nodes, inverted Y-flip on undirected components, and misleading feedback on all-layered networks
- **Location:** `src/domain/spread.ts:164-169, 224-228`, `src/editors/networkeditor.ts:450-455`, `src/domain/network.ts:980-982`
- **Root Cause:**
  1. Isolated (`lone`) nodes (`spread.ts:224-228`) are laid out on a fixed `step × step` grid ignoring `half[g]` (`opts.size`), so wide isolated labels overlap and encroach on the row above.
  2. For undirected components (`spread.ts:167-168`), `fy = -P[0][1]` with `flipY = fy < -1e-9` flips node 0 to the **bottom-left** when `P[0][1] > 0` instead of keeping it at the top-left (y-up coordinates).
  3. `networkeditor.ts:451` flashes `"Vertices placed by their edges"` even when all vertices are on layers and `network.ts:980` returns `false`.
- **Repro:** Click **Spread Out** on isolated graph nodes with long labels, on an undirected component, or on an all-layered network.
- **Suggested Fix:** Pack `lone` nodes using `half[g]` widths/heights; invert the undirected `flipY` comparison (`fy > 1e-9`); check the return value of `spread()` in `networkeditor.ts`.

### 40. Hidden shapes still act as anchor-snap and connector-attachment targets
- **Location:** `src/application/app.ts:1687-1693` (`snapPoint`), `3128-3131` (`move`), `1751-1759` (`linkAt`)
- **Root Cause:** Unlike smart-snap boxes (`L1698, L3155`), anchor snapping and `linkAt()` iterate `shapes()` without skipping `s.hidden === true`.
- **Repro:** Hide a Rectangle via Layers, then drag another shape or draw a connector across where it sits — shapes snap to invisible anchors and connectors flash/attach to the hidden Rectangle.
- **Suggested Fix:** Add `if (s.hidden) continue;` in `snapPoint()`, `move` anchor snapping, and `linkAt()`.

### 41. Smart-snap alignment guide lines draw at the pre-drag cross-axis position
- **Location:** `src/core/smart-snap.ts:57-61`, `src/application/app.ts:3155-3160`
- **Root Cause:** `snapTranslation()` receives pre-drag `box` plus cumulative `(dx, dy)`, but line 59 computes guide line endpoints from unmoved `box[cross]` instead of `box[cross] + (axis === 'x' ? dy : dx)`.
- **Repro:** Place two Rectangles at `y = 0`, drag one 400px downward and align its left edge with the other — the vertical snap line only spans `y = 0..50`, 350px away from the dragged shape.
- **Suggested Fix:** Offset `box[cross]` by `axis === 'x' ? dy : dx` when computing `lo` and `hi`.

### 42. Crossing hops (`cross: 'hop'`) fail over rotated rectangles and ellipses
- **Location:** `src/domain/shapes.ts:372-376`, `src/domain/rotate.ts:55-56`
- **Root Cause:** `hopsFor()` assumes `rect` always returns 2 diagonal points `[nw, se]`. For rotated rects, `rotate.ts:56` returns 4 rotated corners `[nw, ne, se, sw]`, so line 374 constructs an axis-aligned box from `nw` and `ne` (the top edge only). For `ellipse`, `samples()` returns only 2 bbox corners, testing against a diagonal chord rather than the perimeter.
- **Repro:** Rotate a Rectangle 45°, draw a Line across it, and enable **Crossings → Hop**.
- **Suggested Fix:** When `o.type === 'rect' && q.length === 4`, return `[...q, q[0]]`; sample ellipse perimeter points for `hopsFor()`.

### 43. `boolean.ts` (`combineGeom` / `containsClosedShape`) and canvas overlays ignore `objectScale`
- **Location:** `src/domain/boolean.ts:27-70`, `src/application/app.ts:2195-2204`, `src/domain/scale.ts:22`
- **Root Cause:** `boolean.ts:outline()` reads raw unscaled geometry, `scale.ts:22` omits `guides`, and `app.ts:2196-2204` places polyline `+` insertion buttons from raw `s.pts`.
- **Repro:** Scale a Rectangle to `2×` and run Boolean Combine, Bucket Fill, or double-click-to-label in its outer half; or select a `2×` Curve/Polyline and observe detached guide lines / `+` markers.
- **Suggested Fix:** Scale `outline()` points by `objectScale(s)` about the shape centre, wrap `guides` in `scale.ts`, and map polyline `+` midpoints through `objectScale`.

### 44. Geometry panel allows negative dimensions and `a1 >= a2` on arcs, causing shapes to vanish
- **Location:** `src/application/app.ts:4114, 4121, 4259-4264`, `src/domain/shapes.ts:1872-1874`
- **Root Cause:** Typing or stepping length fields (`w`, `h`, `rx`, `ry`, `r`) below `0` writes invalid negative SVG attributes (shape and hit target vanish). On `arc`, line 4121 only normalizes `a2` when editing `a2`, ignoring edits to `a1`; when `a2 <= a1`, `T.arc.svg` returns `''`.
- **Repro:** Set a Rectangle's `w` to `-2` in Geometry, or set an Arc's `a1` to `180` when `a2 = 90`.
- **Suggested Fix:** Clamp positive dimension fields to a minimum (`> 0`) and normalize `a2` with `normA2` whenever either `a1` or `a2` changes.

### 45. `pointercancel` commits interrupted drags and can stick the canvas in two-click creation mode
- **Location:** `src/application/app.ts:3313-3404`
- **Root Cause:** `endDrag` handles both `pointerup` and `pointercancel`, but only checks `e?.type === 'pointercancel'` for `d.mode === 'guide'` (`L3316`). Other modes commit partial drags; a cancelled short press in `d.mode === 'create'` enters `lineDraft` (`L3374`), sticking two-click drawing mode active.
- **Repro:** Trigger `pointercancel` (e.g. touch palm rejection / OS gesture) mid-drag or right after `pointerdown` with the Line/Rectangle tool.
- **Suggested Fix:** Route `e?.type === 'pointercancel'` to `cancelDrag()` at the top of `endDrag()`.

### 46. Document view `editingIdx` (and pending math `iePend`) is never reset when switching files or switching to Diagram mode
- **Location:** `src/application/docview.ts:456, 713-745, 1611-1615, 1648-1656`
- **Root Cause:** Clicks outside `#docview` (sidebar file switch, mode toggle) are ignored by `docview.ts:1651`, and neither `openDiagram()` nor `render()` resets `editingIdx` / `iePend` when `doc()` changes.
- **Repro:** Click block 0 to edit it in Classic document A, then click Classic document B in the sidebar — document B opens with block 0 already in live edit mode.
- **Suggested Fix:** Track the last rendered `doc()` reference inside `docview.ts` and reset `editingIdx = -1` and `iePend = null` when `doc()` changes or `openDiagram()` runs.

### 47. Opening a `#share=` link on initial load is immediately hidden behind Quick or Table mode
- **Location:** `src/application/app.ts:7568, 7584, 7752-7758`
- **Root Cause:** After `init()` decodes `#share=...` and opens the shared file, `TD.ready.then()` unconditionally restores `QUICK_KEY` / `TABLE_KEY` from `localStorage` (`if (!EMBED)`), covering the shared document (unlike `hashchange` at `L5401`, which exits Quick/Table mode).
- **Repro:** Switch to Quick (or Table) mode, close the tab, and open a `#share=...` URL in a new tab.
- **Suggested Fix:** Skip restoring `QUICK_KEY`/`TABLE_KEY` when `init()` opened a shared link (or `launchQueue` file).

### 48. Async LaTeX PDF export (`exportTexPdf`) drops linked export-folder permission and can overwrite the wrong document's PDF on file switch
- **Location:** `src/application/app.ts:7219-7223, 6595-6602, 7071`
- **Root Cause:** `exportTexPdf` omits `await askDir()` before `await compileFile()` (losing transient user activation for `requestPermission()` on >5s compiles), reads `slug()`, `pagesSuffix()`, and `state.docId` *after* the `await` (writing under the newly selected document's name/folder if the user switched files mid-compile), and calls `taken()` with stale `tikzText`, corrupting the LaTeX modal's diff baseline.
- **Repro:** Link an export folder, trigger LaTeX PDF export on Document A, and switch to Document B while compiling.
- **Suggested Fix:** Call `await askDir()` and snapshot `{ docId, filename }` before `await compileFile()`, and omit `taken()` in `exportTexPdf()`.

### 49. Timing Diagrams: Adjacent `U` / unlabelled `D` segments with different background styles merge in `drawRow()`, hiding hatched fills
- **Location:** `src/domain/timing.ts:878`
- **Root Cause:** `if (band && p === c && seg.t == null) return;` merges consecutive `U`/unlabelled `D` segments without comparing `(band.seg.bg || null) === (seg.bg || null)`.
- **Repro:** On default Timing diagram (`5U`), pick **Hatched** (`W`) and paint only the second half of `5U`; the hatching is invisible on canvas despite being present in the generated code.
- **Suggested Fix:** Add `&& (band.seg.bg || null) === (seg.bg || null)` to the merge condition on line 878.

### 50. Graph Editor: Reversing a `<-` edge leaves the arrow pointing in the same direction
- **Location:** `src/editors/grapheditor.ts:196-207`
- **Root Cause:** `reverseEdge()` swaps `[e.a, e.b] = [e.b, e.a]`, flips `<-` to `->` (`:199`), and leaves `->` alone (`:202`). Turning `a <- b` into `b -> a` is a double negation: the arrow still points from `b` to `a`.
- **Repro:** Write `a <- b;` in Graph editor code, select the edge, and click **Reverse Direction** → becomes `b -> a;`.
- **Suggested Fix:** Swap `[e.a, e.b]` and normalize `<-` to `->` *without* flipping `op` twice (or keep `e.op = '->'` only when `e.op === '->'`, leaving endpoints unswapped when changing `<-` to `->`).

### 51. FSM / Automata: Falsy-zero check `!F.DIRS[side]` resets `initial right` (`0°`) back to Left when toggling Accepting
- **Location:** `src/editors/fsmeditor.ts:83`, `src/domain/automata.ts:36` (`DIRS.right = 0`)
- **Root Cause:** `!F.DIRS['right']` evaluates `!0 === true`, replacing `initial right` with bare `initial` (Left).
- **Repro:** Select `q0`, set **Arrow from** to **Right**, then toggle **Accepting: Yes** (`A`). The initial arrow jumps back to Left.
- **Suggested Fix:** Check `F.DIRS[side] == null` instead of `!F.DIRS[side]`.

---

## Low

### 52. `captionTex()` breaks on escaped `\$` and `\\` before `%`/`&`/`#`
- **Location:** `src/domain/tikz-figure.ts:76-78`
- **Root Cause:** `s.split(/(\$[^$]*\$)/)` treats text between escaped `\$` signs (e.g. `Save \$5 (50% off) on \$10`) as math mode and skips escaping `%`; `foo\\%` likewise leaves `%` unescaped because `[^\\]` does not match the second `\`.
- **Suggested Fix:** Split on unescaped `$` and count preceding backslashes before escaping `%&#`.

### 53. `TextDock.svelte`: Clicking the `Environment` button while its menu is open re-opens the menu instead of toggling closed
- **Location:** `src/ui/TextDock.svelte:122-133, 164`, `packages/kit/src/ContextMenu.svelte:38`
- **Root Cause:** `envMenu()` passes `owner: envBtn` (so click-outside ignores `envBtn`), but does not track whether its menu is already open, unconditionally opening a fresh menu on the second click.
- **Suggested Fix:** Track the open menu handle and close-and-return when already open (as in `src/ui/services/table.ts:495`).

### 54. Colour Picker: Pressing `Escape` while typing in Hex/RGBA commits the edit, loses focus to `document.body`, and unmounts the interior before fade-out
- **Location:** `packages/kit/src/colour-picker.svelte.ts:76-88`, `src/ui/services/colorpicker.svelte.ts:77-83, 106`
- **Root Cause:** Calling `.blur()` inside `onclose` fires `change` on edited Hex/RGBA inputs even on `Escape`, drops focus to `document.body` (the capture `Escape` listener prevents `Popover.svelte`'s focus-restore handler), and synchronously calls `unmount(view)` before the 120ms popover fade completes.
- **Suggested Fix:** Skip blurring/committing when dismissed via `Escape`, let `Popover.svelte` restore focus to `anchor`, and defer `unmount(view)` until the fade finishes.

### 55. `openDialog()` & `ContextMenu.svelte`: Deferred initial-focus callbacks do not check `closed` / `leaving`, stealing focus into a closing overlay
- **Location:** `packages/kit/src/services/dialog.ts:64-71, 101-104`, `packages/kit/src/ContextMenu.svelte:22-32, 37`
- **Root Cause:** `dialog.ts:101` (`requestAnimationFrame`) and `ContextMenu.svelte:37` (`tick().then(...)`) focus elements inside the overlay without checking `if (closed)` / `if (leaving)`. If dismissed on the same frame/tick, focus is stolen back into the fading-out overlay and lost to `document.body` when removed.
- **Suggested Fix:** Guard with `if (closed) return;` in `dialog.ts:101` and `if (leaving) return;` in `ContextMenu.svelte:37`.

---

## Resolution (2026-12-13)

Every finding was checked against the source before it was changed, and all 55 are fixed. The tests named below replay the repros; they were also run on the old code (`da51dbb`), where they fail (36 in Firefox only: Chromium and WebKit allow for the rounding error). Unless another file is named, a finding's test is in `tests/suites/99-audit-2026-12.js`, under its number.

| # | Outcome |
| --- | --- |
| 1 | Fixed. Test: `tests/parser-hangs.mjs` (two new cases). |
| 2 | Fixed, with one more cause: undo looked for the open diagram by object, and a diagram put back from JSON is another object. It is found by its key now. |
| 3–11, 13–32, 34–37, 40, 42–47, 49–51, 54 | Fixed. Where the fix differs from the suggestion, see below. |
| 12, 52 | Fixed. A picture with `&` in it is sized by `\adjustbox`; others keep `\scalebox` and `\resizebox`. Compile uses the size chosen for the figure too. Test: `tests/tikz-figure.mjs` (compiled with pdfLaTeX). |
| 33, 48, 55 | Fixed; read through, no test of their own. |
| 38 | Fixed. `\d{}` under KaTeX draws its dot with `\raisebox`, as KaTeX has no combining mark to keep. |
| 39 | Fixed. Test: `tests/tikz-figure.mjs`. An all-layered network says so instead of claiming it placed the vertices (new caption, English and Thai). |
| 41 | Fixed. Test: `tests/smart-snap.mjs`. |
| 53 | Fixed; checked by hand in the app. |

Where the fix isn't the one suggested:

- **23:** swapping the names alone crosses the wires of a single part mirrored along itself (a level resistor, left to right), which worked before. There they keep their places.
- **37:** the closer typed with the bracket is remembered; only without that does a count of the line's brackets decide.
- **49:** pdfLaTeX draws no crossing where only the background changes, so the fill is split there and the outline goes on. It does draw one for a plain `D` after a labelled `D{X}`, which the canvas had merged; that is fixed too.
- **50:** the operator stays as written: `a <- b` reversed is `b <- a`.
- **54:** the source's comments said Esc kept a half-typed colour. It drops it now, as the app's other fields do, and the comments say so.

Also fixed: the Quantum editor had the missing blur of #24; a Feynman coordinate on a line with no name wrote its placeholder into the code.

Found while fixing #2, and fixed: a step of the Document's page could lose what was drawn on the canvas after it. A diagram added to the page, drawn in, then undone and redone came back empty, and one deleted, brought back, drawn in, then redone and undone came back without the later drawing. A diagram a step takes off the page is now kept as it was at that moment, and one still on the page takes back only the fields the step changed. Test: "document undo" in the same suite.
