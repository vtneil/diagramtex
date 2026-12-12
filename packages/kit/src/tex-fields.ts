// Fields that take LaTeX (TextField with `tx`): 'math' takes maths without $, 'text' takes text with $math$. Their
// standard placeholders, and with `none` (leaving the field empty means no label) the short ones that fit the
// narrowest panel field (about 110px). The English stays in a field's attributes; the shown text is a caption.
import { message as msg, type Message } from './i18n.js';

export type TexKind = 'math' | 'text';
export const TX_PLACEHOLDER: Record<string, string> = { math: 'Maths, without $', text: 'Text, $math$' };
/** A label's tooltip for a TeX field's row */
export const TX_TITLE: Record<string, Message> = { math: msg('kit.tx.math', 'Maths, without $'), text: msg('kit.tx.textTitle', 'Use $…$ for maths') };
const TX_NONE: Record<string, string> = { math: 'none · maths', text: 'none · $math$' };
/** The placeholder of a TeX field: what it takes, or with `none`, that empty means no label. */
export const txPlaceholder = (tx: string, none = false): string => (none ? TX_NONE : TX_PLACEHOLDER)[tx];
const TX_CAPTIONS: Record<string, Message> = {
  'Maths, without $': TX_TITLE.math, 'Text, $math$': msg('kit.tx.text', 'Text, $math$'),
  'none · maths': msg('kit.tx.noneMath', 'none · maths'), 'none · $math$': msg('kit.tx.noneText', 'none · $math$'),
};
/** The placeholder of a TeX field as a caption. */
export const txPlaceholderCaption = (tx: string, none = false): Message => TX_CAPTIONS[txPlaceholder(tx, none)];
/** The caption for a placeholder written in English, when it is one of the TeX placeholders. */
export const txCaption = (placeholder: unknown): Message | undefined => (typeof placeholder === 'string' ? TX_CAPTIONS[placeholder] : undefined);
