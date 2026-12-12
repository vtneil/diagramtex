<script lang="ts" module>
  import type { ColourPickerModel, ColourPickerActions } from '@diagramtex/kit';
  /** The colour picker's state (src/ui/services/colorpicker.svelte.ts keeps it and draws this from it): the kit's
   *  picker's, and the Gradient and Pattern tabs (a fill); `tab`: the one shown */
  export interface ColorPickerModel extends ColourPickerModel {
    tabs: boolean; tab: 'basic' | 'grad' | 'pat';
    /** the gradient and the pattern being made (src/domain/fills.ts), on their tabs */
    grad: any; pat: any;
  }
  /** What the controller hears: the kit's picker's, a tab, and a new gradient or pattern (`final` is false while a drag goes on) */
  export interface ColorPickerActions extends ColourPickerActions {
    tab(tab: ColorPickerModel['tab']): void;
    fill(v: any, final: boolean): void;
  }
</script>
<script lang="ts">
  // The colour picker: the kit's (a saturation and value square, hue and alpha strips, Hex and RGBA fields and the
  // presets, editable or xcolor's names in a LaTeX block) and, for a fill, a Basic | Gradient | Pattern switch. Opened
  // in the kit's Popover by TD.openColorPicker.
  import { t, locale } from '../i18n';
  import { Segmented, ColourPicker } from '@diagramtex/kit';
  import GradientPane from './GradientPane.svelte';
  import PatternPane from './PatternPane.svelte';
  let { model: m, act }: { model: ColorPickerModel; act: ColorPickerActions } = $props();
</script>
{#if m.tabs}
  <Segmented class="cp-tabs" label={t('color.kind', 'Kind of fill', {}, $locale)} onclick={(e: MouseEvent) => { const b = (e.target as Element).closest<HTMLElement>('[data-tab]'); if (b) act.tab(b.dataset.tab as ColorPickerModel['tab']); }}
    options={[['basic', t('color.basic', 'Basic', {}, $locale)], ['grad', t('color.gradient', 'Gradient', {}, $locale)], ['pat', t('color.pattern', 'Pattern', {}, $locale)]].map(([k, label]) => ({ label, on: m.tab === k, attrs: { 'data-tab': k } }))} />
{/if}
<ColourPicker model={m} {act} hidden={m.tab !== 'basic'} />
{#if m.tab === 'grad' && m.grad}<div class="cp-pane fp" data-pane="grad"><GradientPane value={m.grad} onset={act.fill} /></div>{/if}
{#if m.tab === 'pat' && m.pat}<div class="cp-pane fp" data-pane="pat"><PatternPane value={m.pat} onset={act.fill} /></div>{/if}
