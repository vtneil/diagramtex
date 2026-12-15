// Open the colour picker (ColourPicker.svelte) under a control, in the kit's Popover:
//   openColourPicker(button, { value: '#c62828', onchange: (v) => … })
// It answers #rrggbb, or #rrggbbaa for a see-through colour, or null for No Colour; `oninput` hears each step of a
// drag and `onchange` the value it settles on. It closes on Esc (before anything under it hears the key; what is half
// typed in a field is dropped, and the focus goes back to the control), or on a press outside it, after No Colour, or
// by the handle's close(), when a field being typed in gives its value first.
import { flushSync, mount, unmount } from 'svelte';
import { t } from './i18n.js';
import { openPopover, type PopoverHandle } from './open-popover.js';
import ColourPicker, { type ColourPickerModel, type ColourPickerActions } from './ColourPicker.svelte';
import { parseColour, setHsvaFromRgb, applyColourField, hexOfHsva, type Hsva } from './colour-math.js';

/** Sixteen presets: reds to purples, blues and greens, then greys to white. */
export const DEFAULT_SWATCHES = ['#c62828', '#e8a33d', '#f5e44c', '#7e5530', '#8fd14f', '#4a7a1e', '#b02ad6', '#8a2be2',
  '#5b8ede', '#7adfc5', '#c5e897', '#000000', '#4a4a4a', '#9e9e9e', '#808080', '#ffffff'];

export interface ColourPickerOptions {
  /** the colour shown: any CSS colour (#rgb, #rrggbb, #rrggbbaa, rgb(), a name), or null for none */
  value?: string | null;
  /** a No Colour button (`noneLabel` names it: "Default", say) */
  nullable?: boolean;
  noneLabel?: string;
  /** the swatches: CSS colours, or { css, title } to name them. Default DEFAULT_SWATCHES */
  presets?: (string | { css: string; title: string })[];
  /** let the user change the swatches (Change Preset Colours, then a click on a swatch puts the colour there); hears
   *  the new list, to keep it */
  onpresets?: (presets: string[]) => void;
  /** more sets of swatches, chosen in a dropdown over them; `presets` come first ("Presets") */
  palettes?: { name: string; colours: string[] }[];
  /** the popover's accessible name. Default "Colour" */
  label?: string;
  oninput?: (value: string | null) => void;
  onchange?: (value: string | null) => void;
  onclose?: () => void;
}
export interface ColourPickerHandle {
  readonly el: HTMLElement;
  readonly closed: boolean;
  close(): void;
}

let open: PopoverHandle | null = null;
export function openColourPicker(anchor: Element, opts: ColourPickerOptions = {}): ColourPickerHandle {
  open?.close();
  const cur: Hsva & { none: boolean; editing: boolean } = { h: 0, s: 0, v: 0, a: 1, none: !opts.value, editing: false };
  const p = parseColour(opts.value) ?? { r: 0, g: 0, b: 0, a: 1 };
  setHsvaFromRgb(cur, p.r, p.g, p.b, p.a);
  let presets = (opts.presets ?? DEFAULT_SWATCHES).map((c) => (typeof c === 'string' ? { css: c, title: c } : { ...c }));
  const model: ColourPickerModel = $state({ nullable: !!opts.nullable, noneLabel: opts.noneLabel || t('color.none', 'No Colour'), h: 0, s: 0, v: 0, a: 1,
    none: false, presets: [], canEdit: !!opts.onpresets, editing: false });
  const sets = opts.palettes ?? [];
  let set = -1; // the palette shown; -1: the presets
  const shown = () => (set < 0 ? presets : sets[set].colours.map((c) => ({ css: c, title: c })));
  if (sets.length) model.palettes = [{ key: '', label: t('color.own', 'Presets') }, ...sets.map((p, i) => ({ key: String(i), label: p.name }))];
  const sync = () => { Object.assign(model, { palette: set < 0 ? '' : String(set), canEdit: !!opts.onpresets && set < 0, h: cur.h, s: cur.s, v: cur.v, a: cur.a, none: cur.none, editing: cur.editing, presets: shown().map((x) => ({ ...x })) }); flushSync(); };
  const value = () => (cur.none ? null : hexOfHsva(cur));
  const emit = (final: boolean) => { sync(); const v = value(); if (final) opts.onchange?.(v); else opts.oninput?.(v); };
  const act: ColourPickerActions = {
    none() { cur.none = true; emit(true); handle.close(); },
    sv(s, v, final) { cur.s = s; cur.v = v; cur.none = false; emit(final); },
    hue(h, final) { cur.h = h; cur.none = false; emit(final); },
    alpha(a, final) { cur.a = a; cur.none = false; emit(final); },
    field(f, raw) { if (dropping) return; if (!applyColourField(cur, f, raw)) { sync(); return; } cur.none = false; emit(true); },
    preset(i) {
      if (cur.editing) {
        const v = hexOfHsva(cur);
        presets[i] = { css: v, title: v };
        presets = presets.slice();
        sync(); opts.onpresets?.(presets.map((x) => x.css));
        return;
      }
      const q = parseColour(shown()[i].css);
      if (!q) return;
      setHsvaFromRgb(cur, q.r, q.g, q.b, q.a);
      cur.none = false;
      emit(true);
    },
    edit() { cur.editing = !cur.editing; sync(); },
    palette(key) { set = key === '' ? -1 : +key; cur.editing = false; sync(); },
  };
  sync();
  // Esc closes the picker before anything under it hears it (a panel or a dialog it was opened from)
  let dropping = false;
  const esc = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return; // (an open dropdown took it, to close first)
    e.preventDefault(); e.stopPropagation();
    const inside = pop.el.contains(document.activeElement);
    dropping = true;
    pop.close();
    if (inside && anchor instanceof HTMLElement && anchor.isConnected) anchor.focus({ preventScroll: true });
  };
  const pop = openPopover(anchor, {
    class: 'cp', inset: 12, width: 240, label: opts.label || t('ui.colour', 'Colour'),
    content(body) { const view = mount(ColourPicker, { target: body, props: { model, act } }); return () => void unmount(view); }, // (once faded out)
    onclose() {
      document.removeEventListener('keydown', esc, true);
      if (pop.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      if (open === pop) open = null;
      opts.onclose?.();
    },
  });
  document.addEventListener('keydown', esc, true);
  open = pop;
  const handle: ColourPickerHandle = { get el() { return pop.el; }, get closed() { return pop.closed; }, close: () => pop.close() };
  return handle;
}
