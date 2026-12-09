# Browser testing

The suites drive real browsers over WebDriver with `selenium-webdriver`
(`tests/webdriver.mjs`), in three engines: Chromium, WebKit and Firefox.

| Engine | Browser | WebDriver server |
| --- | --- | --- |
| `chromium` | Google Chrome (`CHROME=/path`; without one, Selenium Manager downloads Chrome for Testing) | chromedriver, fetched by Selenium Manager |
| `firefox` | Firefox (`FIREFOX=/path`) | geckodriver, fetched by Selenium Manager |
| `webkit` | macOS: Safari. Linux: WebKitGTK's MiniBrowser | macOS: `safaridriver` (run `safaridriver --enable` once). Linux: `WebKitWebDriver` (`apt install webkit2gtk-driver`) |

```sh
npm ci
safaridriver --enable   # macOS, once (asks for your password)
npm test                # Chromium, WebKit and Firefox
npm run test:webkit     # one engine (also test:chromium, test:firefox)
TEST_BROWSERS=chromium,firefox node tests/label-clipping.mjs   # the engines a run without a flag uses
```

`WEBDRIVER_URL_<ENGINE>` (e.g. `WEBDRIVER_URL_WEBKIT=http://127.0.0.1:4444`) uses a WebDriver
server that is already running, such as WebKitGTK in a Linux container.

The main runner executes every suite in `tests/suites/` in **Chromium, WebKit and Firefox (Gecko)**. Each gets the same fixture files, test code, golden checks and LaTeX
compilation checks. It uses new isolated profiles, local bundled fonts, a fixed
viewport and no service worker, without opening personal browser data.

`tests/webdriver.mjs` gives the suites a small Playwright-shaped API (`page.evaluate`,
`page.locator(…).click()`, `page.mouse`, `page.keyboard`, screenshots), so a suite reads the same in
every engine. What WebDriver has no command for runs inside the page (`tests/webdriver-page.js`, put at
the top of every page by a per-context local proxy): console messages, exceptions and CSP violations,
downloads, functions exposed to the page, and media emulation (print, colour scheme, reduced motion)
outside Chromium. Chromium uses its DevTools commands through chromedriver for the viewport, device
pixel ratio, media emulation, PDF and wheel input. A long `evaluate` is collected in short polls, so
other commands can run while it waits. Each context is its own origin (its own proxy), so a new context
starts with empty storage.

What differs between engines:

