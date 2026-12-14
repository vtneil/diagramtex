// The command palette (CommandPalette.svelte) with a controller of its own:
//   openCommandPalette({ commands: [{ label: 'Save', key: 'Ctrl+S', group: 'File', run: save }, …] })
// One field finds commands as they are typed and runs the one picked (Enter or a click). Arrow keys, Tab, Ctrl+N / P
// and Page Up / Down move through the results; Esc or a press outside closes it and gives the focus back. With nothing
// typed it lists every command under its group's heading; while searching, each result names its group.
// Bind it to a key yourself (⌘K / Ctrl+K is usual); calling it while it is open selects what was typed.
import { flushSync, mount, unmount } from 'svelte';
import { t } from './i18n.js';
import CommandPalette, { type CommandPaletteModel } from './CommandPalette.svelte';
import type { IconName } from './icons.js';

export interface Command {
  label: string;
  /** shown after the name, quieter, and searched */
  detail?: string;
  /** the group it is listed under (and searched by) */
  group?: string;
  /** more words to find it by (other names, the English name in a translated interface) */
  keywords?: string;
  icon?: IconName;
  /** or a drawing of its own: full <svg> markup */
  svg?: string;
  /** its shortcut, written the Windows way (Ctrl+S): shown as the platform has it */
  key?: string;
  /** a command that deletes: red pen when chosen */
  danger?: boolean;
  run: () => void;
}
export interface CommandPaletteOptions {
  /** the commands, or a function that lists them each time the palette opens */
  commands: Command[] | (() => Command[]);
  /** the groups' order; others follow in the order they first appear */
  groups?: string[];
  /** the dialog's name and the field's placeholder. Default "Search commands" */
  label?: string;
  placeholder?: string;
  /** what an empty result says. Default "Nothing found for “…”" */
  empty?: (query: string) => string;
  /** the box's widest (default 560px; it narrows to fit) */
  width?: number;
  /** the area it centres over, below its top (default the window) */
  area?: () => DOMRect;
  onclose?: () => void;
}
export interface CommandPaletteHandle {
  readonly closed: boolean;
  close(): void;
}

/** Letters without their accents, in lower case: "Bézier" matches "bezier". */
export const normaliseSearch = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** How well a name matches the words typed (normalised, as normaliseSearch gives them); 0: it doesn't. Every word must
 *  be found: at the start of the name counts most, then at the start of a word in it, anywhere in it, in `more` (the
 *  detail, group and other words), and last as letters in order ("bzc" finds "bézier curve"). A command with a key,
 *  then a shorter name, comes first among equals. */
