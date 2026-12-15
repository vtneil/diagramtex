<script lang="ts">
  import { t, caption, message as msg, locale } from '../i18n';
  import MathFontRow from './MathFontRow.svelte';
  import { docFontOption } from '../core/doc-fonts';
  import { Button, Checkbox, FormRow, Help, NumberField, PanelSection, Segmented, Select, TextField } from '@diagramtex/kit';
  export interface Model {
    page: { paper: string; orient: string; w: number; h: number; W: number; H: number; mt: number; mb: number; ml: number; mr: number; textW: number; textH: number; boundary?: boolean; font: number; family?: string; mathFont?: string; title: boolean; author?: string; spread: number; numbered: boolean };
    papers: { key: string; name: string }[];
    /** how many diagrams are bigger than the text block (scaled down with the page boundary on, past the margins off) */
    wide: number;
    /** the document fonts (src/core/doc-fonts.ts); with a Thai one, pdfLaTeX sets only the Thai in it */
    fonts: { key: string; label: string; css: string; thai: boolean }[];
    /** how many macros the file defines (page.macros, src/core/doc-macros.ts) */
    macros: number;
  }
  let { model }: { model: Model } = $props();
  let page = $derived(model.page);
  const round = (value: number) => +(+value).toFixed(2);
  let exportedWith = $derived(t('export.with', 'Exported with {pkg}.', {}, $locale).split('{pkg}'));
  // each number field's name for screen readers (a row such as Top / bottom holds two)
  const fieldName = (key: string, loc: Parameters<typeof t>[3]) => {
    const side = { mt: ['ui.top', 'Top'], mb: ['ui.bottom', 'Bottom'], ml: ['ui.left', 'Left'], mr: ['ui.right', 'Right'] }[key];
    return side ? `${t('ui.margins', 'Margins', {}, loc)}: ${t(side[0], side[1], {}, loc)}` : key === 'w' ? t('ui.width', 'Width', {}, loc) : t('ui.height', 'Height', {}, loc);
  };
