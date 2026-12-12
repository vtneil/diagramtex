<script lang="ts" module>
  import type { IconName } from './icons.js';
  /** A result: a named icon or a drawing of its own, a name and its detail, the group it is in (shown beside it
   *  while searching), a key, red when it deletes; `section` starts a group's heading. */
  export interface CommandRow { label: string; detail?: string; icon?: IconName; svg?: string; key?: string; group?: string; section?: string; danger?: boolean }
  export interface CommandPaletteModel {
    rows: CommandRow[]; cur: number; query: string;
    /** what an empty result says */
    empty: string;
    /** the box's place and width, in window pixels */
    left: number; top: number; width: number;
  }
  // default ids, one set per palette (a counter of its own, so the app's other generated ids don't shift)
  let seq = 0;
</script>
<script lang="ts">
  // The command palette (⌘K): a field over the results and a line of keys. openCommandPalette() keeps one and runs
  // what is picked; an app with its own controller (DiagramTeX's search) draws this from its own model and listens on
  // the field (`{idBase}In`) and the rows' data-i. The field keeps the focus; the result under the arrow keys (or the
  // pointer) is `cur`, marked by a fill.
  import { t, locale } from './i18n.js';
  import Icon from './Icon.svelte';
  import Kbd from './Kbd.svelte';
  import TextField from './TextField.svelte';
  import EmptyState from './EmptyState.svelte';
  let { model: m, label, placeholder, idBase }: {
    model: CommandPaletteModel;
    /** the dialog's name and the field's placeholder (default "Search commands") */
    label?: string; placeholder?: string;
    /** ids: the field is `{idBase}In`, the list `{idBase}List`, each row `{idBase}-{i}`. Default: unique */
    idBase?: string;
  } = $props();
  const own = 'cmdk-p' + ++seq;
  const base = $derived(idBase ?? own);
</script>
<div class="cmdk-box" role="dialog" aria-modal="true" aria-label={label ?? t('kit.commands.label', 'Search commands', {}, $locale)} style:width="{m.width}px" style:left="{m.left}px" style:top="{m.top}px">
  <div class="cmdk-field"><Icon name="search" />
    <TextField id={base + 'In'} value={m.query} spellcheck="false" autocomplete="off" role="combobox" aria-expanded="true" aria-controls={base + 'List'} aria-autocomplete="list"
      aria-activedescendant={m.rows.length ? base + '-' + m.cur : undefined} placeholder={placeholder ?? t('kit.commands.placeholder', 'Search commands', {}, $locale)} /></div>
  <div id={base + 'List'} class="cmdk-list" role="listbox" aria-label={t('pal.results', 'Results', {}, $locale)}>
    {#each m.rows as r, i (i)}
      {#if r.section}<div class="cmdk-sec" role="presentation">{r.section}</div>{/if}
      <div class={['cmdk-row', i === m.cur && 'on', r.danger && 'danger']} role="option" id={base + '-' + i} data-i={i} aria-selected={i === m.cur}>
        <span class="cmdk-ic">{#if r.icon}<Icon name={r.icon} />{:else if r.svg}{@html r.svg}{/if}</span><span class="cmdk-lb">{r.label}{#if r.detail}<small>{r.detail}</small>{/if}</span>
        {#if r.group}<span class="cmdk-grp">{r.group}</span>{/if}{#if r.key}<Kbd key={r.key} />{/if}
      </div>
    {:else}
      <EmptyState>{m.empty}</EmptyState>
    {/each}
  </div>
  <div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> {t('pal.foot.choose', 'choose', {}, $locale)}</span><span><kbd>↩</kbd> {t('pal.foot.run', 'run', {}, $locale)}</span><span><kbd>esc</kbd> {t('pal.foot.close', 'close', {}, $locale)}</span></div>
</div>
