<script lang="ts">
  // The file's math font (page.mathFont): a Document's settings (matching its text font unless chosen), a page's and a
  // whiteboard's (Computer Modern unless chosen). `attrs` names the control to the panel's owner.
  import { t, locale } from '../i18n';
  import { MATH_FONTS, matchingMathFont, mathFontOf } from '../core/doc-fonts';
  import { FormRow, Help, Select } from './kit';
  let { value, family, matches = false, attrs }: {
    /** the file's own (page.mathFont); none: the text font's */ value?: string; /** the text font (page.family) */ family?: string;
    /** whether it can match a text font */ matches?: boolean; attrs: Record<string, string>;
  } = $props();
  let sans = $derived(t('mathFont.sans', 'Sans serif', {}, $locale));
  let name = (key: string) => (key === 'sans' ? sans : MATH_FONTS.find((f) => f.key === key)!.label);
  let shown = $derived(mathFontOf(value, family));
  let options = $derived([
    ...(matches ? [{ value: '', label: t('mathFont.match', 'Match text', {}, $locale), note: name(matchingMathFont(family)) }] : []),
    ...MATH_FONTS.map((f) => ({ value: f.key, label: name(f.key) })),
  ]);
</script>
<FormRow label={t('ui.mathFont', 'Math font', {}, $locale)}><Select {...attrs} aria-label={t('ui.mathFont', 'Math font', {}, $locale)} value={matches ? (MATH_FONTS.some((f) => f.key === value) ? value! : '') : shown} {options} /></FormRow>
{#if shown === 'sans'}<Help kind="hint">{t('mathFont.sans.help', 'LaTeX sets formulas in STIX Sans (the newtxsf package); here they are drawn in Fira Math, which is close to it.', {}, $locale)}</Help>{/if}
