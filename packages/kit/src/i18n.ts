// The kit's own captions (Cancel, Done, Copy, a field's placeholder, a slider's name): English as written here, Thai
// from ./i18n/th.ts, or whatever translator the app hands over with configureKit({ translate, locale }). Components
// write `t(id, English, params, $locale)`, so a change of language redraws them.
import { get, writable, type Readable } from 'svelte/store';
import { thai } from './i18n/th.js';

export type Params = Record<string, string | number>;
/** A caption translated as it is shown: a stable id, its English, and values for its {placeholders}. */
export interface Message { id: string; fallback: string; params?: Params }
/** An app's own translator: the text for `id` in its current language (`fallback`, the English, when it has none),
 *  with {placeholders} filled from `params`. */
export type Translate = (id: string, fallback: string, params: Params) => string;

const catalogs: Record<string, Record<string, string>> = { th: thai };
const language = writable('en');
let own: Translate | null = null;
let setOwn: ((language: string) => void) | null = null;

/** The language the kit's captions are in ('en', 'th', or one added with addTranslations). Read it as `$locale` in
 *  markup, so captions follow a change. */
export const locale: Readable<string> = { subscribe: language.subscribe };

const fill = (text: string, params: Params) => text.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (token, name) =>
  Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : token);

/** The caption `id` in the current language; `fallback` is its English. Pass `$locale` last in markup. */
export function t(id: string, fallback: string, params: Params = {}, lang: string = get(language)): string {
  if (own) return own(id, fallback, params);
  return fill(catalogs[lang]?.[id] ?? fallback, params);
}
export const message = (id: string, fallback: string, params?: Params): Message => ({ id, fallback, params });
/** A Message in the current language; anything else is content, shown as it is. */
export function caption(value: unknown, lang: string = get(language)): string {
  if (value && typeof value === 'object' && 'id' in value && 'fallback' in value) {
    const m = value as Message;
    return t(m.id, m.fallback, m.params, lang);
  }
  return value == null ? '' : String(value);
}

/** Switches the kit's captions to `lang`. With an app translator, its own setLocale (configureKit) does it. */
export function setLanguage(lang: string): void {
  if (setOwn) setOwn(lang);
  else language.set(lang);
}
/** Adds (or overrides) the kit's captions in a language, by id: `addTranslations('de', { 'ui.cancel': 'Abbrechen' })`.
 *  Call it before the kit draws anything in that language. */
export function addTranslations(lang: string, entries: Record<string, string>): void {
  catalogs[lang] = { ...catalogs[lang], ...entries };
}
/** The kit's captions in one language, by id (its Thai: kitCatalog('th')), for an app that keeps one catalog. */
export const kitCatalog = (lang: string): Readonly<Record<string, string>> => ({ ...catalogs[lang] });

let unfollow: (() => void) | null = null;
/** Hands the kit's captions to an app's translator, following the app's language store. */
export function useTranslator(translate: Translate | null, lang?: Readable<string>, setLocale?: (lang: string) => void): void {
  unfollow?.(); unfollow = null;
  own = translate; setOwn = setLocale ?? null;
  if (lang) unfollow = lang.subscribe((l) => language.set(l));
}
