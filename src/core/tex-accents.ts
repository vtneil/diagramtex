// LaTeX's text accents and special letters (\'{e}, \"o, \c{c}, \v s, \t{oo}, \ss, \o) as the characters they make,
// for what draws text on screen. The source stays as typed: only the picture of it is a character.

/** Each accent command's combining mark. */
const MARK: Record<string, string> = {
  "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', '=': '̄', '.': '̇',
  u: '̆', v: '̌', H: '̋', r: '̊', c: '̧', k: '̨', d: '̣', b: '̱', t: '͡',
};
/** An accent over nothing (\'{}): the accent on its own. */
const ALONE: Record<string, string> = {
  "'": '´', '`': '`', '^': '^', '"': '¨', '~': '~', '=': '¯', '.': '˙',
  u: '˘', v: 'ˇ', H: '˝', r: '˚', c: '¸', k: '˛', d: ' ̣', b: 'ˍ', t: ' ͡ ',
};
/** The letters LaTeX names: \aa \o \ss \ae \l, the dotless \i \j. */
const LETTER: Record<string, string> = {
  aa: 'å', AA: 'Å', o: 'ø', O: 'Ø', ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ',
};
for (const o of [MARK, ALONE, LETTER]) Object.setPrototypeOf(o, null);

/** The accent and letter commands' names (' ` ^ " ~ = . u v H r c k d b t, aa o ss ae l i j …). */
export const TEX_ACCENT_NAMES: readonly string[] = [...Object.keys(MARK), ...Object.keys(LETTER)];

/** An accent or letter command read: its character(s), where it ends, its name and the letter(s) under it. */
export interface TexAccent { text: string; end: number; name: string; base: string }

/**
 * The accent or letter command at s[i] (a backslash) as text: { text, end } with end just after it (its argument, and
 * the {} or the space a letter command eats), or null where there is none, or its argument isn't one letter (two for
 * \t). `only` limits it to those names.
 */
export function texAccentAt(s: string, i: number, only?: ReadonlySet<string>): TexAccent | null {
  if (s[i] !== '\\') return null;
  let name: string, j: number;
  if (s[i + 1] !== undefined && "'`^\"~=.".includes(s[i + 1])) { name = s[i + 1]; j = i + 2; }
  else {
    const m = /^[A-Za-z]+/.exec(s.slice(i + 1, i + 9));
    if (!m) return null;
    name = m[0]; j = i + 1 + name.length;
  }
  if (only && !only.has(name)) return null;
  if (LETTER[name]) {
    if (s.startsWith('{}', j)) j += 2; else while (s[j] === ' ') j++; // a control word eats the space after it
    return { text: LETTER[name], end: j, name, base: '' };
  }
  const mark = MARK[name];
  if (!mark) return null;
  while (s[j] === ' ') j++; // the argument comes after any spaces
  // the letter under it: {x}, a letter, or \i and \j (the dotless letters, which an accent writes as i and j)
  let base: string;
  if (s[j] === '{') {
    let close = j, depth = 0; // the } that ends it: \"{\i{}} has braces of its own
    for (; close < s.length; close++) { if (s[close] === '{') depth++; else if (s[close] === '}' && !--depth) break; }
    if (close >= s.length) return null;
    base = s.slice(j + 1, close).trim().replace(/^\\([ij])(?![A-Za-z])\s*(?:\{\})?/, '$1');
    j = close + 1;
  } else if (/^\\[ij](?![A-Za-z])/.test(s.slice(j, j + 3))) {
    base = s[j + 1]; j += 2;
    if (s.startsWith('{}', j)) j += 2; else while (s[j] === ' ') j++; // (what \i eats after it, as on its own)
  }
  else if (s[j] !== undefined && !/[\s\\{}$%&#_^~]/.test(s[j])) { base = s[j]; j++; }
  else return null;
  const chars = [...base];
  if (!chars.length) return { text: ALONE[name], end: j, name, base };
  if (name === 't') return chars.length === 2 ? { text: chars[0] + mark + chars[1], end: j, name, base } : null;
  if (chars.length !== 1 || /[\\{}]/.test(base)) return null;
  return { text: (base + mark).normalize('NFC'), end: j, name, base };
}

/** Every accent and letter command in s written as its character (`only`: those names; `as`: what to write instead). */
export function texAccentsToText(s: string, only?: ReadonlySet<string>, as: (a: TexAccent) => string = (a) => a.text): string {
  if (!s.includes('\\')) return s;
  let out = '';
  for (let i = 0; i < s.length;) {
    if (s[i] === '\\') {
      if (s[i + 1] === '\\') { out += '\\\\'; i += 2; continue; } // a line break, not an accent
      const a = texAccentAt(s, i, only);
      if (a) { out += as(a); i = a.end; continue; }
    }
    out += s[i]; i++;
  }
  return out;
}
