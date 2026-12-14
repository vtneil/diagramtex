import { runtime as TD } from '../runtime';
import { unbrace } from './tex-groups';
import { layoutCache, srcKey } from './layout-cache';
import { skipSpace as skipWs } from '../core/tex-scan';
import { parseMacros } from '../core/doc-macros';
// Bit fields written with the bytefield package (v2). The source is the object: a bytefield environment of
// \bitheader, \bitbox, \bitboxes, \wordbox and \skippedwords rows broken by \\, with rightwordgroup and
// leftwordgroup braces, \bytefieldsetup keys and the [lrtb] border option. It is read into a list of items
// that each keep their text as written, so hand-written code comes back unchanged and only what the editor
// touched is rewritten. It is drawn here the way the package typesets it (bytefield.sty 2.9, measured
// against pdflatex: 8.82pt bits, 4ex rows, \tiny bit numbers floating above their row, rows stacked at an
// \openup -1pt baselineskip, braces from TeX's delimiter sizes) and exported unchanged in a node.
// Three helpers from the package manual are read natively, as fields of their own: \bitlabel{w}{text} (a label
// turned 45° over its bits, the manual's register contents), \memsection{end}{start}{lines}{text} (a memory-map
// row: its addresses beside a box) and \colorbitbox / \colorwordbox[sides]{colour}{w}{text} (a filled box). The
// export defines whichever the code uses (MACROS), unless the file's own macros define it.
// The visual editor (js/bfeditor.ts) edits the items.
const { r2, esc } = TD.util;
const K = TD.PT_PER_PX, PT = 1 / K; // pt per px, px per pt

TD.BYTEFIELD_DEFAULT = [
  '\\begin{bytefield}[bitwidth=1.1em]{32}',
  '  \\bitheader{0,7,8,15,16,23,24,31} \\\\',
  '  \\begin{rightwordgroup}{Header}',
  '    \\bitbox{4}{Version} & \\bitbox{4}{IHL} & \\bitbox{8}{Type of service} & \\bitbox{16}{Total length} \\\\',
  '    \\bitbox{16}{Identification} & \\bitbox{3}{Flags} & \\bitbox{13}{Fragment offset}',
  '  \\end{rightwordgroup} \\\\',
  '  \\wordbox{1}{Source address} \\\\',
  '  \\wordbox[lrt]{1}{Data} \\\\',
  '  \\skippedwords \\\\',
  '  \\wordbox[lrb]{1}{}',
  '\\end{bytefield}',
].join('\n');

// ---------------------------------------------------------------- the package's sizes (pt)
const EM = 10, EX = 4.30554, AXIS = 2.5, NULLDELIM = 1.2;
const BITWIDTH = 8.81958; // \settowidth{\bf@bitwidth}{\tiny 99i}
const BASELINE = 11, LINESKIP = 0, LIMIT = -1; // \baselineskip 12pt, \openup -1pt
const LW = 0.4; // picture lines (\thinlines)
const DIGIT_H = 0.644444; // the height of 1234567890 per pt of font size (cmr)
const SIZES: Record<string, any> = { tiny: 5, scriptsize: 7, footnotesize: 8, small: 9, normalsize: 10, large: 12, Large: 14.4, LARGE: 17.28, huge: 20.74, Huge: 24.88 };
// TeX's sizes of \} (cmsy, then cmex 12, 18, 24 and 30pt), its width at each, and the extensible one
const BRACES = [[10, 5], [12, 5.8333], [18, 6.6667], [24, 7.5], [30, 8.0556]], BRACE_EXT = 8.8889;
function brace(total: any) {
  // \left. \vrule height h/2 depth h/2 \right\}: y = 2·max(h/2 + axis) and TeX takes the first size ≥ max(.901y, y − 5pt)
  const y = 2 * (total / 2 + AXIS), need = Math.max(0.901 * y, y - 5);
  for (const [s, w] of BRACES) if (s >= need) return { w, size: s };
  return { w: BRACE_EXT, size: Math.max(need, total) };
}

// ---------------------------------------------------------------- reading
// the index after the group that opens at i ({…} or […]), honouring nesting and escapes
function closeAt(s: any, i: any) {
  const open = s[i], shut = open === '{' ? '}' : ']';
  let d = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === '\\') { k++; continue; }
    if (c === '%') { while (k < s.length && s[k] !== '\n') k++; continue; }
    if (open === '[' && c === '{') { const e = closeAt(s, k); if (e < 0) return -1; k = e - 1; continue; }
    if (c === open) d++;
    else if (c === shut && --d === 0) return k + 1;
  }
  return -1;
}
// an optional […] at i (spaces first): [value, next] or [null, i]
function opt(s: any, i: any) {
  const j = skipWs(s, i);
  if (s[j] !== '[') return [null, i];
  const e = closeAt(s, j);
  return e < 0 ? [null, i] : [s.slice(j + 1, e - 1), e];
}
// a mandatory argument at i: a {…} group, a control sequence or one character
function arg(s: any, i: any) {
  const j = skipWs(s, i);
  if (j >= s.length) return [null, i];
  if (s[j] === '{') { const e = closeAt(s, j); return e < 0 ? [s.slice(j + 1), s.length] : [s.slice(j + 1, e - 1), e]; }
  if (s[j] === '\\') { const m = /^\\([A-Za-z@]+|.)/.exec(s.slice(j)); return [m![0], j + m![0].length]; }
  return [s[j], j + 1];
}
// a keyval list: [{ k, v, raw }]
function keyvals(str: any) {
  const out: any[] = [];
  if (!str) return out;
  str = String(str).replace(/(^|[^\\])%[^\n]*(\n|$)/g, '$1'); // comments ([%⏎ bitwidth=…, as the manual writes them)
  let d = 0, cur = '';
  const push = () => { const t = cur.trim(); cur = ''; if (!t) return; const e = t.indexOf('='); out.push(e < 0 ? { k: t, v: null, raw: t } : { k: t.slice(0, e).trim(), v: unbrace(t.slice(e + 1).trim()), raw: t }); };
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '\\') { cur += c + (str[i + 1] || ''); i++; continue; }
    if (c === '{') d++;
    if (c === '}') d--;
    if (c === ',' && d === 0) { push(); continue; }
    cur += c;
  }
  push();
  return out;
}

const BOX = new Set(['bitbox', 'bitboxes', 'wordbox']);
// src → { pre, head: { opts, bits, src }, items, tail, post, warnings }
// An item is { k, src, pre, … }: pre is the space, & and comments before it; src its text as written.
function parse(src: any) {
  src = String(src || '');
  const warnings = [];
  const b = /\\begin\s*\{bytefield\}/.exec(src);
  let pre = '', head = { opts: null, bits: '32', src: '' }, body, post = '';
  if (b) {
    pre = src.slice(0, b.index);
    let i = b.index + b[0].length;
    const [o, i1] = opt(src, i);
    const [n, i2] = arg(src, i1);
    head = { opts: o, bits: n != null ? n.trim() : '32', src: src.slice(b.index, i2) };
    const e = src.indexOf('\\end{bytefield}', i2);
    body = src.slice(i2, e < 0 ? src.length : e);
    post = e < 0 ? '' : src.slice(e + '\\end{bytefield}'.length);
    if (e < 0) warnings.push('No \\end{bytefield}');
  } else {
    body = src;
    if (src.trim()) warnings.push('No \\begin{bytefield}: the code is read as its body');
  }
  const items: any[] = [];
  let i = 0;
  while (i < body.length) {
    // what goes before an item: spaces, & (a space inside bytefield) and comments
    const s0 = i;
    for (;;) {
      if (i < body.length && /[\s&]/.test(body[i])) { i++; continue; }
      if (body[i] === '%') { while (i < body.length && body[i] !== '\n') i++; continue; }
      break;
    }
    const sep = body.slice(s0, i);
    if (i >= body.length) { (items as any).tail = sep; break; }
    const at = i;
    const it: any = readItem(body, i, warnings);
    it.pre = sep; it.src = body.slice(at, it.end); delete it.end;
    i = at + it.src.length;
    items.push(it);
  }
  const tail = (items as any).tail || '';
  delete (items as any).tail;
  return { pre, head, items, tail, post, warnings, hasEnv: !!b };
}
function readItem(s: any, i: any, warnings: any) {
  if (s.startsWith('\\\\', i)) {
    let j = i + 2;
    if (s[j] === '*') j++;
    const [l, e] = opt(s, j);
    return { k: 'br', len: l, end: l != null ? e : j };
  }
  const m = /^\\([A-Za-z@]+)(\*?)/.exec(s.slice(i));
  if (!m) {
    // plain text: up to the next command or space
    let j = i; while (j < s.length && !/[\s\\&%]/.test(s[j])) j++;
    return { k: 'raw', end: Math.max(j, i + 1) };
  }
  const name = m[1], star = !!m[2];
  let j = i + m[0].length;
  if (BOX.has(name)) {
    const [sides, j1] = opt(s, name === 'bitboxes' && star ? j : j);
    const [w, j2] = arg(s, j1);
    const [o, j3] = opt(s, j2);
    const [text, j4] = arg(s, j3);
    if (w == null || text == null) warnings.push(`\\${name} needs two arguments`);
    return { k: name, star, sides, w: w == null ? '1' : w.trim(), opts: o, text: text == null ? '' : text, end: j4 };
  }
  if (name === 'bitheader') {
    const [o, j1] = opt(s, j);
    const [spec, j2] = arg(s, j1);
    return { k: 'bitheader', opts: o, spec: spec == null ? '' : spec.trim(), end: j2 };
  }
  // the manual's helpers (MACROS)
  if (name === 'bitlabel') {
    const [w, j1] = arg(s, j), [text, j2] = arg(s, j1);
    if (w == null || text == null) warnings.push('\\bitlabel needs two arguments');
    return { k: 'bitlabel', w: w == null ? '1' : w.trim(), text: text == null ? '' : text, end: j2 };
  }
  if (name === 'memsection') {
    const [hi, j1] = arg(s, j), [lo, j2] = arg(s, j1), [n, j3] = arg(s, j2), [text, j4] = arg(s, j3);
    if (text == null) warnings.push('\\memsection needs four arguments');
    return { k: 'memsection', hi: hi == null ? '' : hi, lo: lo == null ? '' : lo, n: n == null ? '1' : n.trim(), text: text == null ? '' : text, end: j4 };
  }
  if (name === 'colorbitbox' || name === 'colorwordbox') {
    const [sides, j1] = opt(s, j), [col, j2] = arg(s, j1), [w, j3] = arg(s, j2), [text, j4] = arg(s, j3);
    if (text == null) warnings.push(`\\${name} needs three arguments`);
    return { k: name === 'colorbitbox' ? 'bitbox' : 'wordbox', mac: name, col: col == null ? '' : col.trim(), sides, w: w == null ? '1' : w.trim(), opts: null, text: text == null ? '' : text, end: j4 };
  }
  if (name === 'skippedwords') { const [l, e] = opt(s, j); return { k: 'skip', len: l, end: e }; }
  if (name === 'bytefieldsetup') { const [o, e] = arg(s, j); return { k: 'setup', opts: o || '', end: e }; }
  if (name === 'begin' || name === 'end') {
    const [env, j1] = arg(s, j);
    const side = env === 'rightwordgroup' ? 'r' : env === 'leftwordgroup' ? 'l' : null;
    if (side && name === 'begin') {
      const [o, j2] = opt(s, j1);
      const [text, j3] = arg(s, j2);
      return { k: 'gbeg', side, opts: o, text: text == null ? '' : text, end: j3 };
    }
    if (side) return { k: 'gend', side, end: j1 };
    // another environment: kept whole
    if (name === 'begin' && env) {
      const e = s.indexOf(`\\end{${env}}`, j1);
      return { k: 'raw', end: e < 0 ? s.length : e + env.length + 6 };
    }
    return { k: 'raw', end: j1 };
  }
  // version 1's \wordgroupr{text} … \endwordgroupr (only with [compat1]): read as the v2 environments
  if (name === 'wordgroupr' || name === 'wordgroupl') {
    const [text, e] = arg(s, j);
    warnings.push(`\\${name} is bytefield version 1: it is written as \\begin{${name === 'wordgroupr' ? 'right' : 'left'}wordgroup} once edited`);
    return { k: 'gbeg', side: name.slice(-1), opts: null, text: text || '', v1: true, end: e };
  }
  if (name === 'endwordgroupr' || name === 'endwordgroupl') return { k: 'gend', side: name.slice(-1), v1: true, end: j };
  // anything else: the command with its arguments, kept as written
  for (;;) {
    const k = skipWs(s, j);
    if (s[k] === '{' || s[k] === '[') { const e = closeAt(s, k); if (e < 0) break; j = e; continue; }
    break;
  }
  return { k: 'raw', end: j };
}