</script>
{#snippet number(key: string, value: number)}<NumberField data-pg={key} value={round(value)} step="0.1" min="0" aria-label={fieldName(key, $locale)} />{/snippet}
<h3>{t("ui.page.setup", "Page setup", {}, $locale)}</h3><PanelSection>
  <FormRow label={t("ui.paper", "Paper", {}, $locale)}><Select data-pg="paper" aria-label={t("ui.paper", "Paper", {}, $locale)} value={page.paper} options={model.papers.map((paper) => ({ value: paper.key, label: caption(paper.name, $locale) }))} /></FormRow>
  <FormRow bare label={t("ui.orientation", "Orientation", {}, $locale)}><Segmented panel class="ctl" label={t("ui.orientation", "Orientation", {}, $locale)} options={[
    { icon: 'portrait', title: t("ui.portrait", "Portrait", {}, $locale), on: page.orient !== 'landscape', attrs: { 'data-pgo': 'portrait' } },
    { icon: 'landscape', title: t("ui.landscape", "Landscape", {}, $locale), on: page.orient === 'landscape', attrs: { 'data-pgo': 'landscape' } }]} /></FormRow>
  <FormRow label={t("ui.size.cm", "Size (cm)", {}, $locale)}>{#if page.paper === 'custom'}{@render number('w', page.w)}<span class="x">×</span>{@render number('h', page.h)}{:else}<span class="ro">{round(page.W)} × {round(page.H)}</span>{/if}</FormRow></PanelSection>
<PanelSection title={t("ui.margins.cm", "Margins (cm)", {}, $locale)}><FormRow label={t("ui.top.bottom", "Top / bottom", {}, $locale)}>{@render number('mt', page.mt)}{@render number('mb', page.mb)}</FormRow><FormRow label={t("ui.left.right", "Left / right", {}, $locale)}>{@render number('ml', page.ml)}{@render number('mr', page.mr)}</FormRow><div class="row presets">{#each [[msg('page.narrow', 'Narrow'), 1.27], [msg('ui.normal', 'Normal'), 2.5], [msg('page.wide', 'Wide'), 3.5]] as const as [name, value]}<Button data-pgm={value} title={t('page.allSides', '{value} cm on all sides', { value }, $locale)}>{caption(name, $locale)}</Button>{/each}</div>
  <FormRow label={t("ui.boundary", "Boundary", {}, $locale)}><Checkbox data-pg="boundary" checked={page.boundary !== false} title={t("page.boundary.title", "Diagrams bigger than the margins shrink to fit; others keep their size", {}, $locale)}>{t("page.boundary.fit", " Fit bigger diagrams inside the margins", {}, $locale)}</Checkbox></FormRow>
  <Help kind="hint">{t("page.textArea", "Text area {w} × {h} cm", { w: round(page.textW), h: round(page.textH) }, $locale)}{#if model.wide} · <b>{page.boundary === false
    ? (model.wide > 1 ? t("page.overMany", "{n} diagrams will run past the margins", { n: model.wide }, $locale) : t("page.overOne", "1 diagram will run past the margins", {}, $locale))
    : (model.wide > 1 ? t("page.fitMany", "{n} diagrams will shrink to fit", { n: model.wide }, $locale) : t("page.fitOne", "1 diagram will shrink to fit", {}, $locale))}</b>{/if}</Help></PanelSection>
<PanelSection title={t("ui.text", "Text", {}, $locale)}>
  <FormRow label={t("ui.font", "Font", {}, $locale)}><Select data-pg="family" aria-label={t("ui.font", "Font", {}, $locale)} value={page.family || 'cm'} options={model.fonts.map((f) => docFontOption(f, { lm: t('font.lm.note', 'Computer Modern + accents', {}, $locale) }))} /></FormRow>
  {#if model.fonts.find((f) => f.key === page.family)?.thai}<Help kind="hint">{t("page.font.thai", "XeLaTeX: all text in this font · pdfLaTeX: Thai only · Pick the engine when you compile, print or export PDF", {}, $locale)}</Help>{/if}
  <MathFontRow value={page.mathFont} family={page.family} matches attrs={{ 'data-pg': 'mathFont' }} />
  <FormRow label={t("ui.font.size", "Font size", {}, $locale)}><Select data-pg="font" aria-label={t("ui.font.size", "Font size", {}, $locale)} value={String(+page.font)} options={[10, 11, 12].map((n) => ({ value: String(n), label: t("page.fontPt", "{n} pt", { n }, $locale) }))} /></FormRow>
  <FormRow label={t("ui.title", "Title", {}, $locale)}><Checkbox data-pg="title" checked={page.title}>{t("ui.show.document.name.as.title.variant1", " Show document name as title", {}, $locale)}</Checkbox></FormRow>
  <FormRow label={t("ui.author", "Author", {}, $locale)}><TextField data-pg="author" value={page.author || ''} disabled={!page.title} placeholder={t("page.authorNone", "None (under the title)", {}, $locale)} aria-label={t("ui.author", "Author", {}, $locale)} /></FormRow>
  <FormRow label={t("ui.line.spacing", "Line spacing", {}, $locale)}><Select data-pg="spread" aria-label={t("ui.line.spacing", "Line spacing", {}, $locale)} value={String(+page.spread || 1)} options={([[1, msg('page.single', 'Single')], [1.15, '1.15'], [1.3, msg('page.oneHalf', 'One and a half')], [1.6, msg('page.double', 'Double')]] as const).map(([value, name]) => ({ value: String(value), label: caption(name, $locale) }))} /></FormRow>
  <FormRow label={t("ui.sections", "Sections", {}, $locale)}><Checkbox data-pg="numbered" checked={page.numbered}>{t("ui.number.headings.1.1.1.1.1.1.variant1", " Number headings (1, 1.1, 1.1.1)", {}, $locale)}</Checkbox></FormRow></PanelSection>
<PanelSection title={t("macros.title", "Macros", {}, $locale)}>
  <Help kind="hint">{model.macros ? (model.macros === 1 ? t("macros.count.one", "1 macro", {}, $locale) : t("macros.count.many", "{n} macros", { n: model.macros }, $locale)) : t("macros.none", "None yet · Define \\newcommand macros for formulas", {}, $locale)}</Help>
  <div class="row presets"><Button data-pgmacros title={t("macros.edit.title", "Commands used in formulas, defined in the preamble", {}, $locale)}>{t("macros.edit", "Edit Macros…", {}, $locale)}</Button><Button data-pgmymacros title={t("macros.mine.title", "Yours on this device, to add to any file", {}, $locale)}>{t("macros.mine.edit", "My Macros…", {}, $locale)}</Button></div></PanelSection>
<PanelSection><Help>{exportedWith[0]}<code>\usepackage&#123;geometry&#125;</code>{exportedWith[1]} {t("page.printSameSize", "Print: same page size", {}, $locale)}</Help></PanelSection>
