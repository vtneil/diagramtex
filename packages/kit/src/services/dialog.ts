// Dialogs in place of the browser's alert / confirm / prompt, drawn by the kit's Dialog. Each returns a Promise:
//   confirmDialog(…) → true / false          promptDialog(…) → the text, or null       alertDialog(…) → undefined
//   chooseDialog(…) → the index of the way chosen in its dropdown when OK is pressed, or null
//   askDialog(…) → 'ok', 'alt' (a second answer: the plain button at the left) or null
// Keyboard: Enter activates the focused button (the default one when the focus is in the text field), Esc cancels,
// Tab stays inside the dialog. Focus returns to where it was when the dialog closes. Destructive confirmations show
// the action in red and start with the focus on Cancel (Apple HIG: a destructive action shouldn't be the one a stray
// Return triggers). One dialog is shown at a time: a new one cancels the one on screen.
import { unmount } from 'svelte';
import { message as msg, type Message } from '../i18n.js';
import Dialog from '../Dialog.svelte';
import { mountFrame } from '../mount-frame.js';
import { fadeOutDialog } from '../modal.js';

type Text = string | Message;
export interface DialogOptions {
  title: Text;
  message?: Text;
  /** a text field holding this (a prompt); null: none */
  input?: string | null;
  /** the field takes several lines (Enter is a new line, Ctrl+Enter answers) */
  multiline?: boolean;
  ok?: Text;
  /** null: no Cancel (an alert) */
  cancel?: Text | null;
  /** a destructive action: red, and the focus starts on Cancel */
  danger?: boolean;
  readonly?: boolean;
  placeholder?: string;
  /** HTML shown under the field as it is typed (a title with maths, say); the caller escapes it */
  preview?: ((value: string) => string) | null;
  /** the preview is interface text about what is typed (what was understood, what can't be used), not how it reads */
  notes?: boolean;
  /** ways to do the action: a dropdown at the left, the first chosen at first (chooseDialog) */
  choices?: Text[];
  /** the dropdown's name, for screen readers */
  choiceLabel?: Text;
  /** a warning for each choice, shown while it is the one chosen */
  choiceNotes?: (Text | null)[];
  /** a second way to answer: a plain button at the left (askDialog) */
  alt?: Text;
  /** a plain button at the left of a prompt that changes what its field holds (Add My Macros, say); the dialog stays open */
  fill?: { label: Text; with: (value: string) => string };
}
export type DialogOverrides = Partial<Omit<DialogOptions, 'title' | 'message' | 'choices'>>;

let open: { finish(yes: boolean | 'alt'): void } | null = null; // the dialog on screen; a new one cancels it

