import { message as msg, type Message } from '../i18n';
import { TX_PLACEHOLDER, TX_TITLE, txPlaceholder, txCaption, type IconName } from '@diagramtex/kit';
// TeX fields' placeholders are the kit's (TextField with `tx`); panels built from these helpers use the same
export { txPlaceholder, txPlaceholderCaption } from '@diagramtex/kit';
/** Declarative form contracts shared by the scientific property panels. */
export type Attributes = Record<string, string | number | boolean | null | undefined>;
export type Inline = string | Message | { code: string } | { bold: string } | { kbd: string } | { br: true };
export type Control = { caption?: Message; captionAttrs?: Record<string, Message> } & (
  | { kind: 'input'; attrs: Attributes; value: string | number; checked?: boolean }
  | { kind: 'select'; attrs: Attributes; value: string; options: (string | Message)[][]; pictures?: Record<string, [short: string | Message, svg: string]> }
  | { kind: 'colour'; index: number; value: string; css: string }
  | { kind: 'fillColour'; attrs: Attributes; label: string; css: string; none: boolean }
  | { kind: 'angle'; attrs: Attributes; value: string | number; numericValue: string | number; unit: string }
  | { kind: 'button'; attrs: Attributes; text: string | Message; svg?: string; icon?: IconName; swatch?: { css: string; none: boolean } }
  | { kind: 'code'; text: string; class?: string }
  | { kind: 'spacer' }
  | { kind: 'texColour'; attrs: Attributes; value: string; label: string; css: string; nullable: boolean; none: boolean; title: string | Message; defaultLabel?: string; defaultSwatch?: string }
  | { kind: 'text'; text: string | Message; class?: string });
/** One choice of a switch row (the kit's Segmented): its text, or a drawing or a colour chip; its tooltip; a name when
 *  the text is a symbol; whether it is chosen (or, in a row of toggles, on); and the data hooks the editor reads. */
export interface SwitchOption { text?: string | Message; title?: string | Message; name?: string | Message; on?: boolean; disabled?: boolean; class?: string; svg?: string; swatch?: { css: string; none: boolean }; attrs?: Attributes }
export type FormRow =
  | { kind: 'group'; class?: string; style?: string; rows: FormRow[] }
  | { kind: 'row'; label: Inline[]; labelClass?: string; labelTitle?: string | Message; labelFor?: string; controlClass?: string; controls: Control[] }
  | { kind: 'column'; label?: Inline[]; labelClass?: string; labelTitle?: string | Message; value: string; attrs: Attributes }
  | { kind: 'help'; text: Inline[]; style?: string }
  | { kind: 'hint'; text: Inline[] }
  | { kind: 'error'; text: string | Message }
  | { kind: 'actions'; class: string; buttons: { text: string | Message; attrs: Attributes }[] }
  | { kind: 'controls'; class: string; controls: Control[] }
  | { kind: 'switch'; label?: Inline[]; labelTitle?: string | Message; many?: boolean; class?: string; options: SwitchOption[] }
  | { kind: 'codeButtons'; class: string; items: { attrs: Attributes; label: string | Message; code: string }[] }
  | { kind: 'status'; class: string; icon: IconName; iconClass?: string; text: string | Message }
  | { kind: 'kmapGroups'; groups: { index: number; title: string; bw: boolean; css: string; valid: boolean; math: string; text: string; icon: IconName; iconClass?: string }[] }
  | { kind: 'rendered'; class: string; svgOrMath: string }
  | { kind: 'points'; points: Control[][] }
  | { kind: 'physicsResults'; results: { label: string; value: string; kind: string; status: string; title: string }[] }
  | { kind: 'button'; action: string; label: string | Message; class: string };
