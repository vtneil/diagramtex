<script lang="ts">
  import { locale, t, type Message } from '../i18n';
  import FormRows from './FormRows.svelte';
  import type { FormRow } from './forms';
  import { IconButton } from '@diagramtex/kit';
  /** ratio: rows `at` and `at + 1` (an image's w and h) are kept in proportion while `on`; the chain between them,
   *  in their label column, switches it (data-act="geom:ratio") */
  export interface Model { title: string | Message; rows: FormRow[]; ratio?: { at: number; on: boolean } }
  // the rows of the Geometry section; its title is the section's (MainProperties)
  let { model }: { model: Model } = $props();
  const r = $derived(model.ratio);
</script>
{#if r}
  <FormRows rows={model.rows.slice(0, r.at)}/>
  <div class="geom-ratio" class:on={r.on}>
    <FormRows rows={model.rows.slice(r.at, r.at + 2)}/>
    <IconButton size="sm" icon={r.on ? 'ratioLocked' : 'ratioFree'} aria-pressed={r.on} data-act="geom:ratio"
      title={t('geom.ratio', 'Keep Proportions', {}, $locale)} />
  </div>
  <FormRows rows={model.rows.slice(r.at + 2)}/>
{:else}
  <FormRows rows={model.rows}/>
{/if}