/** The general dialog the others are made from; what it resolves to depends on what it holds (see above). */
export function openDialog({ title, message = '', input = null, multiline = false, ok = msg('ui.ok', 'OK'), cancel = msg('ui.cancel', 'Cancel'), danger = false, readonly = false, placeholder = '', preview = null, notes = false, choices = undefined, alt = undefined, choiceLabel = undefined, choiceNotes = undefined, fill }: DialogOptions): Promise<boolean | string | number | null | undefined> {
  if (open) open.finish(false);
  const prev = document.activeElement;
  const root = document.createElement('div');
  root.className = 'td-dialog';
  const component = mountFrame(root, Dialog, { title, message, input, multiline, ok, cancel, danger, readonly, placeholder, preview: !!preview, notes, choices, choiceLabel, choiceNotes, alt, fill: fill?.label });
  document.body.appendChild(root);
  const box = root.firstElementChild, inp = root.querySelector<HTMLInputElement | HTMLTextAreaElement>('.tdd-in'), pv = root.querySelector('.tdd-pv');
  if (preview && inp && pv) {
    const show = () => { pv.innerHTML = preview(inp.value); };
    show(); inp.addEventListener('input', show);
  }
  const okBtn = root.querySelector('[data-r="1"]'), cancelBtn = root.querySelector('[data-r="0"]'), altBtn = root.querySelector('[data-r="2"]'), pick = root.querySelector<HTMLSelectElement>('select.tdd-pick');

  return new Promise((resolve) => {
    let closed = false;
    function finish(yes: boolean | 'alt') {
      if (closed || !root.isConnected) return;
      closed = true; open = null;
      resolve(alt ? (yes === 'alt' ? 'alt' : yes === true ? 'ok' : null) : choices ? (yes === true && pick ? +pick.value : null) : input == null ? (cancel ? yes === true : undefined) : yes ? inp!.value : null);
      if (prev && prev.isConnected && (prev as HTMLElement).focus) (prev as HTMLElement).focus({ preventScroll: true });
      // the answer is in and the focus back at once; the dialog fades out (kit.css, .td-dialog-leaving), then goes
      fadeOutDialog(root, () => { if (root.isConnected) { void unmount(component); root.remove(); } });
    }
    open = { finish };
    root.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-r]');
      const r = b && b.dataset.r;
      if (fill && inp && (e.target as Element).closest('[data-fill]')) { inp.value = fill.with(inp.value); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); return; }
      if (r) finish(r === '2' ? 'alt' : r === '1');
    });
    // a press on the scrim does nothing (as with a native modal); stop it reaching the page's click-outside handlers,
    // which would otherwise close what is open behind the dialog
    for (const t of ['pointerdown', 'mousedown']) root.addEventListener(t, (e) => { e.stopPropagation(); if (e.target === root) e.preventDefault(); });
    root.tabIndex = -1;
    root.addEventListener('keydown', (e) => {
      // the dropdown's own keys (its menu opens and is worked from the document: services/selectmenu.svelte.ts),
      // except Esc with its menu shut, and Tab
      if (e.target === pick && e.key !== 'Tab' && !(e.key === 'Escape' && !document.querySelector('.selmenu:not([hidden])'))) return;
      e.stopPropagation();
      if (closed) { e.preventDefault(); return; }
      if (e.key === 'Escape') { e.preventDefault(); finish(!cancel); return; }
      if (e.key === 'Enter' && !(multiline && e.target === inp && !(e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        if ((e.target as Element).closest?.('[data-fill]')) { (e.target as HTMLElement).click(); return; }
        finish(e.target === cancelBtn ? false : altBtn && e.target === altBtn ? 'alt' : e.target === okBtn || e.target === inp || !danger ? true : false);
        return;
      }
      if (e.key === 'Tab') { // keep the focus inside
        const f = [...box!.querySelectorAll<HTMLElement>('input, textarea, select, button')];
        const i = f.indexOf(document.activeElement as HTMLElement), n = f.length;
        e.preventDefault();
        if (!n) return;
        f[e.shiftKey ? (i <= 0 ? n - 1 : i - 1) : (i + 1) % n].focus();
      }
    });
    requestAnimationFrame(() => {
      if (closed) return; // answered within the frame: the focus is already back where it was
      if (inp) { inp.focus(); inp.select(); }
      else ((danger && cancelBtn ? cancelBtn : okBtn) as HTMLElement).focus();
    });
  });
}

/** Asks before something that can't be undone: true for OK, false for Cancel. */
export const confirmDialog = (title: Text, message?: Text, opts: DialogOverrides = {}) => openDialog({ title, message, ok: msg('ui.ok', 'OK'), ...opts }) as Promise<boolean>;
/** Asks for a line of text (`multiline` for several): the text for OK, null for Cancel. */
export const promptDialog = (title: Text, value = '', opts: DialogOverrides = {}) => openDialog({ title, input: value, ...opts }) as Promise<string | null>;
/** Says something that needs an answer before going on, with OK alone. */
export const alertDialog = (title: Text, message?: Text, opts: DialogOverrides = {}) => openDialog({ title, message, cancel: null, ...opts }) as Promise<void>;
/** Asks how to do the action (a dropdown of `choices`): the index chosen for OK, null for Cancel. */
export const chooseDialog = (title: Text, message: Text | undefined, choices: Text[], opts: DialogOverrides = {}) => openDialog({ title, message, choices, ...opts }) as Promise<number | null>;
/** Two ways to answer and Cancel: 'ok' (the main button), 'alt' (the plain one at the left) or null. */
export const askDialog = (title: Text, message: Text | undefined, opts: DialogOverrides & { ok: Text; alt: Text }) => openDialog({ title, message, ...opts }) as Promise<'ok' | 'alt' | null>;
