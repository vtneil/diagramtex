# @diagramtex/kit

DiagramTeX's interface as a Svelte 5 component kit. It includes buttons, fields, switches, menus, popovers,
tooltips, dialogs, a colour picker, a command palette, panels, toolbars, lists, palettes and an editor window frame. It also ships the
services behind them and the design tokens they are drawn with.

The kit is DiagramTeX's own interface, published so that other apps can use it as well. The app consumes it from this
package, so what you see in DiagramTeX is what you get here.

Its look and feel:

- calm, dense and keyboard-first, for desktop tools
- warm paper and ink, with no accent hue (selection and danger in red pen, focus in blue pen)
- light, dark and Increase Contrast appearances
- Atkinson Hyperlegible type, with Sarabun for Thai
- captions in English and Thai

## Install

```sh
npm install @diagramtex/kit svelte
```

It needs Svelte 5.29 or later. The components are shipped as `.svelte` source, so your bundler compiles them with
your own Svelte: Vite with `@sveltejs/vite-plugin-svelte`, SvelteKit, or esbuild or Rollup with a Svelte plugin.

## Set up

Import the stylesheet once, before your own:

```ts
import '@diagramtex/kit/styles.css';
```

That one file is the three parts below, in this order. You can import them separately instead:

| File | What it holds |
|---|---|
| `@diagramtex/kit/styles/fonts.css` | Atkinson Hyperlegible Next and Mono, and Sarabun for Thai, served from the package. Optional: without it, the kit uses the system's UI font. |
| `@diagramtex/kit/styles/tokens.css` | Colours, pens, shadows, sizes, radii, type and motion, for light, dark and Increase Contrast. |
| `@diagramtex/kit/styles/kit.css` | The components. It also styles plain `button`, `input`, `select` and `textarea` elements and `body`, so a page built from the kit looks like one piece. |

Then choose the appearance and the language:

```ts
import { applyTheme, configureKit } from '@diagramtex/kit';

applyTheme('system');            // or 'light' / 'dark': sets <html data-theme>
configureKit({ language: 'en' }); // or 'th'
```

That is all most apps need. Components start the services they rely on when they mount: tooltips for buttons, the
menu for selects, typed slider readouts and the switches' sliding knob. No service runs until something asks for it,
so importing the kit has no side effects.

### Server-side rendering

The components render on the server. The services and the `open…()` functions need a browser, so call those from
event handlers or `onMount`.

## Example

```svelte
<script lang="ts">
  import { Panel, PanelSection, FormRow, TextField, NumberField, Select, Segmented, Slider, Switch, Button,
    ColourButton, openColourPicker, confirmDialog } from '@diagramtex/kit';

  let name = $state('Figure 1'), width = $state(4), align = $state('centre'), tilt = $state(0);
  let colour = $state<string | null>('#c62828'), grid = $state(true);
</script>

<Panel menusEnd style="width: 280px">
  <PanelSection title="Figure">
    <FormRow label="Name" for="name"><TextField id="name" value={name} oninput={(e) => (name = e.currentTarget.value)} /></FormRow>
    <FormRow label="Width" for="width" unit>
      <NumberField id="width" value={width} min="0" step="0.5" oninput={(e) => (width = +e.currentTarget.value)} /><span>cm</span>
    </FormRow>
    <FormRow label="Paper" for="paper">
      <Select id="paper" value="a4" options={[{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }]} />
    </FormRow>
    <FormRow label="Align">
      <Segmented panel label="Align" options={['left', 'centre', 'right'].map((v) => ({ label: v, on: align === v }))}
        onpick={(i, o) => (align = o.label!)} />
    </FormRow>
    <FormRow label="Tilt" for="tilt">
      <Slider id="tilt" min="-90" max="90" value={tilt} defaultValue={0} readout="{tilt}°" oninput={(e) => (tilt = +e.currentTarget.value)} />
    </FormRow>
    <FormRow label="Colour">
      <ColourButton css={colour ?? 'transparent'} none={!colour} label={colour ?? 'none'}
        onclick={(e) => openColourPicker(e.currentTarget, { value: colour, nullable: true, oninput: (v) => (colour = v), onchange: (v) => (colour = v) })} />
    </FormRow>
    <FormRow><Switch checked={grid} onchange={(e) => (grid = e.currentTarget.checked)}>Show the grid</Switch></FormRow>
  </PanelSection>
  <PanelSection>
    <Button variant="primary" onclick={async () => { if (await confirmDialog('Reset the figure?', 'Its settings go back to the defaults.')) name = 'Figure 1'; }}>Reset</Button>
  </PanelSection>
</Panel>
```

