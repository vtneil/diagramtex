<script lang="ts" module>
  import type { FigureOpts } from '../domain/tikz-figure';
  /** Export as TikZ Code: the selection's code and picture, and what to do with the LaTeX it ends in. */
  export interface TikzExportModel {
    /** what TD.toTikz gives for the selection: the packages as comments, then the tikzpicture */
    snippet: string;
    /** the selection drawn (an <svg>), and its size as TeX lays it out, in pt */
    svg: string;
    nat: { w: number; h: number };
    /** the options it opens with (the last ones used, with a label made from the file's name) */
    initial: FigureOpts;
    oncopy(text: string): void;
    ondownload(text: string): void;
    onclose(): void;
    /** the options as they change, to start from next time */
    onchange(o: FigureOpts): void;
  }
</script>
<script lang="ts">
  // The right-click menu's dialog: its title and actions over the figure panel (TikzFigure.svelte, which the LaTeX
  // dialog shows too). application/app.ts opens it (openTikzExport).
  import { Button, IconButton, Spacer } from '@diagramtex/kit';
  import { t, locale } from '../i18n';
  import { figureTex } from '../domain/tikz-figure';
  import TikzFigure from './TikzFigure.svelte';
  let { model }: { model: TikzExportModel } = $props();

  // svelte-ignore state_referenced_locally (the panel reports the person's choices from here on)
  let opts: FigureOpts = $state.raw(model.initial);
  const tex = $derived(figureTex(model.snippet, opts));
  // svelte-ignore state_referenced_locally (the panel reads its options once)
  const panel = { snippet: model.snippet, svg: model.svg, nat: model.nat, initial: model.initial, code: true,
    onchange: (o: FigureOpts) => { opts = o; model.onchange(o); } };
</script>

<div class="modal-box tzx-box" role="dialog" aria-modal="true" aria-labelledby="tzxTitle">
  <div class="modal-head">
    <strong id="tzxTitle">{t('tikzx.title', 'Export as TikZ Code', {}, $locale)}</strong>
    <Spacer />
    <Button class="tzx-download" title={t('tikzx.download.title', 'Save the LaTeX as a .tex file', {}, $locale)} onclick={() => model.ondownload(tex)}>{t('ui.download.tex', 'Download .tex', {}, $locale)}</Button>
    <Button variant="primary" class="tzx-copy" title={t('tikzx.copy.title', 'Copy the LaTeX (Ctrl+Enter)', {}, $locale)} onclick={() => model.oncopy(tex)}>{t('ui.copy', 'Copy', {}, $locale)}</Button>
    <IconButton class="tzx-close" icon="close" title={t('ui.close', 'Close', {}, $locale)} onclick={() => model.onclose()} />
  </div>
  <TikzFigure model={panel} />
</div>
