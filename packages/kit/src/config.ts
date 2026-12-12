// What an app tells the kit once, before it draws anything: configureKit({ … }). Everything is optional; the kit
// works without it, in English, with LaTeX text fields.
import type { Readable } from 'svelte/store';
import { setLanguage, useTranslator, type Translate } from './i18n.js';

/** A maths field to use in TextPopup in place of its LaTeX text field (DiagramTeX hands over MathLive). */
export interface MathInput {
  /** the person's choice of input: LaTeX (the kit's own field) or this one */
  readonly mode: 'latex' | 'mathlive';
  /** loads the field's library; rejects when it can't (offline before it was cached) */
  load(): Promise<unknown>;
  /** puts a field in `host`: `text` with its maths in $…$; `para` takes several lines; `prose`: new lines start as
   *  text; `start`: where the caret goes, or which mode an empty field starts in */
  mount(host: HTMLElement, opts: { text: string; para: boolean; prose: boolean; start: 'end' | 'math' | 'text'; onInput(text: string): void; onDone(): void }): { destroy(): void };
  /** switches the person's choice (to 'latex' when the library couldn't load) */
  set(mode: 'latex' | 'mathlive'): void;
}

export interface KitConfig {
  /** The language of the kit's own captions ('en', 'th', or one added with addTranslations), when the app has no
   *  translator of its own. */
  language?: string;
  /** The app's translator: the kit's captions go through it, by id (see the README for the ids), and follow `locale`,
   *  the app's language store. `setLocale` is called by setLanguage() (the catalog's language switch). */
  translate?: Translate;
  locale?: Readable<string>;
  setLocale?: (language: string) => void;
  /** A maths input for TextPopup (read when a popup opens, so it may be registered later). */
  mathInput?: () => MathInput | null | undefined;
  /** Select menus opened from inside these elements (a CSS selector) grow to the left, their right edge lined up with
   *  the control's: for a panel along the window's right side. Elsewhere a menu does so in the right 40% of the
   *  window. Default `[data-menus-end]` (a Panel with `menusEnd`). */
  menusEndWithin?: string;
  /** The app's own switch tracks (a CSS selector) that get the sliding knob too, besides the kit's: a toolbar's .seg,
   *  and the .seg-ctl tracks in a Panel and in an EditorFrame's side. */
  switchTracks?: string;
}

export const kitConfig: { mathInput: () => MathInput | null | undefined; menusEndWithin: string; switchTracks: string } = {
  mathInput: () => null,
  menusEndWithin: '[data-menus-end]',
  switchTracks: '',
};

export function configureKit(c: KitConfig): void {
  if (c.translate) useTranslator(c.translate, c.locale, c.setLocale);
  else if (c.language) setLanguage(c.language);
  if (c.mathInput) kitConfig.mathInput = c.mathInput;
  if (c.menusEndWithin) kitConfig.menusEndWithin = c.menusEndWithin;
  if (c.switchTracks) kitConfig.switchTracks = c.switchTracks;
}