A command palette on ⌘K (Ctrl+K elsewhere):

```ts
import { openCommandPalette, type Command } from '@diagramtex/kit';

const commands = (): Command[] => [
  { label: 'New File', group: 'File', icon: 'newFile', key: 'Ctrl+N', run: newFile },
  { label: 'Delete', detail: 'the selection', group: 'Edit', icon: 'delete', key: 'Delete', danger: true, run: remove },
];
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCommandPalette({ commands, groups: ['File', 'Edit'] }); }
});
```

Fields take `value` and never write over what is being typed. They update only when the value really changes, so
`0.` stays `0.` while someone types `0.5`. The `liveValue` attachment does the same for your own inputs:
`<input {@attach liveValue(x)}>`.

## Components

Every component passes on the usual HTML attributes of the element it draws. The prop types ship with the package.
The catalog (below) shows every variant.

### Buttons, icons and keys

| Component | Use |
|---|---|
| `Button` | The one outlined button. `variant="primary"` (solid ink) is only for a view's single main action. Also takes `danger`, `size`, `icon` and `soon`. |
| `IconButton` | A toolbar or row button drawn as an icon. Its `title` becomes the tooltip, and the label for screen readers. |
| `SplitButton` | A main action with a chevron beside it for its options. |
| `Icon` | One line icon by name (`ICONS`, `IconName`). `iconSvg(name)` gives the markup as a string. |
| `Kbd` | A key, written the Windows way (`Ctrl+Shift+Z`) and shown as the platform has it (⇧⌘Z on a Mac). `keyLabel()` and `macKeys()` do the same in strings. |
| `Separator`, `Spacer` | Toolbar rules and gaps. |

### Fields and switches

| Component | Use |
|---|---|
| `TextField`, `NumberField`, `TextArea`, `SearchField` | Text, numbers, several lines (`code` for code), and search. A search field is tinted until it has focus; every other editable field is white. |
| `TexField` | A field for LaTeX: `tx="math"` (maths without `$`) or `tx="text"` (text with `$math$`), each with its standard placeholder. |
| `Select` | Every pick-one list. A native `<select>` stays underneath for its value, change events and type-to-select, and the kit's menu draws it. Options can carry a drawing (`svg`), a note or a font. `pictures` and `columns` lay them out as a grid of tiles; `custom` adds a typed value. |
| `Segmented` | A one-of switch with a sliding knob, or toggles (`many`). `onpick(index, option)` hears a click. Use `panel` inside a Panel, and `class="seg-align"` with `ALIGN_ICON` for alignment. |
| `Checkbox`, `Switch` | A checkbox, and a single on/off setting (`role="switch"`). |
| `Slider` | A slider and its readout. The readout can be typed into, and a double click resets the slider to `defaultValue`. |
| `ColourButton` | A colour's swatch and its name. |
| `Swatches` | A grid of colour chips. |
| `ColourPicker` | The colour picker's body: a saturation and value square, hue and alpha strips, Hex and RGBA fields, and presets. Hex accepts six or eight digits with an optional leading `#`. It draws a `ColourPickerModel` and reports to `ColourPickerActions`. Most apps call `openColourPicker()` instead. |

### Menus and floating layers