export interface FormSection {
  title?: string | Message;
  titleSpan?: boolean;
  titleAction?: { text: string | Message; attrs: Attributes };
  summary?: string;
  swatch?: { bw: boolean; css: string };
  class: string;
  /** icon buttons in the title, before `remove` (a series' Move Up / Move Down) */
  tools?: { action: string; index: number; icon: IconName; title: string | Message; disabled?: boolean }[];
  remove?: { action: string; index: number; title: string | Message };
  rows: FormRow[];
}
export interface FormPanelModel { sections: FormSection[] }
const NONE_PH = new Set(['none', 'empty', 'add a label', '(none)']);
/** The captions of a control's attributes: its own, over the TeX placeholders (for translatedAttrs). */
export const controlCaptions = (c: Control): Record<string, Message> | undefined => 'attrs' in c ? { ...txCaptions(c.attrs), ...c.captionAttrs } : c.captionAttrs;
/** Captions for a field's placeholder when it is one of the TeX placeholders (for Control's translatedAttrs). */
export const txCaptions = (attrs: Attributes): Record<string, Message> => {
  const m = txCaption(attrs.placeholder);
  return m ? { placeholder: m } : {};
};
/** A control whose title, aria-label or placeholder is a caption (the attribute keeps the English). */
export const captioned = <C extends Control>(control: C, captionAttrs: Record<string, Message>): C => ({ ...control, captionAttrs: { ...control.captionAttrs, ...captionAttrs } });
export function txAttrs(attrs: Attributes): Attributes {
  const tx = typeof attrs['data-tx'] === 'string' ? attrs['data-tx'] : '';
  const ph = attrs.placeholder == null ? '' : String(attrs.placeholder);
  if (TX_PLACEHOLDER[tx] && (ph === '' || NONE_PH.has(ph))) return { ...attrs, placeholder: txPlaceholder(tx, ph !== '') };
  return attrs;
}
export const row = (label: string | Message | Inline[], ...controls: Control[]): Extract<FormRow, { kind: 'row' }> => {
  const tx = controls.length === 1 && controls[0].kind === 'input' && typeof controls[0].attrs['data-tx'] === 'string' ? controls[0].attrs['data-tx'] : '';
  const labelTitle = TX_TITLE[tx];
  return { kind: 'row' as const, label: Array.isArray(label) ? label : [label], ...(labelTitle ? { labelTitle } : {}), controls };
};
/** A switch in a panel row: one of `options` (a sliding knob), or with `many` a track of toggles that can each be on
 *  (no knob). `class` adds to the panel's track; a null label draws the switch alone. */
export const switchRow = (label: string | Message | Inline[] | null, options: SwitchOption[], { many = false, class: cls, labelTitle }: { many?: boolean; class?: string; labelTitle?: string | Message } = {}): Extract<FormRow, { kind: 'switch' }> =>
  ({ kind: 'switch' as const, ...(label == null ? {} : { label: Array.isArray(label) ? label : [label] }), ...(labelTitle ? { labelTitle } : {}), many, ...(cls ? { class: cls } : {}), options });
export const input = (key: string, value: string | number | null | undefined, attrs: Attributes = {}): Control => ({
  kind: 'input' as const, value: value ?? '', attrs: txAttrs({ type: 'text', 'data-p': key, spellcheck: 'false', ...attrs }),
});
export const number = (key: string, value: string | number, attrs: Attributes = {}): Control => ({ kind: 'input' as const, value, attrs: { type: 'number', 'data-p': key, ...attrs } });
export const check = (key: string, value: boolean | undefined): Control => ({ kind: 'input' as const, value: '', checked: value !== false, attrs: { type: 'checkbox', 'data-p': key } });
export const select = (key: string, options: (string | Message)[][], value: string): Control => ({ kind: 'select' as const, attrs: { 'data-p': key }, options, value });
export const section = (title: string | Message, rows: FormRow[], className = 'sec ser'): FormSection => ({ title, rows, class: className });
export const help = (...text: Inline[]): FormRow => ({ kind: 'help' as const, text, style: 'margin-top:6px' });
export const errors = (message?: string | Message): FormRow[] => message ? [{ kind: 'error' as const, text: message }] : [];
export const view = (shape: { view?: number[] }, defaults = [115, 20]): FormRow => row(msg('form.view', 'View (az, el)'),
  number('view0', shape.view?.[0] ?? defaults[0], { step: '5' }),
  number('view1', shape.view?.[1] ?? defaults[1], { step: '5', min: '-89', max: '89' }));
