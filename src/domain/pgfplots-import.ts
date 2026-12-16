import { isMark, dashName, readOpts, balanced, hatchFill, nodesAfter } from './plot-parts';
import { runtime as TD } from '../runtime';
import { limits as plotLimits, axisTicks } from './plots.ts';
import { unbrace } from './tex-groups';
import { compatNum } from './pgfplots-annot';
// pgfplots import: a hand-written \begin{axis} … \end{axis} (or semilogxaxis / semilogyaxis / loglogaxis) read into the
// app's own plot object (src/domain/plots.ts), drawn as pdflatex would draw it.
//
//   TD.pgfplotsImport.fromAxis(env, optStr, body, helpers) -> { shape, issues } | null
//
//   env     the environment's name ('axis', 'semilogyaxis', …)
//   optStr  the text inside the environment's [ … ] (without the brackets), '' when it has none
//   body    the text between the options and \end{env}, comments already blanked
//   helpers what the picture around the axis knows (tikzimport.ts passes them; every one is optional):
//     color(spec)       an xcolor spec (blue, red!30!white, a \definecolor'd name) -> '#rrggbb'; null for `none`;
//                       undefined when unknown
//     len(v, defUnit)   a TeX length ('5cm', '200pt', '\linewidth' unknown -> NaN) -> px; defUnit for a bare number
//     expand(v)         the text with the picture's numeric macros (\def\a{2}) written in
//     coord(spec)       a TikZ point ('0,0', '3cm,1cm', 'a.north') -> { x, y } px, y down; null when unknown
//     styles            Map of \tikzset style name -> its keys, used for `\addplot[mystyle]`
//
// shape is a plot object (TD.TYPES.plot.create), placed where pgfplots puts the axis box (anchor south west at the
// origin unless at= / anchor= say otherwise). issues lists what the plot does not hold as written: empty means the
// axis can be a native plot; otherwise the caller keeps the code and shows the plot as its preview.
// null: not an axis this reader understands at all (no \addplot it could read).
(function () {
  const K = TD.PT_PER_PX, PX = TD.PX_PER_CM;
  // reserved entries in the picture's style map: \pgfplotsset's keys, the compat level, the document's text width (pt)
  const SETTINGS = 'pgfplots::settings', COMPAT = 'pgfplots::compat', TEXTWIDTH = 'pgfplots::textwidth', FUNCTIONS = 'pgfplots::functions';

  // ---------- text helpers ----------
  const OPEN: Record<string, string> = { '{': '}', '[': ']', '(': ')' };
  function matchClose(s: string, i: number) {
    const open = s[i], close = OPEN[open];
    if (!close) return -1;
    let d = 0;
    for (let k = i; k < s.length; k++) {
      if (s[k] === '\\') { k++; continue; }
      if (s[k] === open) d++;
      else if (s[k] === close && --d === 0) return k;
    }
    return -1;
  }
  // text matched as itself in a RegExp (a name or a parameter as written)
  const reEsc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function splitTop(s: string, sep: string) {
    const out: string[] = []; let d = 0, buf = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\\' && i + 1 < s.length) { buf += c + s[++i]; continue; }
      if (c === '{' || c === '[' || c === '(') d++;
      else if (c === '}' || c === ']' || c === ')') d--;
      if (c === sep && d === 0) { out.push(buf); buf = ''; } else buf += c;
    }
    out.push(buf);
    return out;
  }
  type Opt = { k: string, v: string | null };
  // Styles that each name another several times would expand exponentially within the depth limit:
  // like the TikZ importer, one call expands at most STYLE_BUDGET styles in all, and keeps the rest as written.
  const STYLE_BUDGET = 4096;
  // pgfplots' own sizes (pgfplots.code.tex), which set the axis' size, fonts and tick marks. (Their `every mark` size is left
  // out: LaTeX draws the marks at their usual size with it.)
  const SIZES = new Map<string, string>(Object.entries({
    normalsize: 'width=240pt, height=207pt, max space between ticks=35',
    small: 'width=6.5cm, height=, tick label style={font=\\footnotesize}, label style={font=\\small}, max space between ticks=25',
    footnotesize: 'width=5cm, height=, legend style={font=\\footnotesize}, tick label style={font=\\footnotesize}, label style={font=\\small}, title style={font=\\small}, every axis title shift=0pt, max space between ticks=15, major tick length=0.1cm, minor tick length=0.066cm',
    tiny: 'width=4cm, height=, legend style={font=\\tiny}, tick label style={font=\\tiny}, label style={font=\\tiny}, title style={font=\\footnotesize}, every axis title shift=0pt, max space between ticks=12, major tick length=0.1cm, minor tick length=0.066cm',
  }));
  const ALIAS = new Map<string, string>(Object.entries({ tickpos: 'tick pos', ticklabelpos: 'ticklabel pos', '/tikz/font': 'font', 'group/empty plot': 'hide axis', '/pgfplots/group/empty plot': 'hide axis' }));
  let styleBudget = 0;
  function parseOpts(str: string, styles?: Map<string, string>, depth = 0): Opt[] {
    if (depth === 0) styleBudget = STYLE_BUDGET;
    const out: Opt[] = [];
    for (const raw of splitTop(String(str || ''), ',')) {
      const x = raw.trim();
      if (!x) continue;
      const eq = splitTop(x, '=');
      const o: Opt = eq.length > 1 ? { k: eq[0].trim().replace(/\s+/g, ' '), v: unbrace(eq.slice(1).join('=')) } : { k: x.replace(/\s+/g, ' '), v: null };
      o.k = ALIAS.get(o.k) ?? o.k;
      const body = styles && o.v == null && depth < 8 ? styles.get('pgfplots:' + o.k) ?? styles.get(o.k) ?? SIZES.get(o.k) : undefined;
      if (body != null && !/#1/.test(body) && --styleBudget >= 0) { for (const it of parseOpts(body, styles, depth + 1)) out.push(it); continue; }
      out.push(o);
    }
    return out;
  }

  // ---------- pgfmath -> the plot's expressions ----------
  // pgfplots reads trig functions in degrees (unless trig format plots=rad); the plot's expressions are in radians.
  const DEG = new Set(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot']), ADEG = new Set(['asin', 'acos', 'atan']);
  function pgfExpr(src: string, deg: boolean, vars: string[], expand: (v: string) => string): { expr: string, error?: string } {
    let t = String(src);
    for (const v of ['x', 'y', 't', 'u', 'v']) t = t.replace(new RegExp(`\\\\${v}(?![A-Za-z@])`, 'g'), v);
    t = expand(t).replace(/\\pi(?![A-Za-z@])/g, 'pi');
    if (/\\[A-Za-z@]/.test(t)) return { expr: t, error: `unknown macro in ${src.trim()}` };
    if (/[<>?!=&|]/.test(t)) return { expr: t, error: `conditions in ${src.trim()}` };
    const conv = (s: string): string => {
      let out = '', i = 0;
      while (i < s.length) {
        const m = /^[A-Za-z_]\w*/.exec(s.slice(i));
        if (!m) { out += s[i++]; continue; }
        const name = m[0];
        let j = i + name.length; while (s[j] === ' ') j++;
        if (s[j] !== '(' || !(DEG.has(name) || ADEG.has(name) || name === 'deg' || name === 'rad')) { out += name; i += name.length; continue; }
        const e = matchClose(s, j);
        if (e < 0) { out += s.slice(i); break; }
        const inner = conv(s.slice(j + 1, e)).trim();
        const dm = /^deg\s*\(([\s\S]*)\)$/.exec(inner), plainDeg = dm && matchClose(inner, inner.indexOf('(')) === inner.length - 1;
        const rad = (a: string) => (deg ? (plainDeg ? dm![1] : `pi/180*(${a})`) : a);
        const prim = (f: string, a: string) => (f === 'sec' ? `(1/cos(${a}))` : f === 'cosec' ? `(1/sin(${a}))` : f === 'cot' ? `(1/tan(${a}))` : `${f}(${a})`);
        if (DEG.has(name)) out += prim(name, rad(inner));
        else if (ADEG.has(name)) out += deg ? `(180/pi*${name}(${inner}))` : `${name}(${inner})`;
        else if (name === 'deg') out += `(180/pi*(${inner}))`;
        else out += `(pi/180*(${inner}))`;
        i = e + 1;
      }
      return out;
    };
    const expr = conv(t).replace(/\s+/g, ' ').trim();
    const e = TD.getExpr(expr, vars);
    return e.error ? { expr, error: `${e.error} in ${src.trim()}` } : { expr };
  }
  // a pgfmath number (macros written in, degrees kept as written)
  const numOf = (v: any, expand: (v: string) => string) => {
    const t = expand(String(v ?? '')).replace(/\\pi(?![A-Za-z@])/g, 'pi').trim();
    return t === '' ? NaN : TD.evalNumber(t, NaN);
  };
  const fmt = (n: number) => String(+n.toPrecision(10));

  // ---------- pgfplots' defaults ----------
  const CYCLE: Record<string, string[]> = {
    color: [
      'blue,every mark/.append style={fill=blue!80!black},mark=*', 'red,every mark/.append style={fill=red!80!black},mark=square*',
      'brown!60!black,every mark/.append style={fill=brown!80!black},mark=otimes*', 'black,mark=star', 'blue,every mark/.append style={fill=blue!80!black},mark=diamond*',
      'red,densely dashed,every mark/.append style={solid,fill=red!80!black},mark=*', 'brown!60!black,densely dashed,every mark/.append style={solid,fill=brown!80!black},mark=square*',
      'black,densely dashed,every mark/.append style={solid,fill=gray},mark=otimes*', 'blue,densely dashed,mark=star,every mark/.append style=solid',
      'red,densely dashed,every mark/.append style={solid,fill=red!80!black},mark=diamond*'],
    exotic: [
      'teal,every mark/.append style={fill=teal!80!black},mark=*', 'orange,every mark/.append style={fill=orange!80!black},mark=square*',
      'cyan!60!black,every mark/.append style={fill=cyan!80!black},mark=otimes*', 'red!70!white,mark=star', 'lime!80!black,every mark/.append style={fill=lime},mark=diamond*',
      'red,densely dashed,every mark/.append style={solid,fill=red!80!black},mark=*', 'yellow!60!black,densely dashed,every mark/.append style={solid,fill=yellow!80!black},mark=square*',
      'black,every mark/.append style={solid,fill=gray},mark=otimes*', 'blue,densely dashed,mark=star,every mark/.append style=solid',
      'red,densely dashed,every mark/.append style={solid,fill=red!80!black},mark=diamond*'],
    'black white': [
      'every mark/.append style={fill=gray},mark=*', 'every mark/.append style={fill=gray},mark=square*', 'every mark/.append style={fill=gray},mark=otimes*', 'mark=star', 'every mark/.append style={fill=gray},mark=diamond*',
      'densely dashed,every mark/.append style={solid,fill=gray},mark=*', 'densely dashed,every mark/.append style={solid,fill=gray},mark=square*', 'densely dashed,every mark/.append style={solid,fill=gray},mark=otimes*',
      'densely dashed,every mark/.append style={solid},mark=star', 'densely dashed,every mark/.append style={solid,fill=gray},mark=diamond*'],
    bar: ['blue,fill=blue!30!white,mark=none', 'red,fill=red!30!white,mark=none', 'brown!60!black,fill=brown!30!white,mark=none',
      'black,fill=gray,mark=none', 'violet!80!black,fill=violet,mark=none', 'green,fill=green!80!black,mark=none'],
    'color list': ['red', 'blue', 'black', 'yellow', 'brown', 'teal', 'orange', 'violet', 'cyan', 'green!70!black', 'magenta', 'gray'],
    linestyles: ['solid', 'dashed', 'dotted'],
    'linestyles*': ['solid', 'dashed', 'dotted', 'dashdotted', 'dashdotdotted'],
  };
  const WIDTHS: Record<string, number> = { 'ultra thin': 0.1, 'very thin': 0.2, thin: 0.4, semithick: 0.6, thick: 0.8, 'very thick': 1.2, 'ultra thick': 1.6 };
  // the axis' options that change how it looks and not where its plots are: kept as written (s.opts), read again for the
  // drawing by axisLook (src/domain/plot-parts.ts), which says which it doesn't follow
  const AXIS_LOOK = new RegExp('^(?:' + [
    'legend to name', 'legend (?:style|columns|cell align|image post style|image code/\\.code|plot pos|transposed)', 'reverse legend', 'title style', 'every axis title shift', '[xyz]? ?label style', '[xyz]? ?tick ?label style', '(?:major |minor )?(?:x |y |z )?grid style',
    '(?:major |minor )?[xyz]? ?tick style', '(?:x |y |z )?axis line style', 'disabledatascaling', 'axis background/\\.style', '[xyz]?tick align', '[xyz]?tick pos', 'scaled (?:x |y |z )?ticks', 'every .*/\\.(?:append )?style',
    '(?:major|minor) tick length', '(?:sub)?tickwidth', '[xyz]ticklabel pos', '[xyz]ticklabel shift', '[xyz]label shift', 'clip mode', 'extra [xyz] ticks?(?: labels?| style|/.*)?', 'nodes near coords(?: align|/.*)', 'colorbar (?:style|horizontal|left|/.*)',
    '[xyz]ticklabel', '[xyz] tick scale label style', 'log ticks with fixed point', 'font', '/pgf/number format/.*', 'minor [xyz]tick', 'unbounded coords', 'log origin', 'max space between ticks', 'try min ticks(?: log)?', 'legend image code/.*',
    'cells', 'set layers', 'colorbar/.*', 'hide obscured [xyz] ticks', 'text', 'nodes', 'baseline', 'trim axis (?:left|right)', 'label style', 'ticklabel style',
  ].join('|') + ')$');
  // plot options given on the axis: each plot's, before its cycle list entry
  const PLOT_ON_AXIS = new Set(['mark', 'mark size', 'only marks', 'mark options', 'mark repeat', 'mark phase', 'const plot', 'const plot mark left', 'const plot mark right', 'const plot mark mid', 'nodes near coords', 'fill opacity', 'opacity', 'tension', 'draw', 'fill', 'color', 'bar shift']);
  const LEGEND_POS = new Set(['north east', 'north west', 'south east', 'south west', 'outer north east']);
  const CMAP: Record<string, string> = { hot: 'hot', hot2: 'hot', viridis: 'viridis', jet: 'jet', cool: 'cool', blackwhite: 'gray', gray: 'gray' };
  // axis options with no visible effect here (or one the plot draws anyway)
  const AXIS_QUIET = new Set(['stacked ignores zero', 'xbar', 'stack plots', 'stack dir', 'stack negative', 'area cycle list', 'bar cycle list', 'area legend', 'line legend', 'ybar legend', 'xbar legend', 'axis x line shift', 'compat', 'clip', 'name', 'axis on top', 'set layers',
    'filter discard warning', 'scale only axis', 'width', 'height', 'at', 'anchor', 'trig format plots', 'plot coordinates/math parser', 'samples', 'domain', 'y domain', 'smooth', 'no markers', 'no marks',
    'xmin', 'xmax', 'ymin', 'ymax', 'zmin', 'zmax', 'xlabel', 'ylabel', 'zlabel', 'title', 'grid', 'axis lines', 'legend pos', 'legend entries', 'view', 'colorbar', 'colormap name', 'colormap', 'point meta min', 'point meta max',
    'enlargelimits', 'view/h', 'view/v', 'scale', 'x post scale', 'y post scale', 'restrict x to domain', 'restrict y to domain', 'enlarge x limits', 'enlarge y limits', 'enlarge z limits', 'xtick', 'ytick', 'ztick', 'ybar', 'bar width', 'cycle list name', 'cycle list', 'every axis plot/.append style',
    'every axis plot post/.append style', 'every axis plot/.style', 'xlabel near ticks', 'ylabel near ticks', 'declare function', 'xtick distance', 'ytick distance', 'axis equal', 'every axis plot post/.style', 'axis equal image', 'xmajorgrids', 'ymajorgrids', 'zmajorgrids', 'x', 'y', 'axis x line', 'axis y line', 'ticks', 'mark size',
    'xshift', 'yshift', 'symbolic x coords', 'symbolic y coords', 'xticklabels', 'yticklabels', 'hide axis', 'hide x axis', 'hide y axis', 'hide z axis', 'unit vector ratio', 'unit vector ratio*', 'xmode', 'ymode', 'zmode', 'minor tick num', 'minor x tick num', 'minor y tick num', 'axis lines*', 'axis x line*', 'axis y line*', 'xminorgrids', 'yminorgrids', 'major grids', 'grids', 'log basis x', 'log basis y']);

  const EVERY: Record<string, string> = { 'every axis legend': 'legend style', 'every axis title': 'title style', 'every axis label': 'label style', 'every axis x label': 'xlabel style', 'every axis y label': 'ylabel style', 'every tick label': 'tick label style',
    'every x tick label': 'x tick label style', 'every y tick label': 'y tick label style', 'every axis grid': 'grid style', 'every major grid': 'major grid style', 'every minor grid': 'minor grid style', 'every tick': 'tick style', 'every axis line': 'axis line style' };

  function fromAxis(env: string, optStr: string, body: string, helpers: Record<string, any> = {}) {
    const issues: string[] = [];
    const issue = (m: string) => { if (!issues.includes(m)) issues.push(m); };
    const expand = (v: string) => (helpers.expand ? helpers.expand(v) : v);
    // a kept option's text: the picture's macros written in (they may not be there where it is exported)
    const expandStyles = (v: string) => { try { return /\\/.test(v) && helpers.expand ? keepText(v) : v; } catch { return v; } };
    const keepText = (v: string) => { const macros: Map<string, string> | undefined = helpers.ctx?.macros; let t = v; for (let pass = 0; macros && pass < 5; pass++) { const was = t; for (const [k, b] of macros) if (/^[A-Za-z@]+$/.test(k)) t = t.replace(new RegExp(`\\\\${k}(?![A-Za-z@])`, 'g'), () => b); if (t === was) break; } return t; };
    const color = (spec: any) => { const c = helpers.color ? helpers.color(spec) : /^#[0-9a-f]{6}$/i.test(spec) ? spec : undefined; return c; };
    const isColor = (spec: string) => !!spec && !/[=\s]/.test(spec.trim()) && typeof color(spec) === 'string';
    const lenPx = (v: any, unit = 'pt') => { const n = helpers.len ? helpers.len(docLengths(v, styles), unit) : NaN; return isFinite(n) ? n : NaN; };
    const styles: Map<string, string> | undefined = helpers.styles;
    // \pgfplotsset's keys come first, then every axis, then the axis' own (pgfkeys reads them in that order)
    const A = parseOpts([styles?.get(SETTINGS), styles?.get('pgfplots:every axis'), optStr].filter(Boolean).join(','), styles);
    // (legend pos, its columns and alignment work inside legend style={…} too)
    for (let k = A.length - 1; k >= 0; k--) if (A[k].k === 'legend style' && A[k].v && /legend (?:pos|cell align|columns)/.test(A[k].v!)) {
      const inner = parseOpts(A[k].v!, styles), out = inner.filter((o) => /^legend (?:pos|cell align|columns)$/.test(o.k));
      A.splice(k, 1, ...out, { k: 'legend style', v: inner.filter((o) => !out.includes(o)).map((o) => (o.v == null ? o.k : `${o.k}={${o.v}}`)).join(', ') });
    }
    // styles of pgfplots' own, written out as what they set
    const OWN: Record<string, Opt[]> = { 'area style': [{ k: 'area cycle list', v: null }, { k: 'area legend', v: null }, { k: 'axis on top', v: null }],
      'ybar stacked': [{ k: 'ybar', v: '' }, { k: 'stack plots', v: 'y' }, { k: 'stack negative', v: 'by compat' }], 'xbar stacked': [{ k: 'xbar', v: '' }, { k: 'stack plots', v: 'x' }, { k: 'stack negative', v: 'by compat' }] };
    for (let k = A.length - 1; k >= 0; k--) { const q = OWN[A[k].k]; if (q) A.splice(k, 1, ...q, ...(A[k].v && A[k].k !== 'area style' ? [{ k: 'stack dir', v: A[k].v }] : [])); }
    const compat = compatNum(styles?.get(COMPAT) ?? '1.18');
    const get = (k: string) => { let v: string | null | undefined; for (const o of A) if (o.k === k) v = o.v ?? ''; return v; };
    const has = (k: string) => A.some((o) => o.k === k);

    // symbolic x coords={a,b,c}: each symbol is its place in the list (0, 1, 2 …), printed as written at the ticks
    const sym: Record<string, string[] | null> = { x: null, y: null };
    for (const a of ['x', 'y']) { const v = get(`symbolic ${a} coords`); if (v != null) sym[a] = splitTop(unbrace(v), ',').map((q) => q.trim()); }
    const symAt = (a: string, t: string) => { const L = sym[a]; if (!L) return NaN; const k = L.indexOf(unbrace(t.trim()).trim()); return k >= 0 ? k : NaN; };

    // ----- axis kind -----
    const logs = { x: get('xmode') != null ? get('xmode') === 'log' : /^semilogxaxis$|^loglogaxis$/.test(env), y: get('ymode') != null ? get('ymode') === 'log' : /^semilogyaxis$|^loglogaxis$/.test(env) };
    for (const a of ['x', 'y']) { const v = get(`log basis ${a}`); if (v != null && v.trim() !== '10' && logs[a as 'x' | 'y']) issue(`log basis ${a}=${v} not held`); }
    const radTrig = get('trig format plots') === 'rad';
    // declare function={f(\x)=…;}: calls written out in the expressions
    const funcs: { name: string, params: string[], body: string }[] = [];
    for (const o of [{ k: 'declare function', v: styles?.get(FUNCTIONS) ?? null }, ...A]) if (o.k === 'declare function' && o.v) for (const d of o.v.split(';')) {
      const m = /^\s*([A-Za-z]\w*)\s*\(([^()]*)\)\s*=([\s\S]*)$/.exec(d);
      if (m) funcs.push({ name: m[1], params: m[2].split(',').map((q) => q.trim().replace(/^\\/, '')).filter(Boolean), body: expand(m[3].trim()) });
      else if (d.trim()) issue(`declare function ${d.trim()} not read`);
    }
    const inline = (t: string) => {
      for (let pass = 0; pass < 12 && funcs.length; pass++) {
        let changed = false;
        for (const F of funcs) {
          const re = new RegExp(`(?<![A-Za-z_0-9\\\\])${F.name}\\s*\\(`, 'g');
          let m: RegExpExecArray | null, out = '', last = 0;
          while ((m = re.exec(t))) {
            const open = m.index + m[0].length - 1, close = matchClose(t, open);
            if (close < 0) break;
            const args = splitTop(t.slice(open + 1, close), ',').map((q) => q.trim());
            let b = F.body;
            F.params.forEach((p, k) => { b = b.replace(new RegExp(`\\\\${reEsc(p)}(?![A-Za-z@])|(?<![A-Za-z_0-9\\\\])${reEsc(p)}(?![A-Za-z_0-9])`, 'g'), `(${args[k] ?? ''})`); });
            out += t.slice(last, m.index) + `(${b})`; last = close + 1; re.lastIndex = close + 1; changed = true;
          }
          t = out + t.slice(last);
        }
        if (!changed) break;
      }
      return t;
    };
    const fx = (v: string) => inline(expand(v));

    // ----- the plots -----
    type P = { opts: Opt[], plus: boolean, three: boolean, src: any, closed: boolean, forget: boolean, after?: string };
    const plots: P[] = [];
    // TikZ statements in the axis, as written, each after so many plots
    const annots: { at: number, code: string }[] = [];
    let legendList: string[] | null = null; // the entries, in order: each goes to the next picture, a plot's or \\addlegendimage's
    let loopBudget = 2000;
    let unread = false; // \addplot statements this reader skipped (in a loop …): the axis is not known to be empty
    const TIKZ = new Set(['draw', 'path', 'node', 'fill', 'filldraw', 'shade', 'shadedraw', 'clip', 'coordinate', 'pic', 'matrix', 'pattern']);
    const DEFINES = new Set(['def', 'edef', 'gdef', 'xdef', 'newcommand', 'renewcommand', 'providecommand', 'pgfmathsetmacro', 'pgfmathtruncatemacro', 'newlength', 'setlength', 'let']);
    // the statement's ; at depth 0
    const stmtEnd = (t: string, j: number) => {
      let d = 0;
      for (let k = j; k < t.length; k++) { const c = t[k]; if (c === '\\') { k++; continue; } if ('{[('.includes(c)) d++; else if ('}])'.includes(c)) d--; else if (c === ';' && d === 0) return k; }
      return t.length;
    };
    const scan = (s: string, depth = 0): boolean => {
      let i = 0;
      const skipWs = (k: number) => { while (k < s.length && /\s/.test(s[k])) k++; return k; };
      // a macro's own arguments: [..] and {..} right after it
      const skipArgs = (k: number) => { for (;;) { const q = skipWs(k); if (s[q] !== '[' && s[q] !== '{') return k; const e = matchClose(s, q); if (e < 0) return s.length; k = e + 1; } };
      while (i < s.length) {
        const bs = s.indexOf('\\', i);
        if (bs < 0) { if (s.slice(i).trim().replace(/;/g, '')) issue('text in the axis not drawn'); break; }
        if (s.slice(i, bs).trim().replace(/;/g, '')) issue('text in the axis not drawn');
        const m = /^\\(addplot3|[A-Za-z@]+)/.exec(s.slice(bs));
        if (!m) { i = bs + 2; continue; }
        const name = m[1];
        let j = bs + m[0].length;
        if (name === 'addplot' || name === 'addplot3') {
          let plus = false;
          j = skipWs(j);
          if (s[j] === '+') { plus = true; j = skipWs(j + 1); }
          if (s[j] === '*') { issue('\\addplot* (filled) not held'); j = skipWs(j + 1); }
          let optText = '', hasOpts = false;
          if (s[j] === '[') { const e = matchClose(s, j); if (e < 0) return false; optText = s.slice(j + 1, e); hasOpts = true; j = skipWs(e + 1); }
          // the old form \addplot plot coordinates / plot expression / plot (…), with options of its own
          if (/^plot\b/.test(s.slice(j))) {
            j = skipWs(j + 4);
            if (s[j] === '[') { const e = matchClose(s, j); if (e < 0) return false; optText = optText ? `${optText},${s.slice(j + 1, e)}` : s.slice(j + 1, e); hasOpts = true; j = skipWs(e + 1); }
          }
          const end = stmtEnd(s, j);
          let rest = s.slice(j, end).trim();
          const closed = /\\closedcycle\s*$/.test(rest);
          if (closed) rest = rest.replace(/\\closedcycle\s*$/, '').trim();
          let src: any = null, after = '';
          // nodes and named points after the plot (node[pos=0.3]{…}, coordinate (A)): kept with it
          const tail = (q: string, what: string) => { const u = q.trim(); if (!u) return; if (!closed && !/^\\closedcycle/.test(u) && nodesAfter(expand(u))) after = expand(u); else issue(`text after the ${what} not drawn`); };
          const kw = /^(coordinates|table|expression|gnuplot|shell|file|fill between|graphics)\b/.exec(rest);
          if (kw && kw[1] === 'coordinates') {
            const b = rest.indexOf('{'), e = b >= 0 ? matchClose(rest, b) : -1;
            if (e < 0) return false;
            src = { type: 'coords', text: rest.slice(b + 1, e) };
            tail(rest.slice(e + 1), 'coordinates');
          } else if (kw && kw[1] === 'table') {
            let k = 'table'.length; while (/\s/.test(rest[k])) k++;
            let topt = '';
            if (rest[k] === '[') { const e = matchClose(rest, k); if (e < 0) return false; topt = rest.slice(k + 1, e); k = e + 1; while (/\s/.test(rest[k])) k++; }
            if (rest[k] !== '{') { issue('table read from a file'); src = null; }
            else { const e = matchClose(rest, k); if (e < 0) return false; src = { type: 'table', opts: topt, text: rest.slice(k + 1, e) }; tail(rest.slice(e + 1), 'table'); }
          } else if (kw && kw[1] === 'expression') {
            const b = rest.indexOf('{'), e = b >= 0 ? matchClose(rest, b) : -1;
            if (e > 0) { src = { type: 'expr', text: rest.slice(b + 1, e) }; tail(rest.slice(e + 1), 'plot expression'); }
          } else if (kw && kw[1] === 'fill between') {
            let k = kw[0].length; while (/\s/.test(rest[k])) k++;
            const e = rest[k] === '[' ? matchClose(rest, k) : -1;
            if (e > 0 && !rest.slice(e + 1).trim()) src = { type: 'fill', opts: rest.slice(k + 1, e) }; else issue('\\addplot fill between not read');
          } else if (kw) issue(`\\addplot ${kw[1]} not held`);
          else if (rest[0] === '{') {
            const e = matchClose(rest, 0);
            if (e < 0) return false;
            src = { type: 'expr', text: rest.slice(1, e) };
            tail(rest.slice(e + 1), 'plot expression');
          } else if (rest[0] === '(') {
            const e = matchClose(rest, 0);
            if (e < 0) return false;
            const parts = splitTop(rest.slice(1, e), ',').map(unbrace);
            src = { type: 'param', parts };
            tail(rest.slice(e + 1), 'plot expression');
          } else issue('an \\addplot form not held');
          i = end + 1;
          const opts = parseOpts(optText, styles);
          plots.push({ opts, plus: plus || !hasOpts, three: name === 'addplot3', src, closed, forget: opts.some((o) => o.k === 'forget plot'), after });
          // a plot with nothing read still takes its place in the cycle list and the legend
          continue;
        }
        if (name === 'legend' || name === 'addlegendentry' || name === 'addlegendentryexpanded') {
          j = skipWs(j);
          if (s[j] === '[') { const e = matchClose(s, j); if (e < 0) return false; issue('legend entry options not held'); j = skipWs(e + 1); }
          if (s[j] !== '{') { i = j; continue; }
          const e = matchClose(s, j);
          if (e < 0) return false;
          const arg = s.slice(j + 1, e);
          if (name === 'legend') legendList = splitTop(arg, ',').map(unbrace);
          else (legendList ||= []).push(unbrace(arg).trim() ? unbrace(arg) : '{}'); // (an empty one is a line without words; in \\legend it is none)
          i = e + 1;
          continue;
        }
        if (name === 'addlegendimage') {
          j = skipWs(j);
          if (s[j] === '[') { const e = matchClose(s, j); if (e < 0) return false; j = skipWs(e + 1); }
          const e = s[j] === '{' ? matchClose(s, j) : -1;
          if (e < 0) return false;
          plots.push({ opts: parseOpts(s.slice(j + 1, e), styles), plus: false, three: false, src: { type: 'key' }, closed: false, forget: false });
          i = e + 1;
          continue;
        }
        // TikZ drawing: held as written, drawn in the axis' coordinates (src/domain/pgfplots-annot.ts)
        if (TIKZ.has(name)) {
          const end = stmtEnd(s, j);
          annots.push({ at: plots.length, code: s.slice(bs, Math.min(end + 1, s.length)).trim() });
          i = end + 1;
          continue;
        }
        if (name === 'label') {
          // (what \ref{…} finds elsewhere: nothing on the page here)
          const k = skipWs(j), e = s[k] === '{' ? matchClose(s, k) : -1;
          if (e > 0) { annots.push({ at: plots.length, code: s.slice(bs, e + 1) }); i = e + 1; continue; }
        }
        if (name === 'begin') {
          const em = /^\s*\{([^}]*)\}/.exec(s.slice(j));
          const env = em ? em[1] : '';
          const re = new RegExp(`\\\\(begin|end)\\{${reEsc(env)}\\}`, 'g');
          re.lastIndex = bs; let d = 0, stop = s.length, innerEnd = s.length, mm;
          while ((mm = re.exec(s))) { d += mm[1] === 'begin' ? 1 : -1; if (!d) { innerEnd = mm.index; stop = mm.index + mm[0].length; break; } }
          const whole = s.slice(bs, stop);
          if (/\\addplot/.test(whole)) {
            // a scope round plots: its plots read, its options not held
            issue(`\\begin{${env}} in the axis not held`);
            if (env === 'scope' && depth < 4) { let k = skipWs(j + em![0].length); if (s[k] === '[') { const e = matchClose(s, k); if (e < 0) return false; k = e + 1; } if (!scan(s.slice(k, innerEnd), depth + 1)) return false; }
          } else if (env === 'scope' || env === 'pgfonlayer') annots.push({ at: plots.length, code: whole.trim() });
          else { issue(`\\begin{${env}} in the axis not drawn`); if (/\\addplot/.test(whole)) unread = true; }
          i = stop;
          continue;
        }
        if (name === 'foreach') {
          // \foreach … in {…} {body} (or a statement): TikZ drawing in a loop; one round \addplot is pgfplots' own
          // business (its variable is read when the axis is drawn), not held
          // (this loop's own list, not one further on: its [options] may hold braces)
          const inM = /^(?:[^;{}[]|\[[^\]]*\])*?\bin\s*\{/.exec(s.slice(j));
          let end = s.length;
          if (inM) {
            const lb = j + inM.index + inM[0].length - 1, le = matchClose(s, lb);
            const k = le < 0 ? s.length : skipWs(le + 1);
            end = s[k] === '{' ? matchClose(s, k) : stmtEnd(s, k);
            if (end < 0) end = s.length;
          } else {
            // in \list: to the end of its body (or its statement)
            const lm = /^(?:[^;{}[]|\[[^\]]*\])*?\bin\s*\\[A-Za-z@]+\s*/.exec(s.slice(j));
            const k = lm ? j + lm[0].length : j;
            end = lm && s[k] === '{' ? matchClose(s, k) : stmtEnd(s, k);
            if (end < 0) end = s.length;
          }
          const whole = s.slice(bs, Math.min(end + 1, s.length));
          const LP = /\\addplot|\\legend|\\addlegend/.test(whole) ? loopPasses(s, j) : null;
          // (an \\addplot's options and data are read as the loop runs: the same as the plots written out)
          if (LP && depth < 4 && (loopBudget -= LP.bodies.length) >= 0) { for (const b of LP.bodies) if (!scan(b, depth + 1)) return false; i = LP.end; continue; }
          if (/\\addplot/.test(whole) || !inM) { issue('\\foreach in the axis not held'); unread = true; }
          else annots.push({ at: plots.length, code: whole.trim() });
          i = end + 1;
          continue;
        }
        if (name === 'pgfplotsinvokeforeach') {
          // pgfplots puts each item in for #1 at once: the same as the statements written out
          let k = skipWs(j);
          const ok = s[k] === '{';
          const le = ok ? matchClose(s, k) : -1, list = ok ? s.slice(k + 1, le) : '';
          k = le < 0 ? s.length : skipWs(le + 1);
          const be = s[k] === '{' ? matchClose(s, k) : -1;
          if (be < 0) { issue('\\pgfplotsinvokeforeach not read'); i = s.length; continue; }
          const items = expandItems(list);
          // (loops in loops: so many items in all, then the rest not read)
          if (!items || depth >= 4 || (loopBudget -= items.length) < 0) { issue('\\pgfplotsinvokeforeach not read'); unread = true; }
          else for (const it of items) if (!scan(s.slice(k + 1, be).replace(/#1/g, it), depth + 1)) return false;
          i = be + 1;
          continue;
        }
        // anything else (\pgfplotsset, a definition …) is not held: its arguments skipped
        issue(`\\${name} in the axis not drawn`);
        if (DEFINES.has(name)) {
          let k = skipWs(j);
          if (s[k] === '{') { const e = matchClose(s, k); k = e < 0 ? s.length : e + 1; } else if (s[k] === '\\') { const c = /^\\[A-Za-z@]+/.exec(s.slice(k)); k += c ? c[0].length : 2; }
          if (/^(e|g|x)?def$/.test(name)) { while (k < s.length && s[k] !== '{') k++; }
          i = skipArgs(k);
        } else i = skipArgs(j);
      }
      return true;
    };
    // \foreach \x/\y [count=\n] in {…} {body}: the body of each pass with its values written in; null for another form
    function loopPasses(t: string, j: number): { bodies: string[], end: number } | null {
      const m = /^\s*((?:\\[A-Za-z@]+\s*(?:\/\s*)?)+)(?:\[\s*count\s*=\s*(\\[A-Za-z@]+)\s*\]\s*)?in\s*/.exec(t.slice(j));
      if (!m) return null;
      const vars = m[1].split('/').map((q) => q.trim());
      let k = j + m[0].length, list: string;
      if (t[k] === '{') { const e = matchClose(t, k); if (e < 0) return null; list = t.slice(k + 1, e); k = e + 1; }
      else { const q = /^\\[A-Za-z@]+/.exec(t.slice(k)); if (!q) return null; list = unbrace(expand(q[0])); k += q[0].length; }
      while (/\s/.test(t[k])) k++;
      const e = t[k] === '{' ? matchClose(t, k) : stmtEnd(t, k);
      if (e < 0) return null;
      const body = t[k] === '{' ? t.slice(k + 1, e) : t.slice(k, e + 1), items = expandItems(expand(list), true);
      if (!items || items.length > 500 || vars.some((v) => !/^\\[A-Za-z@]+$/.test(v))) return null;
      const put = (b: string, v: string, to: string) => b.replace(new RegExp(`${reEsc(v)}(?![A-Za-z@])`, 'g'), () => to);
      return { end: e + 1, bodies: items.map((it, n) => {
        const parts = vars.length > 1 ? splitTop(it, '/').map((q) => unbrace(q.trim())) : [it];
        let b = body;
        vars.forEach((v, q) => { b = put(b, v, parts[q] ?? parts[parts.length - 1]); });
        return m[2] ? put(b, m[2], String(n + 1)) : b;
      }) };
    }
    // \pgfplotsinvokeforeach's list: {a,b,c} or {1,...,5}
    function expandItems(t: string, keep = false): string[] | null {
      const parts = splitTop(t, ',').map((x) => (keep ? unbrace(x.trim()) : x.trim())).filter((x) => keep || x);
      const out: string[] = [];
      for (let k = 0; k < parts.length; k++) {
        if (parts[k] === '...' && out.length && k + 1 < parts.length) {
          const a = out.length >= 2 ? +out[out.length - 2] : NaN, b = +out[out.length - 1], c = +parts[k + 1];
          const st = isFinite(a) ? b - a : c >= b ? 1 : -1;
          if (!isFinite(b) || !isFinite(c) || !st || (c - b) / st > 1000) return null;
          // (at most the 1000 steps let through: a step below b's precision would not move v)
          for (let v = b + st, n = 0; (st > 0 ? v <= c + 1e-9 : v >= c - 1e-9) && n <= 1000; v += st, n++) out.push(String(+v.toPrecision(12)));
          k++; continue;
        }
        out.push(parts[k]);
      }
      return out;
    }
    if (!scan(body)) return null;

    // ----- axis options -----
    // a line width for the whole axis (ultra thick, line width=2pt): its axis lines, and the plots and drawing in it
    // that set none of their own
    let axisLW: number | null = null;
    for (const o of A) {
      if (o.v == null && o.k in WIDTHS) axisLW = WIDTHS[o.k] / K;
      else if (o.k === 'line width') { const w = lenPx(o.v); if (isFinite(w)) axisLW = w; }
    }
    const kept: string[] = [], onAxis: Opt[] = []; // the options kept as written; the plots' given on the axis
    const held = (o: Opt) => { const v = o.v == null ? null : expandStyles(o.v); return v == null ? o.k : `${o.k}={${v}}`; };
    // (axis lines=middle puts the labels at the axes' ends and starts their styles again: those given before it are gone)
    for (const a of ['x', 'y']) {
      const last = A.reduce((m, o, i) => ((o.k === 'axis lines' || o.k === `axis ${a} line`) && /^(middle|center)$/.test(o.v || '') ? i : m), -1);
      for (let i = last - 1; i >= 0; i--) if (new RegExp(`^(?:${a} ?label style|every axis ${a} label/\\.(?:append )?style)$`).test(A[i].k)) A.splice(i, 1);
    }
    // (and an axis line that isn't a box turns its enlargement off: one given before it is gone too)
    for (const a of ['x', 'y']) {
      const last = A.reduce((m, o, i) => ((o.k === 'axis lines' || o.k === `axis ${a} line`) && o.v && !/^(box|none)$/.test(o.v) ? i : m), -1);
      for (let i = last - 1; i >= 0; i--) if (A[i].k === `enlarge ${a} limits`) A.splice(i, 1);
      else if (A[i].k === 'enlargelimits') { const other = a === 'x' ? 'y' : 'x'; A.splice(i, 1, { k: `enlarge ${other} limits`, v: A[i].v }); }
    }
    let axisErrors = false;
    for (const o of A) {
      if (o.k.endsWith('/.cd')) {
        axisErrors = o.k === 'error bars/.cd';
        if (axisErrors || o.k === '/pgfplots/.cd') continue;
      }
      if (axisErrors && !o.k.startsWith('/')) { onAxis.push({ ...o, k: 'error bars/' + o.k }); continue; }
      if (o.k === 'axis line style' && /^\s*draw\s*=\s*none\s*$/.test(String(o.v))) continue; // (read below)
      if (/^error bars\//.test(o.k) || PLOT_ON_AXIS.has(o.k) || (o.v == null && (isColor(o.k) || dashName(o.k)))) { onAxis.push(o); continue; }
      if (AXIS_QUIET.has(o.k) || (o.k === 'yticklabel pos' && /^(left|right)$/.test(o.v || ''))) continue;
      if (axisLW != null && ((o.v == null && o.k in WIDTHS) || o.k === 'line width')) continue;
      if (/^(x|y|z)ticklabels?$/.test(o.k) && /s$/.test(o.k)) continue; // (read below)
      if (/^(x|y|z)tick$/.test(o.k)) continue;
      if (AXIS_LOOK.test(o.k) && (o.v == null || balanced(o.v))) { kept.push(held(o)); continue; }
      issue(`axis option not held: ${o.v == null ? o.k : `${o.k}=${o.v}`}`);
    }
    const shape = TD.TYPES.plot.create({ x: 0, y: 0 }, {}, 'plot:function');
    delete shape._pw; delete shape._ph;
    Object.assign(shape, { series: [], axisLines: 'box', grid: false, title: '', xlabel: '', ylabel: '', zlabel: '', legendPos: 'default', colormap: 'hot', colorbar: false, pgfAuto: true });
    if (axisLW != null) shape.lineWidth = axisLW;
    if (logs.x) shape.xlog = true;
    if (logs.y) shape.ylog = true;
    for (const a of ['x', 'y', 'z']) for (const e of ['min', 'max']) {
      const v = get(a + e);
      if (v != null && v !== '') { const n = numOf(v, expand); if (isFinite(n)) shape[a + e] = fmt(n); else issue(`${a}${e}=${v} not read`); }
    }
    for (const k of ['title', 'xlabel', 'ylabel', 'zlabel']) { const v = get(k); if (v) shape[k] = expand(unbrace(v)).trim(); }
    // grid
    const grid = get('grid');
    if (grid === 'major' || grid === '') shape.grid = true;
    else if (grid === 'both') { shape.grid = true; shape.gridMinor = true; }
    else if (grid === 'minor') { shape.grid = true; shape.gridMinor = true; issue('grid=minor: the major grid is drawn too'); }
    else if (grid != null && grid !== 'none') issue(`grid=${grid} not held`);
    const yes = (k: string) => has(k) && get(k) !== 'false';
    const xg = yes('xmajorgrids') || yes('xminorgrids'), yg = yes('ymajorgrids') || yes('yminorgrids');
    if (xg || yg) {
      const was = !!shape.grid;
      shape.grid = true;
      if (!was && xg !== yg) shape.gridOnly = xg ? 'x' : 'y';
      if (yes('xminorgrids') || yes('yminorgrids')) shape.gridMinor = true;
    }
    for (const a of ['x', 'y']) { const v = get(`minor ${a} tick num`) ?? get('minor tick num'); if (v != null && v !== '') { const n = numOf(v, expand); if (n >= 0 && n < 100) { if (n) shape[a + 'minor'] = Math.round(n); } else issue(`minor tick num=${v} not read`); } }
    // hide axis (hide x axis, hide y axis, hide z axis): no axis line, ticks, tick labels or label on that axis; the
    // plots, title, legend and colour bar stay. axis x line=none is axis x line*=none and hide x axis.
    const on = (k: string) => has(k) && get(k) !== 'false';
    const hide = { x: on('hide axis') || on('hide x axis'), y: on('hide axis') || on('hide y axis'), z: on('hide axis') || on('hide z axis') };
    let lines = get('axis lines');
    // axis x line=none beside a non-boxed y line: x stays a boxed axis (its limits enlarged), and the other way round
    const lineNone: string[] = [];
    if (lines === 'none') { hide.x = hide.y = hide.z = true; lines = 'box'; }
    lines ??= get('axis lines*');
    const lineOf = (a: string) => get(`axis ${a} line`) ?? get(`axis ${a} line*`);
    if (get('yticklabel pos') === 'right' || get('ytick pos') === 'right') shape.yRight = true;
    if (!lines && (lineOf('x') != null || lineOf('y') != null)) {
      let xl = lineOf('x'), yl = lineOf('y');
      const given = `axis x line=${xl ?? 'box'}, axis y line=${yl ?? 'box'}`;
      // the y axis' line on the right; x and y lines of which one is a box's two, the other one line only
      const bare = (a: string) => get(`axis ${a} line`) == null && get(`axis ${a} line*`) === 'none';
      if (bare('x')) xl = 'bottom'; // (axis x line*=none hides nothing: only axis x line=none does)
      if (bare('y')) yl = 'left';
      if (yl === 'right') { yl = 'left'; shape.yRight = true; }
      if ((xl ?? 'box') === 'box' && yl === 'left') { xl = 'bottom'; shape.boxed = 'x'; }
      if (xl === 'none') { hide.x = true; xl = yl; lineNone.push('x'); }
      if (yl === 'none') { hide.y = true; yl = xl; lineNone.push('y'); }
      if (xl === 'none' && yl === 'none') xl = yl = 'box';
      lines = (xl === 'middle' || xl === 'center') && (yl === 'middle' || yl === 'center') ? 'middle' : (xl === 'bottom' || xl === 'left') && (yl === 'left' || yl === 'bottom') ? 'left' : xl === 'box' && yl === 'box' ? 'box' : 'other';
      if (lines === 'other') { issue(`${given} not held`); lines = 'box'; }
    }
    // axis line style={draw=none}: the axis lines (the box) not drawn, the ticks and labels still
    if (A.some((o) => o.k === 'axis line style' && /^\s*draw\s*=\s*none\s*$/.test(String(o.v)))) { shape.axisLineNone = true; A.splice(0, A.length, ...A.filter((o) => !(o.k === 'axis line style' && /^\s*draw\s*=\s*none\s*$/.test(String(o.v))))); }
    if (hide.x) shape.hideX = true;
    if (hide.y) shape.hideY = true;
    if (hide.z) shape.hideZ = true;
    if (lines === 'center') lines = 'middle';
    if (lines && !['box', 'left', 'middle'].includes(lines)) { issue(`axis lines=${lines} not held`); lines = 'box'; }
    shape.axisLines = lines || 'box';
    // axis lines* (no arrow tips): still pgfplots' boxed axis for its limits, ticks and labels
    const plain = shape.axisLines !== 'box' && A.some((o) => /^axis (x |y )?lines?\*$/.test(o.k));
    if (shape.boxed && !plain) shape.enlargeX = 0.1; // (a box's two lines: that direction keeps its room)
    if (plain) { shape.plainAxis = true; if (shape.axisLines === 'middle') issue('axis lines*=middle not held'); else if (A.some((o) => /^axis (x |y )?lines?$/.test(o.k) && o.v !== 'none')) issue('an arrowed axis line beside a plain one not held'); }
    // enlargelimits: pgfplots moves automatic limits 10% out on a boxed 2D axis, not on axis lines=left/middle
    // (0.1, {value=0.1, upper}, {abs=2}, {rel=0.05}, upper, false …: the share or the length in axis units, and which end)
    const enlarged = (v: string): { n: number; abs?: number; only?: 'min' | 'max'; auto?: boolean } | null => {
      const q: { n: number; abs?: number; only?: 'min' | 'max'; auto?: boolean } = { n: 0.1 };
      for (const o of parseOpts(unbrace(v))) {
        const x = o.v == null ? NaN : numOf(o.v, expand);
        if (o.v == null && o.k === 'false') q.n = 0; else if (o.v == null && o.k === 'true') q.n = 0.1; else if (o.v == null && o.k === 'auto') q.auto = true;
        else if (o.v == null && isFinite(+o.k) && o.k !== '') q.n = +o.k;
        else if (o.v == null && (o.k === 'upper' || o.k === 'lower')) q.only = o.k === 'upper' ? 'max' : 'min';
        else if (/^(rel|value|rel value)$/.test(o.k) && x >= 0) q.n = x;
        else if (/^abs( value)?$/.test(o.k) && x >= 0) { q.abs = x; q.n = 0; }
        else return null;
      }
      return q.n >= 0 ? q : null;
    };
    const enl = get('enlargelimits');
    const auto = shape.axisLines === 'box' || plain ? 0.1 : 0;
    // limits that are given stay as they are, unless an enlargement is asked for (true, a share, a length, one end):
    // those are worked out below, once the data's own limits are known
    const asked: Record<string, { n: number; abs?: number; only?: 'min' | 'max' }> = {};
    let en = auto;
    if (enl != null) {
      const q = enlarged(enl);
      if (!q) issue(`enlargelimits=${enl} not held`);
      else if (!q.auto) { en = q.abs == null && !q.only ? q.n : auto; asked.x = q; asked.y = q; }
    }
    for (const a of ['x', 'y']) {
      const v = get(`enlarge ${a} limits`), q = v == null ? null : enlarged(v);
      if (v != null && !q) issue(`enlarge ${a} limits=${v} not held`);
      else if (q?.auto) { delete asked[a]; if (en !== auto) shape['enlarge' + a.toUpperCase()] = auto; }
      else if (q) { asked[a] = q; if (q.abs == null && !q.only && q.n !== en) shape['enlarge' + a.toUpperCase()] = q.n; }
    }
    shape.enlarge = en;
    // legend
    const lp = get('legend pos');
    if (lp) { if (LEGEND_POS.has(lp)) shape.legendPos = lp; else issue(`legend pos=${lp} not held`); }
    const le = get('legend entries');
    if (le != null) legendList = [...splitTop(le, ',').map(unbrace), ...(/\\legend(?![A-Za-z])/.test(body) ? [] : legendList || [])];
    // colours of maps
    const cmo = A.find((o) => /^colormap\//.test(o.k) || o.k === 'colormap name');
    if (cmo) {
      const nm = o2name(cmo);
      if (CMAP[nm]) shape.colormap = CMAP[nm]; else issue(`colormap ${nm} not held (drawn as hot)`);
    }
    // {name}{rgb255(0cm)=(…); color(1cm)=(blue) …} (or only the second): the colours evenly spaced, as s.cmap holds them
    function mapColours(v: string): number[][] | null {
      const src = /\{([^{}]*)\}\s*$/.exec(v)?.[1] ?? unbrace(v), at: [number, number[]][] = [];
      for (const part of src.split(/;|(?<=\))\s+(?=[a-z])/)) {
        const m = /^\s*(rgb255|rgb|gray|color)\s*(?:\(\s*([-\d.]+)\s*[a-z]*\s*\))?\s*=\s*\(([^()]*)\)\s*$/.exec(part);
        if (!part.trim()) continue;
        if (!m) return null;
        const n = m[3].split(',').map(Number), hex = m[1] === 'color' ? color(m[3].trim()) : null;
        const c = m[1] === 'color' ? (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) : null) : m[1] === 'gray' ? [n[0], n[0], n[0]].map((x) => Math.round(x * 255)) : n.map((x) => Math.round(m[1] === 'rgb' ? x * 255 : x));
        if (!c || c.length !== 3 || !c.every((x) => x >= 0 && x <= 255)) return null;
        at.push([m[2] != null ? +m[2] : at.length ? at[at.length - 1][0] + 1 : 0, c]);
      }
      if (at.length < 2 || at.length > 64 || at.some((q, k) => k && !(q[0] > at[k - 1][0]))) return null;
      const lo = at[0][0], span = at[at.length - 1][0] - lo, step = Math.min(...at.slice(1).map((q, k) => q[0] - at[k][0])), n = Math.round(span / step);
      if (n === at.length - 1 && at.every((q, k) => Math.abs(q[0] - lo - k * step) < step * 1e-3)) return at.map((q) => q[1]);
      // unevenly spaced: read at even steps fine enough to meet them
      const N = Math.min(64, Math.max(n, 16)), out: number[][] = [];
      for (let i = 0, k = 0; i <= N; i++) { const p = lo + (span * i) / N; while (k < at.length - 2 && p > at[k + 1][0]) k++; const f = (p - at[k][0]) / (at[k + 1][0] - at[k][0]); out.push(at[k][1].map((x, j) => Math.round(x + (at[k + 1][1][j] - x) * f))); }
      return out;
    }
    function o2name(o: Opt) { return o.k === 'colormap name' ? String(o.v) : o.k.slice('colormap/'.length); }
    // colormap={name}{…}: one of the app's (as it writes them), by its colours
    for (const o of A) if (o.k === 'colormap') {
      const stops = [...String(o.v).matchAll(/rgb(255)?\([^)]*\)=\(([^)]*)\)/g)].map((m) => m[2].split(',').map((x) => Math.round(+x * (m[1] ? 1 : 255))).join(',')).join(' ');
      const nm = stops && Object.keys(TD.CMAPS).find((k) => TD.CMAPS[k].map((c: number[]) => c.join(',')).join(' ') === stops);
      if (nm) shape.colormap = nm; else { const own = mapColours(String(o.v)); if (own) shape.cmap = own; else issue('a colour map of its own not held'); }
    }
    if (has('colorbar')) shape.colorbar = true;
    if (on('axis on top')) shape.onTop = true;
    if (get('clip') === 'false') shape.noClip = true;
    // ticks
    for (const a of ['x', 'y', 'z']) {
      const v = get(a + 'tick');
      if (v == null) continue;
      const t = v.trim();
      if (t === '' || t === '\\empty') { shape[a + 'tick'] = []; continue; }
      if (t === 'data') { shape[a + 'tick'] = 'data'; continue; }
      const list = sym[a] ? splitTop(t, ',').map((q) => symAt(a, q)) : expandList(t);
      if (list && list.some((q) => !isFinite(q))) { issue(`${a}tick=${v} not read`); continue; }
      if (list) shape[a + 'tick'] = list; else issue(`${a}tick=${v} not read`);
    }
    // xticklabels={} (or \empty): the ticks without their labels
    for (const a of ['x', 'y']) {
      const v = get(a + 'ticklabels');
      if (v == null) continue;
      const own = expand(unbrace(v));
      if (/^\s*(\\empty)?\s*$/.test(own)) shape[a + 'ticklabelsNone'] = true;
      else shape[a + 'ticklabels'] = expandItems(own, true) ?? splitTop(own, ',').map((q) => unbrace(q.trim()));
    }
    if (get('ticks') === 'none') { shape.xtick = []; shape.ytick = []; shape.ztick = []; } else if (has('ticks')) issue(`ticks=${get('ticks')} not held`);
    function expandList(t: string): number[] | null {
      const parts = splitTop(t, ',').map((x) => x.trim()).filter(Boolean);
      const out: number[] = [];
      for (let k = 0; k < parts.length; k++) {
        if (parts[k] === '...' || parts[k] === '\\dots' || parts[k] === '\\ldots') {
          const a = out[out.length - 2], b = out[out.length - 1], c = numOf(parts[k + 1], expand);
          const st = out.length >= 2 ? b - a : c > b ? 1 : -1;
          if (!isFinite(b) || !isFinite(c) || !(st !== 0) || (c - b) / st > 1000) return null;
          for (let v = b + st, n = 0; (st > 0 ? v <= c + 1e-9 : v >= c - 1e-9) && n <= 1000; v += st, n++) out.push(+v.toPrecision(12));
          k++; continue;
        }
        const n = numOf(unbrace(parts[k]), expand);
        if (!isFinite(n)) return null;
        out.push(n);
      }
      return out;
    }
    // view
    const view = get('view'), vh = get('view/h'), vv = get('view/v');
    if (vh != null || vv != null) { const q = [numOf(vh ?? '25', expand), numOf(vv ?? '30', expand)]; if (q.every(isFinite)) shape.view = q; else issue('view/h and view/v not read'); }
    if (view) { const m = /^\{?([^{}]*)\}?\s*\{([^{}]*)\}$/.exec(view.trim()); const h = m ? numOf(m[1], expand) : NaN, v = m ? numOf(m[2], expand) : NaN; if (isFinite(h) && isFinite(v)) shape.view = [h, v]; else issue(`view=${view} not read`); }
    // ----- styles every plot takes -----
    // (\pgfplotsset's every axis plot and every axis plot post first, then the axis' own; /.style starts them again)
    const everyPre: Opt[] = parseOpts(styles?.get('pgfplots:every axis plot') || '', styles), everyPost: Opt[] = parseOpts(styles?.get('pgfplots:every axis plot post') || '', styles);
    for (const o of A) {
      if (o.k === 'every axis plot/.style') everyPre.length = 0;
      if (o.k === 'every axis plot post/.style') everyPost.length = 0;
      if ((o.k === 'every axis plot/.append style' || o.k === 'every axis plot/.style') && o.v) everyPre.push(...parseOpts(o.v, styles));
      if ((o.k === 'every axis plot post/.append style' || o.k === 'every axis plot post/.style') && o.v) everyPost.push(...parseOpts(o.v, styles));
    }
    // \pgfplotsset's other every … styles (the legend, labels, tick labels …) change what pgfplots draws: not held
    if (styles) for (const [k, v] of styles) if (/^pgfplots:every /.test(k) && !/^pgfplots:every axis( plot( post)?)?$/.test(k) && String(v ?? '').trim()) {
      // every axis legend is legend style, every tick label is tick label style …
      const nm = k.slice('pgfplots:'.length), short = EVERY[nm];
      if (balanced(String(v))) kept.unshift(short ? `${short}={${v}}` : `${nm}/.append style={${v}}`); else issue(`\\pgfplotsset{${nm}} not held`);
    }
    if (has('no markers') || has('no marks')) everyPost.push({ k: 'mark', v: 'none' });
    if (has('smooth')) everyPre.push({ k: 'smooth', v: null });
    // (the last of ybar and xbar is the axis')
    const barKey = [...A].reverse().find((o) => o.k === 'ybar' || o.k === 'xbar')?.k, ybarAxis = barKey === 'ybar', xbarAxis = barKey === 'xbar';
    const KEYS: Record<string, string> = { 'area legend': 'area', 'line legend': 'line', 'ybar legend': 'ybar', 'xbar legend': 'xbar', 'single ybar legend': 'ybar', 'single xbar legend': 'xbar', ybar: 'ybar', xbar: 'xbar' };
    const axisKey = KEYS[[...A].reverse().find((o) => KEYS[o.k] && o.v !== 'false')?.k || ''] || 'line';
    // stack plots: every plot on the ones before it
    const stk = get('stack plots');
    if (stk === 'x' || stk === 'y') {
      if (logs[stk]) issue('stacked plots on a logarithmic axis not held');
      if (stk === 'x' && !xbarAxis) issue('stack plots=x without xbar not held');
      if (stk === 'y' && xbarAxis) issue('stack plots=y with xbar not held');
      shape.stack = true;
      const neg = get('stack negative') ?? 'on previous'; // (only ybar stacked and xbar stacked take theirs from the compat level)
      if ((neg === 'by compat' ? (compat >= 1.13 ? 'separate' : 'on previous') : neg) !== 'separate') shape.stackNeg = 'previous';
      const dir = get('stack dir'); if (dir && dir !== 'plus') issue(`stack dir=${dir} not held`);
    }
    let cycle = barKey || has('area cycle list') || has('bar cycle list') ? CYCLE.bar : CYCLE.color;
    const cl = get('cycle list name');
    if (cl) { if (CYCLE[cl]) cycle = CYCLE[cl]; else if (cl !== 'color') issue(`cycle list name=${cl} not held (default colours used)`); }
    const cyl = get('cycle list');
    if (cyl != null) {
      const entries = (/\\\\/.test(cyl) ? cyl.split('\\\\') : splitTop(cyl, ',').map((x) => unbrace(x))).map((x) => x.trim()).filter(Boolean);
      if (entries.length) cycle = entries; else issue('cycle list not read');
    }
    const domainAxis = get('domain'), samplesAxis = get('samples'), ydomAxis = get('y domain');
    let barW: any = 10 / K;
    const bwA = get('bar width');
    // (a bar width without a unit is in the axis' own units from compat 1.7 on: worked out once the axis has its size)
    const barLen = (v: any) => { const n = compat >= 1.07 && !/[a-z\\]/i.test(String(v)) ? numOf(v, expand) : NaN; return isFinite(n) ? { units: n } : lenPx(v); };
    const okLen = (b: any) => isFinite(b) || isFinite(b?.units);
    if (bwA) { const b = barLen(bwA); if (okLen(b)) barW = b; else issue(`bar width=${bwA} not read`); }
    if (barKey) { const g = get(barKey); const gap = g ? lenPx(g) : 2 / K; shape.barGap = isFinite(gap) ? gap : 2 / K; }

    // ----- each plot as a series -----
    let ci = 0;
    const series: any[] = [];
    const legends: { ser: any, p: P }[] = [];
    const DOM = (d: string | null | undefined) => { const q = d ? splitTop(d, ':') : null; return q && q.length === 2 ? [q[0].trim(), q[1].trim()] : null; };
    const src0 = (p: P) => p.src?.type;
    const seriesAt: number[] = []; // series made from the plots before plot k
    for (const p of plots) {
      seriesAt.push(series.length);
      const key = p.src?.type === 'key', idx = ci; if (!p.forget && !key) ci++;
      // option list: cycle entry (no options, or \addplot+), every axis plot, own options, every axis plot post
      const sources: Opt[][] = key ? [p.opts] : [onAxis, p.plus ? parseOpts(cycle[idx % cycle.length], styles) : [], everyPre, p.opts, everyPost];
      const st: Record<string, any> = { color: '#000000', fill: null, width: axisLW ?? 0.4 / K, dash: 'solid', mark: 'none', smooth: false, only: false, bar: !!barKey, across: xbarAxis, domain: DOM(domainAxis), samples: samplesAxis, ydomain: DOM(ydomAxis), opacity: 1, fillOpacity: null, variable: 'x', drawNone: false, markSolid: false, err: {} as Record<string, any>, kept: [] as string[] };
      // what is kept as written goes on the plot's option list again (ser.opts)
      const keep = (k: string, v: string | null) => { if (v == null || balanced(v)) st.kept.push(v == null ? k : `${k}={${expandStyles(v)}}`); else issue(`plot option not held: ${k}=${v}`); };
      const markOpts = (v: string | null) => {
        for (const m of parseOpts(unbrace(v || ''), styles)) {
          const c = m.v == null && isColor(m.k) ? color(m.k) : null;
          if (m.k === 'solid') st.markSolid = true;
          else if (m.k === 'fill' && m.v && typeof color(m.v) === 'string') st.markFill = color(m.v);
          else if (m.k === 'scale' && m.v && +m.v > 0) st.markScale = +m.v;
          else if (m.k === 'mark size' && isFinite(lenPx(m.v))) st.markSize = lenPx(m.v) * K;
          else if (/^(?:draw |fill )?opacity$/.test(m.k) && +(m.v ?? NaN) === 1 && st.opacity === 1 && (st.fillOpacity ?? 1) === 1) continue;
          else if (c && st.only) { st.color = c; st.markFill = c; } // (marks alone: theirs is the plot's colour)
          else keep('mark options', `${m.k}${m.v == null ? '' : `=${m.v}`}`);
        }
      };
      // A directory change belongs only to the option list containing it.
      for (const source of sources) for (let j = 0, dir = ''; j < source.length; j++) {
        const o = source[j];
        const v = o.v; let k = o.k;
        if (/\/\.cd$/.test(k)) { dir = k.slice(0, -4); if (dir && dir !== 'error bars' && dir !== '/pgfplots') issue(`plot option not held: ${k}`); continue; }
        if (dir === 'error bars' || k.startsWith('error bars/')) { errorKey(st.err, k.replace(/^error bars\//, ''), v, keep); continue; }
        if (v == null && isColor(k)) { st.color = color(k); continue; }
        if (v == null && k in WIDTHS) { st.width = WIDTHS[k] / K; continue; }
        if (v == null && dashName(k)) { st.dash = dashName(k); continue; }
        switch (k) {
          case 'color': case 'draw': {
            if (k === 'draw') st.drawGiven = true;
            if (v === 'none') { st.drawNone = true; break; }
            const c = color(v); if (typeof c === 'string') st.color = c; else issue(`${k}=${v} not read`); break;
          }
          case 'fill': { if (v == null) { st.fill = 'same'; break; } if (v === 'none') { st.fill = 'none'; break; } const c = color(v); if (typeof c === 'string') st.fill = c; else issue(`fill=${v} not read`); break; }
          case 'line width': { const w = lenPx(v); if (isFinite(w)) st.width = w; else issue(`line width=${v} not read`); break; }
          case 'mark': st.mark = v === 'none' || v === '' ? 'none' : String(v).trim(); break;
          case 'no marks': case 'no markers': st.mark = 'none'; break;
          case 'only marks': st.only = true; break;
          case 'smooth': st.smooth = true; break;
          case 'sharp plot': st.smooth = false; break;
          case 'domain': { const d = DOM(v); if (d) st.domain = d; else issue(`domain=${v} not read`); break; }
          case 'y domain': { const d = DOM(v); if (d) st.ydomain = d; else issue(`y domain=${v} not read`); break; }
          case 'samples': st.samples = v; break;
          case 'samples y': st.samplesY = v; break;
          case 'variable': st.variable = String(v).replace(/^\\/, '').trim(); break;
          case 'ybar': case 'xbar': st.bar = true; st.across = k === 'xbar'; break;
          case 'area legend': case 'line legend': case 'ybar legend': case 'xbar legend': case 'single ybar legend': case 'single xbar legend': st.key = KEYS[k]; break;
          case 'stack plots': if (v === 'false') st.unstacked = true; else if (v !== stk) issue(`stack plots=${v} on a plot not held`); break;
          case 'nodes near coords ybar stacked configuration': case 'nodes near coords xbar stacked configuration': break; // (what the app writes for a stacked bar's values)
          case 'bar width': { const b = barLen(v); if (okLen(b)) st.barWidth = b; else issue(`bar width=${v} not read`); break; }
          case 'bar shift': { if (v === 'auto') { st.barShift = null; break; } const b = lenPx(v); if (isFinite(b)) st.barShift = b; else issue(`bar shift=${v} not read`); break; }
          case 'opacity': st.opacity = numOf(v, expand); break;
          case 'fill opacity': st.fillOpacity = numOf(v, expand); break;
          case 'draw opacity': case 'line join': case 'line cap': case 'rounded corners': keep(k, v); break;
          case 'mark options': case 'every mark/.append style': case 'every mark/.style': markOpts(v); break;
          case 'mark size': { const m = lenPx(v); if (isFinite(m)) st.markSize = m * K; else issue(`mark size=${v} not read`); break; }
          case 'mark repeat': { const n = numOf(v, expand); if (n >= 1) st.markRepeat = Math.round(n); break; }
          case 'mark phase': { const n = numOf(v, expand); if (n >= 1) st.markPhase = Math.round(n); break; }
          case 'tension': { const n = numOf(v, expand); if (isFinite(n)) st.tension = n; break; }
          case 'const plot': case 'const plot mark left': st.steps = 'left'; break;
          case 'const plot mark right': st.steps = 'right'; break;
          case 'const plot mark mid': st.steps = 'mid'; break;
          case 'ycomb': st.steps = 'stem'; break;
          case 'nodes near coords': if (v == null || v === '') st.values = true; else if (v !== 'false') { keep(k, v); issue(`nodes near coords=${v} not held`); } break;
          case 'nodes near coords align': case 'every node near coord/.append style': case 'every node near coord/.style': case 'legend image post style': keep(k, v); break;
          case 'name path': case 'name path global': st.namePath = unbrace(String(v ?? '')).trim(); break;
          case 'style': sources.push(parseOpts(unbrace(v || ''), styles)); break;
          case 'forget plot': case 'filter discard warning': case 'z buffer': case 'unbounded coords': case 'thin': break;
          case 'surf': st.surf = 'surface'; break;
          case 'mesh': st.surf = 'mesh'; break;
          case 'shader': if (v !== 'faceted' && v !== 'flat') issue(`shader=${v} not held`); break;
          case 'samples at': { const q = v == null ? null : expandItems(expand(unbrace(v))), n = q ? q.map((x) => numOf(x, expand)) : []; if (n.length && n.length <= 2000 && n.every(isFinite)) st.at = n; else issue('samples at not held'); break; }
          case 'restrict x to domain': case 'restrict y to domain': { const d = DOM(v), n = d ? d.map((q) => numOf(q, expand)) : []; if (n.length === 2 && n.every((x) => !isNaN(x))) st.restrict = { ...st.restrict, [k[9]]: n.map((x) => Math.max(-1e30, Math.min(1e30, x))) }; else issue(`${k}=${v} not held`); break; }
          case 'pattern': case 'pattern color': case 'postaction': {
            for (const q of k === 'postaction' ? parseOpts(unbrace(v || ''), styles) : [{ k, v }]) {
              if (q.k === 'pattern' && q.v != null && hatchFill({ name: unbrace(q.v).trim() }, '#000000')) st.hatch = { ...st.hatch, name: unbrace(q.v).trim(), over: k === 'postaction' };
              else if (q.k === 'pattern color' && typeof color(q.v) === 'string') st.hatch = { ...st.hatch, color: color(q.v) };
              else issue(`plot option not held: ${k}=${v}`);
            }
            break;
          }
          case 'trig format plots': if (v === 'rad') st.rad = true; break;
          default:
            if (/^colormap\//.test(k)) { const nm = k.slice(9); if (CMAP[nm]) shape.colormap = CMAP[nm]; else issue(`colormap ${nm} not held`); break; }
            issue(`plot option not held: ${v == null ? k : `${k}=${v}`}`);
        }
      }
      if (st.mark !== 'none' && !isMark(st.mark)) { issue(`mark=${st.mark} drawn as *`); st.mark = '*'; }
      const deg = !(radTrig || st.rad);
      const ser = TD.newSeries({ color: st.color, width: st.width, dash: st.dash, mark: st.mark, legend: '', opacity: isFinite(st.opacity) ? st.opacity : 1 });
      if (st.mark !== 'none' || st.only) {
        const size = (st.markSize ?? 2) * (st.markScale ?? 1);
        if (Math.abs(size - 2) > 1e-6) ser.markSize = +size.toFixed(4);
        if (st.markFill && st.markFill !== st.color) ser.markFill = st.markFill;
        if (st.dash !== 'solid' && !st.markSolid) ser.markDash = true; // (the marks' outline takes the line's dash)
        if (st.markRepeat > 1) { ser.markRepeat = st.markRepeat; if (st.markPhase > 1) ser.markPhase = st.markPhase; }
      } else if (st.markSize != null && Object.keys(st.err).length) ser.markSize = +st.markSize.toFixed(4); // the error bars' caps
      if (st.smooth) { ser.smooth = true; if (st.tension != null) ser.tension = st.tension; }
      if (st.steps) ser.steps = st.steps;
      if (st.values) ser.values = true;
      for (const a of ['x', 'y']) { const v = get(`restrict ${a} to domain`), d = v == null ? null : DOM(v), n = d ? d.map((q) => numOf(q, expand)) : []; if (n.length === 2 && n.every(isFinite) && !st.restrict?.[a]) st.restrict = { ...st.restrict, [a]: n }; else if (v != null && n.length !== 2) issue(`restrict ${a} to domain=${v} not held`); }
      if (st.restrict && !p.three) ser.restrict = st.restrict;
      if (st.at && src0(p) === 'expr') ser.at = st.at;
      if (p.after) { ser.after = p.after; for (const q of TD.pgfAnnot.annotIssues(`\\path (axis cs:0,0) ${p.after};`, compat)) issue(q); }
      if (st.kept.length) ser.opts = st.kept.join(', ');
      if (st.drawNone && !(st.fill && st.fill !== 'none')) { /* an invisible plot */ }
      const domain = st.domain || ['-5', '5'];
      const samples = st.samples != null ? Math.round(numOf(st.samples, expand)) : 25;
      if (!(samples >= 2)) issue(`samples=${st.samples} not read`);
      ser.domain = domain.map((d: string) => { const n = numOf(d, expand); return isFinite(n) ? fmt(n) : d; });
      ser.samples = samples >= 2 ? samples : 25;
      const src = p.src;
      let kind = 'line';
      if (!src) { issue('a plot not read'); continue; }
      if (st.namePath) ser.namePath = st.namePath;
      const fillIn = () => {
        // pgfplots draws bars with the line colour round the fill colour (no fill: outlined); pattern= takes the fill's place
        ser.fill = st.fill === 'same' ? st.color : st.fill || 'none';
        if (st.hatch?.name) { ser.hatch = { name: st.hatch.name, ...(st.hatch.color && st.hatch.color !== '#000000' ? { color: st.hatch.color } : {}) }; if (!st.hatch.over) ser.fill = 'none'; }
        if (st.fillOpacity != null) ser.fillOpacity = st.fillOpacity;
        if (st.drawNone) ser.drawNone = true;
      };
      if (key) {
        // \\addlegendimage: an entry of the legend without a plot
        const pic = st.key || axisKey;
        Object.assign(ser, { kind: 'key', source: 'data', data: '' });
        if (pic !== 'line') { ser.key = pic; ser.mark = 'none'; fillIn(); } else if (st.only) { ser.key = 'scatter'; if (st.mark === 'none') ser.mark = '*'; } else if (st.drawNone) ser.drawNone = true;
        series.push(ser); legends.push({ ser, p });
        continue;
      }
      if (src.type === 'fill') {
        // fill between[of=A and B, soft clip={domain=a:b}, reverse=…]: every fill between plot is fill (the plot's
        // colour, or its fill=), no line unless draw= says so, under the plots (src/domain/plots.ts, fillBetween)
        const fo = parseOpts(src.opts), g = (k: string) => { const f = fo.find((o) => o.k === k); return f ? f.v ?? '' : undefined; };
        const of = /^\s*(.+?)\s+and\s+(.+?)\s*$/.exec(unbrace(g('of') || ''));
        const ref = (nm: string) => (plots.some((q) => q.opts.some((o) => /^name path( global)?$/.test(o.k) && unbrace(String(o.v ?? '')).trim() === nm)) ? nm : pathPts(nm));
        const A = of && ref(of[1].trim()), B = of && ref(of[2].trim());
        if (!A || !B) { issue('fill between: a path it names not read'); continue; }
        let clip: number[] | null = null, clipY: number[] | null = null;
        const sc = g('soft clip');
        if (sc != null) for (const o of parseOpts(unbrace(sc))) {
          const d = DOM(o.v), n = d ? d.map((q) => numOf(q, expand)) : null;
          if ((o.k === 'domain' || o.k === 'domain y') && n && n.every(isFinite)) { if (o.k === 'domain') clip = n; else clipY = n; } else issue(`soft clip ${o.k} not held`);
        }
        const rv = g('reverse');
        for (const o of fo) if (!['of', 'soft clip', 'reverse'].includes(o.k)) issue(`fill between ${o.k} not held`);
        if (rv != null && !['', 'true', 'false', 'auto'].includes(rv)) issue(`fill between reverse=${rv} not held`);
        Object.assign(ser, { kind: 'fill', of: [A, B], clip, clipY, reverse: rv == null || rv === 'auto' ? 'auto' : rv === 'false' ? 'false' : 'true', fill: st.fill && st.fill !== 'same' && st.fill !== 'none' ? st.fill : st.color, stroke: !!st.drawGiven && !st.drawNone, mark: 'none' });
        if (st.fillOpacity != null) ser.fillOpacity = st.fillOpacity;
        series.push(ser); legends.push({ ser, p });
        continue;
      }
      if (p.three) {
        if (src.type === 'expr') {
          const e = pgfExpr(src.text, deg, ['x', 'y'], fx);
          if (e.error) issue(`expression not read: ${e.error}`);
          kind = st.surf || 'surface';
          if (!st.surf) issue('\\addplot3 without surf/mesh drawn as a surface');
          Object.assign(ser, { kind, source: 'expr', expr: e.expr, ydomain: (st.ydomain || domain).map((d: string) => { const n = numOf(d, expand); return isFinite(n) ? fmt(n) : d; }) });
        } else if (src.type === 'param' && src.parts.length === 3) {
          const curve = st.samplesY != null && numOf(st.samplesY, expand) === 0;
          const v = st.variable;
          const E = src.parts.map((q: string) => pgfExpr(q.replace(/\\([xy])(?![A-Za-z@])/g, '$1').replace(new RegExp(`(?<![A-Za-z_])${reEsc(v)}(?![A-Za-z_0-9])`, 'g'), curve ? 't' : 'u').replace(/(?<![A-Za-z_])y(?![A-Za-z_0-9])/g, 'v'), deg, curve ? ['x', 't'] : ['x', 'y', 'u', 'v'], fx));
          // the plot's own evaluator checks them again with its variables
          for (const e of E) if (e.error && !/Unknown name/.test(e.error)) issue(`expression not read: ${e.error}`);
          kind = curve ? 'curve3d' : 'param3d';
          Object.assign(ser, { kind, source: 'expr', expr: E[0].expr, expr2: E[1].expr, expr3: E[2].expr, ydomain: (st.ydomain || domain).map((d: string) => { const n = numOf(d, expand); return isFinite(n) ? fmt(n) : d; }) });
          if (!curve && !st.surf) issue('a parametric \\addplot3 without surf drawn as a surface');
        } else if (src.type === 'coords') {
          const pts = coordList(src.text, 3);
          if (!pts) { issue('coordinates not read'); continue; }
          kind = 'scatter3d';
          if (!st.only) issue('a 3D line through points drawn as points');
          Object.assign(ser, { kind, source: 'data', data: pts.map((q) => q.map(fmt).join(' ')).join('\n'), mark: st.mark === 'none' ? '*' : st.mark });
        } else { issue('an \\addplot3 form not held'); continue; }
        shape.dim = 3;
      } else if (src.type === 'expr') {
        const e = pgfExpr(src.text, deg, ['x'], fx);
        if (e.error) issue(`expression not read: ${e.error}`);
        Object.assign(ser, { source: 'expr', expr: e.expr });
      } else if (src.type === 'param') {
        if (src.parts.length !== 2) { issue('a parametric plot not read'); continue; }
        const v = st.variable;
        const E = src.parts.map((q: string) => pgfExpr(q.replace(new RegExp(`\\\\${reEsc(v)}(?![A-Za-z@])`, 'g'), v).replace(new RegExp(`(?<![A-Za-z_])${reEsc(v)}(?![A-Za-z_0-9])`, 'g'), 't'), deg, ['t'], fx));
        for (const e of E) if (e.error) issue(`expression not read: ${e.error}`);
        kind = 'param';
        Object.assign(ser, { kind, source: 'expr', expr: E[0].expr, expr2: E[1].expr });
      } else {
        const R = src.type === 'coords' ? coordList(src.text, 2, st.err) : tableList(src.opts, src.text, st.err), pts = R;
        if (!pts || !pts.length) { issue(src.type === 'coords' ? 'coordinates not read' : 'table not read'); continue; }
        Object.assign(ser, { source: 'data', data: pts.map((q) => q.map(fmt).join(' ')).join('\n') });
        const by = st.bar && st.across ? 1 : 0, sorted = pts.every((q, k) => !k || q[by] >= pts[k - 1][by]);
        if (!sorted && !st.only) ser.unsorted = true; // drawn in the order given
        ser._pts = pts;
      }
      // the error bars: each way's amounts (fixed, a share of the value, or the data's columns after x and y)
      for (const a of ['y', 'x']) {
        const E = st.err[a];
        if (!E || !E.dir || E.dir === 'none' || p.three) continue;
        if (E.by === 'explicit') { const n = E.cols; if (n) ser[a + 'err'] = { by: n === 2 ? 'data2' : 'data', ...(E.dir !== 'both' ? { dir: E.dir } : {}) }; }
        else if (E.by) ser[a + 'err'] = { by: E.by, v: fmt(E.v), ...(E.dir !== 'both' ? { dir: E.dir } : {}) };
      }
      if (st.err.color) ser.errColor = st.err.color;
      if ((ser.xerr || ser.yerr) && st.dash !== 'solid' && !st.err.solid) ser.errDash = true;
      if (!p.three) {
        if (st.bar) {
          kind = 'bar';
          ser.barWidth = st.barWidth || barW;
          if (st.across) ser.across = true;
          if (st.barShift != null) ser.barShift = st.barShift;
          if (src.type === 'param') issue('bars of a parametric plot not held');
          fillIn();
          if (st.mark !== 'none' && !p.plus) issue('marks on bars not drawn');
          ser.mark = 'none';
        } else if (st.only) {
          kind = 'scatter';
          if (st.mark === 'none') { ser.mark = '*'; }
          if (src.type === 'param') issue('only marks on a parametric plot drawn as a line');
          if (p.closed) issue('\\closedcycle with only marks not held');
        } else if (p.closed) {
          if (src.type === 'param') issue('\\closedcycle of a parametric plot not held');
          else kind = 'area';
          const fc = st.fill === 'same' ? st.color : st.fill;
          if (st.hatch?.name) { ser.hatch = { name: st.hatch.name, ...(st.hatch.color && st.hatch.color !== '#000000' ? { color: st.hatch.color } : {}) }; }
          if (st.hatch?.name && (!st.hatch.over || !fc)) ser.fill = 'none';
          else if (!fc || fc === 'none') issue('\\closedcycle without a fill: drawn filled');
          else ser.fill = fc;
          if (st.fillOpacity != null) ser.fillOpacity = st.fillOpacity;
          if (st.drawNone) ser.drawNone = true;
        } else if ((st.fill && st.fill !== 'none') || st.hatch?.name) issue('a filled plot without \\closedcycle not held');
        if (st.drawNone && kind !== 'area') { if (kind === 'line' || kind === 'bar') ser.drawNone = true; else issue('draw=none not held'); }
        if (st.steps && kind !== 'line' && kind !== 'area') { delete ser.steps; issue('const plot or ycomb with bars or marks alone not held'); }
        if (st.smooth && kind === 'param') ser.smooth = true;
        if (kind === 'param' && st.mark !== 'none') issue('marks on a parametric plot not drawn');
        ser.kind = kind;
        // its picture in the legend, where it isn't its kind's own
        const own = kind === 'bar' ? (ser.across ? 'xbar' : 'ybar') : kind === 'area' ? 'area' : 'line', pic = st.key || (barKey || kind !== 'bar' ? axisKey : own);
        if (pic !== own && kind !== 'scatter') { ser.key = pic; if (kind === 'line') ser.fill = 'none'; }
        if (st.unstacked && shape.stack) ser.unstacked = true;
      }
      delete ser._pts;
      series.push(ser);
      legends.push({ ser, p });
    }
    seriesAt.push(series.length);
    // bar shift on every bar, as beside each other with one gap between them (what the app writes): the gap says it
    const bs = series.filter((q) => q.kind === 'bar');
    if (shape.stack) { for (const q of bs) if (q.barShift === 0) delete q.barShift; } else if (bs.length && bs.every((q) => q.barShift != null && Math.abs(q.barWidth - bs[0].barWidth) < 0.02)) {
      const gap = bs.length > 1 ? bs[1].barShift - bs[0].barShift - bs[0].barWidth : 0;
      if (bs.every((q, k) => Math.abs(q.barShift - (k - (bs.length - 1) / 2) * (q.barWidth + gap)) < 0.05)) { if (bs.length > 1 && Math.abs(gap) > 0.02) shape.barGap = gap; else delete shape.barGap; for (const q of bs) delete q.barShift; }
    }
    shape.series = series;
    if (barKey && !has(`${barKey === 'ybar' ? 'x' : 'y'}tick align`) && !has('tick align') && !(shape.stack && get(barKey) === '')) kept.unshift(`${barKey === 'ybar' ? 'x' : 'y'}tick align=outside`); // ybar's own
    if (kept.length) shape.opts = kept.join(', ');
    if (unread || series.length < plots.length) shape.pgfUnread = true;
    // legend entries: \legend{…} / legend entries go to the plots in order (forget plot ones skipped); an empty
    // entry is no entry
    const live = legends.filter((q) => !q.p.forget);
    if (legendList) legendList.forEach((t, k) => { if (live[k] && t) live[k].ser.legend = t; });
    if (legendList && legendList.length > live.length && plots.length > series.length) issue('more legend entries than plots'); // (pgfplots leaves the rest out)
    shape.series = series.filter((q) => q.kind !== 'key' || q.legend);

    // the colour map's ends, held while they are the heights' (a surface's own)
    if (!series.some((q) => q.kind === 'surface' || q.kind === 'mesh')) for (const [k, to] of [['point meta min', 'cmin'], ['point meta max', 'cmax']]) { const v = get(k); if (v != null) { const n = numOf(v, expand); if (isFinite(n)) shape[to] = n; } }
    else for (const [k, e] of [['point meta min', 'zmin'], ['point meta max', 'zmax']]) { const v = get(k); if (v != null && !(Math.abs(numOf(v, expand) - numOf(String(shape[e] ?? ''), expand)) < 1e-3)) issue(`${k}=${v} not held`); }

    // ----- ticks at the data -----
    for (const a of ['x', 'y']) if (shape[a + 'tick'] === 'data') {
      const v = new Set<number>();
      for (const ser of series) if (ser.source === 'data') for (const line of String(ser.data).split('\n')) { const q = line.split(/\s+/).map(Number); if (isFinite(q[a === 'x' ? 0 : 1])) v.add(q[a === 'x' ? 0 : 1]); }
      shape[a + 'tick'] = [...v].sort((p, q) => p - q);
    }

    // ----- size and place -----
    const W0 = 240 / K, H0 = 207 / K;
    const wo = get('width'), ho = get('height');
    let W = wo ? lenPx(wo) : NaN, H = ho ? lenPx(ho) : NaN;
    if (wo && !isFinite(W)) issue(`width=${wo} not read`);
    if (ho && !isFinite(H)) issue(`height=${ho} not read`);
    // one of them given: pgfplots scales the other by the default ratio
    if (isFinite(W) && !isFinite(H)) H = (W * H0) / W0;
    else if (!isFinite(W) && isFinite(H)) W = (H * W0) / H0;
    else if (!isFinite(W)) { W = W0; H = H0; }
    // pgfplots takes 45pt off both for the tick labels and axis labels, unless scale only axis
    const only = has('scale only axis') && get('scale only axis') !== 'false';
    shape.w = only ? W : W - 45 / K; shape.h = only ? H : H - 45 / K;
    // (scale: the box after that, its texts as they were)
    for (const [k, d] of [['scale', 'wh'], ['x post scale', 'w'], ['y post scale', 'h']]) { const v = get(k); if (v == null || v === '') continue; const n = numOf(v, expand); if (n > 0) for (const q of d) shape[q] *= n; else issue(`${k}=${v} not read`); }
    if (!(shape.w > 10 && shape.h > 10)) { issue('axis too small to draw'); shape.w = Math.max(shape.w, 40); shape.h = Math.max(shape.h, 40); }
    // x=…, y=… unit lengths, axis equal image: the box follows the limits
    const L0 = () => plotLimits(shape);
    for (const a of ['x', 'y']) {
      const q = asked[a], given = (e: string) => String(shape[a + e] ?? '').trim() !== '';
      if (!q || shape.dim === 3 || !(q.abs != null || q.only || given('min') || given('max'))) continue;
      shape['enlarge' + a.toUpperCase()] = 0;
      const L = L0(), log = !!shape[a + 'log'], u = (v: number) => (log ? Math.log10(v) : v), back = (v: number) => (log ? 10 ** v : v);
      const lo = u(L[a + 'min']), hi = u(L[a + 'max']), d = q.abs != null ? q.abs : q.n * (hi - lo);
      if (q.abs != null && log) { issue(`enlarge ${a} limits by a length on a logarithmic axis not held`); continue; }
      shape[a + 'min'] = fmt(back(q.only === 'max' ? lo : lo - d)); shape[a + 'max'] = fmt(back(q.only === 'min' ? hi : hi + d));
    }
    // (pgfplots' every non boxed … axis turns enlargement off for that direction only: a hidden boxed one keeps its 10%
    // on each automatic limit, written as limits)
    if (shape.axisLines !== 'box' && !plain && shape.dim !== 3 && enl == null && lineNone.length < 2) {
      const L = L0();
      if (!L.cleared) for (const a of lineNone) {
        if (get(`enlarge ${a} limits`) != null) continue;
        const sp = L[a + 'max'] - L[a + 'min'], auto = (e: string) => shape[a + e] == null || String(shape[a + e]).trim() === '';
        const lo = auto('min') ? L[a + 'min'] - 0.1 * sp : null, hi = auto('max') ? L[a + 'max'] + 0.1 * sp : null;
        if (lo != null) shape[a + 'min'] = fmt(lo);
        if (hi != null) shape[a + 'max'] = fmt(hi);
      }
    }
    const ux = get('x'), uy = get('y');
    if ((ux || uy) && shape.dim !== 3) {
      const L = L0();
      if (ux) { const u = lenPx(ux, 'cm'); if (isFinite(u)) shape.w = u * (L.xmax - L.xmin); else issue(`x=${ux} not read`); }
      if (uy) { const u = lenPx(uy, 'cm'); if (isFinite(u)) shape.h = u * (L.ymax - L.ymin); else issue(`y=${uy} not read`); }
    }
    if (series.some((q) => q.barWidth?.units != null)) {
      const L = L0();
      for (const q of series) if (q.barWidth?.units != null) {
        const a = q.across ? 'y' : 'x';
        if (shape[a + 'log']) issue('a bar width in units of a logarithmic axis not held');
        q.barWidth = Math.max(0.1, (q.barWidth.units * (q.across ? shape.h : shape.w)) / (L[a + 'max'] - L[a + 'min'])) || 10 / K;
      }
    }
    // axis equal, axis equal image, unit vector ratio(*)=rx ry: the units in that ratio (pgfplots.scaling.code.tex),
    // the longer one shortened. With keep size (axis equal; unit vector ratio unless both limits of the direction are
    // declared) the box stays and that direction's limits widen: half each side when both are automatic, all on the
    // automatic side when one is, half each side when both are declared; else the box shrinks.
    {
      let ratio: number[] | null = null, keep: 'yes' | 'no' | 'auto' = 'auto';
      if (has('axis equal') && get('axis equal') !== 'false') { ratio = [1, 1]; keep = 'yes'; }
      if (has('axis equal image') && get('axis equal image') !== 'false') { ratio = [1, 1]; keep = 'no'; }
      for (const k of ['unit vector ratio', 'unit vector ratio*']) {
        const v = get(k);
        if (v == null) continue;
        const r = unbrace(v).trim().split(/\s+/).map((q) => numOf(q, expand));
        if (!(r.length >= 2 && r[0] > 0 && r[1] > 0)) { if (unbrace(v).trim()) issue(`${k}=${v} not read`); ratio = null; continue; }
        ratio = r; keep = k.endsWith('*') ? 'no' : 'auto';
      }
      if (ratio && shape.dim === 3) issue('unit vector ratio in 3D not held');
      else if (ratio) {
        const L = L0(), sx = L.xmax - L.xmin, sy = L.ymax - L.ymin;
        const k = Math.min(shape.w / (sx * ratio[0]), shape.h / (sy * ratio[1]));
        const ux = k * ratio[0], uy = k * ratio[1];
        const a = shape.w / sx > ux * (1 + 1e-9) ? 'x' : shape.h / sy > uy * (1 + 1e-9) ? 'y' : null;
        if (a) {
          const declared = (e: string) => shape[a + e] != null && String(shape[a + e]).trim() !== '';
          const both = declared('min') && declared('max');
          if (keep === 'no' || (keep === 'auto' && both)) { if (a === 'x') shape.w = ux * sx; else shape.h = uy * sy; }
          else {
            const lo = L[a + 'min'], hi = L[a + 'max'], want = (a === 'x' ? shape.w / ux : shape.h / uy) - (hi - lo);
            const dmin = declared('min'), dmax = declared('max');
            const [nlo, nhi] = dmin && !dmax ? [lo, hi + want] : dmax && !dmin ? [lo - want, hi] : [lo - want / 2, hi + want / 2];
            shape[a + 'min'] = fmt(nlo); shape[a + 'max'] = fmt(nhi);
          }
        }
      }
    }
    // xtick distance=d: every multiple of d within the limits
    for (const a of ['x', 'y']) {
      const dv = get(a + 'tick distance');
      if (dv == null || has(a + 'tick')) continue;
      const d = numOf(dv, expand), L = L0();
      if (!(d > 0) || (L[a + 'max'] - L[a + 'min']) / d > 200) { issue(`${a}tick distance=${dv} not read`); continue; }
      const out: number[] = [];
      for (let v = Math.ceil(L[a + 'min'] / d - 1e-9) * d, n = 0; v <= L[a + 'max'] + d * 1e-9 && n <= 201; v += d, n++) out.push(+v.toPrecision(12));
      shape[a + 'tick'] = out;
    }
    // labels without ticks of their own: pgfplots hands them to the ticks it finds, from the one before the axis' start
    for (const a of ['x', 'y'] as const) if (Array.isArray(shape[a + 'ticklabels']) && shape[a + 'tick'] == null) {
      const L = L0(), T = axisTicks(shape, a, L[a + 'min'], L[a + 'max'], a === 'x' ? shape.w : shape.h, 4), d = T[1] - T[0];
      if (shape[a + 'log'] || !(d > 0)) { issue(`${a}ticklabels without ${a}tick not held`); continue; }
      const out: number[] = [];
      for (let v = (Math.trunc(L[a + 'min'] / d + 1e-9) - 1) * d, n = 0; v <= L[a + 'max'] + d * 1e-9 && n < 1000; v += d, n++) out.push(+v.toPrecision(12));
      shape[a + 'tick'] = out;
    }
    // at= and anchor= place the axis box (default: its south west corner at the origin)
    let at = { x: 0, y: 0 };
    const atv = get('at');
    if (atv) {
      const t = unbrace(atv).replace(/^\(([\s\S]*)\)$/, '$1').trim();
      const c = helpers.coord ? helpers.coord(t) : null;
      if (c && isFinite(c.x) && isFinite(c.y)) at = c; else issue(`at=${atv} not read`);
    }
    const anc = (get('anchor') || 'south west').trim();
    const AN: Record<string, [number, number]> = { 'south west': [0, 1], 'south east': [1, 1], 'north west': [0, 0], 'north east': [1, 0], south: [0.5, 1], north: [0.5, 0], west: [0, 0.5], east: [1, 0.5], center: [0.5, 0.5] };
    let fr = AN[anc];
    if (!fr) { issue(`anchor=${anc} placed as south west`); fr = AN['south west']; }
    shape.x = at.x - fr[0] * shape.w; shape.y = at.y - fr[1] * shape.h;
    // xshift= and yshift= move the axis
    for (const [k, d] of [['xshift', 'x'], ['yshift', 'y']]) {
      const v = get(k);
      if (v == null) continue;
      const n = lenPx(v);
      if (isFinite(n)) shape[d] += d === 'x' ? n : -n; else issue(`${k}=${v} not read`);
    }
    if (shape.dim === 3) shape.enlarge = has('enlargelimits') ? en : 0.1; // 3D: only z, automatically

    const nm = get('name');
    if (nm) shape.name = unbrace(nm).trim();
    // the compat level's label places: before 1.3 (pgfplots' 'default', no compat set) xlabel and ylabel absolute (the
    // export, at compat=1.18, writes them out)
    const labelled = !!(shape.xlabel && !shape.hideX) || !!(shape.ylabel && !shape.hideY);
    // (a middle axis' labels are at its ends at every level since; the app's own plots put them past the tips)
    if (shape.dim !== 3 && labelled) { if (compat < 1.03) shape.labelCompat = 'pre1.3'; else if (shape.axisLines === 'middle' && !plain) shape.labelCompat = 'pre1.8'; }
    for (const a of ['x', 'y']) if (sym[a]) {
      shape[a + 'sym'] = sym[a];
    }
    // ----- TikZ drawing in the axis -----
    if (annots.length || series.some((q) => q.after)) {
      if (shape.dim === 3) { if (annots.some((a) => !/^\\label/.test(a.code)) || series.some((q) => q.after)) issue('TikZ drawing in a 3D axis not drawn'); }
      else {
        // a statement in pgfplots' internal units or in lengths from the box' corner is not drawn here
        const held = annots.filter((a) => {
          const w = TD.pgfAnnot.annotIssues(a.code, compat) as string[];
          for (const q of w) issue(q);
          return !w.some((q) => /^(plain coordinates|a point in lengths|a 3D point|a circle's radius|an arc's radius|a radius in axis units)/.test(q));
        });
        shape.annot = held.map((a) => ({ at: seriesAt[a.at] ?? series.length, code: a.code }));
        const all = [...held.map((a) => a.code), ...series.map((q) => q.after || '')].join('\n');
        if (!shape.annot.length) delete shape.annot;
        shape.annotDefs = TD.pgfAnnot.annotDefs(all, helpers.ctx || { styles });
        if (get('clip') === 'false' || get('clip mode') === 'individual') shape.annotClip = false;
        const L = plotLimits(shape);
        // no data and a limit not given: pgfplots clears the axis, its drawing too
        if (L.cleared) issue('TikZ drawing in an axis with no data (pgfplots clears it)');
        // (in lower case: what the importer could not place does not stop the axis' preview)
        // (the code goes out as written: a path's name, a named point and a node without words draw nothing)
        else for (const w of TD.pgfAnnot.annotShapes(shape, L).issues) if (!/^(?:options the shapes do not hold: name path( global)?$|a named point\b|empty node$)/i.test(String(w))) issue(`in the axis: ${String(w).replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/layout not evaluated/g, 'layout not worked out')}`);
      }
    }
    return { shape, issues };

    // ----- data readers -----
    // a straight \path[name path=n] (axis cs:…) -- (axis cs:…) … in the axis: its points
    function pathPts(nm: string): number[][] | null {
      for (const a of annots) {
        const m = /^\\(?:path|draw)\s*\[([^\]]*)\]\s*([\s\S]*?);?\s*$/.exec(a.code);
        if (!m || !parseOpts(m[1]).some((o) => /^name path( global)?$/.test(o.k) && unbrace(String(o.v ?? '')).trim() === nm)) continue;
        const pts: number[][] = [];
        for (const q of m[2].split(/\s*--\s*/)) {
          const c = /^\(\s*(axis cs\s*:)?([^()]*)\)$/.exec(q.trim());
          if (!c || (!c[1] && compat < 1.11)) return null;
          const v = splitTop(c[2], ',').map((x) => numOf(x, expand));
          if (v.length !== 2 || !v.every(isFinite)) return null;
          pts.push(v);
        }
        return pts.length >= 2 ? pts : null;
      }
      return null;
    }
    function coordList(text: string, n: number, err: Record<string, any> = {}): number[][] | null {
      const out: number[][] = [], amounts: { p: number[], m: number[] }[] = [];
      const t = expand(text), nums = (g: string) => splitTop(g, ',').map((x) => numOf(x, (v: string) => v));
      let two = false, any = false;
      // (x,y) and what may follow it: [meta], +- (ex,ey), or += (ex,ey) and -= (ex,ey)
      for (const m of t.matchAll(/\(([^()]*(?:\([^()]*\)[^()]*)*)\)((?:\s*\[[^\]]*\])?)((?:\s*(?:\+-|\+=|-=)\s*\([^()]*\)(?:\s*\[[^\]]*\])?)*)/g)) {
        const q = splitTop(m[1], ',').map((x, k) => (k < 2 && sym['xy'[k]] ? symAt('xy'[k], x) : numOf(x, (v: string) => v)));
        if (m[2].trim()) issue('point meta not held');
        if (q.length < n || !q.slice(0, n).every((x) => isFinite(x))) { if (/nan|inf/i.test(m[1])) continue; return null; }
        out.push(q.slice(0, n));
        const A = { p: [0, 0], m: [0, 0] };
        for (const e of m[3].matchAll(/(\+-|\+=|-=)\s*\(([^()]*)\)/g)) {
          const v = nums(e[2]); if (!v.slice(0, 2).every(isFinite) || v.length < 2) return null;
          any = true;
          if (e[1] !== '-=') A.p = v; if (e[1] !== '+=') A.m = v;
          if (e[1] !== '+-') two = true;
        }
        amounts.push(A);
      }
      if (any && n === 2) addErrors(out, amounts.map((A) => A), err, two);
      return out;
    }
    // the bars' amounts as columns after x and y (y's first), for the ways whose bars are read from the data
    function addErrors(rows: number[][], amounts: { p: number[], m: number[] }[], err: Record<string, any>, two: boolean) {
      for (const [a, k] of [['y', 1], ['x', 0]] as const) {
        const E = err[a];
        if (!E || E.by !== 'explicit') continue;
        E.cols = two ? 2 : 1;
        rows.forEach((q, i) => { q.push(amounts[i].p[k]); if (two) q.push(amounts[i].m[k]); });
      }
    }
    // error bars/<key>: y dir, y explicit, y fixed, y fixed relative, error bar style …
    function errorKey(E: Record<string, any>, k: string, v: string | null, keep: (k: string, v: string | null) => void) {
      const m = /^([xy]) (dir|explicit|explicit relative|fixed|fixed relative)$/.exec(k);
      if (m) {
        const e = (E[m[1]] ||= {});
        if (m[2] === 'dir') e.dir = v;
        else if (m[2] === 'explicit') e.by = 'explicit';
        else if (m[2] === 'fixed' || m[2] === 'fixed relative') { const n = numOf(v, expand); if (isFinite(n)) { e.by = m[2] === 'fixed' ? 'fixed' : 'percent'; e.v = m[2] === 'fixed' ? n : n * 100; } else issue(`error bars: ${k}=${v} not read`); }
        else issue(`error bars: ${k} not held`);
        return;
      }
      if (/^[z] /.test(k)) { issue(`error bars: ${k} not held`); return; }
      if (k === 'error bar style' && v) {
        const extra: string[] = [];
        for (const item of parseOpts(unbrace(v))) {
          const ink = item.v == null ? item.k : item.k === 'draw' || item.k === 'color' ? item.v : '';
          if (item.k === 'solid') E.solid = true;
          else if (ink && isColor(ink)) E.color = color(ink);
          else extra.push(held(item));
        }
        if (extra.length) keep('error bars/' + k, extra.join(', '));
        return;
      }
      keep(`error bars/${k}`, v);
    }
    function tableList(optText: string, text: string, err: Record<string, any> = {}): number[][] | null {
      const o = parseOpts(optText);
      const g = (k: string) => { const f = o.find((q) => q.k === k); return f ? f.v : undefined; };
      let rows = String(text);
      const rs = g('row sep');
      rows = rs && /\\\\/.test(rs) ? rows.replace(/\\\\/g, '\n') : rows.replace(/\\\\/g, '\n');
      const sep = g('col sep');
      const split = (l: string) => (sep === 'comma' ? l.split(',') : sep === 'semicolon' ? l.split(';') : sep === '&' || sep === 'ampersand' ? l.split('&') : l.trim().split(/\s+/)).map((x) => x.trim());
      const lines = rows.split('\n').map((l) => l.trim()).filter(Boolean).map(split);
      if (!lines.length) return null;
      const header = g('header') === 'false' || lines[0].every((x) => isFinite(+x)) ? null : lines.shift()!;
      const col = (key: string, idxKey: string, def: number) => {
        const nm = g(key), ix = g(idxKey);
        if (ix != null) return +ix;
        if (nm != null) {
          const mm = /^\\thisrow\{([^}]*)\}$/.exec(nm.trim());
          const name = mm ? mm[1] : nm.trim();
          if (header && header.includes(name)) return header.indexOf(name);
          if (/^\d+$/.test(name)) return +name;
          issue(`table column ${nm} not read`); return -1;
        }
        return def;
      };
      const ERR = /^([xy]) error(?: (plus|minus))?( index| expr)?$/;
      for (const q of o) if (!['x', 'y', 'x index', 'y index', 'x expr', 'y expr', 'row sep', 'col sep', 'header', 'trim cells', 'format', 'search path', 'comment chars', 'skip first n', 'meta', 'meta index'].includes(q.k) && !ERR.test(q.k)) issue(`table option not held: ${q.k}`);
      const skip = g('skip first n'); if (skip != null) issue('table option not held: skip first n');
      // a column: by name or place, or worked out for each line from \thisrow{name}, \thisrowno{n}, \coordindex and \lineno
      const reader = (key: string, def: number, a: 'x' | 'y' | null): ((l: string[], row: number) => number) | null => {
        const ex = g(`${key} expr`);
        if (ex != null) {
          const src = expand(ex);
          return (l, row) => {
            let bad = false;
            const t = src.replace(/\\thisrow\s*\{([^}]*)\}/g, (_m: string, nm: string) => { const c = header ? header.indexOf(nm.trim()) : +nm; if (!(c >= 0)) bad = true; return `(${l[c] ?? 'nan'})`; })
              .replace(/\\thisrowno\s*\{(\d+)\}/g, (_m: string, c: string) => `(${l[+c] ?? 'nan'})`).replace(/\\(?:coordindex|lineno)(?![A-Za-z])/g, String(row));
            return bad ? NaN : numOf(pgfExpr(t, !radTrig, [], (v) => v).expr, (v: string) => v);
          };
        }
        const c = col(key, `${key} index`, def);
        return c < 0 ? null : (l) => (a && sym[a] ? symAt(a, l[c] ?? '') : /^\s*$/.test(l[c] ?? '') ? NaN : +l[c]);
      };
      const X = reader('x', 0, 'x'), Y = reader('y', 1, 'y');
      if (!X || !Y) return null;
      const errs: Record<string, ((l: string[], row: number) => number) | null> = {};
      for (const a of ['x', 'y']) if (err[a]?.by === 'explicit') for (const w of ['', ' plus', ' minus']) {
        const key = `${a} error${w}`;
        if (g(key) != null || g(`${key} index`) != null || g(`${key} expr`) != null) errs[a + w] = reader(key, -1, null);
      }
      const two = Object.keys(errs).some((k) => / /.test(k)), out: number[][] = [], amounts: { p: number[], m: number[] }[] = [];
      for (const [row, l] of lines.entries()) {
        const x = X(l, row), y = Y(l, row), E = (k: string) => { const v = (errs[k] ?? errs[k[0]])?.(l, row); return v != null && isFinite(v) ? v : 0; };
        if (isFinite(x) && isFinite(y)) { out.push([x, y]); amounts.push({ p: [E('x plus'), E('y plus')], m: [E('x minus'), E('y minus')] }); } else if (!/nan|inf/i.test(l.join(' '))) return null;
      }
      if (Object.keys(errs).length) addErrors(out, amounts, err, two);
      return out;
    }
  }

  // ---------- \begin{groupplot} ----------
  // pgfplots' groupplots library (tikzlibrarypgfplots.groupplots.code.tex): each \nextgroupplot[…] an axis with the
  // group's options then its own, named '<group name> c<column>r<row>'; c1r1's box south west at the origin, the
  // next in a row at the east of the one before plus horizontal sep (anchor west), a later row's under the one above
  // less vertical sep (anchor north); xlabels at / xticklabels at = edge bottom and ylabels at / yticklabels at = edge
  // left leave the labels on the outer cells only. Always kept as code (the plots its preview).
  function fromGroup(optStr: string, body: string, helpers: Record<string, any> = {}) {
    const issues: string[] = [];
    const issue = (m: string) => { if (!issues.includes(m)) issues.push(m); };
    const lenPx = (v: any) => { const n = helpers.len ? helpers.len(docLengths(v, helpers.styles), 'cm') : NaN; return isFinite(n) ? n : NaN; };
    let G: Record<string, string> = {};
    const own: string[] = [];
    for (const raw of splitTop(optStr, ',')) {
      const t = raw.trim();
      if (!t) continue;
      const eq = splitTop(t, '='), k = eq[0].trim().replace(/\s+/g, ' ');
      if (k === 'group style' && eq.length > 1) { for (const o of parseOpts(unbrace(eq.slice(1).join('=')))) G[o.k.replace(/^\/pgfplots\/group\//, '')] = o.v ?? ''; continue; }
      own.push(t);
    }
    const desc = (k: string, a: string) => { const d = G[`${a} descriptions at`]; return G[k] ?? d ?? 'all'; };
    const size = /^\s*(\d+)\s+by\s+(\d+)\s*$/.exec(G['group size'] || '1 by 1');
    const whole = (k: string, v: number) => (/^\s*\d+\s*$/.test(G[k] ?? '') ? +G[k] : v);
    const cols = Math.max(1, whole('columns', size ? +size[1] : 1)), rows = Math.max(1, whole('rows', size ? +size[2] : 1)), each = G['every plot/.style'] ?? G['every plot/.append style'] ?? '';
    if (!size) issue(`group size=${G['group size']} not read`);
    let hsep = G['horizontal sep'] != null ? lenPx(G['horizontal sep']) : PX, vsep = G['vertical sep'] != null ? lenPx(G['vertical sep']) : PX;
    if (!isFinite(hsep) || !isFinite(vsep)) issue('horizontal sep or vertical sep not read');
    if (!isFinite(hsep)) hsep = PX;
    if (!isFinite(vsep)) vsep = PX;
    const name = (G['group name'] ?? 'group').trim();
    for (const k of Object.keys(G)) if (!['group size', 'horizontal sep', 'vertical sep', 'group name', 'xlabels at', 'ylabels at', 'xticklabels at', 'yticklabels at', 'x descriptions at', 'y descriptions at', 'every plot/.style', 'every plot/.append style', 'columns', 'rows'].includes(k)) issue(`group style ${k} not held`);
    const at = { x: desc('xlabels at', 'x'), xt: desc('xticklabels at', 'x'), y: desc('ylabels at', 'y'), yt: desc('yticklabels at', 'y') };
    for (const [k, v] of Object.entries(at)) if (!['all', 'edge bottom', 'edge left'].includes(v)) issue(`${k} at=${v} not held`);
    // the cells
    const parts: { opt: string, body: string }[] = [];
    const re = /\\nextgroupplot\b/g;
    let m: RegExpExecArray | null, prev: { opt: string, start: number } | null = null;
    const close = (end: number) => { if (prev) parts.push({ opt: prev.opt, body: body.slice(prev.start, end) }); };
    while ((m = re.exec(body))) {
      // (a \nextgroupplot inside braces is some other code's)
      let d = 0; for (let k = 0; k < m.index; k++) { if (body[k] === '\\') { k++; continue; } if (body[k] === '{') d++; else if (body[k] === '}') d--; }
      if (d) continue;
      close(m.index);
      let k = m.index + m[0].length; while (/\s/.test(body[k])) k++;
      let opt = '';
      if (body[k] === '[') { const e = matchClose(body, k); if (e < 0) return null; opt = body.slice(k + 1, e); k = e + 1; }
      prev = { opt, start: k };
    }
    close(body.length);
    if (!parts.length) return null;
    // past the group's size \nextgroupplot only warns: what follows goes on in the last one
    if (parts.length > cols * rows) { const last = parts[cols * rows - 1]; last.body += parts.slice(cols * rows).map((p) => p.body).join('\n'); }
    const shapes: any[] = [], grid: any[][] = [];
    parts.slice(0, cols * rows).forEach((p, k) => {
      const c = (k % cols) + 1, r = Math.floor(k / cols) + 1;
      const hide: string[] = [];
      if (at.x === 'edge bottom' && r < rows) hide.push('xlabel={}');
      if (at.xt === 'edge bottom' && r < rows) hide.push('xticklabels={}');
      if (at.y === 'edge left' && c > 1) hide.push('ylabel={}');
      if (at.yt === 'edge left' && c > 1) hide.push('yticklabels={}');
      const R = fromAxis('axis', [...own, each, ...hide, p.opt].filter(Boolean).join(','), p.body, helpers);
      if (!R) { issue(`cell c${c}r${r} not read`); return; }
      for (const w of R.issues) issue(`c${c}r${r}: ${w}`);
      const q = R.shape;
      q.name = `${name} c${c}r${r}`;
      // (the first is where its own at= puts it)
      if (r === 1 && c === 1) { /* as read */ }
      else if (r === 1) { const L = grid[1]?.[c - 1]; if (!L) return; q.x = L.x + L.w + hsep; q.y = L.y + L.h / 2 - q.h / 2; }
      else { const U = grid[r - 1]?.[c]; if (!U) return; q.x = U.x + U.w / 2 - q.w / 2; q.y = U.y + U.h + vsep; }
      (grid[r] ||= [])[c] = q;
      shapes.push(q);
    });
    return { shape: null, shapes, issues, group: G['group name'] ? name : 'panels' };
  }

  // ---------- \pgfplotsset and the document ----------
  // \pgfplotsset{…} keeps its keys with the picture's styles (so a picture's own ends with it): name/.style and
  // /.append style as pgfplots styles ('pgfplots:' + name), compat= as the compat level, every other key, in order, as
  // settings every axis reads before its own options
  function pgfplotsset(styles: Map<string, string>, arg: string) {
    const m = /^\s*\{([\s\S]*)\}\s*;?\s*$/.exec(arg);
    if (!m) return;
    let dir = '/pgfplots';
    const keep: string[] = [];
    for (const raw of splitTop(m[1], ',')) {
      const x = raw.trim();
      if (!x) continue;
      const eq = splitTop(x, '=');
      let k = eq[0].trim().replace(/\s+/g, ' ');
      const v = eq.length > 1 ? eq.slice(1).join('=').trim() : null;
      if (k.endsWith('/.cd')) { dir = k.slice(0, -4) || '/'; continue; }
      if (!k.startsWith('/')) k = `${dir}/${k}`;
      // /pgf/number format/… changes the tick labels: kept, so the axis reports it; TikZ's own keys are not the axis'
      if (k.startsWith('/pgf/')) { keep.push(v == null ? k : `${k}=${v}`); continue; }
      if (!k.startsWith('/pgfplots/')) continue;
      k = k.slice('/pgfplots/'.length);
      const sm = /^(.+?)\/\.(style|append style|prefix style)$/.exec(k);
      if (sm) {
        const nm = 'pgfplots:' + sm[1].trim(), body = v == null ? '' : unbrace(v), old = styles.get(nm) || '';
        styles.set(nm, sm[2] === 'style' ? body : sm[2] === 'append style' ? [old, body].filter(Boolean).join(',') : [body, old].filter(Boolean).join(','));
        continue;
      }
      if (/\/\./.test(k)) continue; // /.code, /.style n args …: not read
      if (k === 'compat') { styles.set(COMPAT, unbrace(v || '')); continue; }
      keep.push(v == null ? k : `${k}=${v}`);
    }
    if (keep.length) styles.set(SETTINGS, [styles.get(SETTINGS), ...keep].filter(Boolean).join(','));
  }
  // \pgfmathdeclarefunction{name}{n}{\pgfmathparse{…#1…}} as declare function would have it, and a picture's own
  // declare function: what every axis after it may call. Gives back the functions' names.
  function declareFunctions(styles: Map<string, string>, arg: string, code = false): string[] {
    let add = arg;
    if (code) {
      const m = /^\*?\s*\{\s*([A-Za-z]\w*)\s*\}\s*\{\s*([0-9])\s*\}\s*\{\s*\\pgfmathparse\s*\{([\s\S]*)\}\s*\}\s*$/.exec(arg.trim());
      if (!m) return [];
      const nm = (k: string) => '\\tdarg' + 'ABCDEFGHI'[+k - 1];
      add = `${m[1]}(${'123456789'.slice(0, +m[2]).split('').map(nm).join(',')})=${m[3].replace(/#([1-9])/g, (_a, k) => nm(k) + ' ')}`;
    }
    styles.set(FUNCTIONS, [styles.get(FUNCTIONS), add].filter(Boolean).join(';'));
    return [...add.matchAll(/(?:^|;)\s*([A-Za-z]\w*)\s*\(/g)].map((m) => m[1]);
  }
  // A document: no compat set is pgfplots' 'default'; \textwidth (= \linewidth = \columnwidth = \hsize) is the one
  // column of article, report, book and standalone without geometry: min(paper width − 2in, 345 / 360 / 390pt at
  // 10 / 11 / 12pt) (size1x.clo)
  function documentStart(styles: Map<string, string>, src: string) {
    const dc = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(src);
    if (!dc) return;
    styles.set(COMPAT, 'default');
    const o = (dc[1] || '').split(',').map((q) => q.trim());
    // (geometry, fullpage and the like, or the preamble's own \textwidth: not worked out)
    if (!/^(article|report|book|standalone)$/.test(dc[2].trim()) || o.includes('twocolumn') || /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(geometry|fullpage|a4wide|a4|typearea|vmargin|savetrees)\b/.test(src)
      || /\\(setlength|addtolength)\s*\{?\s*\\(textwidth|linewidth|columnwidth|hsize)\b|\\(textwidth|hsize)\s*=|\\twocolumn\b/.test(src)) return;
    const size = o.includes('11pt') ? 360 : o.includes('12pt') ? 390 : 345;
    if (o.includes('landscape')) return;
    const mm = 72.27 / 25.4, paper = o.includes('a4paper') ? 210 * mm : o.includes('a5paper') ? 148 * mm : o.includes('b5paper') ? 176 * mm : o.includes('executivepaper') ? 7.25 * 72.27 : 8.5 * 72.27;
    // (\@settopoint: whole points)
    styles.set(TEXTWIDTH, String(Math.min(Math.floor(paper - 144.54), size)));
  }
  // lengths of the document written in (pgfplots' \axisdefaultwidth and \axisdefaultheight are 240pt and 207pt)
  function docLengths(v: any, styles?: Map<string, string>) {
    let t = String(v ?? '').replace(/\\axisdefaultwidth(?![A-Za-z@])/g, '240pt').replace(/\\axisdefaultheight(?![A-Za-z@])/g, '207pt');
    const tw = styles?.get(TEXTWIDTH);
    if (tw) t = t.replace(/(\d|\.)\s*\\(?:textwidth|linewidth|columnwidth|hsize)(?![A-Za-z@])/g, `$1*${tw}pt`).replace(/\\(?:textwidth|linewidth|columnwidth|hsize)(?![A-Za-z@])/g, `${tw}pt`);
    return t;
  }

  TD.pgfplotsImport = { fromAxis, fromGroup, pgfplotsset, declareFunctions, documentStart, pgfExpr: (src: string, deg = true, vars = ['x']) => pgfExpr(src, deg, vars, (v) => v) };
})();