| Component or function | Use |
|---|---|
| `Menu`, `MenuItem`, `ContextMenu`, `openContextMenu(items, x, y, onpick)` | Menus with icons, keys, submenus, tiles and dangerous items. `tidyMenu()` drops stray separators. A menu that closes gives the keys back to what had them, or lets them go when that was the page itself. |
| `Popover`, `openPopover(anchor, { content })` | A raised sheet under its control. It closes on Esc or a press outside it. A function returned by `content` runs once the sheet has faded out and gone (to unmount what it drew). |
| `Flyout` | A tool button that opens a panel of choices beside it. |
| `Tooltip` | The tooltip itself. Its service turns every `title` on the page into one after 800 ms, and then shows the next at once. |
| `TextPopup`, `openTextPopup(host, opts)` | An in-place text editor over an item: one line, a paragraph or code, with maths. |
| `openColourPicker(anchor, opts)` | The colour picker in a popover. It answers `#rrggbb`, or `#rrggbbaa` for a see-through colour, or `null` for No Colour (with `nullable`). `oninput` hears each step of a drag and `onchange` the value it settles on. Its swatches are `presets` (`DEFAULT_SWATCHES` by default); with `onpresets` the user can change them. `palettes` (`{ name, colours }[]`) adds a dropdown over the swatches to show other sets. |
| `CommandPalette`, `openCommandPalette({ commands })` | A command palette (⌘K). Each command has a `label`, a `run()` and optionally a `group`, `detail`, `keywords`, `icon` or `svg`, `key` and `danger`. With nothing typed it lists every command under its group's heading. Typing ranks matches by where the words fall: start of the name, start of a word, anywhere, then in the details. `scoreCommand()` is that ranking, for an app with its own controller. Bind the shortcut yourself (example below). |
| `confirmDialog`, `promptDialog`, `alertDialog`, `chooseDialog`, `askDialog`, `openDialog` | Clicking dialog text keeps keyboard focus inside. Dialogs in place of the browser's `confirm`, `prompt` and `alert`. Each returns a promise. `danger: true` turns the action red and starts the focus on Cancel. `fill: { label, with }` gives a prompt a button that changes what its field holds. |
| `hintToast(host)` | Toasts that stack like a deck: `show(message, ms, kind)`, where `kind` is `info`, `ok`, `warn`, `error` or `plain`. `task(key, message)` gives a toast that can `update`, then end with `done` or `fail`. |
| `openModal`, `closeModal`, `mountFrame` | Modal windows and the editor frame's plumbing. |

### Panels, lists and toolbars

| Component | Use |
|---|---|
| `Panel` | A properties panel, 280 px wide in DiagramTeX: sections, an 84 px label column and 28 px rows. `menusEnd` makes its menus open leftwards, for a panel on the window's right. |
| `PanelSection`, `FormRow`, `Help` | A section with its title, count and actions; a labelled row (`unit` for a value and its unit, `column` for a full-width control); and help, a hint or an error. |
| `ListRow` | A 28 px row in a list or tree, with renaming, a lead, a trail and actions. |
| `Tile`, `TileGrid` | Picture tiles. |
| `Badge`, `EmptyState` | A count, and what an empty list says. |
| `Toolbar`, `ToolbarGroup`, `fitToolbar()` | A toolbar that stays on one line. As it narrows it sheds labels, then icons, then scrolls. It never wraps in the middle of a control. |
| `Palette`, `filterPalette()` | A searchable palette of parts, as rows or a grid, with folding categories. |
| `CodePane` | A code panel with a title, a count and a Copy button. |
| `EditorFrame` | An editor window: a palette, a stage, a side panel and the code. |

## Imperative markup

For code that builds HTML strings, `buttonClass()`, `emptyStateHtml()`, `badgeHtml()`, `splitButtonHtml()` and
`escapeHtml()` produce the same markup as the components. The services treat both kinds the same: any `<select>` gets
the kit's menu, and any `title` gets the kit's tooltip.

## Configuration

```ts
configureKit({
  language: 'th',                 // the kit's own captions: 'en', 'th', or a language you add
  translate, locale, setLocale,   // or route every caption through your app's translator (see below)
  mathInput: () => myMathInput,   // a maths editor for TextPopup (MathLive in DiagramTeX); none by default
  menusEndWithin: '#sidebar',     // menus opened inside these open leftwards (default: a Panel with menusEnd)
  switchTracks: '.my-seg',        // more switch tracks that get the sliding knob
});
```

## Captions and languages

The kit's captions are English, with Thai built in. To add another language:

```ts
import { addTranslations, setLanguage } from '@diagramtex/kit';
addTranslations('de', { 'ui.cancel': 'Abbrechen', 'ui.copy': 'Kopieren' /* … */ });
setLanguage('de');
```