// ---------------------------------------------------------------- writing
const brOf = (it: any) => (it.len != null ? `\\\\[${it.len}]` : '\\\\');
const sidesOf = (it: any) => (it.sides != null && it.sides !== 'lrtb' ? `[${it.sides}]` : '');
function fmt(it: any) {
  switch (it.k) {
    case 'br': return brOf(it);
    case 'bitbox': case 'wordbox': {
      // \colorbitbox{colour}{w}{text} while it has only those; with borders or options of its own, the package's
      // own box with bgcolor= (a file's definition may take no [sides])
      if (it.mac && it.col && !it.opts && it.sides == null) return `\\${it.mac}{${it.col}}{${it.w}}{${it.text}}`;
      const o = it.mac && it.col ? setKey(it.opts, 'bgcolor', it.col) : it.opts;
      return `\\${it.k}${sidesOf(it)}{${it.w}}${o ? `[${o}]` : ''}{${it.text}}`;
    }
    case 'bitlabel': return `\\bitlabel{${it.w}}{${it.text}}`;
    case 'memsection': return `\\memsection{${it.hi}}{${it.lo}}{${it.n}}{${it.text}}`;
    case 'bitboxes': return `\\bitboxes${it.star ? '*' : ''}${sidesOf(it)}{${it.w}}${it.opts ? `[${it.opts}]` : ''}{${it.text}}`;
    case 'bitheader': return `\\bitheader${it.opts ? `[${it.opts}]` : ''}{${it.spec}}`;
    case 'skip': return `\\skippedwords${it.len != null ? `[${it.len}]` : ''}`;
    case 'setup': return `\\bytefieldsetup{${it.opts}}`;
    case 'gbeg': return `\\begin{${it.side === 'r' ? 'right' : 'left'}wordgroup}${it.opts ? `[${it.opts}]` : ''}{${it.text}}`;
    case 'gend': return `\\end{${it.side === 'r' ? 'right' : 'left'}wordgroup}`;
    default: return it.src || '';
  }
}
// v1 group commands only work with [compat1], so once anything is edited they become environments
function write(M: any) {
  const v1 = M.items.some((it: any) => it.v1);
  const head = M.head.dirty || !M.head.src || v1 ? `\\begin{bytefield}${M.head.opts ? `[${M.head.opts}]` : ''}{${M.head.bits}}` : M.head.src;
  let out = M.pre + head;
  for (const it of M.items) out += it.pre + (it.dirty || it.src == null || (v1 && (it.k === 'gbeg' || it.k === 'gend')) ? fmt(it) : it.src);
  return out + (M.tail || (M.items.length ? '\n' : '')) + '\\end{bytefield}' + (M.post || '');
}
// the env options as a keyval string with key set to val (null removes it)
function setKey(str: any, key: any, val: any) {
  const l = keyvals(str).filter((x) => x.k !== key).map((x) => x.raw);
  if (val != null && val !== '') l.push(`${key}=${/[,=]/.test(val) ? `{${val}}` : val}`);
  return l.join(', ') || null;
}
const getKey = (str: any, key: any) => { const l = keyvals(str).filter((x) => x.k === key); return l.length ? l[l.length - 1].v : null; };

