// Finding where inline maths ends in text, as LaTeX reads it: a $ inside braces in a formula (\text{if $x > 0$})
// is maths within the formula's text, not its end. No DOM.

/** Whether maths at brace depth `depth`, read on from j, closes its braces and then has a $ ending it. */
export function closesAt(src: string, j: number, depth: number): boolean {
  for (; j < src.length; j++) {
    const c = src[j];
    if (c === '\\') { j++; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '$' && depth <= 0) return true;
  }
  return false;
}

/** The index of the $ ending inline maths whose formula starts at `from` (just past its opening $), or -1. */
export function closingDollar(src: string, from: number): number {
  let depth = 0;
  for (let k = from; k < src.length; k++) {
    const c = src[k];
    if (c === '\\') { k++; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (c === '$' && !(depth > 0 && closesAt(src, k + 1, depth))) return k;
  }
  return -1;
}

/**
 * The index of the bracket closing the one at s[i] ({, [ or (), or -1: a backslash escapes the character after it, and
 * braces nest inside [ … ] and ( … ), so a ] or ) in a braced group doesn't close them.
 */
export function groupEnd(s: string, i: number): number {
  const open = s[i], shut = ({ '{': '}', '[': ']', '(': ')' } as Record<string, string>)[open];
  let d = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === '\\') { k++; continue; }
    if (c === '{' && open !== '{') { k = groupEnd(s, k); if (k < 0) return -1; continue; }
    if (c === open) d++;
    else if (c === shut && --d === 0) return k;
  }
  return -1;
}

/** s cut at each `sep` outside braces, brackets and parentheses (a backslash escapes the character after it). */
export function splitTop(s: string, sep = ','): string[] {
  const out: string[] = [];
  let d = 0, cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') { cur += c + (s[i + 1] || ''); i++; continue; }
    if ('{[('.includes(c)) d++;
    else if ('}])'.includes(c)) d--;
    if (c === sep && d === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}

/** Text outside maths with its %, & and # escaped, unless they are: an odd run of backslashes before one escapes it,
 *  an even one is line breaks. */
export const escapeSpecials = (s: string, typewriter = false) => ownSigns(s.replace(/(\\*)([%&#])/g, (m, slashes: string, c: string) => (slashes.length % 2 ? m : slashes + '\\' + c)), typewriter);

/** < > and | outside maths by their names: LaTeX's own font (Computer Modern in OT1) has ¡ ¿ and — where they are typed,
 *  except in its typewriter. Text with a command that takes them as they are (\verb|x|, a tabular, \only<2>) is left. */
const SIGNS: Record<string, string> = { '<': '\\textless{}', '>': '\\textgreater{}', '|': '\\textbar{}' };
const AS_TYPED = /\\(?:verb|lstinline|url|href|path|begin|end|tt|ttfamily|texttt|includegraphics|input|def|newcommand)(?![A-Za-z])|\\[A-Za-z]+\*?\s*</;
const ownSigns = (s: string, typewriter: boolean) => (typewriter || !/[<>|]/.test(s) || AS_TYPED.test(s) ? s : s.replace(/(\\*)([<>|])/g, (m, slashes: string, c: string) => (slashes.length % 2 ? m : slashes + SIGNS[c])));
/** What LaTeX's own font prints for < > and | typed outside maths: ¡ ¿ and —. Maths ($…$, $$…$$, \(…\), \[…\]) and text
 *  with a command that takes them as they are keep them. */
export function printedSigns(s: string): string {
  if (!/[<>|]/.test(s) || AS_TYPED.test(s)) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    let e = -1; // where maths starting here ends
    if (c === '\\' && (s[i + 1] === '(' || s[i + 1] === '[')) { e = s.indexOf(s[i + 1] === '(' ? '\\)' : '\\]', i + 2); if (e >= 0) e += 2; }
    else if (c === '$') { const two = s[i + 1] === '$'; e = closingDollar(s, i + (two ? 2 : 1)); if (e >= 0) e += two && s[e + 1] === '$' ? 2 : 1; }
    else if (c !== '\\') { out += c === '<' ? '¡' : c === '>' ? '¿' : c === '|' ? '---' : c; continue; }
    if (e < 0) { out += s.slice(i, c === '\\' ? i + 2 : i + 1); i += c === '\\' ? 1 : 0; continue; }
    out += s.slice(i, e); i = e - 1;
  }
  return out;
}
/** Text read back: \textless{} and the like as the signs they are. */
export const readSigns = (s: string) => s.replace(/\\text(less|greater|bar)(?:\{\}|(?![A-Za-z])\s*)/g, (_m, n: string) => (n === 'less' ? '<' : n === 'greater' ? '>' : '|'));

/** A line or a table's row written after a \\ (or a rule): a [ or a * at its start would be read as that command's own
 *  argument ([m/s] as a length, which stops LaTeX), so it is braced. */
export const guardStart = (s: string) => s.replace(/^(\s*)([[*])/, '$1{$2}');
/** The same line read back. */
export const unguardStart = (s: string) => s.replace(/^(\s*)\{([[*])\}/, '$1$2');

/** The index of the first character from i on that isn't white space. */
export const skipSpace = (s: string, i: number) => { while (i < s.length && /\s/.test(s[i])) i++; return i; };

/**
 * A block's code as a node holds it: an end of line before its \begin{…} (after a \tikzset of its own, say) is a space
 * there, which would move the drawing, so a % ends each such line outside braces.
 */
export function tightLead(code: string): string {
  let depth = 0, out = '';
  for (let k = 0; k < code.length; k++) {
    const c = code[k];
    if (c === '\\') { if (!depth && code.startsWith('\\begin{', k)) return out + code.slice(k); out += code.slice(k, k + 2); k++; continue; }
    if (c === '%') { const e = code.indexOf('\n', k); if (e < 0) return code; out += code.slice(k, e + 1); k = e; continue; }
    if (c === '{') depth++; else if (c === '}') depth--;
    out += c === '\n' && depth <= 0 ? '%\n' : c;
  }
  return code; // (no \begin{…}: left as it is)
}

/** A percent sign starts a comment after an even number of backslashes.
 * Keep row breaks and escaped percent signs. Some parsers also need the original offsets. */
export function stripTexComments(text: string, pad = false): string {
  const comments = /((?:^|[^\\])(?:\\\\)*)(%.*)$/gm;
  return pad ? text.replace(comments, (_, prefix, comment) => prefix + ' '.repeat(comment.length)) : text.replace(comments, '$1');
}
