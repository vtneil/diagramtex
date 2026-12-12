<script lang="ts">
  // A page's or a whiteboard's text font (page.family, src/core/doc-fonts.ts): what its objects' "(font default)" is
  // set in, on the canvas and in LaTeX, as a Document's font is for its diagrams. `attrs` names the control to the
  // panel's owner.
  import { t, locale } from '../i18n';
  import { DOC_FONTS, docFont, docFontOption } from '../core/doc-fonts';
  import { FormRow, Help, Select } from '@diagramtex/kit';
  let { value, attrs }: { /** the file's own (page.family); none: Computer Modern */ value?: string; attrs: Record<string, string> } = $props();
  let font = $derived(docFont(value));
  // Latin Modern is Computer Modern's design with each accented letter a glyph of its own (pdfLaTeX: T1, lmodern)
  let notes = $derived({ lm: t('font.lm.note', 'Computer Modern + accents', {}, $locale) });
</script>
<FormRow label={t('ui.textFont', 'Text font', {}, $locale)}><Select {...attrs} aria-label={t('ui.textFont', 'Text font', {}, $locale)} value={font.key} options={DOC_FONTS.map((f) => docFontOption(f, notes))} /></FormRow>
{#if font.thai}<Help kind="hint">{t("page.font.thai", "XeLaTeX: all text in this font · pdfLaTeX: Thai only · Pick the engine when you compile, print or export PDF", {}, $locale)}</Help>{/if}