// ---------------------------------------------------------------- settings
// a length → pt (null when unreadable)
const UNITS: Record<string, any> = { pt: 1, bp: 72.27 / 72, mm: 2.84528, cm: 28.4528, in: 72.27, pc: 12, dd: 1.07, cc: 12.84, sp: 1 / 65536, em: EM, ex: EX };
const REGS: Record<string, any> = { baselineskip: 12, linewidth: 345, textwidth: 345, columnwidth: 345, hsize: 345, parindent: 15, fboxsep: 3, tabcolsep: 6 };
// TeX's 5pt to 9pt design faces are wider than 10pt type scaled down (cmr5 by about a third): for measured text
// (TD.designWidth, shared with every text; here the sizes are numbers, which textBox doesn't widen)
const design = (size: number) => (Math.round(size) < 10 ? TD.designWidth(Math.round(size)) : 1);
// ctx: a field's settings (its bit width, its box's width for \width), and inside: the environment's body, where
// bytefield's \openup -1pt leaves \baselineskip at 11pt (12pt in the environment's options)
function len(t: any, ctx?: any) : any {
  t = unbrace(String(t == null ? '' : t)).trim();
  // \widthof{\tiny Fwd~}: the text as set, its size switches included, ties and spaces at its ends counted
  const w0 = /^([+-]?(?:\d+\.?\d*|\.\d+))?\s*\\(widthof|heightof|depthof|totalheightof)\s*\{([\s\S]*)\}$/.exec(t);
  if (w0) {
    const lf = LEAD.exec(w0[3]), size = lf ? style(lf[0], EM).size : EM, body = lf ? w0[3].slice(lf[0].length) : w0[3];
    const ends = (/^[\s~]*/.exec(body)![0] + /[\s~]*$/.exec(body)![0]).length, tx = shown(body.replace(/^[\s~]+|[\s~]+$/g, ''));
    const b: any = tx ? TD.textBox(tx, { size: size * PT, font: 'default' }) : { w: 2 };
    const k = w0[1] == null ? 1 : +w0[1];
    return k * (w0[2] === 'widthof' ? ((b.w - 2) * K + ends * 0.3333 * size) * design(size) : w0[2] === 'depthof' ? 0.2 * size : 0.7 * size);
  }
  t = t.replace(/\s+/g, '');
  if (!t) return null;
  let m = /^([+-]?(?:\d+\.?\d*|\.\d+))([a-z]{2})$/i.exec(t);
  if (m && UNITS[m[2].toLowerCase()]) return +m[1] * UNITS[m[2].toLowerCase()];
  m = /^([+-]?(?:\d+\.?\d*|\.\d+))?\\([A-Za-z@]+)$/.exec(t);
  const k = m && m[1] != null ? +m[1] : 1;
  if (m && m[2] === 'baselineskip' && ctx && ctx.inside) return k * BASELINE;
  if (m && REGS[m[2]] != null) return k * REGS[m[2]];
  if (m && /^bf@bitwidth|bitwidth$/.test(m[2]) && ctx) return k * ctx.bw;
  if (m && m[2] === 'width' && ctx && ctx.boxw != null) return k * ctx.boxw;
  return null;
}
// a formatting string (\small\bfseries, \centering\itshape, or a one-argument command like \textbf)
function style(str: any, base: any) {
  const st = { size: base, bold: false, italic: false, font: 'default', align: 'center', color: (null as any) };
  const t = String(str || '');
  for (const m of t.matchAll(/\\([A-Za-z]+)\s*(?:\{([^{}]*)\})?/g)) {
    const c = m[1];
    if (SIZES[c]) st.size = SIZES[c];
    else if (/^(bfseries|bf|textbf)$/.test(c)) st.bold = true;
    else if (/^(itshape|it|slshape|sl|em|emph|textit|textsl)$/.test(c)) st.italic = true;
    else if (/^(ttfamily|tt|texttt)$/.test(c)) st.font = 'cmtt';
    else if (/^(sffamily|sf|textsf)$/.test(c)) st.font = 'cmss';
    else if (c === 'centering') st.align = 'center';
    else if (c === 'raggedright') st.align = 'left';
    else if (c === 'raggedleft') st.align = 'right';
    else if (c === 'color' && m[2]) st.color = m[2];
  }
  return st;
}
const DEFAULTS = () => ({
  bw: BITWIDTH, bh: 4 * EX, bitfmt: '\\tiny', boxfmt: '\\centering', endian: 'l', lsb: 0, bg: null, perword: null,
  lcurly: '\\{', rcurly: '\\}', lcspace: EX, rcspace: EX, llspace: 0.5 * EX, rlspace: 0.5 * EX, lshrink: 5, rshrink: 5,
});
// apply a keyval list to settings c (warnings for keys bytefield doesn't have)
function apply(c: any, str: any, warn: any) {
  for (const { k, v } of keyvals(str)) {
    const L = (x: any) => { const n = len(x, c); if (n == null && warn) warn(`Can't read the length ${k}=${x}`); return n; };
    switch (k) {
      case 'bitwidth': if (v === 'auto') { c.bw = BITWIDTH * (style(c.bitfmt, 5).size / 5); } else { const n = L(v); if (n != null) c.bw = n; } break;
      case 'bitheight': { const n = L(v); if (n != null) c.bh = n; break; }
      case 'bitformatting': c.bitfmt = v || ''; break;
      case 'boxformatting': c.boxfmt = v || ''; break;
      case 'endianness': if (v === 'little' || v === 'big') c.endian = v[0]; else if (warn) warn(`endianness must be little or big, not ${v}`); break;
      case 'lsb': c.lsb = parseInt(v, 10) || 0; break;
      case 'bgcolor': c.bg = v; break;
      case 'perword': c.perword = v; break;
      case 'leftcurly': c.lcurly = v; break;
      case 'rightcurly': c.rcurly = v; break;
      case 'curlyspace': { const n = L(v); if (n != null) c.lcspace = c.rcspace = n; break; }
      case 'leftcurlyspace': { const n = L(v); if (n != null) c.lcspace = n; break; }
      case 'rightcurlyspace': { const n = L(v); if (n != null) c.rcspace = n; break; }
      case 'labelspace': { const n = L(v); if (n != null) c.llspace = c.rlspace = n; break; }
      case 'leftlabelspace': { const n = L(v); if (n != null) c.llspace = n; break; }
      case 'rightlabelspace': { const n = L(v); if (n != null) c.rlspace = n; break; }
      case 'curlyshrinkage': { const n = L(v); if (n != null) c.lshrink = c.rshrink = n; break; }
      case 'leftcurlyshrinkage': { const n = L(v); if (n != null) c.lshrink = n; break; }
      case 'rightcurlyshrinkage': { const n = L(v); if (n != null) c.rshrink = n; break; }
      case 'curlystyle': case 'leftcurlystyle': case 'rightcurlystyle': break;
      case 'l': c.endian = 'l'; break; // \bitheader[l] / [b], deprecated
      case 'b': c.endian = 'b'; break;
      default: if (warn) warn(`bytefield has no key ${k}`);
    }
  }
  return c;
}
// settings for the whole field: \bytefieldsetup before the environment, then the environment's options
function settings(M: any, warn: any) {
  const c = DEFAULTS();
  for (const m of M.pre.replace(/(^|[^\\])%.*$/gm, '$1').matchAll(/\\bytefieldsetup\s*\{/g)) {
    const e = closeAt(M.pre, m.index + m[0].length - 1);
    if (e > 0) apply(c, M.pre.slice(m.index + m[0].length, e - 1), warn);
  }
  return apply(c, M.head.opts, warn);
}
const bitsOf = (M: any) => { const n = parseInt(M.head.bits, 10); return n > 0 ? n : 32; };
// the numbers \bitheader prints: '0-7,12' → [0…7, 12]
function headerNums(spec: any) {
  const out = [];
  for (const p of String(spec || '').split(',')) {
    const m = /^\s*(-?\d+)\s*(?:-\s*(-?\d+))?\s*$/.exec(p);
    if (!m) continue;
    const a = +m[1], b = m[2] != null ? +m[2] : a;
    for (let v = a; v <= b && out.length < 4096; v++) out.push(v);
  }
  return out;
}
// \bitboxes' argument: one box per token (a character, a {group} or a command)
function tokens(t: any) {
  const out = [];
  t = String(t || '');
  for (let i = 0; i < t.length;) {
    if (/\s/.test(t[i])) { i++; continue; }
    if (t[i] === '{') { const e = closeAt(t, i); out.push(t.slice(i + 1, e < 0 ? t.length : e - 1)); i = e < 0 ? t.length : e; continue; }
    if (t[i] === '\\') { const m = /^\\([A-Za-z@]+|.)/.exec(t.slice(i)); out.push(m![0]); i += m![0].length; continue; }
    out.push(t[i]); i++;
  }
  return out;
}
// the sides a box draws: its [lrtb] letters (T B L R turn one off)
function sides(spec: any) {
  const o: Record<string, any> = { l: false, r: false, t: false, b: false };
  for (const ch of String(spec == null ? 'lrtb' : spec)) {
    if ('lrtb'.includes(ch)) o[ch] = true;
    else if ('LRTB'.includes(ch)) o[ch.toLowerCase()] = false;
  }
  return o;
}
// a label wrapped whole in \parbox, a tabular or \shortstack, as TeX sets it: { body, align, tw (pt, a fixed
// width), padL, padR (pt, a tabular's \tabcolsep) }. Anything else is its own body, left-aligned.
function labelForm(text: any) : any {
  let t = String(text || '').trim(), align = null, tw = null, padL = 0, padR = 0;
  for (let guard = 0; guard < 4; guard++) {
    let m, i;
    if ((m = /^\\parbox(?![A-Za-z@])/.exec(t))) {
      i = m[0].length;
      for (;;) { const [o, j] = opt(t, i); if (o == null) break; i = j; } // [pos][height][inner pos]
      const [w, j] = arg(t, i), [body, k] = arg(t, j);
      if (body == null || t.slice(k).trim()) break;
      tw = len(w); t = body.trim(); align = null; padL = padR = 0;
    } else if ((m = /^\\shortstack(?![A-Za-z@])/.exec(t))) {
      const [pos, j] = opt(t, m[0].length), [body, k] = arg(t, j);
      if (body == null || t.slice(k).trim()) break;
      t = body.trim(); align = pos === 'l' ? 'left' : pos === 'r' ? 'right' : 'center'; tw = null; padL = padR = 0;
    } else if ((m = /^\\begin\s*\{tabular\}/.exec(t)) && /\\end\s*\{tabular\}$/.test(t)) {
      const [, j] = opt(t, m[0].length), [spec, k] = arg(t, j);
      if (spec == null) break;
      const body = t.slice(k, t.search(/\\end\s*\{tabular\}$/));
      // the first column's type and the padding at each end (@{…} replaces \tabcolsep)
      const sp = spec.replace(/\s+/g, ''), cols = sp.replace(/[@!<>]\{[^}]*\}/g, '').replace(/\|/g, '');
      padL = /^\|*@/.test(sp) ? 0 : REGS.tabcolsep; padR = /@\{[^}]*\}\|*$/.test(sp) ? 0 : REGS.tabcolsep;
      const c = cols[0];
      if (c === 'p' || c === 'm' || c === 'b') { const w = /^[pmb]\{([^}]*)\}/.exec(cols); tw = w ? len(w[1]) : null; align = null; } else { tw = null; align = c === 'r' ? 'right' : c === 'c' ? 'center' : 'left'; }
      t = body.replace(/\\(hline|toprule|midrule|bottomrule)\b\s*/g, '').replace(/\s*(?<!\\)&\s*/g, ' ').trim(); // cells side by side
    } else break;
  }
  // inside a box of a fixed width, the paragraph's own alignment
  if (tw != null && !align) align = /\\centering\b/.test(t) ? 'center' : /\\raggedleft\b/.test(t) ? 'right' : 'left';
  return { body: t, align: align || 'left', tw, padL, padR };
}
// text as the canvas shows it: $…$ maths and prose; \\ breaks the line
// (a line break in the code is a space, as TeX reads it; a blank line stays a break)
const shown = (t: any) => labelForm(String(t ?? '').replace(/[ \t]*\n(?![ \t]*\n)[ \t]*/g, ' ')).body.replace(/\\\(([\s\S]*?)\\\)/g, '$$$1$$').replace(/\s*\\\\(\[[^\]]*\])?\s*/g, '\n')
  .replace(/\\(centering|raggedright|raggedleft|noindent|strut|par)\b\s*/g, '').trim();
