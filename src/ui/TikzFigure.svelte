<script lang="ts" module>
  import type { FigureOpts } from '../domain/tikz-figure';
  /** The figure panel: the options for the LaTeX a TikZ picture ends in, and an A4 page showing where it goes. */
  export interface TikzFigureModel {
    /** what TD.toTikz gives: the packages as comments, then the tikzpicture */
    snippet: string;
    /** the picture drawn (an <svg>), and its size as TeX lays it out, in pt */
    svg: string;
    nat: { w: number; h: number };
    /** the options it opens with (later models keep the person's choices: these are read once) */
    initial: FigureOpts;
    /** the options as they change */
    onchange(o: FigureOpts): void;
    /** the LaTeX in a column of its own (the right-click dialog); the LaTeX dialog shows it in its own code view */
    code?: boolean;
  }
</script>
<script lang="ts">
  // Options on the left (output, size, the figure's float, caption and label), an A4 page beside them showing where
  // LaTeX would put the figure, and (with model.code) the LaTeX on the right. src/domain/tikz-figure.ts writes the
  // LaTeX and works out the page. Used by Export as TikZ Code (TikzExport.svelte, the right-click menu) and by the
  // LaTeX dialog for a classic diagram's TikZ picture (application/app.ts, genTikz).
  import { Segmented, Select, Checkbox, TextField, TexField, NumberField, FormRow, PanelSection, Help, ALIGN_ICON } from '@diagramtex/kit';
  import { t, locale } from '../i18n';
  import { figureTex, figurePreview, PAGES, pageOf, type FigurePlacement, type WidthUnit, type HeightUnit } from '../domain/tikz-figure';
  import { bracketMarks, bracketHtml } from './tex-brackets';
  let { model }: { model: TikzFigureModel } = $props();

  // svelte-ignore state_referenced_locally (the panel starts from these once; the person's choices follow)
  const opts: FigureOpts = $state({ ...model.initial });
  $effect(() => { model.onchange($state.snapshot(opts) as FigureOpts); });

  const tex = $derived(figureTex(model.snippet, opts));
  const pv = $derived(figurePreview(model.nat, opts));
  // stretched to both sizes when its proportions aren't kept
  const pic = $derived(model.svg.replace(/<svg\b/, '<svg preserveAspectRatio="none"'));
  const codeLines = $derived.by(() => {
    const marks = bracketMarks(tex), lines = tex.replace(/\n$/, '').split('\n');
    let at = 0;
    return lines.map((l) => { const h = bracketHtml(l, marks, at); at += l.length + 1; return h; });
  });
  const plain = $derived(opts.wrap === 'plain'), P = $derived(pageOf(opts.page)), fixed = $derived(plain || !!P.slide);
  const pageName = (key: string, name: string) => (key === 'article' ? t('tikzx.page.article', 'Article', {}, $locale) : key === 'beamer' ? t('tikzx.page.beamer', 'Beamer Slide', {}, $locale) : name);
  // a size is asked for: the width of the column (or of both, in a figure*) to start with
  const setSize = () => { opts.size = 'fit'; if (!opts.width && !opts.height) { opts.width = 100; opts.widthUnit = P.cols === 2 ? 'linewidth' : 'textwidth'; } };
  const pc = (v: number, of: number) => `${(v / of) * 100}%`;
  const capText = $derived(opts.caption.replace(/\$/g, '').trim());

  const num = (e: Event) => { const v = parseFloat((e.currentTarget as HTMLInputElement).value); return isFinite(v) && v > 0 ? v : null; };
  const seg = <T,>(value: T, on: (v: T) => void) => ({ onclick: () => on(value) });

  const placements = $derived([
    { value: 'htbp', label: t('tikzx.place.htbp', 'Best Fit (htbp)', {}, $locale) },
    { value: 'ht', label: t('tikzx.place.ht', 'Here, Else Top (ht)', {}, $locale) },
    { value: 'h', label: t('tikzx.place.h', 'Here (h)', {}, $locale) },
    { value: 't', label: t('tikzx.place.t', 'Top of a Page (t)', {}, $locale) },
    { value: 'b', label: t('tikzx.place.b', 'Bottom of a Page (b)', {}, $locale) },
    { value: 'p', label: t('tikzx.place.p', 'Page of Its Own (p)', {}, $locale) },
    { value: 'H', label: t('tikzx.place.H', 'Exactly Here (H)', {}, $locale), note: t('tikzx.place.H.note', 'float package', {}, $locale) },
    { value: '', label: t('tikzx.place.none', 'LaTeX’s Default', {}, $locale), note: 'tbp' },
  ]);
  const pct = (what: string) => t('tikzx.unit.pctOf', '% of {what}', { what }, $locale);
  const widthUnits = $derived([
    { value: 'textwidth', label: pct('\\textwidth') }, { value: 'linewidth', label: pct('\\linewidth') }, { value: 'columnwidth', label: pct('\\columnwidth'), short: '% \\columnwidth' },
    { value: 'cm', label: 'cm' }, { value: 'mm', label: 'mm' }, { value: 'in', label: 'in' }, { value: 'pt', label: 'pt' },
  ]);
  const heightUnits = $derived([
    { value: 'textheight', label: pct('\\textheight') },
    { value: 'cm', label: 'cm' }, { value: 'mm', label: 'mm' }, { value: 'in', label: 'in' }, { value: 'pt', label: 'pt' },
  ]);
  const where = $derived(({
    here: t('tikzx.at.here', 'In the text, where the code is', {}, $locale),
    top: t('tikzx.at.top', 'At the top of the page', {}, $locale),
    bottom: t('tikzx.at.bottom', 'At the bottom of the page', {}, $locale),
    page: t('tikzx.at.page', 'On a page of its own', {}, $locale),
    held: t('tikzx.at.held', 'Held back, then on a page of its own', {}, $locale),
    slide: t('tikzx.at.slide', 'On the slide, under its title', {}, $locale),
    inline: t('tikzx.at.inline', 'In the text, as a paragraph of its own', {}, $locale),
  } as Record<string, string>)[pv.at]);
  const noteText = (n: { key: string; vars?: Record<string, string | number> }): string => {
    switch (n.key) {
      case 'wider': return t('tikzx.note.wider', '{pt} pt wider than the text: it runs into the right margin', n.vars ?? {}, $locale);
      case 'widerColumn': return t('tikzx.note.widerColumn', '{pt} pt wider than the column: it runs into the next one', n.vars ?? {}, $locale);
      case 'tallerSlide': return t('tikzx.note.tallerSlide', 'Taller than the room under the title: it runs off the slide', {}, $locale);
      case 'span': return t('tikzx.note.span', 'figure* goes to the top of the next page at the earliest', {}, $locale);
      case 'textSize': return t('tikzx.note.textSize', 'Its normal text comes out at {pt} pt · this page’s text is {page} pt', n.vars ?? {}, $locale);
      case 'taller': return t('tikzx.note.taller', 'Taller than the text area: it runs off the page', {}, $locale);
      case 'hToHt': return t('tikzx.note.hToHt', 'LaTeX turns [h] on its own into [ht]', {}, $locale);
      case 'Hnext': return t('tikzx.note.Hnext', 'No room left here: [H] moves it to the next page and leaves a gap', {}, $locale);
      case 'held': return t('tikzx.note.held', 'Too big for the places allowed: LaTeX holds it until \\clearpage or the end', {}, $locale);
      case 'indent': return t('tikzx.note.indent', 'It starts an indented paragraph: put \\noindent before it to start at the margin', {}, $locale);
      default: return '';
    }
  };