export function scoreCommand(name: string, more: string, words: string[], hasKey = false): number {
  let total = 0;
  for (const w of words) {
    let s = 0;
    if (name.startsWith(w)) s = 100;
    else if (new RegExp('(^|[\\s/(:·-])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(name)) s = 80;
    else if (name.includes(w)) s = 60;
    else if (more.includes(w)) s = 35;
    else { let i = 0; for (const ch of name) if (ch === w[i]) i++; if (i === w.length && w.length > 1) s = 15; }
    if (!s) return 0;
    total += s;
  }
  return total + (hasKey ? 5 : 0) - name.length * 0.05;
}

let current: CommandPaletteHandle | null = null;
export function openCommandPalette(opts: CommandPaletteOptions): CommandPaletteHandle {
  if (current && !current.closed) { (document.querySelector('.cmdk:not(.closing) .cmdk-field input') as HTMLInputElement | null)?.select(); return current; }
  const prevFocus = document.activeElement as HTMLElement | null;
  const items = typeof opts.commands === 'function' ? opts.commands() : opts.commands;
  const order = [...(opts.groups ?? [])];
  for (const c of items) if (c.group && !order.includes(c.group)) order.push(c.group);
  const rank = (g?: string) => (g ? order.indexOf(g) : -1);

  const root = document.createElement('div');
  root.className = 'cmdk';
  document.body.appendChild(root);
  const model: CommandPaletteModel = $state({ rows: [], cur: 0, query: '', empty: '', left: 0, top: 0, width: opts.width ?? 560 });
  const view = mount(CommandPalette, { target: root, props: { model, label: opts.label, placeholder: opts.placeholder } });
  flushSync();
  const inp = root.querySelector<HTMLInputElement>('.cmdk-field input')!, list = root.querySelector<HTMLElement>('.cmdk-list')!;
  let shown: Command[] = [], words: string[] = [], closed = false;

  function place() {
    const a = opts.area?.() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const w = Math.min(opts.width ?? 560, Math.max(320, a.width - 32));
    Object.assign(model, { width: w, left: Math.max(8, Math.min(innerWidth - w - 8, a.left + a.width / 2 - w / 2)), top: Math.max(8, a.top + Math.min(120, a.height * 0.12)) });
  }
  function find() {
    words = normaliseSearch(inp.value).trim().split(/\s+/).filter(Boolean);
    if (!words.length) shown = items.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c.group) - rank(b.c.group) || a.i - b.i).map((r) => r.c);
    else shown = items.map((c, i) => ({ c, i, s: scoreCommand(normaliseSearch(c.label), normaliseSearch([c.detail, c.keywords, c.group].filter(Boolean).join(' ')), words, !!c.key) }))
      .filter((r) => r.s > 0).sort((a, b) => b.s - a.s || rank(a.c.group) - rank(b.c.group) || a.i - b.i).slice(0, 60).map((r) => r.c);
  }
  function draw() {
    model.cur = Math.min(model.cur, Math.max(0, shown.length - 1));
    model.rows = shown.map((c, i) => ({ label: c.label, detail: c.detail, icon: c.icon, svg: c.svg, key: c.key, danger: c.danger,
      section: !words.length && c.group && (i === 0 || shown[i - 1].group !== c.group) ? c.group : undefined, group: words.length ? c.group : undefined }));
    const q = inp.value.trim();
    model.empty = opts.empty ? opts.empty(q) : t('pal.empty', 'Nothing found for “{q}”', { q });
    flushSync();
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  const move = (to: number) => { if (!shown.length) return; model.cur = to; draw(); };
  function close(then?: () => void) {
    if (closed) return;
    closed = true;
    removeEventListener('resize', place);
    document.removeEventListener('keydown', escape, true);
    const done = () => { void unmount(view); root.remove(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
    else { root.classList.add('closing'); setTimeout(done, 120); }
    if (then) then();
    else if (prevFocus?.isConnected) prevFocus.focus({ preventScroll: true });
    opts.onclose?.();
  }
  // Esc closes it wherever the focus went
  function escape(e: KeyboardEvent) { if (e.key === 'Escape' && !root.contains(e.target as Node)) { e.preventDefault(); e.stopPropagation(); close(); } }
  function run(i: number) {
    const c = shown[i];
    if (!c) return;
    inp.blur();
    close(() => setTimeout(() => c.run(), 0)); // after the box lets go of the keyboard
  }
  inp.addEventListener('input', () => { model.query = inp.value; model.cur = 0; find(); draw(); });
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const n = shown.length, cur = model.cur;
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) || (e.ctrlKey && e.key === 'n')) { e.preventDefault(); move((cur + 1) % n); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) || (e.ctrlKey && e.key === 'p')) { e.preventDefault(); move((cur - 1 + n) % n); }
    else if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); move(Math.max(0, Math.min(n - 1, cur + (e.key === 'PageDown' ? 8 : -8)))); }
    else if (e.key === 'Enter') { e.preventDefault(); run(cur); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  list.addEventListener('pointermove', (e) => {
    const r = (e.target as Element).closest<HTMLElement>('.cmdk-row');
    if (r && +r.dataset.i! !== model.cur) { model.cur = +r.dataset.i!; flushSync(); }
  });
  list.addEventListener('click', (e) => { const r = (e.target as Element).closest<HTMLElement>('.cmdk-row'); if (r) run(+r.dataset.i!); });
  // a press anywhere else in the box leaves the keys with the field
  root.addEventListener('pointerdown', (e) => { if (e.target === root) { e.preventDefault(); close(); } else if (e.target !== inp) { e.preventDefault(); inp.focus({ preventScroll: true }); } });
  addEventListener('resize', place);
  document.addEventListener('keydown', escape, true);

  place(); find(); draw();
  inp.focus({ preventScroll: true });
  current = { get closed() { return closed; }, close: () => close() };
  return current;
}