// a colour bytefield takes from xcolor, or one the code defines (defs: name → #hex)
function colour(name: any, defs?: Record<string, string>) {
  if (!name) return null;
  const n = String(name).trim().replace(/^\{([^{}]*)\}$/, '$1'); // {rgb,255:red,…} comes braced
  if (defs && defs[n]) return defs[n];
  const c = TD.tikzColor && TD.tikzColor(n);
  return c || null;
}
// a colour in a model: \definecolor's and \color[model]{spec}'s (rgb, RGB, HTML, gray, cmyk) → #hex
function modelColour(model: string, spec: string) {
  const v = spec.split(',').map((x) => parseFloat(x));
  const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
  const m = model.trim();
  if (m === 'rgb' && v.length === 3) return hex(v[0], v[1], v[2]);
  if (m === 'RGB' && v.length === 3) return hex(v[0] / 255, v[1] / 255, v[2] / 255);
  if (m === 'gray' && v.length === 1) return hex(v[0], v[0], v[0]);
  if (m === 'cmyk' && v.length === 4) return hex((1 - v[0]) * (1 - v[3]), (1 - v[1]) * (1 - v[3]), (1 - v[2]) * (1 - v[3]));
  if (m === 'HTML' && /^[0-9a-f]{6}$/i.test(spec.trim())) return '#' + spec.trim().toLowerCase();
  return null;
}
// the colours the code defines before the environment: \definecolor{name}{model}{spec} and \colorlet{name}{colour}
const COLOURDEF = /\\(definecolor|colorlet)\s*\{([^{}]*)\}\s*(?:\{([^{}]*)\}\s*)?\{([^{}]*)\}/g;
function colourDefs(pre: string) {
  const defs: Record<string, string> = {};
  for (const m of String(pre || '').replace(/(^|[^\\])%.*$/gm, '$1').matchAll(COLOURDEF)) {
    const c = m[1] === 'definecolor' && m[3] != null ? modelColour(m[3], m[4]) : colour(m[4], defs);
    if (c) defs[m[2].trim()] = c;
  }
  return defs;
}
// the commands the drawing reads: the manual's \descbox, then the file's own (page.macros), then any the field's code
// defines before the environment ('\name' → its body, #1 … as written)
const DESCBOX = '\\parbox[c][3.8\\baselineskip]{0.95\\width}{\\raggedright #1\\vfill #2}';
let fileMacros = { text: null as string | null, map: {} as Record<string, string> };
function macrosFor(pre: string): Record<string, string> {
  const t = TD.docMacros ? String(TD.docMacros() || '') : '';
  if (t !== fileMacros.text) { let map = {}; try { map = parseMacros(t).macros; } catch { /* unreadable: none */ } fileMacros = { text: t, map }; }
  let own = {};
  if (/\\(newcommand|renewcommand|providecommand|def)(?![A-Za-z@])/.test(pre)) { try { own = parseMacros(pre).macros; } catch { /* unreadable: none */ } }
  return { '\\descbox': DESCBOX, ...fileMacros.map, ...own };
}
// a command's body with its arguments put in (#1 … #9; a leading %#n line marks arguments it doesn't use)
function fill(body: string, args: string[]) { return body.replace(/^%(#\d)+\n/, '').replace(/#([1-9])/g, (_, k) => args[+k - 1] ?? ''); }
const arity = (body: string) => Math.max(0, ...[...body.matchAll(/#([1-9])/g)].map((m) => +m[1]));
// text with the commands in mac expanded, one at a time from the left (up to 40)
function expand(text: string, mac: Record<string, string>) {
  let t = String(text || '');
  const re = /\\([A-Za-z@]+)(?![A-Za-z@])/g;
  for (let guard = 0; guard < 40; guard++) {
    re.lastIndex = 0;
    let m, done = true;
    while ((m = re.exec(t))) {
      const body = mac['\\' + m[1]];
      if (body == null || (m.index > 0 && t[m.index - 1] === '\\')) continue;
      const args: string[] = [];
      let j = m.index + m[0].length;
      for (let k = arity(body); k > 0; k--) { const [a, e] = arg(t, j); if (a == null) break; args.push(a); j = e; }
      t = t.slice(0, m.index) + fill(body, args) + t.slice(j);
      done = false;
      break;
    }
    if (done) break;
  }
  return t;
}
// TeX run on a number, for a bitformatting command (the manual's \fakesixtyfourbits): \ifnum a<=>b … \else … \fi,
// \count n = v, \advance\count n by v and \the\count n are worked out; the rest is the text it prints
function texEval(s: string) {
  const cnt: Record<string, number> = {};
  let i = 0, out = '';
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const readNum = () => {
    ws();
    let m = /^\\count\s*(\d+)/.exec(s.slice(i));
    if (m) { i += m[0].length; if (s[i] === ' ') i++; return cnt[m[1]] || 0; }
    m = /^[+-]?\d+/.exec(s.slice(i));
    if (m) { i += m[0].length; if (s[i] === ' ') i++; return +m[0]; }
    return 0;
  };
  // up to the \else or \fi that ends this branch (its name, or '' at the end)
  const block = (on: boolean): string => {
    while (i < s.length) {
      if (s[i] === '%') { while (i < s.length && s[i] !== '\n') i++; i++; continue; }
      const m = /^\\([A-Za-z@]+)\s*/.exec(s.slice(i));
      if (!m) { if (on) out += s[i]; i++; continue; }
      const name = m[1];
      if (name === 'else' || name === 'fi') return name;
      i += m[0].length;
      if (name === 'ifnum') {
        const a = readNum(); ws(); const rel = s[i++]; const b = readNum();
        const ok = rel === '<' ? a < b : rel === '>' ? a > b : a === b;
        let t = block(on && ok);
        if (t === 'else') { i = s.indexOf('else', i) + 4; t = block(on && !ok); }
        if (t === 'fi') i = s.indexOf('fi', i) + 2;
      } else if (name === 'count') {
        const k = /^(\d+)\s*=?/.exec(s.slice(i)); if (k) { i += k[0].length; const v = readNum(); if (on) cnt[k[1]] = v; }
      } else if (name === 'advance') {
        const k = /^\\count\s*(\d+)\s*(?:by)?/.exec(s.slice(i)); if (k) { i += k[0].length; const v = readNum(); if (on) cnt[k[1]] = (cnt[k[1]] || 0) + v; }
      } else if (name === 'the') {
        const k = /^\\count\s*(\d+)/.exec(s.slice(i)); if (k) { i += k[0].length; if (on) out += String(cnt[k[1]] || 0); }
      } else if (on) out += m[0];
    }
    return '';
  };
  for (let guard = 0; guard < 50 && i < s.length; guard++) { const t = block(true); if (!t) break; i = s.indexOf(t, i) + t.length; }
  return out;
}
// a box's text that is really a fill: \color{c}\rule{\width}{\height} (the manual's shaded boxes)
const RULE = /^\s*(?:\\color\s*\{([^}]*)\}\s*)?\\rule\s*\{\\width\}\s*\{\\height\}\s*$/;
// size and font switches a box's text starts with (the manual's \bitbox{1}{\tiny Enable}): its style, not its text
const LEAD = /^\s*(?:\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|bfseries|mdseries|itshape|slshape|upshape|ttfamily|sffamily|rmfamily|centering|raggedright|raggedleft)(?![A-Za-z@])\s*)+/;
// \rotatebox[…]{angle}{text}: drawn turned
const ROT = /^\s*\\rotatebox\s*(?:\[[^\]]*\])?\s*\{\s*(-?[\d.]+)\s*\}\s*\{([\s\S]*)\}\s*$/;

// ---------------------------------------------------------------- a field's text: size and turn
// The editor's Text size and Turn write a label the way the manual does for narrow fields: a size switch first
// (\tiny F/E) and the whole of it in \rotatebox{90}{\small OK}. { size: 'small' | … | '' , turn: 0 | 90 | 270 | other
// angle, body: the rest as written }
const SIZE_RE = /^\s*\\(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z@])\s*/;
function labelParts(text: any) {
  let t = String(text ?? ''), turn = 0;
  const ro = ROT.exec(t);
  if (ro) { turn = ((Math.round(+ro[1]) % 360) + 360) % 360; t = ro[2]; }
  const m = SIZE_RE.exec(t);
  return { size: m && m[1] !== 'normalsize' ? m[1] : '', turn, body: m ? t.slice(m[0].length) : t.trim() };
}
const labelWith = (p: { size: string; turn: number; body: string }) => {
  const sized = p.size ? `\\${p.size} ${p.body}` : p.body;
  return p.turn ? `\\rotatebox{${p.turn}}{${sized}}` : sized;
};
// LaTeX's sizes at 10pt: the type and its \baselineskip
const FIT_SIZES: [string, number, number][] = [['small', 9, 11], ['footnotesize', 8, 9.5], ['scriptsize', 7, 8], ['tiny', 5, 6]];
// The largest size at which a label fits a box w × h (pt) as the package sets it (a parbox as wide as the box,
// centred, so it wraps between words and a word wider than the box sticks out), from the box's own size (base, its
// boxformatting's) down to \tiny; or, when none does, the largest at which it fits turned 90° (one line along the
// box's height, as high as the box is wide). over: not even then, set at \tiny and turned.
function fitLabel(text: any, w: number, h: number, base = EM) {
  const body = shown(labelParts(text).body);
  if (!body.trim()) return null;
  const sizes: [string, number, number][] = [['', base, base * 1.2], ...FIT_SIZES.filter(([, sz]) => sz < base)];
  const wid = (tx: string, sz: number) => (tx ? Math.max(0, TD.textBox(tx, { size: sz * PT, font: 'default' }).w - 2) * K : 0) * design(sz);
  for (const [k, sz, skip] of sizes) {
    const space = 0.3333 * sz * design(sz);
    let lines = 0, fits = true;
    for (const para of body.split('\n')) {
      let cur = -1;
      lines++;
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const ww = wid(word, sz);
        if (ww > w - 1) { fits = false; break; }
        if (cur < 0) cur = ww; else if (cur + space + ww <= w - 1) cur += space + ww; else { lines++; cur = ww; }
      }
      if (!fits) break;
    }
    if (fits && (lines - 1) * skip + 0.9 * sz <= h - 1) return { size: k, turn: 0, over: false };
  }
  const one = body.replace(/\n/g, ' ');
  for (const [k, sz] of sizes) if (wid(one, sz) <= h - 1 && 0.9 * sz <= w) return { size: k, turn: 90, over: false };
  return { size: 'tiny', turn: 90, over: true };
}

// ---------------------------------------------------------------- layout
const layout = layoutCache((s: any) => srcKey(s, TD.docMacros ? TD.docMacros() : ''), (s: any) => build(s.src));

// Everything is worked out in pt with y up from each row's baseline, then turned into px with y down.
function build(src: any) {
  const M = parse(src);
  const warnings = M.warnings.slice();
  const warn = (w: any) => { if (!warnings.includes(w)) warnings.push(w); };
  const c0 = settings(M, warn), bits = bitsOf(M);
  const cdefs = colourDefs(M.pre), mac = macrosFor(M.pre);
  // perword=\cmd, invoked at the foot of each word: drawn when it is a rule (\hrulefill, the manual's \wordline) in a
  // colour; anything else is warned about. → its colour, or null
  const perword = (cmd: any) => {
    if (!cmd) return null;
    const body = mac[String(cmd).trim()];
    if (body == null) { warn(`perword: ${String(cmd).trim()} isn't defined here, so it isn't drawn`); return null; }
    if (!/\\hrulefill\b|\\hrule\b/.test(body)) { warn('perword is drawn only when it draws a rule'); return null; }
    const cm = /\\color\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(body);
    return (cm ? (cm[1] ? modelColour(cm[1], cm[2]) : colour(cm[2], cdefs)) : null) || '#000000';
  };
  const rules: any[] = [];
  if (!(parseInt(M.head.bits, 10) > 0)) warn(`The width {${M.head.bits}} is not a number of bits: drawn as 32`);
  const rows: any[] = [];
  let row: any = null, H = 0, pendingL = 0;
  // the numbering the rows below a bit header follow (its lsb and endianness), for the editor's "Bits 16–23"
  let num = { lsb: c0.lsb, endian: c0.endian };
  const openR: any[] = [], openL: any[] = []; // word groups begun and not yet ended (they nest)
  let showR: any[] = [];
  const groups = [];
  const newRow = (brItem: any) => {
    row = { cfg: { ...c0, inside: true }, x: 0, h: 0, counted: false, els: [], lspace: pendingL, first: null, last: null, br: brItem, vspace: 0, labels: [], num };
    pendingL = 0;
    rows.push(row);
  };
  newRow(null);
  const count = (h: any) => { if (!row.counted) { H += h; row.counted = true; } };
  M.items.forEach((it, ii) => {
    if (it.k === 'br') {
      if (showR.length) { row.labels.push(...showR); showR = []; }
      row.vspace = it.len != null ? len(it.len, row.cfg) || 0 : 0;
      row.brI = ii;
      newRow(ii);
      // a left group's room appears in the row after the \\ that follows its start
      for (const g of openL) if (g.lspaceDue) { row.lspace = Math.max(row.lspace, g.lw); g.lspaceDue = false; }
      return;
    }
    if (it.k === 'setup') { apply(row.cfg, it.opts, warn); return; }
    if (it.k === 'gbeg') {
      const c = apply({ ...row.cfg }, it.opts, warn);
      if (it.side === 'r') openR.push({ side: 'r', beg: ii, start: H, text: it.text, c });
      else {
        const lb = labelBox(it.text);
        // its room is measured with a 5cm brace when it opens
        const bw = c.lcurly === '.' ? NULLDELIM : BRACE_EXT + NULLDELIM;
        openL.push({ side: 'l', beg: ii, start: H, text: it.text, c, lw: c.lcspace + bw + c.llspace + lb.w, lspaceDue: true });
      }
      return;
    }
    if (it.k === 'gend') {
      const g = (it.side === 'r' ? openR : openL).pop();
      if (!g) { warn(`\\end{${it.side === 'r' ? 'right' : 'left'}wordgroup} without its \\begin`); return; }
      g.end = ii; g.h = H - g.start;
      if (it.side === 'r') showR.push(g); else { g.row = row; g.atX = row.x; row.labels.push(g); }
      groups.push(g);
      return;
    }
    if (it.k === 'raw') { if (/\S/.test(it.src) && !/^\\(relax|noindent|par|ignorespaces|color\b|bfseries|itshape|small|tiny|footnotesize|scriptsize|normalsize|large|centering)/.test(it.src)) warn(`Not drawn: ${it.src.length > 40 ? it.src.slice(0, 40) + '…' : it.src}`); return; }
    const c = row.cfg;
    if (it.k === 'bitheader') {
      // (the package measures the numbers' height before it reads the header's own options)
      const fmtOf = (f: string) => { const m = /^\s*(\\[A-Za-z@]+)\s*$/.exec(f || ''); return m && mac[m[1]] != null ? mac[m[1]] : f; };
      const tall = DIGIT_H * style(fmtOf(c.bitfmt), 5).size;
      const hc = apply({ ...c }, it.opts, warn);
      const st = style(hc.bitfmt, 5);
      const w = hc.bw * bits, nums = headerNums(it.spec);
      if (!nums.length && it.spec.trim()) warn(`Can't read the bit numbers {${it.spec}}`);
      // bitformatting a command of the file's (one argument): each number as it prints it, empty ones left out
      const fcmd = /^\s*(\\[A-Za-z@]+)\s*$/.exec(hc.bitfmt || ''), fbody = fcmd && mac[fcmd[1]] != null && arity(mac[fcmd[1]]) === 1 ? mac[fcmd[1]] : null;
      const label = (v: number) => (fbody ? texEval(fill(fbody, [String(v)])).replace(/\\(tiny|scriptsize|footnotesize|small|normalsize|large|Large|bfseries|itshape|ttfamily|sffamily|rmfamily)(?![A-Za-z@])\s*/g, '').trim() : String(v));
      if (fbody) Object.assign(st, style(fbody, 5));
      const digits = nums.map((v) => ({ v, t: label(v), x: hc.endian === 'b' ? hc.bw * (bits - v + hc.lsb - 1) : hc.bw * (v - hc.lsb) })).filter((d) => d.t);
      row.els.push({ k: 'head', ii, x: row.x, w, h: tall, digits, bw: hc.bw, st });
      num = { lsb: hc.lsb, endian: hc.endian };
      row.head = num;
      row.x += w; row.h = Math.max(row.h, tall); count(tall);
    } else if (it.k === 'skip') {
      const w = c.bw * bits, high = w / 6, tall = (it.len != null ? len(it.len, c) || 2 * EX : 2 * EX) + high;
      row.els.push({ k: 'skip', ii, x: row.x, w, h: tall, high });
      row.x += w; row.h = Math.max(row.h, tall); count(tall);
    } else if (it.k === 'bitlabel') {
      // \bitbox[]{w}{\raisebox{0pt}[4ex][0pt]{\turnbox{45}{\fontsize{7}{7}\selectfont text}}}: a box with no lines, the
      // text turned about its bits' centre on a baseline 4ex up from the parbox's foot
      const n = parseFloat(it.w);
      if (!(n >= 0)) warn(`\\bitlabel{${it.w}}: not a number`);
      const w = c.bw * (n >= 0 ? n : 1), h = c.bh;
      const lf = LEAD.exec(it.text) || [''];
      row.els.push({ k: 'box', ii, sub: null, x: row.x, w, h, sides: sides(''), fill: c.bg, text: it.text.slice(lf[0].length), rot: 0, turn: 45, st: { ...style(c.boxfmt + lf[0], EM), size: 7, align: 'left' } });
      row.x += w; row.h = Math.max(row.h, h); count(h);
    } else if (it.k === 'memsection') {
      // \bytefieldsetup{bitheight=n\baselineskip} (11pt inside bytefield, for the rest of the row), then
      // \bitbox[]{10}{end … start} and \bitbox{16}{text}
      const n = parseFloat(it.n);
      if (!(n > 0)) warn(`\\memsection height {${it.n}}: not a number`);
      const h = BASELINE * (n > 0 ? n : 1), st = style(c.boxfmt, EM);
      c.bh = h;
      row.els.push({ k: 'box', ii, sub: 0, x: row.x, w: c.bw * 10, h, sides: sides(''), fill: c.bg, text: '', mem: [it.hi, it.lo], rot: 0, st });
      row.x += c.bw * 10;
      row.els.push({ k: 'box', ii, sub: 1, x: row.x, w: c.bw * 16, h, sides: sides(null), fill: c.bg, text: it.text, rot: 0, st, fs: st.size });
      row.x += c.bw * 16; row.h = Math.max(row.h, h); count(h);
    } else if (BOX.has(it.k)) {
      const bc = apply({ ...c }, it.opts, warn);
      const n = parseFloat(it.w);
      if (!(n >= 0)) warn(`\\${it.k}{${it.w}}: not a number`);
      const N = n >= 0 ? n : 1;
      const fmtSt = style(bc.boxfmt, EM);
      const parts = it.k === 'bitboxes' ? tokens(it.text) : [it.text];
      const S = sides(it.sides);
      parts.forEach((t, k) => {
        let sd = S;
        if (it.k === 'bitboxes' && it.star && parts.length > 1) sd = { ...S, r: k === parts.length - 1 ? S.r : false, l: k === 0 ? S.l : false };
        const w = it.k === 'wordbox' ? bc.bw * bits : bc.bw * N, h = it.k === 'wordbox' ? bc.bh * N : bc.bh;
        let text = expand(t, mac), fill = it.mac && it.col ? it.col : bc.bg, rot = 0;
        const rm = RULE.exec(text);
        if (rm) { fill = rm[1] || 'black'; text = ''; }
        const ro = ROT.exec(text);
        if (ro) { rot = +ro[1]; text = ro[2]; }
        const lf = LEAD.exec(text);
        if (lf) text = text.slice(lf[0].length);
        row.els.push({ k: 'box', ii, sub: it.k === 'bitboxes' ? k : null, x: row.x, w, h, sides: sd, fill, text, rot, st: lf ? style(bc.boxfmt + lf[0], EM) : fmtSt, bh: bc.bh, fs: fmtSt.size, perword: it.k === 'wordbox' ? perword(bc.perword) : null });
        row.x += w; row.h = Math.max(row.h, h); count(h);
      });
    }
    if (row.first == null) row.first = ii;
    row.last = ii;
  });
  row.labels.push(...showR);
  if (openR.length || openL.length) warn(`A ${openR.length ? 'right' : 'left'}wordgroup is never ended`);

  // the columns of bytefield's \halign: left room, the boxes, the right labels
  const col1 = Math.max(0, ...rows.map((r) => r.lspace));
  const col2 = Math.max(0, ...rows.map((r) => r.x));
  const rTotal = (g: any) => {
    const lb = labelBox(g.text), curly = g.c.rcurly === '.' ? 0 : brace(Math.max(0, g.h - g.c.rshrink)).w;
    return g.c.rcspace + curly + NULLDELIM + g.c.rlspace + lb.w;
  };
  const col3 = Math.max(0, ...rows.flatMap((r) => r.labels.filter((g: any) => g.side === 'r').map(rTotal)));
  // rows down the page: TeX's interline glue between rows of depth 0
  let y = 0;
  rows.forEach((r, k) => {
    if (k) {
      const g = BASELINE - r.h;
      y += g < LIMIT ? LINESKIP : g;
    }
    r.top = y; y += r.h; r.base = y;
    y += r.vspace;
  });
  const totalH = rows.length ? rows[rows.length - 1].base : 0;

  // drawing, in px with y down; the TeX box is (0,0)–(W,H)
  const P = (v: any) => v * PT;
  const lines: any[] = [], fills: any[] = [], texts: any[] = [], boxes: any[] = [], marks: any[] = [], gshapes: any[] = [];
  let x1 = 0, y1 = 0, x2 = P(col1 + col2 + col3), y2 = P(totalH);
  const ext = (a: any, b: any, c: any, d: any) => { x1 = Math.min(x1, a); y1 = Math.min(y1, b); x2 = Math.max(x2, c); y2 = Math.max(y2, d); };
  // how far turned bit labels reach above and right of TeX's box (pt): the export grows its node by as much
  let overTop = 0, overRight = 0;
  const seg = (ax: any, ay: any, bx: any, by: any) => { lines.push(`M${r2(P(ax))},${r2(P(ay))}L${r2(P(bx))},${r2(P(by))}`); ext(P(Math.min(ax, bx)) - 0.3, P(Math.min(ay, by)) - 0.3, P(Math.max(ax, bx)) + 0.3, P(Math.max(ay, by)) + 0.3); };
  // A box's text that TeX sets in its own shape: \parbox[pos][height]{width}{… \vfill …} (the manual's \descbox), its
  // parts at the top and foot of a parbox of that height, centred in the box; or lines set apart by \\[len], each a
  // 12pt baseline plus len below the last (the parbox's own \baselineskip), centred as a block. false: neither.
  function boxText(e: any, X: number, top: number) {
    const t = String(e.text).trim(), st0 = { size: P(e.st.size), font: e.st.font, bold: e.st.bold, italic: e.st.italic };
    const pb = /^\\parbox(?![A-Za-z@])/.exec(t);
    if (pb) {
      const o: any[] = []; let i = pb[0].length;
      for (;;) { const [v, j] = opt(t, i); if (v == null) break; o.push(v); i = j; }
      const [wv, j1] = arg(t, i), [body, j2] = arg(t, j1);
      const H = o[1] != null ? len(o[1]) : null;
      if (body == null || H == null || t.slice(j2).trim()) return false;
      const W = len(wv, { boxw: e.w, bw: e.st.bw }) ?? e.w, align = /\\centering\b/.test(body) ? 'center' : /\\raggedleft\b/.test(body) ? 'right' : 'left';
      const ptop = top + (e.h - H) / 2, left = X + (e.w - W) / 2, st = { ...st0, tw: Math.max(4, P(W)), align };
      const [a, b] = body.split(/\\vfill\b/);
      const put = (part: string, at: 'top' | 'foot') => {
        const tx = shown(part);
        if (!tx) return;
        const bh = TD.textBox(tx, st).h * K;
        texts.push({ t: tx, st, x: P(left + W / 2), y: P(at === 'top' ? ptop + bh / 2 : ptop + H - bh / 2), color: e.st.color });
      };
      put(a, 'top');
      if (b != null) put(b, 'foot');
      return true;
    }
    if (!/\\\\\s*\[/.test(t)) return false;
    const parts = t.split(/\\\\(\[[^\]]*\])?/);
    const lines: { tx: string; gap: number }[] = [];
    for (let k = 0; k < parts.length; k += 2) lines.push({ tx: shown(parts[k]), gap: k ? 12 + (parts[k - 1] ? len(parts[k - 1].slice(1, -1)) || 0 : 0) : 0 });
    let y = 0;
    const at = lines.map((l) => (y += l.gap));
    const st = { ...st0, tw: Math.max(4, P(e.w)), align: e.st.align }, mid = top + e.h / 2 - y / 2;
    lines.forEach((l, k) => { if (l.tx) texts.push({ t: l.tx, st, x: P(X + e.w / 2), y: P(mid + at[k]), color: e.st.color }); });
    return true;
  }
  rows.forEach((r, ri) => {
    const ox = col1;
    for (const e of r.els) {
      const X = ox + e.x, top = r.base - e.h, bot = r.base;
      if (e.k === 'box') {
        if (e.fill) fills.push({ x: P(X), y: P(top), w: P(e.w), h: P(e.h), c: e.fill, hex: colour(e.fill, cdefs) });
        if (e.perword) for (let n = 1; n * e.bh <= e.h + 0.01; n++) rules.push({ x1: P(X), x2: P(X + e.w), y: P(top + n * e.bh - 0.2), c: e.perword });
        if (e.sides.t) seg(X, top, X + e.w, top);
        if (e.sides.b) seg(X, bot, X + e.w, bot);
        if (e.sides.l) seg(X, top, X, bot);
        if (e.sides.r) seg(X + e.w, top, X + e.w, bot);
        if (e.turn && e.text && e.text.trim()) {
          // turned about (its bits' centre, the baseline): the centre of the text is drawn there turned
          const t = shown(e.text).replace(/\n/g, ' '), st = { size: P(e.st.size), font: e.st.font, bold: e.st.bold, italic: e.st.italic, tw: 0 };
          const tw = Math.max(0, TD.textBox(t, st).w - 2) * K, a = (/[A-Z0-9bdfhklt\/()]/.test(t) ? 0.69 : 0.43) * e.st.size, dd = /[gjpqy\/(),;]/.test(t) ? 0.2 * e.st.size : 0;
          const th = (e.turn * Math.PI) / 180, co = Math.cos(th), si = Math.sin(th);
          const ox = X + e.w / 2, oy = top + (e.h + 4 * EX) / 2, vx = tw / 2, vy = (dd - a) / 2;
          const cx = ox + vx * co + vy * si, cy = oy - vx * si + vy * co;
          texts.push({ t, st, x: P(cx), y: P(cy), rot: e.turn, color: e.st.color });
          const xs = [[0, dd], [tw, dd], [tw, -a], [0, -a]].map(([u, v]) => [ox + u * co + v * si, oy - u * si + v * co]);
          ext(P(Math.min(...xs.map((q) => q[0]))), P(Math.min(...xs.map((q) => q[1]))), P(Math.max(...xs.map((q) => q[0]))), P(Math.max(...xs.map((q) => q[1]))));
          // (TeX sets it in cmr7, about 14% wider than 10pt type scaled to 7pt: the room is for that)
          const far = [[1.15 * tw, dd], [1.15 * tw, -a], [0, -a]].map(([u, v]) => [ox + u * co + v * si, oy - u * si + v * co]);
          overTop = Math.max(overTop, -Math.min(...far.map((q) => q[1])));
          overRight = Math.max(overRight, Math.max(...far.map((q) => q[0])) - (col1 + col2 + col3));
        } else if (e.mem) {
          // the end address on the first line and the start on the last, in typewriter, centred across
          const st = { size: P(e.st.size), font: 'cmtt', bold: e.st.bold, italic: e.st.italic, tw: Math.max(4, P(e.w)), align: 'center' };
          if (String(e.mem[0]).trim()) texts.push({ t: shown(e.mem[0]), st, x: P(X + e.w / 2), y: P(top + 6), color: e.st.color });
          if (String(e.mem[1]).trim()) texts.push({ t: shown(e.mem[1]), st, x: P(X + e.w / 2), y: P(bot - 6), color: e.st.color });
        } else if (e.text && e.text.trim() && !e.rot && boxText(e, X, top)) {
          // (a \parbox with a height, or lines apart by \\[len]: placed by boxText)
        } else if (e.text && e.text.trim()) {
          const t = shown(e.text);
          const st = { size: P(e.st.size), font: e.st.font, bold: e.st.bold, italic: e.st.italic, tw: e.rot ? 0 : Math.max(4, P(e.w)), align: e.st.align };
          texts.push({ t, st, x: P(X + e.w / 2), y: P(top + e.h / 2), rot: e.rot, color: e.st.color });
        }
        boxes.push({ ii: e.ii, sub: e.sub, row: ri, x: P(X), y: P(top), w: P(e.w), h: P(e.h), k: M.items[e.ii].k, fs: e.fs });
      } else if (e.k === 'skip') {
        const w = e.w, hi = e.high;
        seg(X, top, X + w, top + hi);
        seg(X + w, bot, X, bot - hi);
        seg(X, bot, X, bot - hi);
        seg(X + w, top, X + w, top + hi);
        boxes.push({ ii: e.ii, sub: null, row: ri, x: P(X), y: P(top), w: P(e.w), h: P(e.h), k: 'skip' });
      } else if (e.k === 'head') {
        // the numbers sit in a box as tall as they are, above the row's own box
        for (const d of e.digits) {
          const cx = X + d.x + e.bw / 2, cy = top - e.h / 2;
          const st = { size: P(e.st.size), font: e.st.font, bold: e.st.bold, italic: e.st.italic };
          texts.push({ t: shown(d.t), st, x: P(cx), y: P(cy), head: true, color: e.st.color });
          const b = TD.textBox(shown(d.t), st);
          ext(P(cx) - b.w / 2, P(cy) - b.h / 2, P(cx) + b.w / 2, P(cy) + b.h / 2);
          marks.push({ v: d.v, x: P(X + d.x), w: P(e.bw) });
        }
        boxes.push({ ii: e.ii, sub: null, row: ri, x: P(X), y: P(top - e.h), w: P(e.w), h: P(2 * e.h), k: 'bitheader' });
      }
    }
    // the word groups shown on this row
    for (const g of r.labels) {
      const lb = labelBox(g.text), h = Math.max(0, g.h);
      if (g.side === 'r') {
        const x0 = col1 + col2, curlyH = Math.max(0, h - g.c.rshrink);
        const bz = g.c.rcurly === '.' ? null : brace(curlyH);
        const bx = x0 + g.c.rcspace;
        if (bz) drawBrace(lines, bx + (NULLDELIM / 2), r.base - h / 2, bz, curlyH, 'r', g.c.rcurly, ext);
        const lx = bx + (bz ? bz.w : 0) + NULLDELIM + g.c.rlspace;
        texts.push({ t: lb.t, st: lb.st, x: P(lx + lb.dx), y: P(r.base - h / 2), label: true });
        ext(P(lx), P(r.base - h / 2) - lb.b.h / 2, P(lx + lb.w), P(r.base - h / 2) + lb.b.h / 2);
        gshapes.push({ side: 'r', beg: g.beg, end: g.end, x: P(x0), y: P(r.base - h), w: P(lx + lb.w - x0), h: P(h), lx: P(lx), cx: P(bx + ((bz ? bz.w : 0) + NULLDELIM) / 2), text: g.text });
      } else {
        const start = col1 + g.atX - g.lw - g.c.bw * bits;
        const curlyH = Math.max(0, h - g.c.lshrink);
        const bz = g.c.lcurly === '.' ? null : brace(curlyH);
        texts.push({ t: lb.t, st: lb.st, x: P(start + lb.dx), y: P(r.base - h / 2), label: true });
        ext(P(start), P(r.base - h / 2) - lb.b.h / 2, P(start + lb.w), P(r.base - h / 2) + lb.b.h / 2);
        const bx = start + lb.w + g.c.llspace;
        if (bz) drawBrace(lines, bx + NULLDELIM / 2, r.base - h / 2, bz, curlyH, 'l', g.c.lcurly, ext);
        gshapes.push({ side: 'l', beg: g.beg, end: g.end, x: P(start), y: P(r.base - h), w: P(bx + (bz ? bz.w : 0) + NULLDELIM - start), h: P(h), lx: P(start), cx: P(bx + ((bz ? bz.w : 0) + NULLDELIM) / 2), text: g.text });
      }
    }
  });
  const rowGeom = rows.map((r, i) => ({ i, top: P(r.top), base: P(r.base), h: P(r.h), x0: P(col1), x1: P(col1 + r.x), first: r.first, last: r.last, br: r.brI, num: r.num, head: r.head }));
  const bb = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  if (!(bb.w > 0 && bb.h > 0)) { bb.w = Math.max(bb.w, 2 * TD.PX_PER_CM); bb.h = Math.max(bb.h, 0.5 * TD.PX_PER_CM); }
  return {
    M, cfg: c0, bits, lines, fills, texts, boxes, marks, groups: gshapes, rows: rowGeom, warnings, empty: false, rules, cdefs,
    bb, tbox: { x: 0, y: 0, w: P(col1 + col2 + col3), h: P(totalH) }, cols: [P(col1), P(col2), P(col3)],
    pt: { w: col1 + col2 + col3, h: totalH },
    // the exported node's box: TeX's, grown to hold turned labels (pt, two decimals) so a cropped picture keeps them
    over: { top: Math.ceil(overTop * 100) / 100, right: Math.ceil(Math.max(0, overRight) * 100) / 100 },
  };
}
// a word group's label: the package sets it in \begin{tabular}[b]{@{}l@{}}, so \\ breaks it, left-aligned;
// a \parbox, tabular or \shortstack round it gives its own width and alignment. w: its width in pt; dx: where
// the text's centre is, in pt from the label's left edge
function labelBox(text: any) {
  const f = labelForm(text), t = shown(text);
  const st: Record<string, any> = { size: EM * PT, font: 'default', align: f.align };
  if (f.tw != null) st.tw = f.tw * PT;
  const b = TD.textBox(t, st);
  const inner = f.tw != null ? f.tw : t ? Math.max(0, b.w - 2) * K : 0;
  const w = t || f.tw != null ? inner + f.padL + f.padR : 0;
  return { t, st, b, w, dx: f.padL + inner / 2 };
}
// a brace (or bracket) of the size TeX picked, centred on y (pt), opening to the side: 'r' points right
function drawBrace(lines: any, x: any, yc: any, bz: any, want: any, side: any, kind: any, ext: any) {
  const P = (v: any) => v * PT;
  const h = Math.max(bz.size, want), w = bz.w, t = yc - h / 2, b = yc + h / 2;
  const dir = side === 'r' ? 1 : -1, x0 = side === 'r' ? x : x + w, xm = x0 + dir * w;
  let d;
  if (/^\\?[\[\]]$|^\\?l?[rl]?brack$/.test(kind)) {
    // a square bracket
    d = `M${r2(P(x0))},${r2(P(t))}H${r2(P(x0 + dir * w * 0.5))}V${r2(P(b))}H${r2(P(x0))}`;
  } else {
    // a curly brace: two halves meeting at a point in the middle
    const q = w * 0.5;
    d = `M${r2(P(x0))},${r2(P(t))}C${r2(P(x0 + dir * q))},${r2(P(t))} ${r2(P(x0 + dir * q))},${r2(P(t + 1.2))} ${r2(P(x0 + dir * q))},${r2(P(t + 3))}`
      + `L${r2(P(x0 + dir * q))},${r2(P(yc - 3))}C${r2(P(x0 + dir * q))},${r2(P(yc - 1))} ${r2(P(xm))},${r2(P(yc))} ${r2(P(xm))},${r2(P(yc))}`
      + `C${r2(P(xm))},${r2(P(yc))} ${r2(P(x0 + dir * q))},${r2(P(yc + 1))} ${r2(P(x0 + dir * q))},${r2(P(yc + 3))}`
      + `L${r2(P(x0 + dir * q))},${r2(P(b - 3))}C${r2(P(x0 + dir * q))},${r2(P(b - 1.2))} ${r2(P(x0 + dir * q))},${r2(P(b))} ${r2(P(x0))},${r2(P(b))}`;
  }
  lines.push({ d, brace: true });
  ext(P(Math.min(x0, xm)), P(t), P(Math.max(x0, xm)), P(b));
}

// ---------------------------------------------------------------- drawing
function draw(s: any, ctx: any) {
  const Lo = layout(s);
  const color = s.color || '#000000', ink = TD.css(color);
  let out = '';
  for (const f of Lo.fills) out += `<rect x="${r2(f.x)}" y="${r2(f.y)}" width="${r2(f.w)}" height="${r2(f.h)}" fill="${TD.css(f.hex || '#cccccc')}"/>`;
  // perword rules: under the lines, as the package draws them inside each word
  for (const q of Lo.rules) out += `<path d="M${r2(q.x1)},${r2(q.y)}H${r2(q.x2)}" stroke="${TD.css(q.c)}" stroke-width="${r2(LW * PT)}" fill="none"/>`;
  const sw = r2(ctx.export && !ctx.editor ? LW * PT : Math.max(LW * PT, ctx.editor ? 0.3 * PT : 0.5));
  const straight = Lo.lines.filter((l: any) => typeof l === 'string').join('');
  if (straight) out += `<path d="${straight}" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="square"/>`;
  for (const l of Lo.lines) if (typeof l !== 'string') out += `<path d="${l.d}" fill="none" stroke="${ink}" stroke-width="${r2(0.5 * PT)}" stroke-linejoin="round"/>`;
  for (const t of Lo.texts) {
    const c = t.color ? colour(t.color, Lo.cdefs) || color : color;
    // TeX's small sizes are their own cuts (cmr5 for \tiny), wider than cmr10 made small: drawn widened as much
    const d = design(t.st.size * K), st = d === 1 ? t.st : { ...t.st, tw: t.st.tw ? t.st.tw / d : t.st.tw };
    let svg = TD.textSvg(t.t, st, c, t.x, t.y, ctx);
    if (d !== 1) svg = `<g transform="translate(${r2(t.x)} 0) scale(${d} 1) translate(${r2(-t.x)} 0)">${svg}</g>`;
    out += t.rot ? `<g transform="rotate(${-t.rot} ${r2(t.x)} ${r2(t.y)})">${svg}</g>` : svg;
  }
  const bb = Lo.bb;
  if (!ctx.export) out += `<rect class="hitfill" x="${r2(bb.x)}" y="${r2(bb.y)}" width="${r2(bb.w)}" height="${r2(bb.h)}"/>`;
  return `<g transform="translate(${r2(s.x - bb.x)},${r2(s.y - bb.y)})">${out}</g>`;
}

function fullCode(src: any) {
  const t = String(src || '').trim();
  return /\\begin\s*\{bytefield\}/.test(t) ? t : `\\begin{bytefield}{32}\n${t}\n\\end{bytefield}`;
}
// The manual's helpers the code may use, as the manual defines them (\colorbitbox with an optional [sides]), and the
// packages they need. rotating's \turnbox turns a box of no size: the label starts at its bits' centre.
const MACROS: Record<string, { def: string; pkgs: string[] }> = {
  bitlabel: { def: '{\\bitlabel}[2]{\\bitbox[]{#1}{\\raisebox{0pt}[4ex][0pt]{\\turnbox{45}{\\fontsize{7}{7}\\selectfont#2}}}}', pkgs: ['rotating'] },
  memsection: { def: '{\\memsection}[4]{\\bytefieldsetup{bitheight=#3\\baselineskip}\\bitbox[]{10}{\\texttt{#1}\\\\\\vspace{#3\\baselineskip}\\vspace{-2\\baselineskip}\\vspace{-#3pt}\\texttt{#2}}\\bitbox{16}{#4}}', pkgs: [] },
  colorbitbox: { def: '{\\colorbitbox}[4][lrtb]{\\rlap{\\bitbox[#1]{#3}{\\color{#2}\\rule{\\width}{\\height}}}\\bitbox[#1]{#3}{#4}}', pkgs: ['xcolor'] },
  descbox: { def: '{\\descbox}[2]{\\parbox[c][3.8\\baselineskip]{0.95\\width}{\\raggedright #1\\vfill #2}}', pkgs: [] },
  colorwordbox: { def: '{\\colorwordbox}[4][lrtb]{\\rlap{\\wordbox[#1]{#3}{\\color{#2}\\rule{\\width}{\\height}}}\\wordbox[#1]{#3}{#4}}', pkgs: ['xcolor'] },
};
// the helpers the code uses (comments left out)
const macrosIn = (code: string) => Object.keys(MACROS).filter((k) => new RegExp(`\\\\${k}(?![A-Za-z@])`).test(code.replace(/(^|[^\\])%.*$/gm, '$1')));
// the exported node's box in layout px: TeX's box and the room turned labels take above and to its right
const nodeBox = (L: any) => ({ x: L.tbox.x, y: L.tbox.y - L.over.top * PT, w: L.tbox.w + L.over.right * PT, h: L.tbox.h + L.over.top * PT });
// what the export writes after the environment for that room: a strut as high, a space as wide
const roomFor = (L: any) => (L.over.top || L.over.right ? `\\rule{0pt}{${r2(L.pt.h + L.over.top)}pt}\\hspace*{${L.over.right}pt}` : '');
// the code to export: version 1 group commands only compile with [compat1], so they go out as environments
const exportCode = (src: any) => { const t = fullCode(src); return /\\(end)?wordgroup[rl]\b/.test(t) ? write(parse(t)) : t; };

TD.TYPES.bytefield = {
  name: 'Bit field',
  pts: [['x', 'y']],
  create: (p: any) => ({ type: 'bytefield', x: p.x, y: p.y, src: TD.BYTEFIELD_DEFAULT, color: '#000000' }),
  drag(s: any, a: any, q: any) { s.x = q.x; s.y = q.y; },
  valid: () => true,
  handles: () => [],
  anchors(s: any) { const b = layout(s).bb; return [{ x: s.x, y: s.y + b.h / 2 }, { x: s.x + b.w, y: s.y + b.h / 2 }, { x: s.x + b.w / 2, y: s.y }, { x: s.x + b.w / 2, y: s.y + b.h }]; },
  samples(s: any) { const b = layout(s).bb; return [{ x: s.x, y: s.y }, { x: s.x + b.w, y: s.y + b.h }]; },
  svg: draw,
  // the environment is a box of its own; the node sits at the centre of TeX's box (the bit numbers and a
  // left group's label may stick out of it, as they do in the document)
  tikz(s: any, X: any) {
    X.pkgs.add('bytefield');
    const L = layout(s), b = L.bb, t = nodeBox(L);
    const col = s.color && TD.parseColor(s.color).hex !== '#000000' ? X.col(s.color) : null;
    const cx = s.x - b.x + t.x + t.w / 2, cy = s.y - b.y + t.y + t.h / 2;
    // the manual's helpers it uses: defined in the preamble (left out there when the file defines them itself), or
    // in a snippet inside the node, where \providecommand keeps a definition the document already has
    const code = exportCode(s.src);
    let defs = '';
    // (not one the code defines itself, before its environment)
    const own = /\\(newcommand|renewcommand|providecommand|def)(?![A-Za-z@])/.test(L.M.pre) ? parseMacros(L.M.pre).macros : {};
    for (const k of macrosIn(code).filter((n) => own['\\' + n] == null)) {
      for (const p of MACROS[k].pkgs) X.pkgs.add(p);
      if (X.preDefs) X.preDefs.add(`\\newcommand${MACROS[k].def}`);
      else defs += `\\providecommand${MACROS[k].def}%\n`;
    }
    const room = roomFor(L);
    return `\\node[inner sep=0pt${col ? `, text=${col}` : ''}] at ${X.c(cx, cy)} {\\pgfinterruptpicture${col ? `\\color{${col}}` : ''}%\n${defs}${code}%\n${room ? `${room}%\n` : ''}\\endpgfinterruptpicture};`;
  },
};

const summary = (L: any) => {
  const n = L.boxes.filter((b: any) => b.k === 'bitbox' || b.k === 'bitboxes' || b.k === 'wordbox' || (b.k === 'memsection' && b.sub === 1)).length, g = L.groups.length;
  return `${L.bits} bits · ${n} field${n === 1 ? '' : 's'}${g ? ` · ${g} group${g === 1 ? '' : 's'}` : ''}`;
};

// for the visual editor (js/bfeditor.ts) and the tests
TD.bytefield = { labelParts, labelWith, fitLabel, parse, write, fmt, layout, draw, fullCode, exportCode, macrosIn, MACROS, keyvals, setKey, getKey, settings, len, style, sides, tokens, headerNums, colour, shown, summary, brace, bitsOf, BITWIDTH, EM, EX };
// Application integration belongs to the block, alongside its model and panel.
TD.blocks.register("bytefield", {
  menu: { order: 11, group: 'electronics', label: "Bit field", title: "Packet headers, register layouts (bytefield)", icon: "<svg viewBox=\"0 0 32 24\"><path d=\"M3 9h26v12H3zM10 9v12M15 9v12M22 9v12\"/><path d=\"M3 5.5v1M10 5.5v1M15 5.5v1M22 5.5v1M29 5.5v1\" class=\"a1\"/></svg>" },
  // (with the export's own additions round it: a snippet's \providecommand definitions, the room for turned labels)
  nodeImport: { re: /(?:\\providecommand\{\\(?:bitlabel|memsection|colorbitbox|colorwordbox|descbox)\}[^\n]*\n\s*)*(?:\\bytefieldsetup\s*\{(?:[^{}]|\{[^{}]*\})*\}\s*)*\\begin\{bytefield\}[\s\S]*\\end\{bytefield\}(?:%?\s*\\rule\{0pt\}\{[\d.]+pt\}\\hspace\*\{[\d.]+pt\})?/, order: 6, dedent: true,
    place: (q: any, at: any) => {
      q.src = String(q.src).replace(/^[ \t]*\\providecommand\{\\(?:bitlabel|memsection|colorbitbox|colorwordbox|descbox)\}[^\n]*\n\s*/gm, '').replace(/%?\s*\\rule\{0pt\}\{[\d.]+pt\}\\hspace\*\{[\d.]+pt\}$/, '');
      const L = TD.bytefield.layout(q), b = L.bb, t = nodeBox(L); q.x = at.x - (t.x - b.x + t.w / 2); q.y = at.y - (t.y - b.y + t.h / 2);
    },
    // the document's \definecolor and \colorlet for the colours the code names, kept before its environment (the
    // file's macros hold its commands, but not its colours)
    preamble: (pre: string, code: string) => {
      const defs = [...String(pre || '').replace(/(^|[^\\])%.*$/gm, '$1').matchAll(COLOURDEF)].map((m) => ({ name: m[2].trim(), raw: m[0] }));
      const names = (t: string) => new Set(defs.map((d) => d.name).filter((n) => new RegExp(`(^|[^A-Za-z@\\\\])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z@])`).test(t)));
      let want = names(code);
      // (and what those are defined from)
      for (let k = 0; k < 4; k++) want = new Set([...want, ...names(defs.filter((d) => want.has(d.name)).map((d) => d.raw.replace(/^[^}]*\}/, '')).join(' '))]);
      const keep = defs.filter((d) => want.has(d.name) && !code.includes(d.raw)).map((d) => d.raw);
      return keep.length ? `${keep.join('\n')}\n${code}` : code;
    } },
  fixed: true,
  geometry: [['x', 'x'], ['y', 'y']],
  editor: { get: () => TD.bytefieldEditor, alias: "bytefieldOpen", layout: (s) => TD.bytefield.layout(s), keepEmptyBounds: true }
});
export { layout, summary, exportCode };