</script>

<div class={['tzx-body', !model.code && 'tzx-nocode']}>
  <div class="cz-props tzx-opts">
    <PanelSection title={t('tikzx.output', 'Output', {}, $locale)}>
      <FormRow bare>
        <Segmented panel class="ctl" label={t('tikzx.output', 'Output', {}, $locale)} options={[
          { label: t('tikzx.wrap.plain', 'Plain TikZ', {}, $locale), title: t('tikzx.wrap.plain.title', 'The tikzpicture alone, to paste where it goes', {}, $locale), on: plain, attrs: seg('plain' as const, (v) => (opts.wrap = v)) },
          { label: t('tikzx.wrap.figure', 'Figure', {}, $locale), title: t('tikzx.wrap.figure.title', 'In a figure environment, with its placement, caption and label', {}, $locale), on: !plain, attrs: seg('figure' as const, (v) => (opts.wrap = v)) },
        ]} />
      </FormRow>
    </PanelSection>
    <PanelSection title={t('tikzx.page', 'Page', {}, $locale)}>
      <FormRow label={t('tikzx.page.for', 'For', {}, $locale)} for="tzxPage">
        <Select id="tzxPage" options={PAGES.map((p) => ({ value: p.key, label: pageName(p.key, p.name), note: p.slide ? p.paper : p.cols === 2 ? t('tikzx.page.cols2', '2 columns', {}, $locale) : p.paper }))} value={P.key} title={t('tikzx.page.title', 'The page it goes on: its text width, columns and text size', {}, $locale)} onchange={(e) => (opts.page = (e.currentTarget as HTMLSelectElement).value)} />
      </FormRow>
      <FormRow>
        <Checkbox checked={opts.span} disabled={plain || P.cols !== 2} onchange={(e) => (opts.span = (e.currentTarget as HTMLInputElement).checked)}>{t('tikzx.span', 'Across both columns (figure*)', {}, $locale)}</Checkbox>
      </FormRow>
    </PanelSection>
    <PanelSection title={t('tikzx.size', 'Size', {}, $locale)}>
      <FormRow bare>
        <Segmented panel class="ctl" label={t('tikzx.size', 'Size', {}, $locale)} options={[
          { label: t('tikzx.size.natural', 'As Drawn', {}, $locale), title: t('tikzx.size.natural.title', 'The size it has on the canvas', {}, $locale), on: opts.size === 'natural', attrs: seg('natural' as const, (v) => (opts.size = v)) },
          { label: t('tikzx.size.scale', 'Scale', {}, $locale), title: t('tikzx.size.scale.title', 'Scaled by a factor (\\scalebox)', {}, $locale), on: opts.size === 'scale', attrs: seg('scale' as const, (v) => (opts.size = v)) },
          { label: t('tikzx.size.fit', 'Set Size', {}, $locale), title: t('tikzx.size.fit.title', 'Resized to a width, a height or both (\\resizebox)', {}, $locale), on: opts.size === 'fit', attrs: seg('fit' as const, setSize) },
        ]} />
      </FormRow>
      <FormRow label={t('tikzx.scale', 'Scale', {}, $locale)} for="tzxScale" unit>
        <NumberField id="tzxScale" min="0.05" step="0.1" value={opts.scale} disabled={opts.size !== 'scale'} oninput={(e) => { const v = num(e); if (v) opts.scale = v; }} /><span>×</span>
      </FormRow>
      <FormRow label={t('tikzx.width', 'Width', {}, $locale)} for="tzxWidth" unit>
        <NumberField id="tzxWidth" min="0" step="any" placeholder={t('tikzx.auto', 'Auto', {}, $locale)} value={opts.width ?? ''} disabled={opts.size !== 'fit'} oninput={(e) => (opts.width = num(e))} />
        <Select class="tzx-unit" aria-label={t('tikzx.width.unit', 'Width unit', {}, $locale)} options={widthUnits} value={opts.widthUnit} disabled={opts.size !== 'fit'} onchange={(e) => (opts.widthUnit = (e.currentTarget as HTMLSelectElement).value as WidthUnit)} />
      </FormRow>
      <FormRow label={t('tikzx.height', 'Height', {}, $locale)} for="tzxHeight" unit>
        <NumberField id="tzxHeight" min="0" step="any" placeholder={t('tikzx.auto', 'Auto', {}, $locale)} value={opts.height ?? ''} disabled={opts.size !== 'fit'} oninput={(e) => (opts.height = num(e))} />
        <Select class="tzx-unit" aria-label={t('tikzx.height.unit', 'Height unit', {}, $locale)} options={heightUnits} value={opts.heightUnit} disabled={opts.size !== 'fit'} onchange={(e) => (opts.heightUnit = (e.currentTarget as HTMLSelectElement).value as HeightUnit)} />
      </FormRow>
      <FormRow>
        <Checkbox checked={opts.keepRatio} disabled={opts.size !== 'fit' || !opts.width || !opts.height} onchange={(e) => (opts.keepRatio = (e.currentTarget as HTMLInputElement).checked)}>{t('tikzx.keepRatio', 'Keep proportions (adjustbox)', {}, $locale)}</Checkbox>
      </FormRow>
      <Help>{t('tikzx.size.help', 'Scaling and resizing change the text size too. Leave width or height on Auto to keep the proportions.', {}, $locale)}</Help>
    </PanelSection>
    <PanelSection title={t('tikzx.figure', 'Figure', {}, $locale)} class={plain ? 'tzx-off' : undefined} aria-disabled={plain}>
      <FormRow label={t('tikzx.placement', 'Placement', {}, $locale)} for="tzxPlace">
        <Select id="tzxPlace" options={placements} value={opts.placement} disabled={fixed} onchange={(e) => (opts.placement = (e.currentTarget as HTMLSelectElement).value as FigurePlacement)} />
      </FormRow>
      <FormRow>
        <Checkbox checked={opts.force} disabled={fixed || opts.placement === 'H'} title={t('tikzx.force.title', 'Lets a figure take more of a page than LaTeX usually allows', {}, $locale)} onchange={(e) => (opts.force = (e.currentTarget as HTMLInputElement).checked)}>{t('tikzx.force', 'Relax LaTeX’s float limits (!)', {}, $locale)}</Checkbox>
      </FormRow>
      <FormRow label={t('tikzx.align', 'Align', {}, $locale)} bare>
        <Segmented panel class="ctl" label={t('tikzx.align', 'Align', {}, $locale)} options={[
          { icon: ALIGN_ICON.l, name: t('tikzx.align.left', 'Left (\\raggedright)', {}, $locale), title: t('tikzx.align.left', 'Left (\\raggedright)', {}, $locale), on: opts.align === 'left', disabled: plain, attrs: seg('left' as const, (v) => (opts.align = v)) },
          { icon: ALIGN_ICON.c, name: t('tikzx.align.centre', 'Centre (\\centering)', {}, $locale), title: t('tikzx.align.centre', 'Centre (\\centering)', {}, $locale), on: opts.align === 'center', disabled: plain, attrs: seg('center' as const, (v) => (opts.align = v)) },
          { icon: ALIGN_ICON.r, name: t('tikzx.align.right', 'Right (\\raggedleft)', {}, $locale), title: t('tikzx.align.right', 'Right (\\raggedleft)', {}, $locale), on: opts.align === 'right', disabled: plain, attrs: seg('right' as const, (v) => (opts.align = v)) },
        ]} />
      </FormRow>
      <FormRow label={t('tikzx.caption', 'Caption', {}, $locale)} for="tzxCaption">
        <TexField id="tzxCaption" tx="text" none value={opts.caption} disabled={plain} oninput={(e) => (opts.caption = (e.currentTarget as HTMLInputElement).value)} />
      </FormRow>
      <FormRow label={t('tikzx.captionAt', 'Caption at', {}, $locale)} bare>
        <Segmented panel class="ctl" label={t('tikzx.captionAt', 'Caption at', {}, $locale)} options={[
          { label: t('tikzx.captionAt.below', 'Below', {}, $locale), on: opts.captionAt === 'below', disabled: plain, attrs: seg('below' as const, (v) => (opts.captionAt = v)) },
          { label: t('tikzx.captionAt.above', 'Above', {}, $locale), on: opts.captionAt === 'above', disabled: plain, attrs: seg('above' as const, (v) => (opts.captionAt = v)) },
        ]} />
      </FormRow>
      <FormRow label={t('tikzx.label', 'Label', {}, $locale)} for="tzxLabel">
        <TextField id="tzxLabel" class="mono" placeholder="fig:name" value={opts.label} disabled={plain} title={t('tikzx.label.title', 'What \\ref{…} names it by; leave empty for none', {}, $locale)} oninput={(e) => (opts.label = (e.currentTarget as HTMLInputElement).value)} />
      </FormRow>
    </PanelSection>
  </div>

  <div class="tzx-sheet">
    <div class="tzx-paper-cap">{t('tikzx.paper.of', '{paper} · {cls} class, {pt}pt', { paper: P.paper, cls: P.cls, pt: Math.round(P.size) }, $locale)}</div>
    <div class="tzx-fit">
      <div class="tzx-page" style:--pw={P.w} style:--ph={P.h} style:--ps={P.size} role="img" aria-label={t('tikzx.page.aria', 'Where the figure goes on the page: {where}', { where }, $locale)}>
        {#each Array.from({ length: P.cols }, (_, c) => c) as c (c)}<div class="tzx-textarea" style:left={pc(P.left + c * (P.colW + P.colSep), P.w)} style:top={pc(P.top, P.h)} style:width={pc(P.colW, P.w)} style:height={pc(P.room, P.h)}></div>{/each}
        {#each pv.text as l, i (i)}
          <div class="tzx-line" style:left={pc(l.x, P.w)} style:top={pc(l.y + 3.5, P.h)} style:width={pc(l.w, P.w)}></div>
        {/each}
        <div class={['tzx-pic', pv.over > 0.5 && 'over']} style:left={pc(pv.pic.x, P.w)} style:top={pc(pv.pic.y, P.h)} style:width={pc(pv.pic.w, P.w)} style:height={pc(pv.pic.h, P.h)}>{@html pic}</div>
        {#if pv.caption}
          <div class={['tzx-cap', pv.caption.lines === 1 && 'one']} style:left={pc(pv.caption.x, P.w)} style:top={pc(pv.caption.y, P.h)} style:width={pc(pv.caption.w, P.w)} style:height={pc(pv.caption.lines * P.baseline, P.h)}>Figure 1: {capText}</div>
        {/if}
        {#if !P.slide}<div class="tzx-folio" style:top={pc(P.foot - 8, P.h)}>1</div>{/if}
      </div>
    </div>
    <div class="tzx-notes" aria-live="polite">
      <div class="tzx-where">{where}</div>
      {#each pv.notes as n, i (i)}<div class={['tzx-note', n.kind === 'warn' && 'warn']}>{noteText(n)}</div>{/each}
    </div>
  </div>

  {#if model.code}
  <div class="tzx-code" tabindex="0" role="textbox" aria-readonly="true" aria-multiline="true" aria-label={t('ui.latex.code', 'LaTeX code', {}, $locale)}>{#each codeLines as h, i (i)}<div class="cl" data-n={i + 1}>{@html h}</div>{/each}</div>
  {/if}
</div>