- Pointer positions are whole CSS pixels (WebDriver pointer actions take integers); a click lands on
  a whole-pixel point inside the element that is not covered by another one. Before it, the element
  is scrolled into view (in the window and in any scrolling panel it's in), and it must keep the
  same box for two frames with no animation running on it or a parent (a menu's pop-in).
- Safari and WebKitGTK draw at their screen's device pixel ratio: a test asking for
  `deviceScaleFactor` 2 (or 1 on a Retina Mac, for Safari) gets a warning and the screen's ratio.
  Firefox sets it when it starts (`layout.css.devPixelsPerPx`), Chromium per page.
- Safari runs in a visible window, one session at a time, and its viewport can't be larger than the
  screen. WebKitGTK's MiniBrowser needs a display (CI runs it under `xvfb-run`).
- A test's code runs in a task of its own in Safari and WebKitGTK. Their drivers run a script in a way
  that lets a Trusted Types policy's `createHTML` run the microtasks queued so far. Svelte calls one
  while it builds a component, so its flush would run halfway through the build, and that component
  would never draw a change again. Page scripts, timers and real events don't do this, so the app
  in Safari is unaffected.
- WebKitGTK's driver releases a middle or right button as the left one, and the page keeps the
  button held. `browser.leftButtonOnly` says so: a right click there is made of the page's own
  events (pointerdown to contextmenu), and a middle-button pan uses Space and the left button (the
  same pan).
- chromedriver releases a middle button as if the right one were still held (no pointerup follows,
  so a pan never ends): in Chromium a middle button goes down, moves and comes up by DevTools
  commands (`Input.dispatchMouseEvent`).
- WebKitGTK takes its language from the environment, so the adapter gives WebKitWebDriver the
  locale the test asks for (`LANG`, `LANGUAGE`); CI's `C.UTF-8` sorted capitals first.
- WebKitGTK (Safari likely too) gives an SVG picture inside an `<image>` (every label) a whole-pixel
  size: 231 by 18.16 is laid out 231 by 19, and fitted (`meet`) into its box it came out 4% narrow.
  A label's picture and the `<image>` that draws it are both stretched (`preserveAspectRatio="none"`;
  they have the same proportions); a test that draws one itself does the same.
- Phone widths: Firefox and MiniBrowser keep their windows 450 to 500 px wide at least. The adapter
  gives Firefox a profile whose window has no minimum (`userChrome.css`), and MiniBrowser a GTK
  style sheet that shrinks its toolbar, so a 375 px viewport is 375 px.
- `page.pdf()` works in Chromium and Firefox only. A download is recorded (`suggestedFilename()`,
  `url()`), not saved.
- The browser's own PWA install offer (a trusted `beforeinstallprompt`) is swallowed: real Chrome
  offers to install the app once the profile has been used enough, and the PWA tests send their own.

Additional real-input tests run in each browser before the in-page suites:
language selection with the mouse in light/dark mode and persistence after reload;
keyboard selection and dismissal; and document/diagram controls, title renaming
and engine selection; language links in both guides; and unchanged maths during
English → Thai → English switches. The maths check compares exact pixels, logical
measurements, selected engine and document source in both Diagram and Document
views, for both KaTeX and Temml. It includes accents, fractions, sums, matrices and
Thai text. The shared renderer marks formula language as unknown (`lang=""`),
separating formula shaping from UI locale. Removing this boundary reproduces the
WebKit vector-accent width change and fails the test.

Synthetic `.click()` does not reproduce Safari's mouse-focus
sequence: a button can lose focus on mouse down, hiding a popover before click.
The shared language menu now prevents that default blur and focuses the option.

```sh
npm run test:webkit
npm run test:firefox
npm run test:chromium
node tests/run.mjs 'Localization:' --webkit
node tests/run.mjs 'Browser UI:'
node tests/run.mjs --dist          # after npm run build
node tests/run.mjs --no-tex        # same suites/goldens; skips pdflatex
```

GitHub Actions (`.github/workflows/ci.yml`) shows separate `build`, `typecheck`, and
`label-glyphs` jobs. The build uploads `dist/` as an artifact; every browser-test job
installs the locked dependencies and tests that same production build.

`safari (functional)` and `safari (checks)` run the same suites in Safari on a macOS
runner (`sudo safaridriver --enable`, then `--webkit`). The Linux jobs test WebKit as
WebKitGTK, which shares Safari's engine but not its text, scrollbars or driver.
These jobs report but don't gate: `deploy` doesn't wait for them, and a release
tag's run skips them. Safari's driver sometimes times out starting a session, so
`launchBrowser` asks it up to three times.

The runner is an Intel one (`macos-15-intel`). On Apple-silicon runners Safari has no
working GPU and drew no canvas or label picture, so every pixel check failed there.
Each specialist check has 15 minutes, and Safari is closed after each one, since a
stopped check left Safari paired with its session. `STARTUP_TIMEOUT_MS=90000` gives
the slower runner 90 s to open the app instead of 30. Two things in Safari on that
runner shaped the tests:
- It leaves the screen beyond the display unpainted, so a shot taken there is black.
  Checks keep what they photograph within about 1000 by 1300 px.
- It draws a grey hairline along the top row of the window. Panels that are
  photographed sit 8 px down to stay clear of it.

The functional suite is split into `functional (chromium)`, `functional (webkit)`,
and `functional (firefox)`, each using `--dist --no-tex`. Specialist checks appear
as separate jobs such as `browser-check (label-clipping)`,
`browser-check (page-print)`, and `browser-check (modal-responsive)`. Each specialist
runner retains its existing browser coverage; cross-engine parity comparisons
remain together. Every job runs on its own GitHub-hosted runner, a fresh machine,
so browser startup, preview-fade checks, and performance measurements never compete
with another suite even though the jobs run in parallel.

Test jobs depend only on the build, so a failing suite does not prevent the other
suites from reporting results. A failed typecheck or glyph
check still fails the pipeline.

Existing diagnostic screenshots and reports are retained for one week on failed
browser jobs. Download them from that job's artifacts. CI sets `TMPDIR` to
`.ci-artifacts/` inside the checkout, and uploads only the `diagramtex-*` diagnostic
directories, excluding temporary browser profiles. The npm download cache is
read by every job and updated only by `build` to avoid concurrent cache writes.

Browser startup and navigation have a separate 30-second budget; ordinary
interactions and assertions retain their 10-second timeout. Initial loading and
reload checks use the same readiness helper, covering runtime registration,
`TD.ready`, fonts, and the loading screen. Startup failures retain `startup.json`
(state, recent request/HTTP errors, script exceptions, resource timings) and a
best-effort screenshot under `diagramtex-startup-*` in the failed job's artifacts.

Local `npm test` also compiles the exported LaTeX, cached by content and TeX version.

`npm run test:clipping` compares KaTeX label images with an unclipped copy of the
same contents in all three browsers. Integral limits and trigonometric superscripts
are checked at four font sizes, magnified six times. This catches clipping shared
by every browser that browser parity cannot detect. Label images retain the
measured text paint overflow around their logical layout box; geometry and hit
targets continue to use the logical box.

`npm run test:alignment` checks painted positions for left, centre and right
alignment in both maths engines and all three browsers, on the canvas and in standalone SVGs.
It covers natural multiline labels and explicitly sized text boxes. The browser
UI suite also opens the Document editor and verifies its compact single-row
toolbar, retained text selection, and access to controls on narrow paper.

`npm run test:performance` uses an optional ignored local
`tests/test_page.diagramtex`, or generated maths labels when that file is absent.
Set `DIAGRAMTEX_PERFORMANCE_FILE` to use another local project. It runs each browser and
engine. It reports frame and input-handler timings for wheel scroll and zoom at
100% and 400%, and also exercises a middle-button pointer pan. It asserts that
view-only movement does not parse formulae, clear measurement caches or replace
shape nodes. Unrelated font-loading notifications must also leave drawing caches
intact. Timing values are diagnostic rather than CI pass/fail thresholds; native
Safari still needs separate profiling. See [the investigation](rendering-performance.md).

Native macOS Safari has a separate diagnostic runner. Enable Remote Automation
in Safari, start `/usr/bin/safaridriver -p 48484`, then run
`npm run test:safari -- --dist --bitmap-experiment` after building. It requests
automatic profiling, creates its own automation session, and closes only that
session. `SAFARIDRIVER_URL` overrides the local driver URL. The report includes
the actual Safari version, viewport and device pixel ratio. Ablation trials
remove label images or prose objects; the optional bitmap trial changes only
the test session's image resources. It is not a production preview renderer.

`npm run test:document-performance` uses 100 generated Classic Document text
blocks in both maths engines and all three browsers. Zoom must retain content/divider nodes,
avoid natural block measurements and leave the rapidly changing control style
off the paper root. The runner records timings without hardware-dependent CI
thresholds; `--containment-experiment` applies a diagnostic containment rule.

`npm run test:display` compares mounted canvas labels with the self-contained
vector-export resource at fractional positions, rotation and 25–400% zoom.
It checks resource bytes as well as painted glyphs. `--html-image-experiment`
reproduces a rejected display path; `--report-only` records its known differences.
The main suite checks Blob sharing, unchanged URLs during camera movement,
export independence and URL retirement after the last mounted reference.

`npm run test:text-width -- --dist` checks WebKit's painted repeated-word widths
on the same canvas in both engines, at 75%, 175% and 400% zoom, DPR 1 and DPR 2,
and two fractional camera positions. It compares bold prose and maths text in
labels with different suffixes and a wider multiline/matrix context. Screenshots
measure the actual word ink rather than relying only on DOM boxes. The bound is
two CSS pixels, allowing edge rasterisation at fractional positions. The current
192 captures pass; screenshots and measurements are saved in a temporary report
folder. `--chromium` runs the same cases in Chromium instead. No renderer offsets
or browser-specific style changes are applied. **This test does not establish parity for
prose following different formulae on the same wrapped line.** Its two-pixel
raster tolerance also does not establish subpixel layout equality.

`npm run test:inline-layout` is a strict, app-independent regression diagnostic
for the remaining WebKit inline-layout issue. It uses one bundled font, ordinary
HTML and fractional-width empty spacers. There is no KaTeX/Temml, application
stylesheet, SVG/foreignObject, engine change, Blob URL or fade. Identical text
currently measures 56.375px throughout Chromium and alternates between 57px and
58px in WebKit. The strict command intentionally fails while this discrepancy
remains; it is not included in CI as a passing guard. `-- --report-only` records
the same measurements without a failing exit status. Each run produces a
standalone HTML reproduction, local font, paired screenshots and JSON in a
temporary directory. The HTML can also be opened independently in native Safari.


Native Safari accepts `--no-profiling` for frame measurements without inspector
overhead, `--document` for Classic Document zoom, and `--data-image-control` to
compare the live Blob path with identical SVG data URIs. `--capture-variants`
saves paired screenshots. The HTML-image and fixed-density bitmap experiments
remain diagnostic only. See [the investigation](rendering-performance.md) for
accepted changes and rejected alternatives.

## Export snapshots

Both browsers compare against the same text goldens in `tests/golden/`. The former
WebKit-only overrides have been removed along with the browser-specific KaTeX
MathML fallback. Shared placement snapshots were regenerated after loading fonts before measurement
and retaining fractional font-design metrics. This also corrects directory-tree
measurements made with the typewriter font. Updates affect measured bounds and
consistent 3D depth ordering, not the exported formula source.

```sh
node tests/run.mjs --chromium --update
npm test
```

## Direct rendering parity

```sh
npm run test:parity
node tests/rendering-parity.mjs --dist
node tests/rendering-parity.mjs --report-only  # collect evidence without a failing exit
```

Twenty-one formulae cover scripts, fractions, integrals, sums, matrices, cases,
brackets, vectors, font variants, radicals, accents, text, boxes, nested accents, braces, aligned equations and labelled arrows. Each engine (KaTeX
and Temml) is compared between browsers in canvas labels at 25%, 100% and 200%,
ordinary document maths and standalone SVG exports: **420 comparisons** (Chromium–WebKit and Chromium–Firefox).
Standalone SVGs open as XML in a separate page using embedded fonts and styles.

The runner waits for fonts and paint, then compares logical width/height and
rasterised ink. Geometry may differ by at most 2px or 3%, whichever is larger.
Ink may differ by at most 8% after a two-pixel neighbourhood search to allow
antialiasing. Missing glyph ink, invalid SVG/XML and runtime errors also fail.
No expected visual differences are silently accepted as new baselines.

The output directory is printed at completion. `report.html` contains paired
screenshots and every formula's result; `report.json` contains dimensions, ink
bounds, mismatch ratios and errors. The command returns nonzero on mismatches.
Both engines now pass all 420 comparisons at these original tolerances. KaTeX
keeps its HTML renderer. Temml's MathML is laid out as SVG paths by the local
MathJax typesetter, avoiding independent native-MathML geometry decisions.

The SVG label boundary is an image containing the engine's unchanged layout in
an origin-based viewport. The outer diagram transforms the whole image. The
label has its actual styled fonts embedded; only needed faces are copied. The
same normal HTML layout is used for measurement, with bundled fonts loaded before
first use. This removes floating positioned descendants without a symbol offset,
browser-specific coordinate adjustment or renderer substitution for WebKit.
Exports remain self-contained and vector based, though embedded label fonts can
make SVG files larger. The image cache is bounded to 256 entries.

## Complementary layout and painting checks

```sh
npm run test:rendering
npm run test:document
```

The painting check catches labels drawn outside their SVG foreignObject bounds
through zoom, scroll, block editing and offline SVG/HTML export. Correct DOM
geometry alone misses the WebKit displaced-glyph bug. The document check verifies
fixed paper width, line wrapping, divider positions, zoom anchoring, print layout
and clearance for the right scrollbar in all three browsers. The painting check also verifies that coloured hats and vectors stay above and
horizontally attached to their bases after panning at 75%, 150% and 200% zoom.

The view-update regression also checks that pan/zoom obtains canvas geometry
before SVG writes. Ruler tests exercise resizing and rendered tick alignment,
so a stale viewport snapshot cannot silently pass the performance checks.

PWA tests simulate browser install offers and verify user-triggered prompting,
English/Thai labels, dismissal, expired offers, and installation notifications
from this tab or another tab. Installed display modes and the legacy standalone
flag hide the action. These tests exercise the UI lifecycle without installing
an app on the test machine; native prompt availability is controlled by the browser.

## Engine switching while rendering

`npm run test:math-loading` tests Chromium, WebKit and Firefox with a real compilation
worker and controlled result delivery. It verifies bidirectional reuse of existing engine
image URLs and DOM nodes, progressive replacement, responsive pan/selection/name
editing, cancelled stale results, complete exports, preserved Document editors,
and the yielding fallback when workers are unavailable.

`npm run test:math-loading-performance` measures a cold KaTeX-to-Temml switch
(`--reverse` measures Temml-to-KaTeX)
using the same optional local/generated fixture as the movement benchmark.
`--document` selects 100 generated text blocks instead. Timings are reported;
the assertions require worker use, input before loading finishes and zero target
compilations on the UI thread. `--profile --chromium` saves a diagnostic CPU
profile under `/tmp/diagramtex-loading-profile.json`. Native Safari's equivalent
is `npm run test:safari -- --dist --no-profiling --transition`.

Preview-dependent visual/timing checks await `TD.math.whenReady()` before taking
final measurements. The runtime check switches to Temml after an offline reload
and from a local file, verifying the worker precache and cooperative fallback.

## Output while rendering

`npm run test:output-readiness -- --dist` gates real worker delivery in Chromium
and WebKit for both switch directions. Global Print, Ctrl/Cmd+P, export-menu
PNG/SVG/PDF, HTML and LaTeX actions are blocked while compilation or staged
publication is pending. The controls re-enable automatically; `.diagramtex`
project saving remains available. Existing export popovers close when rendering
starts, and stale controls and keyboard shortcuts cannot bypass the guard.

Right-click image/code output checks the selected objects' dependencies instead
of global readiness, including labels inside components. A ready object can
export SVG or PNG while other objects remain pending; unfinished objects cannot.
Readiness probes force deferred compilation for cold objects. They do not
synchronously compile equations to answer a readiness check.

Browser-menu Print cannot be cancelled from `beforeprint`; while busy, print
styles hide the document and show only a localized not-ready notice. The test
checks these styles and their cleanup. Low-level final SVG/TikZ builders remain
available for internal composition; user-facing actions enforce the output gate.

## Preview replacement and Page printing

`npm run test:preview-fade -- --dist` independently holds real worker results
and image decoding in Chromium, WebKit and Firefox, in both engine directions. The old
image node, URL and dimensions must remain unchanged until decoding completes.
The new preview must then regain opacity monotonically over 300ms, with no blank
or downward flash. Reduced-motion mode keeps full contrast and swaps decoded
content without animation. A cancelled decode cannot publish into the next engine
or hold its readiness promise open. Readiness includes the finite reveal, so
output controls stay blocked until it finishes.

Document blocks publish once all their formulas are ready. Stable HTML wrappers
fade as a unit; nested pending labels do not multiply opacity. Canvas and sidebar
labels retain their decoded resources until replacement is ready.

`npm run test:page-print -- --dist` exercises the actual two-page print preparation
in both engines. HTML sheet containers fill the printable page area; absolutely
positioned SVGs preserve their aspect ratio inside those containers. Physical
paper dimensions are declared by `@page`, rather than duplicated as a normal-flow
SVG height. Chromium's produced PDF is checked for exactly two pages.

Native Safari 27.2 was also checked using the system print-preview UI, with the
same A4 printer, scaling, duplex and header/footer settings: the old layout showed
four sheets, with a blank after each source page; the page-area layout showed two.
No physical print job was sent. Safari's WebDriver has no PDF printing, so the
automated WebKit checks validate prepared layout,
while the native preview count is a separate manual regression check.

## Generation priority

`npm run test:math-priority -- --dist` checks real worker dispatch in Chromium
and WebKit. On an engine change, visible canvas objects are requested first,
followed by the rest of the current Page sheet and then background content.
Page membership is captured from the existing measured geometry before clearing
engine caches, so the selected-element Properties panel can replace page
thumbnails without losing current-page priority. Cached bounds are read without
regenerating their label HTML.

Document requests use the old block rectangles: visible blocks first, then other
blocks on the current page. Ready blocks publish in the same priority order,
including when many blocks share one cached formula. Heading counters are still
computed in document order, and model/z-order are unchanged. The active Classic
diagram and on-screen Whiteboard objects are checked too.

Only one compilation is sent to the worker at a time. Unstarted work stays in
the application priority queue; an already-running formula is allowed to finish.
Cached result publication and the one-formula-per-task fallback use the same
priorities. The test covers both engine directions, warm caches, scrolled
Documents, nested view modes and a missing Worker API.

### Expected CSP diagnostics in negative tests

The malicious HTML table-import case wraps only its hostile payload in
`T.expectInlineHandlerCsp`. The runner records at most one exact inline-handler
`script-src` rejection during that scope under **expected security rejections**.
Some browsers keep the parsed document inert without emitting a console error,
so no diagnostic is required. The test still asserts that the handler/script did
not execute and that active markup did not enter the imported model.

Unexpected console errors, other CSP violations, additional matching violations,
and the same rejection outside that scope still fail the run. Page exceptions
remain fatal. `tests/console-errors.test.mjs` verifies those boundaries and runs
with the shared suite. This changes test reporting only; the app's CSP is unchanged.
A page exception names the test that was running when it was thrown, `(during …)`
(`window.__testName`, set by `tests/lib.js` and `tests/browser-ui.mjs`). So does a
WebDriver command that fails, such as Chrome's "Timed out receiving message from
renderer" when the page has been busy for 30 s: each shared test reports its start
to Node as it begins. A shared test that never settles fails by name after 2 minutes
(`T.TEST_TIMEOUT`), and a script that runs 2 minutes fails instead of holding later
commands for 10. Tests over 10 s are listed at the end as **slow tests**. They are not
failures, but they are the ones a slower CI runner can push past chromedriver's 30 s.

Waiting for a condition beats waiting for a time. A fixed sleep followed by a single
read, a fixed number of frames after a resize, or a wall-clock budget under a few
seconds passes on a fast machine and fails now and then on a loaded runner. Poll for
what the test needs, with a deadline, and keep budgets that guard against hangs
generous.

### Mixed math/prose vector labels and LaTeX reference

`npm run test:mixed-labels -- --dist` covers the three reported unitary/permutation
labels, in both maths engines and all three browsers, DPR 1/2, 100%, 400% and 1200% camera scale,
and two fractional positions. Labels are first created through the real app.
The emitted SVG must contain explicit outlines for these bundled-font cases,
with no foreignObject or native text. Tests compare actual path baseline
transforms (and the Temml SVG's mathematical origin), equal path data/advances
for the repeated word, and painted image ink. Raster tolerance is two physical
pixels at the antialiasing edges; advances must be exactly equal across contexts.

An independently compiled pdfLaTeX/Computer Modern reference supplies word
advances and the A–unitary baseline difference. Prose advances agree within
.002em; the baseline difference agrees within .00002em. No label is stretched to
meet those bounds. `npm run reference:mixed-labels` regenerates the checked-in
reference metrics and PNG using `pdflatex` and `uv`/PyMuPDF, and retains the PDF
and source in a temporary directory. Normal CI needs neither TeX nor Python for
this test. Each browser run writes a `comparison.html` sheet at a common nominal
font size, standalone browser SVGs, word screenshots and measurements. Formula
fonts and spacing remain engine-specific; the sheet exposes those differences.

`npm run generate:label-glyphs` extracts the exact outlines/advances from the
bundled KaTeX WOFF2 fonts with build-time Fontkit. CI checks reproducibility.
The fonts currently have no contextual shaping tables; generation fails if a
future font requires them. The font engine/WOFF2 decoder is not shipped to the
browser. Unsupported scripts, system fonts, small caps and text decoration use
native SVG text with applicable bundled faces embedded. The ordinary HTML
inline-layout diagnostic remains a known browser failure, separate from the
fixed mixed diagram-label path. Normal Document prose/editor HTML is unchanged.

`npm run test:format-preview` checks font, math style and size dropdown previews
with real mouse and keyboard interaction in Chromium, WebKit and Firefox, on both maths engines.
It verifies cancellation, selection-wide commits, live numeric sizes, undo, and that
provisional formatting cannot leak into saved project data or SVG exports. It also
checks Classic diagram names through rename, undo/redo, project round trips and reload.

### Firefox / Gecko coverage

The shared browser launcher rejects unknown engine names; a Firefox request cannot
silently run Chromium. Every shared standalone suite uses the same engine
matrix. Pass `--firefox`, `--webkit` or `--chromium` to select one engine; omitting
browser flags runs Chromium, WebKit and Firefox (or those `TEST_BROWSERS` names). `test:parity -- --firefox` compares Firefox directly
with Chromium, using the existing geometry and ink limits and shared references.
The default parity run compares WebKit and Firefox with Chromium.

Coverage includes real mouse/keyboard UI controls, saving and undo, both maths
engines, mixed-label baselines and repeated widths against the compiled LaTeX
reference, clipping, accents, display/export parity, Document layout and page
boundaries, print layout, background generation/readiness, fading, formatting
previews, and cache invariants during pan/zoom. Heavy stress bundles remain
optional: `npm run test:stress -- --firefox --fixture=interactive --switch-engines`.

Gecko gives synthetic `ClipboardEvent` instances their own clipboard instead of
retaining the supplied `DataTransfer`. Handler tests explicitly attach the same
fixture clipboard in every browser. This tests application clipboard handlers;
it does not claim to test OS clipboard integration. Error reports include both
message and stack, since Firefox stacks do not include the error message.

Firefox is the installed release in a new temporary profile, not a personal
Firefox profile. Native print dialogs still need manual checks. Every engine
verifies the prepared print sheets, and Chromium additionally verifies the
generated PDF page count.

### Construction tools and native nodes

`npm run test:construction` exercises real pointer and keyboard interactions in
Chromium, WebKit and Firefox: fill bucket hit testing, overlapping and locked
shapes, local magnification without camera/history mutations, multi-selection,
group scopes and layout controls, ruler guides, visibility/locking cycles, bounded coordinate prompts, context-menu/keyboard deletion, cancellation,
undo/redo, persistence, guide snapping, and native node/anchor inspector edits.
Screenshots cover the normal layout, a shorter tablet layout and the existing
portrait-phone guard. Responsive rail checks cover two columns in Diagram, Page
and Whiteboard, unchanged button sizes, flyouts, a scrolling fallback at tiny
heights, and restoring one column when the window grows taller.

The shared Construction suites compile native labels/pins, named anchor edges,
rotated nodes, imported nodes and group scopes with pdfLaTeX. Pure smart-snap
checks cover independent axes, equal spacing, negative coordinates, zoom-scaled
tolerance and explicit guides. Construction guides never enter SVG/TikZ exports.

`npm run test:modals` checks Import, LaTeX export and Chemistry dialogs at five
window sizes in English and Thai across all three browsers. Headers must contain
their controls without horizontal overflow, titles retain readable width, and
close/cancel buttons remain reachable in short windows. Screenshots are saved
for the compact layout.

`node tests/context-menu-layout.mjs --dist` opens tall selection menus at the
lower-right edge of short windows, scrolls their root menus and enters image,
arrange, align and distribute submenus. All menu bounds must remain inside the
viewport and submenu actions remain clickable in Chromium, WebKit and Firefox.

`npm run test:snap-modes` checks the four-state magnet cycle, point placement,
object dragging, connector attachments, Alt bypass, preference reload and
migration from the old boolean setting in Chromium, WebKit and Firefox.