An app with its own translator can hand it over instead. The kit's captions then go through it by id, and follow its
language store:

```ts
import { useTranslator } from '@diagramtex/kit/i18n';
useTranslator((id, fallback, params) => myT(id, fallback, params), myLocaleStore, mySetLocale);
```

The ids, with their English text:

- `ui.copy` Copy
- `ui.cancel` Cancel
- `ui.ok` OK
- `ui.done` Done
- `ui.colour` Colour
- `ui.text.and.maths.editor` Text and maths editor
- `ed.para` Paragraph, $math$ — Enter: new line · {mod}Enter or Esc: done
- `color.none` No Colour
- `color.presets` Preset colours
- `color.editPresets` Change Preset Colours
- `color.editDone` Done (click a swatch to replace it)
- `kit.textPopup.text` Text, $math$ — Enter to finish
- `kit.textPopup.math` Maths, without $ — Enter to finish
- `kit.textPopup.code` Code — Enter: new line · {mod}Enter or Esc: done
- `kit.textPopup.loadingMathLive` Loading MathLive…
- `kit.palette.nothingMatches` Nothing matches “{query}”
- `kit.commands.label` and `kit.commands.placeholder` Search commands
- `pal.results` Results
- `pal.empty` Nothing found for “{q}”
- `pal.foot.choose` choose, `pal.foot.run` run and `pal.foot.close` close
- `kit.slider.value` Slider value
- `kit.slider.editValue` Edit slider value
- `kit.toolbar.scrollBack` Show the controls to the left
- `kit.toolbar.scrollOn` Show the controls to the right
- the TeX field placeholders and titles, `kit.tx.math`, `kit.tx.text`, `kit.tx.textTitle`, `kit.tx.noneMath` and
  `kit.tx.noneText` (in `TX_PLACEHOLDER` and `TX_TITLE`)

The ids are also listed in `src/i18n/th.ts`. Dialogs, menus and toasts show the text you give them.

## Theming

Everything is drawn with CSS custom properties from `tokens.css`. To retheme the kit, set them on `:root` after the
kit's stylesheet, and under `:root[data-theme=dark]` for the dark appearance:

| Tokens | What they set |
|---|---|
| `--paper`, `--sheet`, `--sheet-raised`, `--well` | Surfaces, from the window's base to raised sheets and tinted (read-only) wells. |
| `--ink`, `--graphite`, `--pencil`, `--faint` | Text and icons, by emphasis. |
| `--redpen`, `--bluepen`, `--marker`, `--okpen` | Selection and danger, focus and construction, waiting (unsaved), and saved. |
| `--rule`, `--rule-soft`, `--rule-strong`, `--wash`, `--wash-strong` | Hairlines, hover, and selected fills. |
| `--font-ui`, `--font-mono`, `--fs-caption` … `--fs-title` | Type: 10, 11, 12, 13 and 15 px. |
| `--ctl`, `--ctl-sm`, `--r-sm`, `--r`, `--r-lg`, `--r-xl` | Control heights (28 and 24 px) and radii (4, 8, 12 and 20 px). |
| `--ease`, `--ease-spring`, `--t-press`, `--shadow-pop`, `--shadow-modal` | Motion and elevation. |

## The catalog

Every component in every state, in light and dark and in English and Thai, built from the package's sources and
nothing else:

```sh
npm run catalog                      # http://127.0.0.1:5174/
npm run catalog -- --out ./catalog   # or write it as static files
```

## Building

```sh
npm run build   # svelte-package into dist/, then scripts/verify-dist.mjs
npm run check   # svelte-check
```

`verify-dist.mjs` checks that the package stands on its own:

- every exported path exists
- every import resolves inside `dist/`, and `svelte` is the only dependency
- nothing reaches back into DiagramTeX
- every font the stylesheets name is there

## Licence

Copyright © 2026 Vivatsathorn Thitasirivit. MIT: see [LICENSE](LICENSE) and [LICENSING.md](LICENSING.md). The
fonts keep their own licence (SIL Open Font License 1.1), shipped beside them. The DiagramTeX application itself is
AGPL-3.0-or-later; the kit is not.
