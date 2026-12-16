import { runtime as TD } from '../runtime';
import { pgfPieSvg, pgfPieSamples, pgfPieTikz } from './pgfpie';
import { annotShapes, shapesSvg } from './pgfplots-annot';
import { layoutCache } from './layout-cache';
import { PALETTES, paletteOf, tint } from './palettes';
import { hatchFill, MARKS, markSvg, dashOf, linePath, errorEnds, errorPath, hasErrors, errCols, stepped, logTicks, logMinor, minorTicks, tickScale, printNumber, axisLook, readOpts, balanced, type PartStyle, type AxisLook, type NumberFormat } from './plot-parts';
import { applySheet, releaseSeries, readSheet, type Sheet } from './plot-data';
import { panelGrid, nextPanel, type PanelGrid } from './panels';
// Plots (2D + 3D, exported as pgfplots) and pie charts (exported as plain TikZ, or as pgf-pie's \pie: src/domain/pgfpie.ts).
const T = TD.TYPES;
const { r2, esc } = TD.util;
const PX = TD.PX_PER_CM, K = TD.PT_PER_PX;
const f = TD.fmt;
const f4 = (n: any) => { const v = Math.round(n * 10000) / 10000; return Object.is(v, -0) ? '0' : String(v); };

// =====================================================================
// Expression parser: pgfmath-compatible subset, compiled to JS and re-emitted as
// fully parenthesised pgfmath (trig in radians via deg()/rad()).
// =====================================================================
const FUNCS: Record<string, any> = {
  sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1, sinh: 1, cosh: 1, tanh: 1, exp: 1, ln: 1, log10: 1, log2: 1,
  sqrt: 1, abs: 1, floor: 1, ceil: 1, round: 1, sign: 1, min: 2, max: 2, pow: 2, mod: 2,
};
const JSF: Record<string, any> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, log10: Math.log10, log2: Math.log2,
  sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign,
  min: Math.min, max: Math.max, pow: Math.pow, mod: (a: any, b: any) => a % b,
};
function tokenize(src: any) {
  const out = [];
  const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|(\*\*|[-+*/^(),]))/y;
  let i = 0;
  src = String(src);
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`Unexpected “${src.slice(i).trim()[0]}”`);
    i = re.lastIndex;
    if (m[1]) out.push({ t: 'num', v: parseFloat(m[1]) });
    else if (m[2]) out.push({ t: 'id', v: m[2] });
    else out.push({ t: 'op', v: m[3] === '**' ? '^' : m[3] });
  }
  return out;
}
function parseExpr(src: any, vars: any) {
  const tk = tokenize(src);
  let p = 0;
  const peek = () => tk[p], next = () => tk[p++];
  const isOp = (v: any) => tk[p] && tk[p].t === 'op' && tk[p].v === v;
  const expect = (v: any) => { if (!isOp(v)) throw new Error(`Expected “${v}”`); p++; };
  function expr() : any {
    let a: any = term();
    while (isOp('+') || isOp('-')) { const op = next().v; a = { t: 'bin', op, a, b: term() }; }
    return a;
  }
  function term() : any {
    let a: any = unary();
    while (isOp('*') || isOp('/')) { const op = next().v; a = { t: 'bin', op, a, b: unary() }; }
    return a;
  }
  function unary() : any {
    if (isOp('-')) { p++; return { t: 'neg', a: unary() }; }
    if (isOp('+')) { p++; return unary(); }
    return power();
  }
  function power() : any {
    const a: any = atom();
    if (isOp('^')) { p++; return { t: 'bin', op: '^', a, b: unary() }; }
    return a;
  }
  function atom() : any {
    const k = next();
    if (!k) throw new Error('Unexpected end of expression');
    if (k.t === 'num') return { t: 'num', v: k.v };
    if (k.t === 'op' && k.v === '(') { const e: any = expr(); expect(')'); return e; }
    if (k.t === 'id') {
      if (FUNCS[k.v]) {
        expect('(');
        const args = [expr()];
        while (isOp(',')) { p++; args.push(expr()); }
        expect(')');
        if (args.length !== FUNCS[k.v]) throw new Error(`${k.v}() takes ${FUNCS[k.v]} argument(s)`);
        return { t: 'call', f: k.v, args };
      }
      if (k.v === 'pi' || k.v === 'e') return { t: 'const', v: k.v };
      if (vars.includes(k.v)) return { t: 'var', v: k.v };
      throw new Error(`Unknown name “${k.v}” (use ${vars.join(', ') || 'numbers'}, pi, e, sin, cos, exp, ln, sqrt, …)`);
    }
    throw new Error(`Unexpected “${k.v}”`);
  }
  const ast = expr();
  if (p < tk.length) throw new Error(`Unexpected “${tk[p].v}”`);
  return ast;
}
function compile(ast: any) {
  switch (ast.t) {
    case 'num': return () => ast.v;
    case 'const': { const v = ast.v === 'pi' ? Math.PI : Math.E; return () => v; }
    case 'var': return ast.v === 'x' ? (x: any) => x : (x: any, y: any) => y;
    case 'neg': { const a = compile(ast.a); return (x: any, y: any) => -a(x, y); }
    case 'call': { const fn = JSF[ast.f], as = ast.args.map(compile); return as.length === 1 ? (x: any, y: any) => fn(as[0](x, y)) : (x: any, y: any) => fn(as[0](x, y), as[1](x, y)); }
    case 'bin': {
      const a = compile(ast.a), b = compile(ast.b);
      switch (ast.op) {
        case '+': return (x: any, y: any) => a(x, y) + b(x, y);
        case '-': return (x: any, y: any) => a(x, y) - b(x, y);
        case '*': return (x: any, y: any) => a(x, y) * b(x, y);
        case '/': return (x: any, y: any) => a(x, y) / b(x, y);
        case '^': return (x: any, y: any) => Math.pow(a(x, y), b(x, y));
      }
    }
  }
  throw new Error('bad expression');
}
function toPgf(ast: any) : any {
  switch (ast.t) {
    case 'num': return String(ast.v);
    case 'const': return ast.v;
    case 'var': return ast.v;
    case 'neg': return `(-${toPgf(ast.a)})`;
    case 'call': {
      const a = ast.args.map(toPgf);
      if (['sin', 'cos', 'tan'].includes(ast.f)) return `${ast.f}(deg(${a[0]}))`;
      if (['asin', 'acos', 'atan'].includes(ast.f)) return `rad(${ast.f}(${a[0]}))`;
      return `${ast.f}(${a.join(',')})`;
    }
    case 'bin': return ast.op === '^' ? `(${toPgf(ast.a)})^(${toPgf(ast.b)})` : `(${toPgf(ast.a)}${ast.op}${toPgf(ast.b)})`;
  }
  return '';
}
const exprCache = new Map();
function getExpr(src: any, vars: any) {
  const key = vars.join(',') + '|' + src;
  if (!exprCache.has(key)) {
    try { const ast = parseExpr(src, vars); exprCache.set(key, { fn: compile(ast), pgf: toPgf(ast) }); }
    catch (e: any) { exprCache.set(key, { error: e.message }); }
  }
  return exprCache.get(key);
}
TD.getExpr = getExpr;
const num = (src: any, fb: any) => { const e = getExpr(String(src ?? ''), []); return e.fn ? e.fn(0, 0) : fb; };
TD.evalNumber = num;

// =====================================================================
// helpers
// =====================================================================
function niceStep(span: any, n: any) {
  const raw = span / Math.max(1, n);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
}
function ticks(min: any, max: any, n: any) {
  if (!(max > min) || !isFinite(min) || !isFinite(max)) return [];
  const st = niceStep(max - min, n);
  if (!(st > 0) || !isFinite(st)) return [];
  const out = [];
  // at most 1000 ticks, and stop if the step no longer moves v (a span far below v's precision)
  for (let v = Math.ceil(min / st - 1e-9) * st; v <= max + st * 1e-9 && out.length < 1000; v += st) {
    out.push(+v.toPrecision(12));
    if (v + st === v) break;
  }
  return out;
}
// pgfplots' own automatic ticks (pgfplotsticks.code.tex): about one per 35pt of axis (max space between ticks), at
// least 4 tried (try min ticks), the step's
// mantissa rounded to 1, 2, 5 or 10, and more tried while fewer than two would show
function pgfTicks(min: any, max: any, lenPt: any, space = 35, least = 4) {
  if (!(max > min) || !isFinite(min) || !isFinite(max)) return [];
  for (let want = Math.max(least, Math.trunc(lenPt / space) + 1), tries = 0; tries < 15; want++, tries++) {
    const raw = (max - min) / (want - 1), e = Math.floor(Math.log10(raw)), m = raw / Math.pow(10, e);
    const st = (m < 1.5 ? 1 : m < 2 ? 2 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * Math.pow(10, e);
    const out = [];
    for (let v = Math.ceil(min / st - 1e-9) * st; v <= max + st * 1e-9 && out.length < 1000; v += st) out.push(+v.toPrecision(12));
    if (out.length >= 2) return out;
  }
  return ticks(min, max, 4);
}
// an axis' ticks: the plot's own list (pgfplots' xtick={…}, those within the limits), pgfplots' automatic ones for
// a plot read from pgfplots code (s.pgfAuto) and for a logarithmic axis, else the app's
function axisTicks(s: any, a: any, min: any, max: any, lenPx: any, n: any) {
  const own = s[a + 'tick'], log = isLog(s, a);
  if (Array.isArray(own)) { const e = (max - min) * 1e-9; return own.filter((v: any) => isFinite(v) && (log ? v >= min * (1 - 1e-9) && v <= max * (1 + 1e-9) : v >= min - e && v <= max + e)); }
  const look = axisLook(s.opts);
  if (log) return logTicks(Math.log10(min), Math.log10(max), lenPx * K, look.tickSpace).exps.map((e) => +(10 ** e).toPrecision(12));
  return s.pgfAuto ? pgfTicks(min, max, lenPx * K, look.tickSpace, look.tryTicks) : ticks(min, max, n);
}
const tickTex = (v: any, F?: NumberFormat) => `$${printNumber(v, F)}$`;
/** A 2D axis drawn in powers of 10 (pgfplots' xmode=log, ymode=log). */
const isLog = (s: any, a: string) => s.dim !== 3 && !!s[a + 'log'];
/** The power of 10 taken out of an axis' tick numbers (pgfplots' scaled ticks), 0 for none. */
function scaleOf(s: any, a: 'x' | 'y', L: any) {
  return isLog(s, a) || s[a + 'sym'] || s[a + 'ticklabels'] || s[a + 'ticklabelsNone'] || !axisLook(s.opts).scaled[a] ? 0 : tickScale(L[a + 'min'], L[a + 'max']);
}
// a tick's label: the plot's own (pgfplots' xticklabels={…}, in the ticks' order), the symbol at that place (symbolic x
// coords), a power of 10 on a logarithmic axis, or the number, less the axis' power of 10
function tickLabel(s: any, a: string, v: any, scale = 0) {
  const look = s.opts && (a === 'x' || a === 'y') ? axisLook(s.opts) : null, F = look?.numbers[a as 'x' | 'y'].num;
  const own = s[a + 'ticklabels'];
  if (Array.isArray(own)) { const list = s[a + 'tick'], k = Array.isArray(list) ? list.indexOf(v) : -1; return k >= 0 ? own[k] ?? '' : ''; }
  const L = s[a + 'sym'];
  if (L) return s.pgfAuto || Number.isInteger(+(+v).toFixed(9)) ? L[Math.floor(+v + 0.5 + 1e-9)] ?? '' : ''; // (pgfplots rounds a tick between two symbols up)
  if (isLog(s, a) && !look?.logPlain) return `$10^{${printNumber(+Math.log10(v).toPrecision(12), F)}}$`;
  const n = scale ? +(v / 10 ** scale).toPrecision(12) : v, round = look?.around[a as 'x' | 'y'];
  if (!round) return tickTex(n, F);
  const text = round.join(''), math = (text.match(/(?<!\\)\$/g) || []).length % 2 === 0 && /\$/.test(round[0]); // (inside the text's own $…$)
  return round[0] + (math ? printNumber(n, F) : tickTex(n, F)) + round[1];
}

const CMAPS: Record<string, any> = {
  hot: [[0, 0, 255], [255, 255, 0], [255, 165, 0], [255, 0, 0]],
  viridis: [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]],
  jet: [[0, 0, 128], [0, 0, 255], [0, 255, 255], [255, 255, 0], [255, 0, 0], [128, 0, 0]],
  cool: [[0, 255, 255], [255, 0, 255]],
  gray: [[0, 0, 0], [255, 255, 255]],
};
TD.CMAPS = CMAPS;
// (a map of the file's own, s.cmap, is its colours, evenly spaced)
const mapOf = (s: any) => (Array.isArray(s.cmap) && s.cmap.length > 1 ? s.cmap : s.colormap);
function cmap(name: any, t: any) {
  const m = Array.isArray(name) ? name : CMAPS[name] || CMAPS.hot;
  t = Math.max(0, Math.min(1, isFinite(t) ? t : 0)) * (m.length - 1);
  const i = Math.min(m.length - 2, Math.floor(t)), u = t - i;
  const c = m[i].map((v: any, k: any) => Math.round(v + (m[i + 1][k] - v) * u));
  return '#' + c.map((v: any) => v.toString(16).padStart(2, '0')).join('');
}
const cmapTikz = (name: any) => `colormap={tdmap}{${(Array.isArray(name) ? name : CMAPS[name] || CMAPS.hot).map((c: any, i: any) => `rgb255(${i}cm)=(${c.join(',')})`).join('; ')}}`;

function parseData(txt: any, cols: any) {
  const out = [];
  for (const line of String(txt || '').split('\n')) {
    const t = line.trim().split(/[\s,;]+/).map(Number);
    if (t.length >= cols && t.slice(0, cols).every(isFinite)) out.push(t.slice(0, cols));
  }
  return out;
}

// each line's numbers (NaN for what isn't one), where it has an x and a y
function dataRows(txt: any) {
  const out: number[][] = [];
  for (const line of String(txt || '').split('\n')) {
    const row = line.trim().split(/[\s,;]+/).map((v) => (v === '' ? NaN : Number(v)));
    if (row.length >= 2 && isFinite(row[0]) && isFinite(row[1])) out.push(row);
  }
  return out;
}

const KINDS2 = [['line', 'Line  y = f(x)'], ['scatter', 'Scatter / points'], ['area', 'Area'], ['bar', 'Bar'], ['contour', 'Contour'], ['heatmap', 'Heatmap'],
  ['ineq', 'Inequality  y < f(x)'], ['between', 'Region  f(x) < y < g(x)'], ['xofy', 'x = f(y)'], ['param', 'Parametric (x(t), y(t))'], ['polar', 'Polar  r(θ)'],
  ['implicit', 'Implicit  F(x, y) = 0'], ['fill', 'Fill between two series'], ['key', 'Legend entry only'], ['vectors', 'Vectors'], ['field', 'Vector field'], ['phase', 'Phase portrait']];
// curve-like kinds sampled over one parameter; field-like kinds over an x–y box
const CURVE_KINDS = ['ineq', 'between', 'xofy', 'param', 'polar'], BOX_KINDS = ['implicit', 'field', 'phase'];
const KIND_DEF: Record<string, any> = {
  ineq: { expr: 'sin(x)', rel: '<', domain: ['-5', '5'], samples: 100 },
  between: { expr: 'sin(x)', expr2: 'x/3', domain: ['-3', '3'], samples: 100 },
  xofy: { expr: 'y^2/4', domain: ['-4', '4'], samples: 80 },
  param: { expr: 'cos(3*t)', expr2: 'sin(2*t)', domain: ['0', '2*pi'], samples: 200 },
  polar: { expr: '1+cos(t)', domain: ['0', '2*pi'], samples: 200 },
  implicit: { expr: 'x^2 + y^2 = 4', domain: ['-3', '3'], ydomain: ['-3', '3'], samples: 80 },
  field: { expr: '-y', expr2: 'x', domain: ['-3', '3'], ydomain: ['-3', '3'], samples: 11 },
  phase: { expr: 'y', expr2: '-sin(x) - 0.3*y', domain: ['-4', '4'], ydomain: ['-3', '3'], samples: 7 },
  vectors: { data: '2 1\n-1 2\n1 -2 1.5 0.5' },
  param3d: { expr: '(2 + cos(v))*cos(u)', expr2: '(2 + cos(v))*sin(u)', expr3: 'sin(v)', domain: ['0', '2*pi'], ydomain: ['0', '2*pi'], samples: 25 },
  curve3d: { expr: 'cos(t)', expr2: 'sin(t)', expr3: 't/(2*pi)', domain: ['0', '4*pi'], samples: 200 },
};
const KINDS3 = [['surface', 'Surface'], ['mesh', 'Mesh'], ['param3d', 'Parametric surface'], ['curve3d', 'Space curve'], ['scatter3d', 'Scatter 3D']];
const PARAM3 = ['param3d', 'curve3d'];
const GRID_KINDS = ['contour', 'heatmap', 'surface', 'mesh'];
const usesExprOnly = (k: any) => GRID_KINDS.includes(k) || CURVE_KINDS.includes(k) || BOX_KINDS.includes(k) || PARAM3.includes(k);
const usesDataOnly = (k: any) => k === 'scatter3d' || k === 'vectors';
// plot variables ("a = 2, b = 0.5") are substituted into every expression and domain
function withVars(ser: any, vars: any) {
  const defs = [];
  for (const part of String(vars || '').split(/[,;\n]+/)) {
    const m = /^\s*([A-Za-z]\w*)\s*=\s*(.+?)\s*$/.exec(part);
    if (m && !/^(x|y|t|e|pi|theta)$/.test(m[1])) defs.push([m[1], m[2]]);
  }
  if (!defs.length) return ser;
  const vals: any[] = [];
  for (const [k, v] of defs) vals.push([k, num(sub(v, vals), NaN)]);
  function sub(src: any, list: any) {
    let out = String(src ?? '');
    for (const [k, v] of list) if (isFinite(v)) out = out.replace(new RegExp(`(?<![A-Za-z_0-9])${k}(?![A-Za-z_0-9(])`, 'g'), `(${v})`);
    return out;
  }
  return { ...ser, expr: sub(ser.expr, vals), expr2: sub(ser.expr2, vals), expr3: sub(ser.expr3, vals), domain: (ser.domain || []).map((d: any) => sub(d, vals)), ydomain: (ser.ydomain || []).map((d: any) => sub(d, vals)) };
}
/** The colours a plot's series take in turn: its palette's (src/domain/palettes.ts), else the app's own. */
const seriesColours = (s: any): string[] => paletteOf(s.palette)?.colours ?? SERIES_COLORS;
/** A plot's series in a palette's colours ('' is the app's own), in their order; their fills and marks follow. */
function recolour(s: any, key: string) {
  if (paletteOf(key)) s.palette = key; else delete s.palette;
  const list = seriesColours(s);
  let n = 0;
  for (const ser of s.series) {
    if (GRID_KINDS.includes(ser.kind) || ser.kind === 'key') continue;
    const c = list[n++ % list.length], was = ser.color;
    for (const k of ['fill', 'markFill', 'errColor']) if (ser[k] && ser[k] !== 'none') ser[k] = ser[k] === was || ser.kind === 'fill' || k === 'errColor' ? c : k === 'markFill' ? c : tint(c, 0.3);
    ser.color = c;
  }
}
const SERIES_COLORS = ['#1e5bd6', '#d62728', '#2ca02c', '#ff7f0e', '#9467bd', '#8c564b', '#e377c2'];

// Evaluate a series to concrete geometry (memoised).
const serCache = new Map();
function evalSeries(ser: any) {
  const key = JSON.stringify([ser.kind, ser.source, ser.expr, ser.expr2, ser.expr3, ser.data, ser.domain, ser.ydomain, ser.samples, ser.levels, ser.xerr, ser.yerr, ser.unsorted, ser.at, ser.restrict, ser.across]);
  if (serCache.has(key)) return serCache.get(key);
  if (serCache.size > 200) serCache.clear();
  let r;
  try { r = restricted(evalSeriesRaw(ser), ser.restrict); } catch (e: any) { r = { error: e.message }; }
  serCache.set(key, r);
  return r;
}
// restrict x to domain / restrict y to domain: the points outside are no points (a line is lifted over them)
function restricted(r: any, to: { x?: number[]; y?: number[] } | undefined) {
  if (!to || !r.pts) return r;
  const ok = (p: number[]) => (!to.x || (p[0] >= to.x[0] && p[0] <= to.x[1])) && (!to.y || (p[1] >= to.y[0] && p[1] <= to.y[1])), gone = [NaN, NaN];
  return { ...r, pts: r.pts.map((p: number[]) => (ok(p) ? p : gone)) };
}
function domainOf(ser: any, k: any) {
  const d = ser[k] || ['-5', '5'];
  const a = num(d[0], NaN), b = num(d[1], NaN);
  if (!isFinite(a) || !isFinite(b) || a === b) throw new Error('Invalid domain');
  return [Math.min(a, b), Math.max(a, b)];
}
function evalSeriesRaw(ser: any) {
  const k = ser.kind;
  const N = Math.max(2, Math.min(k === 'heatmap' || k === 'contour' ? 120 : 400, Math.round(ser.samples || 25)));
  if (k === 'fill' || k === 'key') return {}; // pgfplots' fill between: drawn from the paths it names (fillBetween); a legend's own entry has nothing to draw
  if (k === 'scatter3d') return { pts3: parseData(ser.data, 3) };
  if (k === 'vectors') { // "x y" = from the origin, "x y u v" = from (x, y)
    const vecs = [];
    for (const line of String(ser.data || '').split('\n')) {
      const t = line.trim().split(/[\s,;()]+/).filter(Boolean).map(Number);
      if (t.length >= 4 && t.slice(0, 4).every(isFinite)) vecs.push(t.slice(0, 4));
      else if (t.length >= 2 && t.slice(0, 2).every(isFinite)) vecs.push([0, 0, t[0], t[1]]);
    }
    return { vecs, arrows: true };
  }
  // rename a parameter (t, θ, y) to x so one-variable expressions compile as f(x)
  const rn = (src: any, from: any) => (from ? String(src || '').replace(new RegExp(`(?<![A-Za-z_0-9])(${from})(?![A-Za-z_0-9])`, 'g'), 'x') : String(src || ''));
  if (PARAM3.includes(k)) { // (x, y, z) of t, or of u and v (compiled with u, v renamed to x, y)
    const ren = (src: any) => (k === 'curve3d' ? rn(src, 't') : String(src || '').replace(/(?<![A-Za-z_0-9])([uv])(?![A-Za-z_0-9])/g, (m, c) => (c === 'u' ? 'x' : 'y')));
    const vars = k === 'curve3d' ? ['x'] : ['x', 'y'];
    const E = [ser.expr, ser.expr2, ser.expr3].map((src) => getExpr(ren(src), vars));
    const bad = E.findIndex((e) => e.error);
    if (bad >= 0) return { error: `${'xyz'[bad]}: ${E[bad].error}` };
    const [a, b] = domainOf(ser, 'domain');
    const pgf = E.map((e) => e.pgf);
    if (k === 'curve3d') {
      const n = Math.max(2, Math.min(800, Math.round(ser.samples || 200)));
      const curve3 = [];
      for (let i = 0; i < n; i++) { const t = a + ((b - a) * i) / (n - 1); curve3.push(E.map((e) => e.fn(t, 0))); }
      return { curve3, domain: [a, b], pgf3: pgf };
    }
    const [c, d] = domainOf(ser, 'ydomain');
    const n = Math.max(2, Math.min(80, Math.round(ser.samples || 25)));
    const grid3 = [];
    for (let j = 0; j < n; j++) { const v = c + ((d - c) * j) / (n - 1); const row = []; for (let i = 0; i < n; i++) { const u = a + ((b - a) * i) / (n - 1); row.push(E.map((e) => e.fn(u, v))); } grid3.push(row); }
    return { grid3, domain: [a, b], ydomain: [c, d], pgf3: pgf, samples: n };
  }
  if (CURVE_KINDS.includes(k)) {
    const [a, b] = domainOf(ser, 'domain');
    const v1 = k === 'param' || k === 'polar' ? 'theta|θ|t' : k === 'xofy' ? 'y' : null;
    const e = getExpr(rn(ser.expr, v1), ['x']);
    if (e.error) return { error: e.error };
    let e2 = null;
    if (k === 'param' || k === 'between') { e2 = getExpr(rn(ser.expr2, v1), ['x']); if (e2.error) return { error: 'Second function: ' + e2.error }; }
    const pts = [], pts2 = [];
    for (let i = 0; i < N; i++) {
      const t = a + ((b - a) * i) / (N - 1);
      if (k === 'param') pts.push([e.fn(t, 0), e2.fn(t, 0)]);
      else if (k === 'polar') { const r = e.fn(t, 0); pts.push([r * Math.cos(t), r * Math.sin(t)]); }
      else if (k === 'xofy') pts.push([e.fn(t, 0), t]);
      else { pts.push([t, e.fn(t, 0)]); if (e2) pts2.push([t, e2.fn(t, 0)]); }
    }
    return { pts, pts2: e2 && k === 'between' ? pts2 : undefined, domain: [a, b] };
  }
  if (BOX_KINDS.includes(k)) {
    const [a, b] = domainOf(ser, 'domain'), [c, d] = domainOf(ser, 'ydomain');
    const box = [a, b, c, d];
    if (k === 'implicit') {
      let src = String(ser.expr || '');
      if (src.includes('=')) { const [l, r] = src.split('='); src = `(${l}) - (${r || 0})`; }
      const e = getExpr(src, ['x', 'y']);
      if (e.error) return { error: e.error };
      const n = Math.max(8, Math.min(200, Math.round(ser.samples || 80)));
      const xs = [], ys: any[] = [], z = [];
      for (let i = 0; i < n; i++) xs.push(a + ((b - a) * i) / (n - 1));
      for (let j = 0; j < n; j++) ys.push(c + ((d - c) * j) / (n - 1));
      for (let j = 0; j < n; j++) z.push(xs.map((x) => e.fn(x, ys[j])));
      return { lines: contour(xs, ys, z, 0, 0, 1, [0]), box };
    }
    const P = getExpr(ser.expr, ['x', 'y']), Q = getExpr(ser.expr2, ['x', 'y']);
    if (P.error) return { error: P.error };
    if (Q.error) return { error: 'Second function: ' + Q.error };
    const n = Math.max(2, Math.min(40, Math.round(ser.samples || 10)));
    const cx = (b - a) / n, cy = (d - c) / n;
    if (k === 'field') { // arrows at cell centres, longest = 0.9 cell
      const raw = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = a + cx * (i + 0.5), y = c + cy * (j + 0.5), u = P.fn(x, y), v = Q.fn(x, y);
        if (isFinite(u) && isFinite(v)) raw.push([x, y, u, v]);
      }
      const m = Math.max(1e-12, ...raw.map((q) => Math.hypot(q[2] / cx, q[3] / cy)));
      const kf = 0.9 / m;
      return { vecs: raw.map(([x, y, u, v]) => [x - (u * kf) / 2, y - (v * kf) / 2, u * kf, v * kf]), arrows: true, box };
    }
    // phase portrait: trajectories through a grid of seeds (RK4 on the unit-speed flow, in cell units)
    const F = (x: any, y: any) => { const u = P.fn(x, y) / cx, v = Q.fn(x, y) / cy, l = Math.hypot(u, v); return l > 1e-12 && isFinite(l) ? [(u / l) * cx, (v / l) * cy] : null; };
    const h = 0.08, steps = 18, lines = [], heads = [];
    const inside = (x: any, y: any) => x >= a && x <= b && y >= c && y <= d;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x0 = a + cx * (i + 0.5), y0 = c + cy * (j + 0.5);
      const run = (dir: any) => {
        const out = [];
        let x = x0, y = y0;
        for (let st = 0; st < steps; st++) {
          const k1 = F(x, y); if (!k1) break;
          const k2 = F(x + (dir * h * k1[0]) / 2, y + (dir * h * k1[1]) / 2); if (!k2) break;
          const k3 = F(x + (dir * h * k2[0]) / 2, y + (dir * h * k2[1]) / 2); if (!k3) break;
          const k4 = F(x + dir * h * k3[0], y + dir * h * k3[1]); if (!k4) break;
          x += (dir * h * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])) / 6; y += (dir * h * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])) / 6;
          if (!inside(x, y)) break;
          out.push([x, y]);
        }
        return out;
      };
      const back = run(-1).reverse(), fwd = run(1);
      const pts = [...back, [x0, y0], ...fwd];
      if (pts.length < 2) continue;
      lines.push({ pts });
      const d0 = F(x0, y0);
      if (d0) heads.push([x0, y0, d0[0] * 1e-3, d0[1] * 1e-3]);
    }
    return { lines, vecs: heads, arrows: true, headsOnly: true, box };
  }
  const fromExpr = usesExprOnly(k) || (ser.source !== 'data' && !usesDataOnly(k));
  const errors = hasErrors(ser), ends = (x: number, y: number, row: number[]) => errorEnds(ser, x, y, row, (v) => num(v, NaN));
  if (!fromExpr) {
    // in x order, unless the points are drawn as they are listed (ser.unsorted: a closed curve, a path back and forth)
    const rows = dataRows(ser.data);
    if (k !== 'scatter' && !ser.unsorted) { const p = isAcross(ser) ? 1 : 0; rows.sort((a, b) => a[p] - b[p]); }
    return { pts: rows.map((q) => [q[0], q[1]]), rows, errs: errors ? rows.map((q) => ends(q[0], q[1], q)) : undefined };
  }
  const vars = GRID_KINDS.includes(k) ? ['x', 'y'] : ['x'];
  const e = getExpr(ser.expr, vars);
  if (e.error) return { error: e.error };
  const [a, b] = domainOf(ser, 'domain');
  if (!GRID_KINDS.includes(k)) {
    const pts = [];
    const at: number[] | null = Array.isArray(ser.at) && ser.at.length ? ser.at : null; // (samples at={…}: these x values)
    for (let i = 0; i < (at ? at.length : N); i++) { const x = at ? at[i] : a + ((b - a) * i) / (N - 1); pts.push([x, e.fn(x, 0)]); }
    return { pts, domain: [a, b], pgf: e.pgf, errs: errors ? pts.map((q) => ends(q[0], q[1], [])) : undefined };
  }
  const [c, d] = domainOf(ser, 'ydomain');
  if (k === 'heatmap') { // cell centres
    const xs = [], ys: any[] = [], z = [];
    for (let i = 0; i < N; i++) xs.push(a + ((b - a) * (i + 0.5)) / N);
    for (let j = 0; j < N; j++) ys.push(c + ((d - c) * (j + 0.5)) / N);
    for (let j = 0; j < N; j++) z.push(xs.map((x) => e.fn(x, ys[j])));
    return { xs, ys, z, domain: [a, b], ydomain: [c, d], pgf: e.pgf, ...zRange(z) };
  }
  const xs = [], ys: any[] = [], z = [];
  for (let i = 0; i < N; i++) xs.push(a + ((b - a) * i) / (N - 1));
  for (let j = 0; j < N; j++) ys.push(c + ((d - c) * j) / (N - 1));
  for (let j = 0; j < N; j++) z.push(xs.map((x) => e.fn(x, ys[j])));
  const res: Record<string, any> = { xs, ys, z, domain: [a, b], ydomain: [c, d], pgf: e.pgf, ...zRange(z) };
  if (k === 'contour') res.lines = contour(xs, ys, z, res.zmin, res.zmax, Math.max(1, Math.round(ser.levels || 8)));
  return res;
}
function zRange(z: any) {
  let zmin = Infinity, zmax = -Infinity;
  for (const row of z) for (const v of row) if (isFinite(v)) { zmin = Math.min(zmin, v); zmax = Math.max(zmax, v); }
  if (!isFinite(zmin)) { zmin = 0; zmax = 1; }
  return { zmin, zmax };
}

// Marching squares -> polylines per level.
function contour(xs: any, ys: any, z: any, zmin: any, zmax: any, L: any, levels?: any) {
  const out = [];
  const levs = levels || Array.from<any, any>({ length: L }, (_, i) => zmin + ((zmax - zmin) * (i + 1)) / (L + 1));
  for (let l = 1; l <= levs.length; l++) {
    const lev = levs[l - 1];
    const segs = [];
    for (let j = 0; j < ys.length - 1; j++) {
      for (let i = 0; i < xs.length - 1; i++) {
        const v = [z[j][i], z[j][i + 1], z[j + 1][i + 1], z[j + 1][i]];
        const P = [[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]];
        const cr = [];
        for (let e = 0; e < 4; e++) {
          const a = v[e], b = v[(e + 1) % 4];
          if (!isFinite(a) || !isFinite(b)) continue;
          if ((a < lev) !== (b < lev)) {
            const t = (lev - a) / (b - a), p = P[e], q = P[(e + 1) % 4];
            cr.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
          }
        }
        if (cr.length === 2) segs.push(cr);
        else if (cr.length === 4) { segs.push([cr[0], cr[1]]); segs.push([cr[2], cr[3]]); }
      }
    }
    // chain segments into polylines
    const k = (p: any) => p[0].toFixed(9) + ',' + p[1].toFixed(9);
    const adj = new Map();
    segs.forEach((s, i) => { for (const p of s) { const kk = k(p); if (!adj.has(kk)) adj.set(kk, []); adj.get(kk).push(i); } });
    const used = new Array(segs.length).fill(false);
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      const line = [segs[i][0], segs[i][1]];
      for (const dir of [1, 0]) {
        for (;;) {
          const end = dir ? line[line.length - 1] : line[0];
          const nb = (adj.get(k(end)) || []).find((j: any) => !used[j]);
          if (nb == null) break;
          used[nb] = true;
          const s = segs[nb], nxt = k(s[0]) === k(end) ? s[1] : s[0];
          if (dir) line.push(nxt); else line.unshift(nxt);
        }
      }
      out.push({ level: lev, t: l / (L + 1), pts: line });
    }
  }
  return out;
}

// bars whose values run across, from a place on the y axis (pgfplots' xbar): their data is "value place"
const isAcross = (q: any) => q.kind === 'bar' && !!q.across;
const STACKED = ['line', 'scatter', 'area', 'bar'];
/** The way a plot's series stand on each other (pgfplots' stack plots): 0 along x, 1 up y, null when they don't. */
const stackWay = (s: any) => (s.stack && s.dim !== 3 ? (s.series.some(isAcross) ? 0 : 1) : null);
// Each series on the ones before it, point by point in their order. Negative values stack down from 0 on their own,
// unless s.stackNeg is 'previous'. r.base: where each point stands; r.raw: the points as they were given.
function stackSeries(s: any, ev: any[]) {
  const k = stackWay(s);
  if (k == null) return ev;
  const up: number[] = [], down: number[] = [];
  let first = true;
  return ev.map((r: any, i: number) => {
    const ser = s.series[i];
    if (!STACKED.includes(ser.kind) || ser.unstacked || r.error || !r.pts) return r;
    const base: number[] = [], pts = r.pts.map((p: number[], j: number) => {
      const v = p[k], side = v < 0 && s.stackNeg !== 'previous' ? down : up, b = side[j] || 0;
      base[j] = b;
      if (!isFinite(v)) return p;
      side[j] = b + v;
      const q = [p[0], p[1]]; q[k] = b + v;
      return q;
    });
    const errs = r.errs?.map((q: any, j: number) => ({ x: k === 0 ? q.x.map((v: number) => v + base[j]) : q.x, y: k === 1 ? q.y.map((v: number) => v + base[j]) : q.y }));
    const out = { ...r, pts, errs, base, raw: r.pts, first };
    first = false;
    return out;
  });
}

/** Stands a plot's bars up or lays them down: their data's columns change places, and so does what belongs to the axes. */
function layBars(s: any, across: boolean) {
  const bars = s.series.filter((q: any) => q.kind === 'bar');
  if (!bars.length || bars.some(isAcross) === across) return;
  for (const ser of bars) {
    const ny = errCols(ser.yerr), nx = errCols(ser.xerr);
    ser.data = String(ser.data || '').split('\n').map((line: string) => {
      const q = line.trim().split(/[\s,;]+/);
      return q.length < 2 || !q[0] ? line : [q[1], q[0], ...q.slice(2 + ny, 2 + ny + nx), ...q.slice(2, 2 + ny)].join(' ');
    }).join('\n');
    [ser.xerr, ser.yerr] = [ser.yerr, ser.xerr];
    for (const k of ['xerr', 'yerr']) if (!ser[k]) delete ser[k];
    if (across) ser.across = true; else delete ser.across;
  }
  if (s.sheetNames) s.sheetAxis = across ? 'y' : 'x';
  // (the axes' own: labels, limits, ticks, names, scale)
  for (const k of ['label', 'min', 'max', 'tick', 'ticklabels', 'ticklabelsNone', 'sym', 'log', 'minor']) {
    const x = s['x' + k], y = s['y' + k];
    if (y === undefined) delete s['x' + k]; else s['x' + k] = y;
    if (x === undefined) delete s['y' + k]; else s['y' + k] = x;
  }
  for (const k of ['hide', 'enlarge']) { const x = s[k + 'X'], y = s[k + 'Y']; if (y === undefined) delete s[k + 'X']; else s[k + 'X'] = y; if (x === undefined) delete s[k + 'Y']; else s[k + 'Y'] = x; }
  if (s.gridOnly) s.gridOnly = s.gridOnly === 'x' ? 'y' : 'x';
  if (s.opts) s.opts = String(s.opts).replace(/(^|[,\s])([xy])(?=tick align)/g, (_m: string, a: string, b: string) => a + (b === 'x' ? 'y' : 'x'));
}

// Axis limits: user values override automatic ones.
function limits(s: any) {
  const ev = stackSeries(s, s.series.map((q: any) => evalSeries(withVars(q, s.vars))));
  let x = [Infinity, -Infinity], y = [Infinity, -Infinity], z = [Infinity, -Infinity];
  const lx = isLog(s, 'x'), ly = isLog(s, 'y');
  // (a logarithmic axis has no place for 0 and less: pgfplots leaves those points out)
  const grow = (r: any, v: any) => { if (isFinite(v) && !(v <= 0 && ((lx && r === x) || (ly && r === y)))) { r[0] = Math.min(r[0], v); r[1] = Math.max(r[1], v); } };
  const barPad = [0, 0], barZero = [false, false]; // (in x, in y: bars standing up take their room in x and reach down to y = 0)
  s.series.forEach((ser: any, i: any) => {
    const r = ev[i];
    if (r.error) return;
    if (r.pts) {
      for (const p of r.pts) { grow(x, p[0]); grow(y, p[1]); }
      for (const q of r.errs || []) { for (const v of q.x) grow(x, v); for (const v of q.y) grow(y, v); }
      const along = isAcross(ser) ? 1 : 0;
      if (ser.kind === 'bar' || ser.kind === 'area') barZero[1 - along] = true;
      if (ser.kind === 'bar' && r.pts.length) {
        const xs = r.pts.map((p: any) => p[along]).sort((a: any, b: any) => a - b);
        let md = Infinity; for (let j = 1; j < xs.length; j++) if (xs[j] > xs[j - 1]) md = Math.min(md, xs[j] - xs[j - 1]);
        barPad[along] = Math.max(barPad[along], isFinite(md) ? md / 2 : 0.5);
      }
    }
    if (r.pts3) for (const p of r.pts3) { grow(x, p[0]); grow(y, p[1]); grow(z, p[2]); }
    for (const p of r.curve3 || (r.grid3 ? r.grid3.flat() : [])) { grow(x, p[0]); grow(y, p[1]); grow(z, p[2]); }
    if (r.pts2) for (const p of r.pts2) { grow(x, p[0]); grow(y, p[1]); }
    if (r.vecs && !r.box) for (const v of r.vecs) { grow(x, v[0]); grow(x, v[0] + v[2]); grow(y, v[1]); grow(y, v[1] + v[3]); }
    if (r.box) { grow(x, r.box[0]); grow(x, r.box[1]); grow(y, r.box[2]); grow(y, r.box[3]); }
    if (r.xs) {
      grow(x, r.domain[0]); grow(x, r.domain[1]); grow(y, r.ydomain[0]); grow(y, r.ydomain[1]);
      grow(z, r.zmin); grow(z, r.zmax);
    }
  });
  // pgfplots' automatic limits (s.pgfAuto) are the data's: no room for the bars, no zero line pulled in
  if (!s.pgfAuto) {
    if (barPad[0] && !lx) { x[0] -= barPad[0]; x[1] += barPad[0]; }
    if (barPad[1] && !ly) { y[0] -= barPad[1]; y[1] += barPad[1]; }
    if (barZero[0] && !lx) grow(x, 0);
    if (barZero[1] && !ly) grow(y, 0);
  }
  const fix = (r: any, log = false) => {
    if (log) return !isFinite(r[0]) ? [1, 10] : r[0] === r[1] ? [r[0] / 10, r[1] * 10] : r;
    if (!isFinite(r[0])) return [-1, 1];
    return r[0] === r[1] ? [r[0] - 1, r[1] + 1] : r;
  };
  // a logarithmic axis of the app's own goes out to whole decades when it covers more than one
  const decades = (r: any) => (s.pgfAuto || r[1] / r[0] < 10 ? r : [10 ** Math.floor(Math.log10(r[0]) + 1e-9), 10 ** Math.ceil(Math.log10(r[1]) - 1e-9)]);
  // sampling stops just short of an extreme (sin(x) reaches -0.9999): a limit that close to a round value (a
  // tenth of the range's order) goes out to it, so the tick there shows. pgfplots' own limits stay the data's.
  const round = (r: any) => {
    if (s.pgfAuto) return r;
    const span = r[1] - r[0], g = 10 ** (Math.floor(Math.log10(span)) - 1), near = span * 1e-3;
    const lo = Math.floor(r[0] / g + 1e-9) * g, hi = Math.ceil(r[1] / g - 1e-9) * g;
    return [r[0] - lo < near ? +lo.toPrecision(12) : r[0], hi - r[1] < near ? +hi.toPrecision(12) : r[1]];
  };
  const pick = (src: any, auto: any) => { const v = String(src ?? '').trim() === '' ? NaN : num(src, NaN); return isFinite(v) ? v : auto; };
  // pgfplots with no data and a limit not given: the axis is cleared to [0,1] × [0,1] with automatic ticks, and what
  // was drawn in it goes (pgfplots.code.tex, \pgfplots@handle@invalid@range)
  const cleared = s.pgfAuto && !s.pgfUnread && s.dim !== 3 && ['x', 'y'].some((a) => { const r = a === 'x' ? x : y; return (!isFinite(r[0]) && !isFinite(pick(s[a + 'min'], NaN))) || (!isFinite(r[1]) && !isFinite(pick(s[a + 'max'], NaN))); });
  x = lx ? decades(fix(x, true)) : round(fix(x)); y = ly ? decades(fix(y, true)) : round(fix(y)); z = round(fix(z));
  const L: Record<string, any> = cleared ? { xmin: 0, xmax: 1, ymin: 0, ymax: 1, zmin: z[0], zmax: z[1], cleared } : {
    xmin: pick(s.xmin, x[0]), xmax: pick(s.xmax, x[1]), ymin: pick(s.ymin, y[0]), ymax: pick(s.ymax, y[1]),
    zmin: pick(s.zmin, z[0]), zmax: pick(s.zmax, z[1]),
  };
  // pgfplots' enlargelimits: each limit left automatic moves out by this share of the range (x and y in 2D, z in 3D)
  for (const a of s.dim === 3 ? ['z'] : ['x', 'y']) {
    const en = +(s['enlarge' + a.toUpperCase()] ?? s.enlarge) || 0; // (enlarge x limits: one direction's own share)
    if (!(en > 0)) continue;
    if (isLog(s, a)) {
      const f = (L[a + 'max'] / L[a + 'min']) ** en;
      if (!(f > 1) || !isFinite(f)) continue;
      if (!isFinite(pick(s[a + 'min'], NaN))) L[a + 'min'] /= f;
      if (!isFinite(pick(s[a + 'max'], NaN))) L[a + 'max'] *= f;
      continue;
    }
    const span = L[a + 'max'] - L[a + 'min'];
    if (!(span > 0)) continue;
    if (!isFinite(pick(s[a + 'min'], NaN))) L[a + 'min'] -= en * span;
    if (!isFinite(pick(s[a + 'max'], NaN))) L[a + 'max'] += en * span;
  }
  for (const a of ['x', 'y']) if (isLog(s, a)) {
    if (!(L[a + 'min'] > 0)) L[a + 'min'] = (L[a + 'max'] > 0 ? L[a + 'max'] : 10) / 10;
    if (!(L[a + 'max'] > L[a + 'min'])) L[a + 'max'] = L[a + 'min'] * 10;
  }
  for (const a of ['x', 'y', 'z']) if (!(L[a + 'max'] > L[a + 'min'])) L[a + 'max'] = L[a + 'min'] + 1;
  // colour range for heatmap/contour/surface
  let mmin = Infinity, mmax = -Infinity;
  ev.forEach((r: any) => { if (r.xs) { mmin = Math.min(mmin, r.zmin); mmax = Math.max(mmax, r.zmax); } });
  if (s.dim === 3) { mmin = L.zmin; mmax = L.zmax; }
  L.mmin = isFinite(mmin) ? mmin : 0; L.mmax = isFinite(mmax) && mmax > mmin ? mmax : L.mmin + 1;
  if (isFinite(s.cmin ?? NaN)) L.mmin = s.cmin;
  if (isFinite(s.cmax ?? NaN) && s.cmax > L.mmin) L.mmax = s.cmax;
  L.ev = ev;
  return L;
}

const AXIS_W = 0.4 / K; // 0.4pt
const NORMAL = { size: 'normalsize' };
const HALF = 0.2 / K; // half the axis line: pgfplots places what is beside the box from its outer edge

// what the plot being measured reaches (bounds2d, below): every text, the legend, the colour bar and TikZ past the box
let room: { x0: number; y0: number; x1: number; y1: number } | null = null;
const reaches = (x: number, y: number, w: number, h: number) => { if (room && isFinite(x + y + w + h)) { room.x0 = Math.min(room.x0, x); room.y0 = Math.min(room.y0, y); room.x1 = Math.max(room.x1, x + w); room.y1 = Math.max(room.y1, y + h); } };
function txt(text: any, cx: any, cy: any, ctx: any, st: any, anchor?: any, color = '#000000') {
  if (!text) return '';
  const b = TD.textBox(text, st || NORMAL);
  let x = cx, y = cy;
  if (anchor) {
    if (anchor.includes('west')) x += b.w / 2;
    if (anchor.includes('east')) x -= b.w / 2;
    if (anchor.includes('north')) y += b.h / 2;
    if (anchor.includes('south')) y -= b.h / 2;
  }
  if (ctx.measure) { if (anchor) reaches(x - b.w / 2, y - b.h / 2, b.w, b.h); return ''; }
  return TD.textSvg(text, st || NORMAL, color, x, y, ctx).replace(/<rect class="hitfill"[^>]*\/>/, '');
}
/** The text style an axis' kept style gives its text. */
const textSt = (p: PartStyle = {}) => (p.size || p.bold || p.italic || p.scale ? { size: p.scale ? p.scale * TD.sizePx(p.size || 'normalsize') : p.size || 'normalsize', ...(p.bold ? { bold: true } : {}), ...(p.italic ? { italic: true } : {}) } : NORMAL);
// a line of text as TeX boxes it (px): its width, its height and depth, and where its baseline is from the middle of
// the box the canvas draws it in
function texSize(text: string, st: any) {
  const b = TD.textBox(text, st), em = TD.sizePx(st.size || 'normalsize'), one = !/\\\\|\n/.test(text);
  const digits = one && /^[\d.,\s$+\-{}]+$/.test(text) && /\d/.test(text);
  const power = /^\$[\d.\-{},]*(?:\s*\\cdot\s*)?10\^\{-?[\d.]+\}\$$/.test(text); // 10^{4}: its exponent 0.363em up, at 70%
  // (digits are lower than capitals and letters with a stem)
  const low = one && /\d/.test(text) && !/[\\A-Zbdfhklij!?'"`&%#@()[\]|/$]/.test(text) ? { ht: 0.644 * em, dp: /[gpqy,;]/.test(text) ? 0.194 * em : 0 } : null;
  const hd = low || digits ? low || { ht: 0.644 * em, dp: 0 } : power ? { ht: 0.814 * em, dp: 0 } : one && TD.texLineHD ? TD.texLineHD(text, em) : null;
  const base = TD.textBase(text, st) - b.h / 2;
  // (a fraction, several lines: the drawn box is what there is)
  return { w: Math.max(0, b.w - 2), ht: hd ? hd.ht : b.h / 2 + base, dp: hd ? hd.dp : b.h / 2 - base, base, em };
}
/** Where a node goes: by an anchor on the point, or beside a line (normal: the way out from it, y down) it only touches. */
interface Place { anchor?: string; normal?: [number, number]; rotate?: number; sep?: number; st?: any; color?: string }
// a node of text as TikZ places it, its inner sep .3333em; gives how far it reaches from the point along the normal too
function node(text: any, x: number, y: number, pl: Place, ctx: any) {
  const t = String(text ?? ''), st = pl.st || NORMAL;
  if (!t.trim()) return { svg: '', reach: 0, x0: x, x1: x };
  const z = texSize(t, st), sep = pl.sep ?? z.em / 3, hw = z.w / 2 + sep, hh = (z.ht + z.dp) / 2 + sep;
  const a = ((pl.rotate || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const ex = Math.abs(c) * hw + Math.abs(s) * hh, ey = Math.abs(s) * hw + Math.abs(c) * hh; // the turned box, from its middle
  let X = x, Y = y, reach = 0;
  if (pl.normal && !pl.anchor) { // pgfplots' near ticklabel: the turned box touches the line, its middle straight out from the point
    const [nx, ny] = pl.normal, d = Math.abs(nx) * ex + Math.abs(ny) * ey;
    X += nx * d; Y += ny * d; reach = 2 * d;
  } else {
    const an = pl.anchor || 'center', lx = an.includes('west') ? hw : an.includes('east') ? -hw : 0, ly = an.includes('north') ? hh : an.includes('south') ? -hh : 0;
    X += lx * c + ly * s; Y += -lx * s + ly * c;
    if (pl.normal) reach = (X - x) * pl.normal[0] + (Y - y) * pl.normal[1] + Math.abs(pl.normal[0]) * ex + Math.abs(pl.normal[1]) * ey;
  }
  // the node's middle is halfway between the text's top and bottom; the drawing's is `base` above the baseline
  reaches(X - ex + Math.min(ex, sep), Y - ey + Math.min(ey, sep), 2 * Math.max(0, ex - sep), 2 * Math.max(0, ey - sep));
  const up = z.base + (z.dp - z.ht) / 2, g = txt(t, X, Y - up, ctx, st, undefined, pl.color);
  return { svg: a ? `<g transform="rotate(${r2(-(pl.rotate || 0))} ${r2(X)} ${r2(Y)})">${g}</g>` : g, reach: Math.max(0, reach), x0: X - ex, x1: X + ex };
}

// the series' pictures in a legend, as pgfplots draws them (legend image code): x from the picture's left edge, y from its
// middle; l/r/u/d: how far it reaches
const LEG_W = 0.6 * PX;
function legendPicture(e: any, x: number, y: number) {
  const pic = e.pic, boxed = pic === 'area' || pic === 'ybar' || pic === 'xbar';
  const c = TD.css(e.color), w = e.width, scatter = pic === 'scatter' || pic === 'scatter3d', mark = scatter && (!e.mark || e.mark === 'none') ? '*' : e.mark, R = (e.markSize ?? 2) / K;
  const dots = mark && mark !== 'none' ? markSvg(mark, x + LEG_W / 2, y, e.color, w, e.markSize, e.markFill, e.markDash ? dashOf(e.dash, w) : '') : '';
  const op = (e.opacity ?? 1) < 1 ? ` opacity="${e.opacity}"` : '';
  let g: string, box = { l: 0, r: LEG_W, u: dots ? R : w / 2, d: dots ? R : w / 2 };
  if (boxed) {
    const fill = e.fill === 'none' ? 'none' : TD.css(e.fill || e.color), fo = e.fill !== 'none' ? e.fillOpacity ?? (e.fill || e.kind !== 'area' ? 1 : 0.3) : 1;
    const hatch = hatchFill(e.hatch, '#000000');
    const pen = e.drawNone ? 'stroke="none"' : `stroke="${c}" stroke-width="${e.kind === 'bar' && !e.fill ? r2(AXIS_W) : w}"`;
    const rect = (X: number, up: number, W: number, H: number) => `<rect x="${r2(x + X)}" y="${r2(y - up)}" width="${r2(W)}" height="${r2(H)}" fill="${fill}"${fo < 1 ? ` fill-opacity="${fo}"` : ''} ${pen}/>` + (hatch ? `<rect x="${r2(x + X)}" y="${r2(y - up)}" width="${r2(W)}" height="${r2(H)}" fill="${TD.css(hatch)}"/>` : '');
    const b = 3 / K, em = 10 / K;
    if (pic === 'ybar' && e.single) { g = rect(0, 0.6 * em, 2 * b, 0.8 * em); box = { l: 0, r: 2 * b, u: 0.6 * em, d: 0.2 * em }; } // single ybar legend: one, 6pt wide
    else if (pic === 'xbar' && e.single) { const up = b + 0.86 / K; g = rect(0, up, 0.8 * em, 2 * b); box = { l: 0, r: 0.8 * em, u: up, d: 2 * b - up }; }
    else if (pic === 'ybar') { // ybar legend: two bars 3pt wide, 0.8em and 0.6em high
      g = rect(0, 0.6 * em, b, 0.8 * em) + rect(2 * b, 0.4 * em, b, 0.6 * em);
      box = { l: 0, r: 3 * b, u: 0.6 * em, d: 0.2 * em };
    } else if (pic === 'xbar') { // the same lying down, the longer one lower
      g = rect(0, 0.5 * b - 0.2 * em, 0.8 * em, b) + rect(0, 2.5 * b - 0.2 * em, 0.6 * em, b);
      box = { l: 0, r: 0.8 * em, u: 2.5 * b - 0.2 * em, d: 0.5 * b + 0.2 * em };
    } else { g = rect(0, 0.1 * PX, LEG_W, 0.2 * PX); box = { l: 0, r: LEG_W, u: 0.1 * PX, d: 0.1 * PX }; } // area legend
  } else {
    const line = scatter || e.drawNone ? '' : `<path d="M${r2(x)},${r2(y)}h${LEG_W}" fill="none" stroke="${c}" stroke-width="${w}" ${dashOf(e.dash, w)}/>`;
    if (!line && dots) box = { l: LEG_W / 2 - R, r: LEG_W / 2 + R, u: R, d: R };
    g = line + dots;
  }
  const h = scatter ? 0 : w / 2;
  return { svg: op ? `<g${op}>${g}</g>` : g, l: box.l - h, r: box.r + h, u: box.u, d: box.d };
}
// pgfplots' legend: a matrix whose rows hold a picture and a text, inner xsep 3pt, inner ysep 2pt, the texts inner sep
// 2pt and 0.15em deep, centred in their column (legend cell align=left|right says otherwise)
function legendSvg(s: any, ctx: any, entries: any, look: PartStyle = {}) {
  if (!entries.length || s.legendPos === 'none' || axisLook(s.opts).legendAway) return '';
  const st = textSt(look), em = TD.sizePx(st.size), gap = 2 / K, cols = !look.columns ? 1 : look.columns < 0 ? entries.length : Math.min(look.columns, entries.length);
  const cells = entries.map((e: any) => ({ e, pic: legendPicture(e, 0, 0), z: texSize(e.text, st) }));
  const colW: any[] = [], rowH: any[] = [];
  cells.forEach((q: any, i: number) => {
    const C = (colW[i % cols] ||= { l: Infinity, r: -Infinity, w: 0 }), R = (rowH[Math.floor(i / cols)] ||= { u: 0, d: 0 }), half = (q.z.ht + 0.15 * em) / 2 + gap;
    C.l = Math.min(C.l, q.pic.l); C.r = Math.max(C.r, q.pic.r); C.w = Math.max(C.w, q.z.w + 2 * gap);
    R.u = Math.max(R.u, half, q.pic.u); R.d = Math.max(R.d, half, q.pic.d);
  });
  const w = colW.reduce((a, c) => a + c.r - c.l + c.w, 0) + 6 / K, h = rowH.reduce((a, r) => a + r.u + r.d, 0) + 4 / K;
  // legend pos: at (0.97, 0.97), (0.03, 0.97) …; none given: at (0.98, 0.98); legend style={at=…, anchor=…} over either
  const pos = s.legendPos || 'default', AT: Record<string, [number, number, string]> = { default: [0.98, 0.98, 'north east'], 'north east': [0.97, 0.97, 'north east'], 'north west': [0.03, 0.97, 'north west'],
    'south east': [0.97, 0.03, 'south east'], 'south west': [0.03, 0.03, 'south west'], 'outer north east': [1.03, 1, 'north west'] };
  const [ax, ay, an0] = AT[pos] || AT['north east'], [fx, fy] = look.at || [ax, ay], an = look.anchor || an0;
  const px = s.x + fx * s.w + (look.xshift || 0) / K, py = s.y + (1 - fy) * s.h - (look.yshift || 0) / K;
  const x = px - (an.includes('west') ? 0 : an.includes('east') ? w : w / 2), y = py - (an.includes('north') ? 0 : an.includes('south') ? h : h / 2);
  reaches(x, y, w, h);
  let out = `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}"${look.round ? ` rx="${r2(look.round / K)}"` : ''} fill="${look.fill ? (look.fill === 'none' ? 'none' : TD.css(look.fill)) : '#fff'}" ${look.drawNone ? 'stroke="none"' : `stroke="${TD.css(look.color || '#000000')}" stroke-width="${r2(look.width != null ? look.width / K : AXIS_W)}"`}/>`;
  let cy = y + 2 / K;
  rowH.forEach((R, ri) => {
    const mid = cy + R.u;
    let cx = x + 3 / K;
    colW.forEach((C, ci) => {
      const q = cells[ri * cols + ci];
      if (q) {
        const tx = cx + C.r - C.l, free = C.w - q.z.w - 2 * gap, off = look.align === 'left' ? 0 : look.align === 'right' ? free : free / 2;
        // (the text's baseline: its box, 0.15em deep, is centred on the row)
        const base = mid + (q.z.ht - 0.15 * em) / 2;
        out += legendPicture(q.e, cx - C.l, mid).svg + txt(q.e.text, tx + gap + off + q.z.w / 2, base - q.z.base, ctx, st, undefined, look.text || '#000000');
      }
      cx += C.r - C.l + C.w;
    });
    cy += R.u + R.d;
  });
  return out;
}
// pgfplots' colorbar is 0.5cm wide, 0.3cm right of the axis and everything it puts beside it (tick labels, a
// middle x label): at={(parent axis.right of north east)}, xshift=0.3cm
function colorbarSvg(s: any, L: any, ctx: any, right = s.x + s.w + 2) {
  const x = right + 0.3 * PX, w = 0.5 * PX, n = 24;
  reaches(x, s.y, w, s.h);
  let out = '';
  for (let i = 0; i < n; i++) {
    const y0 = s.y + s.h - ((i + 1) * s.h) / n;
    out += `<rect x="${x}" y="${r2(y0)}" width="${w}" height="${r2(s.h / n + 0.5)}" fill="${cmap(mapOf(s), (i + 0.5) / n)}"/>`;
  }
  out += `<rect x="${x}" y="${s.y}" width="${w}" height="${s.h}" fill="none" stroke="#000" stroke-width="${r2(AXIS_W)}"/>`;
  for (const v of ticks(L.mmin, L.mmax, 5)) {
    const y = s.y + s.h - ((v - L.mmin) / (L.mmax - L.mmin)) * s.h;
    out += `<path d="M${x + w},${r2(y)}h-3" stroke="#000" stroke-width="${r2(AXIS_W)}"/>` + txt(tickTex(v), x + w + 4, y, ctx, NORMAL, 'west');
  }
  return out;
}

// =====================================================================
// pgfplots' fill between (pgflibraryfillbetween.code.tex): the region between two named paths, [x, y] in axis units
// =====================================================================
// each path soft-clipped to soft clip={domain=a:b} (x) / domain y (y), then the first followed by the second, the
// second reversed when both run the same way (reverse=auto: each path's way from its first segment, before clipping:
// + when x grows, or x stays and y grows)
function fillBetween(s: any, L: any, ser: any) {
  const path = (ref: any) => {
    if (Array.isArray(ref)) return ref;
    const i = s.series.findIndex((q: any) => q.kind !== 'fill' && q.namePath === ref);
    const r = i >= 0 ? L.ev[i] : null;
    return r && !r.error && r.pts ? r.pts.filter((p: any) => isFinite(p[0]) && isFinite(p[1])) : null;
  };
  const A = path(ser.of?.[0]), B = path(ser.of?.[1]);
  if (!A || !B || A.length < 2 || B.length < 2) return null;
  const way = (P: any) => (P[0][0] < P[1][0] || (P[0][0] === P[1][0] && P[0][1] < P[1][1]) ? '+' : '-');
  const rev = ser.reverse === 'true' || (ser.reverse !== 'false' && way(A) === way(B));
  const clip = (P: any) => {
    let out = P;
    for (const [k, r] of [[0, ser.clip], [1, ser.clipY]] as [number, any][]) {
      if (!r) continue;
      const [lo, hi] = [Math.min(r[0], r[1]), Math.max(r[0], r[1])], inn = (p: any) => p[k] >= lo && p[k] <= hi, q: any[] = [];
      for (let j = 0; j < out.length; j++) {
        const p = out[j], o = out[j - 1];
        if (o && inn(p) !== inn(o) || (o && !inn(p) && !inn(o) && (Math.min(p[k], o[k]) < lo && Math.max(p[k], o[k]) > hi))) {
          // where the segment crosses the bounds
          for (const b of (p[k] > o[k] ? [lo, hi] : [hi, lo])) if ((b - o[k]) * (b - p[k]) < 0) { const t = (b - o[k]) / (p[k] - o[k]); q.push([o[0] + t * (p[0] - o[0]), o[1] + t * (p[1] - o[1])]); }
        }
        if (inn(p)) q.push(p);
      }
      out = q;
    }
    return out;
  };
  const a = clip(A), b = clip(B);
  return [...a, ...(rev ? [...b].reverse() : b)];
}

// =====================================================================
// 2D rendering
// =====================================================================
// arrow from (x1,y1) to (x2,y2) in px; headsOnly draws just the head pointing that way
function arrowSvg(x1: any, y1: any, x2: any, y2: any, col: any, w: any, headsOnly: any) {
  const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy);
  if (!(l > 1e-9)) return '';
  const ux = dx / l, uy = dy / l, hl = headsOnly ? 3 + 2 * w : Math.min(l * 0.45, 3 + 2 * w), hw = hl * 0.45;
  const tip = [x2, y2], bx = x2 - ux * hl, by = y2 - uy * hl;
  const head = `<path d="M${r2(tip[0])},${r2(tip[1])}L${r2(bx - uy * hw)},${r2(by + ux * hw)}L${r2(bx + uy * hw)},${r2(by - ux * hw)}Z" fill="${col}"/>`;
  return headsOnly ? head : `<path d="M${r2(x1)},${r2(y1)}L${r2(bx)},${r2(by)}" stroke="${col}" stroke-width="${w}" fill="none"/>` + head;
}
/** Whether a series is drawn with the marks its panel sets (pgfplots' \addplot with mark=…). */
const hasMarks = (k: string) => k === 'line' || k === 'scatter' || k === 'area';
// an axis' ticks (values on it), the marks between them, and whether pgfplots finds them by itself
function tickSet(s: any, a: 'x' | 'y', L: any) {
  const len = a === 'x' ? s.w : s.h, lo = L[a + 'min'], hi = L[a + 'max'], n = a === 'x' ? Math.max(2, Math.round(s.w / 70)) : Math.max(2, Math.round(s.h / 50));
  const major = axisTicks(s, a, lo, hi, len, n);
  if (!isLog(s, a)) return { major, minor: s[a + 'minor'] ? minorTicks(major, s[a + 'minor'], lo, hi) : [] };
  const auto = !Array.isArray(s[a + 'tick']) && logTicks(Math.log10(lo), Math.log10(hi), len * K, axisLook(s.opts).tickSpace).uniform;
  return { major, minor: auto ? logMinor(Math.log10(lo), Math.log10(hi)).map((e) => 10 ** e) : [] };
}
/** The grid lines a plot shows: at its ticks (grid), across one axis only (gridOnly), between them too (gridMinor). */
const gridOf = (s: any, a: 'x' | 'y') => ({ major: !!s.grid && (!s.gridOnly || s.gridOnly === a), minor: !!s.grid && !!s.gridMinor && (!s.gridOnly || s.gridOnly === a) });
/** Ticks on both sides of their axis (arrowed axis lines have them), inside it or outside it. */
function tickSide(s: any, a: 'x' | 'y', look: AxisLook): 'in' | 'out' | 'both' {
  return look.tickOut[a] ? 'out' : (s.axisLines === 'left' || s.axisLines === 'middle') && !s.plainAxis && !(a === 'x' && s.boxed === 'x') ? 'both' : 'in';
}
const TICK = 0.15 * PX, MINOR_TICK = 0.1 * PX; // (major tick length, minor tick length)

// a cleared axis' ticks are automatic, whatever was given (ticks=none is none there too)
const autoTicks = (s: any) => ({ ...s, ...(s.xtick?.length === 0 ? {} : { xtick: undefined }), ...(s.ytick?.length === 0 ? {} : { ytick: undefined }) });
// how far a bar series stands from its x: beside the other ones, or where its own bar shift puts it
// (bars lying down move up the page; stacked ones stand on each other)
function barShift(s: any, bars: any[], ser: any) {
  if (ser.barShift != null || stackWay(s) != null) return ser.barShift ?? 0;
  const same = bars.filter((q: any) => isAcross(q) === isAcross(ser));
  return (same.indexOf(ser) - (same.length - 1) / 2) * ((ser.barWidth || 12) + (s.barGap || 0));
}
/** A series' picture in the legend: its own (ser.key), else the one its kind has. */
const picOf = (ser: any) => ser.key || (ser.kind === 'bar' ? (isAcross(ser) ? 'xbar' : 'ybar') : ser.kind === 'area' ? 'area' : ser.kind === 'key' ? 'line' : ser.kind);
function render2d(s: any, ctx: any) {
  const L = limits(s), look = axisLook(s.opts), xl = isLog(s, 'x'), yl = isLog(s, 'y');
  const span = (lo: number, hi: number, log: boolean) => { const q = log ? Math.log10 : (v: number) => v, a = q(lo), d = q(hi) - a; return (v: any) => (q(v) - a) / d; };
  const ux = span(L.xmin, L.xmax, xl), uy = span(L.ymin, L.ymax, yl);
  const mx = (v: any) => s.x + ux(v) * s.w, my = (v: any) => s.y + s.h - uy(v) * s.h;
  // a hidden axis has no ticks (so no grid, tick labels or label); a cleared one has automatic ticks
  const sT = L.cleared ? autoTicks(s) : s, none = { major: [], minor: [] };
  const X = s.hideX ? none : tickSet(sT, 'x', L), Y = s.hideY ? none : tickSet(sT, 'y', L);
  // TikZ drawn in the axis (src/domain/pgfplots-annot.ts), in order with the plots, cut at the box unless clip=false
  const annot = (s.annot?.length || s.series.some((q: any) => q.after)) && !L.cleared ? annotShapes(s, L).groups : [];
  const annotAt = (i: number, last = false) => annot.filter((g: any) => (last ? g.at >= i : g.at === i)).map((g: any) => shapesSvg(g.shapes, ctx)).join('');
  const cid = 'clip-' + s.id + (ctx.export ? 'x' : '');
  let back = '', body = '', frame = '', front = '', free = '';
  if (look.background) back += `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="${TD.css(look.background)}"/>`;
  const pen = (p: PartStyle, color: string, width: number) => { const w = (p.width ?? width) / K; return `stroke="${TD.css(p.color || color)}" stroke-width="${r2(w)}"${p.dash && p.dash !== 'solid' ? ' ' + dashOf(p.dash, w) : ''}`; };
  // grid lines (gray!50, 0.4pt): pgfplots' major grid, over the minor one
  for (const part of ['minor', 'major'] as const) {
    let d = '';
    if (gridOf(s, 'x')[part]) for (const v of X[part]) d += `M${r2(mx(v))},${s.y}v${s.h}`;
    if (gridOf(s, 'y')[part]) for (const v of Y[part]) d += `M${s.x},${r2(my(v))}h${s.w}`;
    if (d && !look[part].drawNone) back += `<path d="${d}" fill="none" ${pen(look[part], '#bfbfbf', 0.4)}/>`;
  }
  const entries: any[] = [];
  const bars = s.series.filter((q: any) => q.kind === 'bar');
  const unclipped = s.annotClip === false;
  if (room && unclipped) for (const g of annot) for (const q of g.shapes) { const b = TD.bbox(q); reaches(b.x, b.y, b.w, b.h); }
  // fill between: on pgfplots' pre main layer, under the plots
  const keys = new Map<any, any>();
  for (const ser of s.series) if (ser.kind === 'fill') {
    const P = fillBetween(s, L, ser);
    if (ser.legend) keys.set(ser, { text: ser.legend, pic: 'area', color: ser.color, fill: ser.fill || ser.color, fillOpacity: ser.fillOpacity, kind: 'fill', width: ser.width ?? 1, opacity: ser.opacity ?? 1, drawNone: !ser.stroke });
    if (!P || P.length < 3) continue;
    const d = P.map((p: any, k: any) => (k ? 'L' : 'M') + r2(mx(p[0])) + ',' + r2(my(p[1]))).join('') + 'Z';
    const st = ser.stroke ? `stroke="${TD.css(ser.color)}" stroke-width="${ser.width ?? 1}"` : 'stroke="none"';
    body += `<path d="${d}" fill="${TD.css(ser.fill || ser.color)}"${ser.fillOpacity != null ? ` fill-opacity="${ser.fillOpacity}"` : ''}${(ser.opacity ?? 1) < 1 ? ` opacity="${ser.opacity}"` : ''} ${st}/>`;
  }
  // where bars and areas stand: on 0, or on a logarithmic axis its lower end (pgfplots' own log origin is 1)
  const floorX = mx(xl ? ((look.logFloor ?? !s.pgfAuto) ? L.xmin : Math.max(L.xmin, Math.min(L.xmax, 1))) : Math.max(L.xmin, Math.min(L.xmax, 0)));
  const floor = my(yl ? ((look.logFloor ?? !s.pgfAuto) ? L.ymin : Math.max(L.ymin, Math.min(L.ymax, 1))) : Math.max(L.ymin, Math.min(L.ymax, 0)));
  const baseAt = (v: number, across: boolean) => (across ? xl : yl) && v <= 0 ? (across ? floorX : floor) : (across ? mx : my)(v);
  s.series.forEach((ser: any, i: any) => {
    if (annot.length) { const a = annotAt(i); if (unclipped) free += a; else body += a; }
    const r = L.ev[i];
    if (ser.kind === 'fill' && keys.has(ser)) entries.push(keys.get(ser));
    if (r.error || ser.kind === 'fill') return;
    const col = TD.css(ser.color), w = ser.width ?? 1, op = ser.opacity ?? 1;
    const on = (p: any) => isFinite(p[0]) && isFinite(p[1]) && !(xl && p[0] <= 0) && !(yl && p[1] <= 0);
    const fade = (g: string) => (g && op < 1 ? `<g opacity="${op}">${g}</g>` : g);
    let g = '', fm = '';
    // error bars, over the line and under the marks: 0.4pt, their caps as long as the mark is wide
    const errors = () => {
      let d = '';
      (r.errs || []).forEach((q: any, k: number) => {
        const p = r.pts[k]; if (!on(p)) return;
        const at = (f: any, v: number, log: boolean, lo: number) => (isFinite(v) ? f(log && v <= 0 ? lo * 1e-3 : v) : NaN);
        d += errorPath([mx(p[0]), my(p[1])], { x: q.x.map((v: number) => at(mx, v, xl, L.xmin)), y: q.y.map((v: number) => at(my, v, yl, L.ymin)) }, (ser.markSize ?? 2) / K);
      });
      return d ? `<path d="${d}" fill="none" stroke="${col}" stroke-width="${r2(AXIS_W)}"${ser.errDash ? ' ' + dashOf(ser.dash, AXIS_W) : ''}/>` : '';
    };
    // the values written at the points (pgfplots' nodes near coords): above them, below negative ones
    const across = isAcross(ser), way = across ? 0 : 1;
    const values = () => {
      if (!ser.values) return '';
      const st = textSt(look.near), c = look.near.text || (ser.kind === 'bar' ? '#000000' : ser.color), dx = (look.near.xshift || 0) / K, dy = -(look.near.yshift || 0) / K, rotate = look.near.rotate;
      const shift = ser.kind === 'bar' ? barShift(s, bars, ser) : 0, side = (look.nearAlign || (across ? 'horizontal' : 'vertical')) === 'horizontal';
      return r.pts.map((p: any, j: number) => {
        if (!on(p)) return '';
        const v = r.raw ? r.raw[j][way] : p[way], text = tickTex(v, look.near.num);
        // (stacked: the series' own value, in the middle of its part; none for 0)
        if (r.raw && ser.kind === 'bar') {
          if (v === 0) return '';
          const X = across ? (mx(p[0]) + baseAt(r.base[j], true)) / 2 : mx(p[0]) + shift, Y = across ? my(p[1]) - shift : (my(p[1]) + baseAt(r.base[j], false)) / 2;
          return node(text, X + dx, Y + dy, { anchor: look.near.anchor || 'center', rotate, st, color: c }, ctx).svg;
        }
        const out = v < 0 ? -1 : 1, normal: [number, number] = side ? [out, 0] : [0, -out];
        return node(text, mx(p[0]) + (across ? 0 : shift) + normal[0] * HALF + dx, my(p[1]) - (across ? shift : 0) + normal[1] * HALF + dy, { normal, anchor: look.near.anchor, rotate, st, color: c }, ctx).svg;
      }).join('');
    };
    if (ser.kind === 'heatmap') {
      const cw = s.w * ((r.domain[1] - r.domain[0]) / r.xs.length) / (L.xmax - L.xmin), ch = s.h * ((r.ydomain[1] - r.ydomain[0]) / r.ys.length) / (L.ymax - L.ymin);
      r.ys.forEach((yv: any, j: any) => r.xs.forEach((xv: any, k: any) => {
        if (!on([xv, yv])) return;
        g += `<rect x="${r2(mx(xv) - cw / 2)}" y="${r2(my(yv) - ch / 2)}" width="${r2(cw + 0.4)}" height="${r2(ch + 0.4)}" fill="${cmap(mapOf(s), (r.z[j][k] - L.mmin) / (L.mmax - L.mmin))}"/>`;
      }));
    } else if (ser.kind === 'contour') {
      for (const ln of r.lines) {
        g += `<path d="${linePath(ln.pts.map((p: any) => (on(p) ? [mx(p[0]), my(p[1])] : null)))}" fill="none" stroke="${cmap(mapOf(s), (ln.level - L.mmin) / (L.mmax - L.mmin))}" stroke-width="${w}"/>`;
      }
    } else if (ser.kind === 'bar') {
      const bw = ser.barWidth || 12, shift = barShift(s, bars, ser);
      // ser.fill: the bars' own fill (pgfplots' blue!30!white inside blue), 'none' for outlined bars
      const bf = ser.fill === 'none' ? 'none' : ser.fill ? TD.css(ser.fill) : col, errs: any[] = r.errs || [];
      r.pts.forEach((p: any, k: number) => {
        if (!on(p)) return;
        if (r.raw && r.raw[k][way] === 0) return; // (stacked ignores zero)
        const xc = mx(p[0]) + (across ? 0 : shift), yv = my(p[1]) - (across ? shift : 0), f0 = r.base ? baseAt(r.base[k], across) : across ? floorX : floor;
        const box = across ? `<rect x="${r2(Math.min(xc, f0))}" y="${r2(yv - bw / 2)}" width="${r2(Math.abs(f0 - xc))}" height="${r2(bw)}"` : `<rect x="${r2(xc - bw / 2)}" y="${r2(Math.min(yv, f0))}" width="${r2(bw)}" height="${r2(Math.abs(f0 - yv))}"`, hatch = hatchFill(ser.hatch, '#000000');
        if (hatch) g += `${bf === 'none' ? '' : `${box} fill="${bf}"${(ser.fillOpacity ?? 1) < 1 ? ` fill-opacity="${ser.fillOpacity}"` : ''}/>`}${box} fill="${TD.css(hatch)}"/>`;
        g += `${box} fill="${hatch ? 'none' : bf}"${(ser.fillOpacity ?? 1) < 1 ? ` fill-opacity="${ser.fillOpacity}"` : ''} ${ser.drawNone ? 'stroke="none"' : `stroke="${col}" stroke-width="${ser.fill ? r2(w) : AXIS_W}"`}/>`;
        if (errs[k]) g += `<path d="${errorPath([xc, yv], { x: errs[k].x.map((v: number) => (isFinite(v) ? mx(xl && v <= 0 ? L.xmin * 1e-3 : v) + (across ? 0 : shift) : NaN)), y: errs[k].y.map((v: number) => (isFinite(v) ? my(yl && v <= 0 ? L.ymin * 1e-3 : v) - (across ? shift : 0) : NaN)) }, (ser.markSize ?? 2) / K)}" fill="none" stroke="${TD.css(ser.errColor || (ser.fill ? ser.color : '#000000'))}" stroke-width="${r2(AXIS_W)}"/>`;
      });
      fm = values();
    } else if (r.lines || r.vecs) { // implicit curves, vector fields, phase portraits, vectors
      for (const ln of r.lines || []) g += `<path d="${linePath(ln.pts.map((p: any) => (on(p) ? [mx(p[0]), my(p[1])] : null)))}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" ${dashOf(ser.dash, w)}/>`;
      for (const v of r.vecs || []) if (on(v) && on([v[0] + v[2], v[1] + v[3]])) g += arrowSvg(mx(v[0]), my(v[1]), mx(v[0] + v[2]), my(v[1] + v[3]), col, w, r.headsOnly);
    } else if (ser.kind === 'ineq' || ser.kind === 'between') {
      const reach = yl ? [L.ymin * 1e-3, L.ymax * 1e3] : [L.ymin - 1e3 * (L.ymax - L.ymin), L.ymax + 1e3 * (L.ymax - L.ymin)];
      const has = (p: any) => isFinite(p[1]) && !(xl && p[0] <= 0), cl = (p: any) => [mx(p[0]), my(Math.max(reach[0], Math.min(reach[1], p[1])))];
      const A = r.pts.filter(has), up = ser.rel === '>' || ser.rel === '>=';
      let poly;
      if (ser.kind === 'between') { const B = (r.pts2 || []).filter(has); poly = [...A.map(cl), ...B.reverse().map(cl)]; }
      else if (A.length) { const ye = up ? L.ymax : L.ymin; poly = [[mx(A[0][0]), my(ye)], ...A.map(cl), [mx(A[A.length - 1][0]), my(ye)]]; }
      if (poly && poly.length > 2) g += `<path d="${linePath(poly)}Z" fill="${col}" fill-opacity="${ser.fillOpacity ?? 0.25}" stroke="none"/>`;
      const strict = ser.kind === 'ineq' && (ser.rel === '<' || ser.rel === '>');
      for (const c of ser.kind === 'between' ? [r.pts, r.pts2 || []] : [r.pts]) {
        g += `<path d="${linePath(c.map((p: any) => (on(p) && Math.abs(p[1]) <= 1e6 ? [mx(p[0]), my(p[1])] : null)))}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" ${dashOf(strict ? 'dashed' : ser.dash, w)}/>`;
      }
    } else if (ser.kind !== 'key') {
      const good = r.pts.filter(on), px = (p: any) => [mx(p[0]), my(p[1])];
      // a function's line is cut where it has no value or runs off (an asymptote); a data line joins what it can
      const run = ser.steps === 'stem' ? null : ser.steps ? stepped(good.map(px), ser.steps) : null;
      const line = ser.steps === 'stem' ? good.map((p: any) => `M${r2(mx(p[0]))},${r2(floor)}V${r2(my(p[1]))}`).join('') : run ? linePath(run) : linePath(r.pgf || r.domain || ser.restrict ? r.pts.map((p: any) => (on(p) && Math.abs(p[1]) <= 1e6 && Math.abs(p[0]) <= 1e6 ? px(p) : null)) : good.map(px), !!ser.smooth, ser.tension ?? 0.5);
      if (ser.kind === 'area' && good.length && (ser.fill !== 'none' || ser.hatch)) {
        const y0 = r2(floor), a = run ? linePath(run) : linePath(good.map(px), !!ser.smooth, ser.tension ?? 0.5);
        const under = r.base && !r.first ? r.pts.map((p: any, k: number) => (on(p) ? [stackWay(s) ? mx(p[0]) : baseAt(r.base[k], true), stackWay(s) ? baseAt(r.base[k], false) : my(p[1])] : null)).filter(Boolean).reverse() : null;
        const shape = under ? `${a}L${under.map((q: any) => `${r2(q[0])},${r2(q[1])}`).join('L')}Z` : `${a}L${r2(mx(good[good.length - 1][0]))},${y0}L${r2(mx(good[0][0]))},${y0}Z`, hatch = hatchFill(ser.hatch, '#000000');
        if (ser.fill !== 'none') g += `<path d="${shape}" fill="${ser.fill ? TD.css(ser.fill) : col}" fill-opacity="${ser.fillOpacity ?? (ser.fill ? 1 : 0.3)}"/>`;
        if (hatch) g += `<path d="${shape}" fill="${TD.css(hatch)}"/>`;
      }
      if (ser.kind !== 'scatter' && !ser.drawNone && line) g += `<path d="${line}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" ${dashOf(ser.dash, w)}/>`;
      g += errors();
      const mk = ser.kind === 'scatter' ? (!ser.mark || ser.mark === 'none' ? '*' : ser.mark) : hasMarks(ser.kind) ? ser.mark : 'none';
      // pgfplots leaves markers unclipped (clip marker paths=false): one on the axis edge is drawn whole
      const inside = (p: any) => { const u = ux(p[0]), v = uy(p[1]); return u >= -1e-6 && u <= 1 + 1e-6 && v >= -1e-6 && v <= 1 + 1e-6; };
      const md = ser.markDash ? dashOf(ser.dash, w) : '';
      if (mk && mk !== 'none') for (const [k, p] of good.entries()) { if (ser.markRepeat > 1 && (k < (ser.markPhase || 1) - 1 || (k - (ser.markPhase || 1) + 1) % ser.markRepeat)) continue; if (inside(p)) fm += markSvg(mk, mx(p[0]), my(p[1]), ser.color, w, ser.markSize, ser.markFill, md); }
      fm += values();
    }
    free += fade(fm);
    body += fade(g);
    if (ser.legend) entries.push({ text: ser.legend, pic: picOf(ser), single: stackWay(s) != null, color: ser.color, fill: ser.fill, hatch: ser.hatch, fillOpacity: ser.fillOpacity, kind: ser.kind, width: w, dash: ser.kind === 'ineq' && (ser.rel === '<' || ser.rel === '>') ? 'dashed' : ser.dash,
      mark: hasMarks(ser.kind) || ser.kind === 'key' ? ser.mark : 'none', markSize: ser.markSize, markFill: ser.markFill, markDash: ser.markDash, opacity: op, drawNone: ser.drawNone });
  });
  if (annot.length) { const a = annotAt(s.series.length, true); if (unclipped) free += a; else body += a; }

  // axes: the ticks (grey, 0.2pt), then the lines over them
  const lw = s.lineWidth ?? AXIS_W, lp = look.line, aw = r2(lp.width != null ? lp.width / K : lw), ac = TD.css(lp.color || '#000000');
  const lines = s.axisLines || 'box', arrows = lines !== 'box' && !s.plainAxis;
  // the y axis on the right (pgfplots' axis y line*=right, yticklabel pos=right): its line when it isn't a box, its
  // numbers and its label; ySide is the way out from it
  const ySide = s.yRight && lines !== 'middle' ? 1 : -1, farSide = ySide > 0 ? s.x + s.w : s.x;
  let xAxisY = s.y + s.h, yAxisX = lines === 'left' ? farSide : s.x;
  if (lines === 'middle') {
    if (!yl) xAxisY = my(Math.max(L.ymin, Math.min(L.ymax, 0)));
    if (!xl) yAxisX = mx(Math.max(L.xmin, Math.min(L.xmax, 0)));
  }
  // where the axes cross in the middle, neither shows its tick (hide obscured x ticks)
  const covered = (v: number, log: boolean) => lines === 'middle' && !log && Math.abs(v) < 1e-12;
  const sideX = tickSide(s, 'x', look), sideY = tickSide(s, 'y', look), reachOut = (side: string, len: number) => (side === 'out' ? len : side === 'both' ? len / 2 : 0);
  const majorLen = look.tickLen.major != null ? look.tickLen.major / K : TICK, minorLen = look.tickLen.minor != null ? look.tickLen.minor / K : MINOR_TICK;
  for (const [part, len] of [['minor', minorLen], ['major', majorLen]] as const) {
    let d = '';
    const put = (p: PartStyle) => { if (d && !p.drawNone) frame += `<path d="${d}" fill="none" ${pen(p, '#808080', 0.2)}/>`; d = ''; };
    for (const v of X[part]) {
      if (covered(v, xl)) continue;
      const x = r2(mx(v)), o = reachOut(sideX, len);
      d += `M${x},${r2(xAxisY + o)}v${-len}`;
      if ((lines === 'box' && !look.tickOneSide.x) || (lines === 'left' && s.boxed === 'x')) d += `M${x},${r2(s.y - o)}v${len}`;
    }
    if (look.tick.x !== look.tick.y && JSON.stringify(look.tick.x) !== JSON.stringify(look.tick.y)) put(look.tick.x);
    for (const v of Y[part]) {
      if (covered(v, yl)) continue;
      const y = r2(my(v)), o = reachOut(sideY, len);
      const both = lines === 'box' && !look.tickOneSide.y;
      if (both || ySide < 0) d += `M${r2(yAxisX - o)},${y}h${len}`;
      if (both || ySide > 0) d += `M${r2(s.x + s.w + o)},${y}h${-len}`;
    }
    put(look.tick.y);
  }
  if (s.axisLineNone || lp.drawNone) { /* axis line style={draw=none} */ } else if (lines === 'box') {
    // the box's top and bottom are the x axis', its sides the y axis' (one line: the last style given for either is all of it)
    const q = { ...lp, ...look.lineOf.x, ...look.lineOf.y }, w = q.width != null ? r2(q.width / K) : aw;
    const pen = q.drawNone ? 'fill="none" stroke="none"' : `fill="none" stroke="${TD.css(q.color || '#000000')}" stroke-width="${w}"${q.dash && q.dash !== 'solid' ? ' ' + dashOf(q.dash, +w) : ''}`;
    if (!s.hideX && !s.hideY) frame += `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" ${pen}/>`;
    else if (!s.hideX) frame += `<path d="M${s.x},${s.y}h${s.w}M${s.x},${s.y + s.h}h${s.w}" ${pen}/>`;
    else if (!s.hideY) frame += `<path d="M${s.x},${s.y}v${s.h}M${s.x + s.w},${s.y}v${s.h}" ${pen}/>`;
  } else {
    const ln = (a: 'x' | 'y', x1: number, y1: number, x2: number, y2: number) => { const p = { ...lp, ...look.lineOf[a] }; return p.drawNone ? '' : TD.TYPES.line.svg({ x1, y1, x2, y2, stroke: p.color || '#000000', width: p.width != null ? r2(p.width / K) : +aw, dash: p.dash || 'solid', startTip: 'none', endTip: arrows && !(a === 'x' && s.boxed === 'x') ? 'stealth' : 'none', opacity: 1 }, { export: true }); };
    if (!s.hideX) frame += ln('x', s.x, xAxisY, s.x + s.w, xAxisY) + (lines === 'left' && s.boxed === 'x' ? ln('x', s.x, s.y, s.x + s.w, s.y) : '');
    if (!s.hideY) frame += ln('y', yAxisX, s.y + s.h, yAxisX, s.y);
  }
  // tick labels, each beside its axis (inner sep .3333em), past the ticks that stick out
  let right = s.x + s.w, low = 0, far = 0; // the axis' right side with its descriptions, where the colour bar starts; how far the numbers reach
  const outX = reachOut(sideX, majorLen) + HALF, outY = reachOut(sideY, majorLen) + HALF, nX = look.numbers.x, nY = look.numbers.y;
  const ex = scaleOf(sT, 'x', L), ey = scaleOf(sT, 'y', L), shift = (p: PartStyle) => [(p.xshift || 0) / K, -(p.yshift || 0) / K];
  if (!s.xticklabelsNone) for (const v of X.major) {
    if (covered(v, xl)) continue;
    const [sx, sy] = shift(nX), q = node(tickLabel(sT, 'x', v, ex), mx(v) + sx, xAxisY + outX + sy, { normal: [0, 1], anchor: nX.anchor, rotate: nX.rotate, st: textSt(nX), color: nX.text }, ctx);
    front += q.svg; low = Math.max(low, q.reach);
    right = Math.max(right, q.x1);
  }
  if (!s.yticklabelsNone) for (const v of Y.major) {
    if (covered(v, yl)) continue;
    const [sx, sy] = shift(nY), q = node(tickLabel(sT, 'y', v, ey), (ySide > 0 ? farSide : yAxisX) + ySide * outY + sx, my(v) + sy, { normal: [ySide, 0], anchor: nY.anchor, rotate: nY.rotate, st: textSt(nY), color: nY.text }, ctx);
    front += q.svg; far = Math.max(far, q.reach);
  }
  for (const a of ['x', 'y'] as const) {
    const E = look.extra[a], dir = a === 'x' ? X : Y;
    if (!E || dir === none) continue;
    const el = E.look, ns = { ...(a === 'x' ? nX : nY), ...(el ? el.numbers[a] : {}) } as PartStyle;
    E.at.forEach((v, k) => {
      if (v < L[a + 'min'] || v > L[a + 'max']) return;
      const p = a === 'x' ? mx(v) : my(v), g = el?.major || {}, len = majorLen, o = reachOut(a === 'x' ? sideX : sideY, len);
      if (E.grid && !g.drawNone) back += `<path d="${a === 'x' ? `M${r2(p)},${s.y}v${s.h}` : `M${s.x},${r2(p)}h${s.w}`}" fill="none" ${pen(g, '#bfbfbf', 0.4)}/>`;
      if (!el?.tick[a].drawNone) frame = `<path d="${a === 'x' ? `M${r2(p)},${r2(xAxisY + o)}v${-len}` + (lines === 'box' ? `M${r2(p)},${r2(s.y - o)}v${len}` : '') : (lines === 'box' || ySide < 0 ? `M${r2(yAxisX - o)},${r2(p)}h${len}` : '') + (lines === 'box' || ySide > 0 ? `M${r2(s.x + s.w + o)},${r2(p)}h${-len}` : '')}" fill="none" ${pen({ ...look.tick[a], ...(el?.tick[a] || {}) }, '#808080', 0.2)}/>` + frame;
      const text = E.labels ? E.labels[k] ?? '' : tickLabel(sT, a, v, a === 'x' ? ex : ey), [sx, sy] = shift(ns);
      const q = a === 'x' ? node(text, p + sx, xAxisY + outX + sy, { normal: [0, 1], anchor: ns.anchor, rotate: ns.rotate, st: textSt(ns), color: ns.text }, ctx) : node(text, (ySide > 0 ? farSide : yAxisX) + ySide * outY + sx, p + sy, { normal: [ySide, 0], anchor: ns.anchor, rotate: ns.rotate, st: textSt(ns), color: ns.text }, ctx);
      front += q.svg;
      if (a === 'x') { low = Math.max(low, q.reach); right = Math.max(right, q.x1); } else far = Math.max(far, q.reach);
    });
  }
  low += outX + look.labelShift.x / K; far += outY + look.labelShift.y / K;
  if (ySide > 0) right = Math.max(right, farSide + far);
  // the power of 10 taken out of the numbers, at the end of its axis
  if (ex && X.major.length && !s.xticklabelsNone) front += node(`$\\cdot 10^{${ex}}$`, s.x + 0.9 * s.w, xAxisY + low - look.labelShift.x / K + 5 / K, { normal: [0, 1], sep: 0, st: textSt(nX), color: nX.text }, ctx).svg;
  if (ey && Y.major.length && !s.yticklabelsNone) front += node(`$\\cdot 10^{${ey}}$`, (ySide > 0 ? farSide : yAxisX) - ySide * 3.2 / K, s.y - 0.03 * s.h - HALF, { anchor: ySide > 0 ? 'south east' : 'south west', sep: 0, st: textSt(nY), color: nY.text }, ctx).svg;

  const xlabel = s.hideX ? '' : s.xlabel, ylabel = s.hideY ? '' : s.ylabel, lX = look.label.x, lY = look.label.y, TL = look.title;
  const words = (p: PartStyle) => ({ st: textSt(p), color: p.text }), IS = 10 / 3 / K; // a node's inner sep (.3333em)
  let titleY = s.y - (look.titleShift ?? 6) / K - HALF;
  // a label placed by its own style: at a share of the axis' box, along the axis (past its numbers), at a named place
  const put = (p: PartStyle, a: 'x' | 'y', x: number, y: number) => {
    const [sx, sy] = shift(p), O: Record<string, [number, number]> = { 'right of origin': [s.x + s.w, xAxisY], 'above origin': [yAxisX, s.y] };
    if (p.at) [x, y] = [s.x + p.at[0] * s.w, s.y + (1 - p.at[1]) * s.h];
    else if (p.along) [x, y] = a === 'x' ? [s.x + p.along.v * s.w, xAxisY + (p.along.past ? low : 0)] : [(ySide > 0 ? farSide : yAxisX) + (p.along.past ? ySide * far : 0), s.y + (1 - p.along.v) * s.h];
    else if (p.corner) [x, y] = O[p.corner] || [s.x + (/west/.test(p.corner) ? 0 : /east/.test(p.corner) ? s.w : s.w / 2), s.y + (/north/.test(p.corner) ? 0 : /south/.test(p.corner) ? s.h : s.h / 2)];
    return [x + sx, y + sy];
  };
  const placed = (p: PartStyle) => !!(p.at || p.along || p.corner || p.fresh);
  const own = (text: any, p: PartStyle, a: 'x' | 'y', base: Place) => { const [x, y] = put(p, a, a === 'x' ? s.x + s.w / 2 : farSide + ySide * far, a === 'x' ? s.y + s.h + low : s.y + s.h / 2); return node(text, x, y, p.fresh ? { anchor: p.anchor || 'center', rotate: p.rotate, ...words(p) } : { ...base, ...(p.anchor ? { anchor: p.anchor } : {}), rotate: (base.rotate || 0) + (p.rotate || 0), ...words(p) }, ctx); };
  if (lines === 'middle' && s.labelCompat) {
    // pgfplots' own places: the x label at the right of the origin, anchor south east; the y label above it, anchor north west
    const q = own(xlabel, placed(lX) ? lX : { ...lX, corner: 'right of origin' }, 'x', { anchor: 'south east' }), t = own(ylabel, placed(lY) ? lY : { ...lY, corner: 'above origin' }, 'y', { anchor: 'north west' });
    front += q.svg + t.svg;
    right = Math.max(right, q.x1);
  } else if (s.labelCompat === 'pre1.3') {
    // before compat 1.3: xlabel absolute (at (0.5,0), below, yshift=-15pt), ylabel absolute (at (0,0.5), xshift=-35pt, rotate=90)
    front += node(xlabel, s.x + s.w / 2, s.y + s.h + 15 / K, { anchor: 'north', ...words(lX) }, ctx).svg;
    front += node(ylabel, s.x - 35 / K, s.y + s.h / 2, { rotate: 90, ...words(lY) }, ctx).svg;
  } else if (lines === 'middle') {
    const q = node(xlabel, s.x + s.w, xAxisY, { anchor: 'west', ...words(lX) }, ctx), t = node(ylabel, yAxisX, s.y, { anchor: 'south', normal: [0, -1], ...words(lY) }, ctx);
    front += q.svg + t.svg;
    right = Math.max(right, q.x1);
    // the y label sits on top of the axis, where the title goes: the title moves up over it (as the export says)
    if (ylabel) titleY = Math.min(titleY, s.y - t.reach);
  } else {
    front += own(xlabel, lX, 'x', { normal: [0, 1] }).svg + own(ylabel, lY, 'y', { normal: [ySide, 0], rotate: 90 }).svg;
  }
  const [tx, ty] = shift(TL);
  front += node(s.title, s.x + (TL.at ? TL.at[0] : 0.5) * s.w + tx, (TL.at ? titleY + (1 - TL.at[1]) * s.h : titleY) + ty, { anchor: TL.anchor || 'south', rotate: TL.rotate, ...words(TL) }, ctx).svg;
  front += legendSvg(s, ctx, entries, look.legend);
  if (s.colorbar) front += colorbarSvg(s, L, ctx, right);
  const errs = L.ev.map((r: any, i: any) => (r.error ? `Series ${i + 1}: ${r.error}` : '')).filter(Boolean);
  if (errs.length && !ctx.export) front += `<text x="${s.x + 6}" y="${s.y + 16}" font-size="11" fill="#c62828" font-family="sans-serif">${esc(errs[0])}</text>`;
  const plots = s.noClip ? body : `<g clip-path="url(#${cid})">${body}</g>`;
  return `<defs><clipPath id="${cid}"><rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"/></clipPath></defs>` +
    back + (s.onTop ? plots + free + frame : frame + plots + free) + front;
}

/** What a 2D plot covers, from its axis box's corner: the box with every text, the legend and the colour bar round it. */
const dataIds = new Map<string, number>();
const dataId = (d: string) => { let n = dataIds.get(d); if (n == null) { if (dataIds.size > 500) dataIds.clear(); dataIds.set(d, (n = dataSeq++)); } return n; };
let dataSeq = 1;
const bounds2d = layoutCache<any, { l: number; t: number; r: number; b: number }>((s) => {
  const { id: _i, x: _x, y: _y, sheet: _s, series, ...rest } = s;
  return JSON.stringify([rest, series.map((q: any) => ({ ...q, data: q.data ? dataId(q.data) : 0 })), TD.math && TD.math.engine]);
}, (s) => {
  const before = room;
  room = { x0: 0, y0: 0, x1: s.w, y1: s.h };
  try { render2d({ ...s, x: 0, y: 0 }, { measure: true, export: true }); return { l: room.x0, t: room.y0, r: room.x1, b: room.y1 }; } finally { room = before; }
});

// =====================================================================
// 3D rendering (pgfplots view={h}{v} projection)
// =====================================================================
function proj3(s: any, L: any) {
  const h = ((s.view?.[0] ?? 25) * Math.PI) / 180, v = ((s.view?.[1] ?? 30) * Math.PI) / 180;
  const ex = [Math.cos(h), -Math.sin(h) * Math.sin(v)], ey = [Math.sin(h), Math.cos(h) * Math.sin(v)], ez = [0, Math.cos(v)];
  const dv = [Math.sin(h) * Math.cos(v), -Math.cos(h) * Math.cos(v), Math.sin(v)]; // towards viewer
  const raw = (u: any, w: any, t: any) => [u * ex[0] + w * ey[0] + t * ez[0], u * ex[1] + w * ey[1] + t * ez[1]];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const u of [0, 1]) for (const w of [0, 1]) for (const t of [0, 1]) { const p = raw(u, w, t); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const nrm = (x: any, y: any, z: any) => [(x - L.xmin) / (L.xmax - L.xmin), (y - L.ymin) / (L.ymax - L.ymin), (z - L.zmin) / (L.zmax - L.zmin)];
  const P = (x: any, y: any, z: any) => {
    const [u, w, t] = nrm(x, y, z), p = raw(u, w, t);
    return { x: s.x + ((p[0] - x0) / (x1 - x0 || 1)) * s.w, y: s.y + s.h - ((p[1] - y0) / (y1 - y0 || 1)) * s.h, d: u * dv[0] + w * dv[1] + t * dv[2] };
  };
  const Pn = (u: any, w: any, t: any) => P(L.xmin + u * (L.xmax - L.xmin), L.ymin + w * (L.ymax - L.ymin), L.zmin + t * (L.zmax - L.zmin));
  return { P, Pn, dv };
}
function render3d(s: any, ctx: any) {
  const L = limits(s);
  const { P, Pn, dv } = proj3(s, L);
  const aw = r2(s.lineWidth ?? AXIS_W);
  const ln = (a: any, b: any, col = '#000', w = aw) => `<path d="M${r2(a.x)},${r2(a.y)}L${r2(b.x)},${r2(b.y)}" stroke="${col}" stroke-width="${w}"/>`;
  let back = '', body = '', front = '';
  // back faces: for each axis choose the side facing away from the viewer
  const bu = dv[0] > 0 ? 0 : 1, bw = dv[1] > 0 ? 0 : 1, bt = 0;
  const axLen = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
  // a hidden axis: no edges, ticks, grid, tick labels or label of its own
  const xt = s.hideX ? [] : axisTicks(s, 'x', L.xmin, L.xmax, axLen(Pn(0, 0, 0), Pn(1, 0, 0)), 5), yt = s.hideY ? [] : axisTicks(s, 'y', L.ymin, L.ymax, axLen(Pn(0, 0, 0), Pn(0, 1, 0)), 5), zt = s.hideZ ? [] : axisTicks(s, 'z', L.zmin, L.zmax, axLen(Pn(0, 0, 0), Pn(0, 0, 1)), 5);
  const nu = (v: any) => (v - L.xmin) / (L.xmax - L.xmin), nw = (v: any) => (v - L.ymin) / (L.ymax - L.ymin), nt = (v: any) => (v - L.zmin) / (L.zmax - L.zmin);
  if (s.grid) {
    const gc = '#bfbfbf', gw = r2(0.5 / K); // pgfplots' major grid: gray!50
    for (const v of xt) { back += ln(Pn(nu(v), bw, 0), Pn(nu(v), bw, 1), gc, gw) + ln(Pn(nu(v), 0, bt), Pn(nu(v), 1, bt), gc, gw); }
    for (const v of yt) { back += ln(Pn(bu, nw(v), 0), Pn(bu, nw(v), 1), gc, gw) + ln(Pn(0, nw(v), bt), Pn(1, nw(v), bt), gc, gw); }
    for (const v of zt) { back += ln(Pn(bu, 0, nt(v)), Pn(bu, 1, nt(v)), gc, gw) + ln(Pn(0, bw, nt(v)), Pn(1, bw, nt(v)), gc, gw); }
  }
  // back-face frame edges
  const edges = [];
  for (const w of [0, 1]) for (const t of [0, 1]) edges.push([[0, w, t], [1, w, t]]);
  for (const u of [0, 1]) for (const t of [0, 1]) edges.push([[u, 0, t], [u, 1, t]]);
  for (const u of [0, 1]) for (const w of [0, 1]) edges.push([[u, w, 0], [u, w, 1]]);
  for (const [a, b] of edges) {
    const onBack = (a[0] === bu && b[0] === bu) || (a[1] === bw && b[1] === bw) || (a[2] === bt && b[2] === bt);
    if (!onBack) continue;
    if ((a[0] !== b[0] && s.hideX) || (a[1] !== b[1] && s.hideY) || (a[2] !== b[2] && s.hideZ)) continue;
    // pgfplots draws the hidden edges (the floor's back edges, the far vertical) grey, the visible frame black
    const floorBack = a[2] === 0 && b[2] === 0 && ((a[1] === b[1] && a[1] === bw) || (a[0] === b[0] && a[0] === bu));
    const zEdge = a[0] === b[0] && a[1] === b[1];
    const farZ = zEdge && a[0] !== bu && a[1] === bw;
    back += ln(Pn(...(a as [any, any, any])), Pn(...(b as [any, any, any])), floorBack || farZ ? '#808080' : '#000');
  }
  // series
  const items: any[] = [];
  const entries: any[] = [];
  s.series.forEach((ser: any, i: any) => {
    const r = L.ev[i];
    if (r.error) return;
    if (r.xs && (ser.kind === 'surface' || ser.kind === 'mesh')) {
      for (let j = 0; j < r.ys.length - 1; j++) {
        for (let k = 0; k < r.xs.length - 1; k++) {
          const zz = [r.z[j][k], r.z[j][k + 1], r.z[j + 1][k + 1], r.z[j + 1][k]];
          if (!zz.every(isFinite)) continue;
          const c = [P(r.xs[k], r.ys[j], zz[0]), P(r.xs[k + 1], r.ys[j], zz[1]), P(r.xs[k + 1], r.ys[j + 1], zz[2]), P(r.xs[k], r.ys[j + 1], zz[3])];
          const col = cmap(mapOf(s), ((zz[0] + zz[1] + zz[2] + zz[3]) / 4 - L.mmin) / (L.mmax - L.mmin));
          const d = 'M' + c.map((p) => r2(p.x) + ',' + r2(p.y)).join('L') + 'Z';
          items.push({
            d: (c[0].d + c[1].d + c[2].d + c[3].d) / 4,
            svg: ser.kind === 'surface'
              ? `<path d="${d}" fill="${col}" stroke="#000" stroke-opacity="0.25" stroke-width="${aw}" stroke-linejoin="round"/>`
              : `<path d="${d}" fill="none" stroke="${col}" stroke-width="${r2(ser.width ?? 1)}"/>`,
          });
        }
      }
    } else if (r.grid3) {
      const G = r.grid3;
      for (let j = 0; j < G.length - 1; j++) {
        for (let k = 0; k < G[j].length - 1; k++) {
          const q = [G[j][k], G[j][k + 1], G[j + 1][k + 1], G[j + 1][k]];
          if (!q.every((p) => p.every(isFinite))) continue;
          const c = q.map((p) => P(p[0], p[1], p[2]));
          const col = cmap(mapOf(s), ((q[0][2] + q[1][2] + q[2][2] + q[3][2]) / 4 - L.mmin) / (L.mmax - L.mmin));
          items.push({ d: (c[0].d + c[1].d + c[2].d + c[3].d) / 4, svg: `<path d="${'M' + c.map((p) => r2(p.x) + ',' + r2(p.y)).join('L') + 'Z'}" fill="${col}" stroke="#000" stroke-opacity="0.25" stroke-width="${aw}" stroke-linejoin="round"/>` });
        }
      }
    } else if (r.curve3) {
      const C = r.curve3, sc = TD.css(ser.color), dash = ser.dash === 'dashed' ? ` stroke-dasharray="${r2(3 / K)} ${r2(2.2 / K)}"` : ser.dash === 'dotted' ? ` stroke-dasharray="0.01 ${r2(2 / K)}"` : '';
      for (let i = 0; i < C.length - 1; i++) {
        if (!C[i].every(isFinite) || !C[i + 1].every(isFinite)) continue;
        const a = P(...(C[i] as [any, any, any])), b = P(...(C[i + 1] as [any, any, any]));
        items.push({ d: (a.d + b.d) / 2 + 1e-6, svg: `<path d="M${r2(a.x)},${r2(a.y)}L${r2(b.x)},${r2(b.y)}" stroke="${sc}" stroke-width="${r2(ser.width ?? 1)}" stroke-linecap="round" fill="none"${dash}/>` });
      }
    } else if (r.pts3) {
      for (const p of r.pts3) {
        const q = P(p[0], p[1], p[2]);
        items.push({ d: q.d, svg: markSvg(ser.mark === 'none' ? '*' : ser.mark, q.x, q.y, ser.color, ser.width ?? 1) });
      }
    }
    if (ser.legend) entries.push({ text: ser.legend, pic: picOf(ser), color: ser.color, kind: ser.kind, width: ser.width ?? 1, dash: 'solid', mark: ser.mark === 'none' ? '*' : ser.mark });
  });
  items.sort((a, b) => a.d - b.d);
  body = items.map((it) => it.svg).join('');
  // tick labels on front-bottom edges
  const center = Pn(0.5, 0.5, 0.5);
  const lab = (a: any, b: any, vals: any, mapN: any, mk: any, label: any, tsh = [0, 0], lsh = [0, 0]) => {
    let o = '';
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let dir = { x: mid.x - center.x, y: mid.y - center.y };
    const l = Math.hypot(dir.x, dir.y) || 1; dir = { x: dir.x / l, y: dir.y / l };
    for (const v of vals) {
      const p = mk(mapN(v));
      o += ln(p, { x: p.x - dir.x * 3, y: p.y - dir.y * 3 });
      const tb = TD.textBox(tickTex(v), NORMAL);
      const off = 4 + Math.abs(dir.x) * tb.w / 2 + Math.abs(dir.y) * tb.h / 2;
      o += txt(tickTex(v), p.x + dir.x * off + tsh[0], p.y + dir.y * off + tsh[1], ctx, NORMAL);
    }
    if (label) {
      const lb = TD.textBox(label, NORMAL);
      const off = 26 + Math.abs(dir.x) * lb.w / 2 + Math.abs(dir.y) * lb.h / 2;
      o += txt(label, mid.x + dir.x * off + lsh[0], mid.y + dir.y * off + lsh[1], ctx, NORMAL);
    }
    return o;
  };
  const fw = 1 - bw, fu = 1 - bu;
  front += lab(Pn(0, fw, 0), Pn(1, fw, 0), xt, nu, (n: any) => Pn(n, fw, 0), s.hideX ? '' : s.xlabel, [0, -2], [-3.2, 3.4]); // shifts measured against pgfplots (view 25/30)
  front += lab(Pn(fu, 0, 0), Pn(fu, 1, 0), yt, nw, (n: any) => Pn(fu, n, 0), s.hideY ? '' : s.ylabel, [-2.1, 3.1], [6, 16]);
  // z axis: the vertical edge furthest left on screen
  let best: any = null;
  for (const u of [0, 1]) for (const w of [0, 1]) { const p = Pn(u, w, 0); if (!best || p.x < best.p.x) best = { u, w, p }; }
  front += lab(Pn(best.u, best.w, 0), Pn(best.u, best.w, 1), zt, nt, (n: any) => Pn(best.u, best.w, n), s.hideZ ? '' : s.zlabel, [0, 0], [-1.6, 2.4]);
  front += txt(s.title, s.x + s.w / 2, s.y - 6, ctx, NORMAL, 'south');
  front += legendSvg(s, ctx, entries);
  if (s.colorbar) front += colorbarSvg(s, L, ctx);
  const errs = L.ev.map((r: any, i: any) => (r.error ? `Series ${i + 1}: ${r.error}` : '')).filter(Boolean);
  if (errs.length && !ctx.export) front += `<text x="${s.x + 6}" y="${s.y + 16}" font-size="11" fill="#c62828" font-family="sans-serif">${esc(errs[0])}</text>`;
  return back + body + front;
}

// =====================================================================
// pgfplots export
// =====================================================================
const texArg = (t: any) => `{${TD.tikzText(t)}}`;
/** Writes an axis' numbers: to 4 decimals, more where the axis covers less than 1; to 6 digits on a logarithmic one. */
function numbersOf(lo: number, hi: number, log: boolean) {
  if (log) return (v: any) => String(+(+v).toPrecision(6));
  const d = Math.max(0, Math.ceil(-Math.log10(hi - lo) - 1e-9)), k = 10 ** (4 + Math.min(d, 12));
  return d ? (v: any) => { const n = Math.round(v * k) / k; return Object.is(n, -0) ? '0' : String(+n.toPrecision(12)); } : f4;
}
/** A series' error bars as pgfplots' options; they end the option list (error bars/.cd). */
function errorOpts(ser: any, X: any) {
  const o: string[] = ['error bars/.cd'];
  for (const a of ['x', 'y'] as const) {
    const e = ser[a + 'err'];
    if (!e) continue;
    o.push(`${a} dir=${e.dir || 'both'}`, e.by === 'fixed' ? `${a} fixed=${f4(num(e.v, 0))}` : e.by === 'percent' ? `${a} fixed relative=${f4(num(e.v, 0) / 100)}` : `${a} explicit`);
  }
  const st = [...(ser.dash && ser.dash !== 'solid' && !ser.errDash && ser.kind !== 'bar' ? ['solid'] : []), ...(ser.errColor ? [`draw=${X.col(ser.errColor)}`] : ser.kind === 'bar' && !ser.fill ? ['black'] : [])];
  if (st.length) o.push(`error bar style={${st.join(', ')}}`);
  return o;
}
function plotTikz(s: any, X: any) {
  const { opts, body } = axisCode(s, X);
  return ['\\begin{axis}[', ...opts.map((x, i) => '  ' + x + (i < opts.length - 1 ? ',' : '')), ']', ...body, '\\end{axis}'].join('\n');
}
/** Plots set out as panels (src/domain/panels.ts) as one groupplot: what they share once, then each with its own. */
function panelsTikz(G: PanelGrid<any>, X: any, mark: (ids: any[], code: string) => string) {
  X.libs.add('pgfplots.groupplots');
  const cm = (v: number) => `${+(v / PX).toFixed(4)}cm`, P = G.cells.map((s: any) => axisCode(s, X, true));
  // (only what comes first in every panel: an option means the same before or after the rest)
  const shared = P[0].opts.filter((o) => /^(scale only axis$|(width|height|[xy]mode|[xy](min|max))=)/.test(o) && P.every((p) => p.opts.includes(o)));
  const group = [...(G.name !== 'group' ? [`group name=${G.name}`] : []), `group size=${G.cols} by ${G.rows}`, ...(G.cols > 1 ? [`horizontal sep=${cm(G.hsep)}`] : []), ...(G.rows > 1 ? [`vertical sep=${cm(G.vsep)}`] : [])];
  const first = G.cells[0], at = [`at={(${cm(first.x)},${cm(-(first.y + first.h))})}`, 'anchor=south west'];
  return ['\\begin{groupplot}[', `  group style={${group.join(', ')}}${shared.length ? ',' : ''}`, ...shared.map((o, i) => '  ' + o + (i < shared.length - 1 ? ',' : '')), ']',
    ...P.map((p, k) => {
      const own = [...(k ? [] : at), ...p.opts.filter((o) => !shared.includes(o))];
      return mark([G.cells[k].id], ['\\nextgroupplot[', ...own.map((o, i) => '  ' + o + (i < own.length - 1 ? ',' : '')), ']', ...p.body].join('\n'));
    }), '\\end{groupplot}'].join('\n');
}
TD.plotPanels = { grid: panelGrid, next: nextPanel, tikz: panelsTikz };
/** An axis' options and what is in it. `panel`: one of a groupplot's, which places and names it. */
function axisCode(s0: any, X: any, panel = false): { opts: string[]; body: string[] } {
  X.pkgs.add('pgfplots');
  const L = limits(s0);
  // a cleared axis (no data) has automatic ticks, written as such
  const s = L.cleared ? autoTicks(s0) : s0;
  const flat = s.dim !== 3, xl = isLog(s, 'x'), yl = isLog(s, 'y'), look = axisLook(s.opts);
  const fx = flat ? numbersOf(L.xmin, L.xmax, xl) : f4, fy = flat ? numbersOf(L.ymin, L.ymax, yl) : f4;
  const o = [
    // explicit cm: a bare (x,y) here is read in the axis' own units, not the picture's
    ...(panel ? [] : [`at={(${f(s.x / PX)}cm,${f(-(s.y + s.h) / PX)}cm)}`, 'anchor=south west']), 'scale only axis',
    `width=${panel ? +(s.w / PX).toFixed(4) : X.len(s.w)}cm`, `height=${panel ? +(s.h / PX).toFixed(4) : X.len(s.h)}cm`,
    ...(xl ? ['xmode=log'] : []), ...(yl ? ['ymode=log'] : []),
    `xmin=${fx(L.xmin)}`, `xmax=${fx(L.xmax)}`, `ymin=${fy(L.ymin)}`, `ymax=${fy(L.ymax)}`,
  ];
  if (s.dim === 3) {
    o.push(`zmin=${f4(L.zmin)}`, `zmax=${f4(L.zmax)}`, `view={${f(s.view?.[0] ?? 25)}}{${f(s.view?.[1] ?? 30)}}`);
    const { Pn } = proj3(s, L), axLen = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
    o.push(`xtick={${axisTicks(s, 'x', L.xmin, L.xmax, axLen(Pn(0, 0, 0), Pn(1, 0, 0)), 5).join(',')}}`, `ytick={${axisTicks(s, 'y', L.ymin, L.ymax, axLen(Pn(0, 0, 0), Pn(0, 1, 0)), 5).join(',')}}`, `ztick={${axisTicks(s, 'z', L.zmin, L.zmax, axLen(Pn(0, 0, 0), Pn(0, 0, 1)), 5).join(',')}}`);
  } else {
    // (a logarithmic axis finds its own ticks, the marks between them too: an explicit list has none)
    for (const a of ['x', 'y'] as const) {
      const own = Array.isArray(s[a + 'tick']);
      if (!isLog(s, a) || own) { const T = tickSet(s, a, L).major; o.push(`${a}tick=${T.length ? `{${T.join(',')}}` : '\\empty'}`); } // (an empty list is pgfplots' automatic ticks)
      if (!isLog(s, a) && s[a + 'minor'] > 0) o.push(`minor ${a} tick num=${Math.round(s[a + 'minor'])}`);
    }
    // bars and areas stand on the lower end of a logarithmic axis (pgfplots' own origin there is 1)
    if (!s.pgfAuto && look.logFloor == null && s.series.some((q: any) => isAcross(q) ? xl : yl && (q.kind === 'bar' || q.kind === 'area'))) o.push('log origin=infty');
    const right = s.yRight && s.axisLines !== 'middle';
    if (s.axisLines === 'left' && (right || s.boxed === 'x')) {
      o.push(`axis x line${s.plainAxis ? '*' : ''}=${s.boxed === 'x' ? 'box' : 'bottom'}`, `axis y line${s.plainAxis ? '*' : ''}=${right ? 'right' : 'left'}`);
      if (!s.plainAxis) { o.push(`${s.boxed === 'x' ? 'y ' : ''}axis line style={-{Stealth}}`); X.libs.add('arrows.meta'); }
    } else if (right) o.push('yticklabel pos=right');
    if (s.axisLines === 'middle' || (s.axisLines === 'left' && !right && s.boxed !== 'x')) {
      if (s.plainAxis) o.push(`axis lines*=${s.axisLines}`);
      else { o.push(`axis lines=${s.axisLines}`, 'axis line style={-{Stealth}}'); X.libs.add('arrows.meta'); }
    }
    // an axis read from code with an older compat level: its labels where that puts them
    if (s.labelCompat === 'pre1.3') o.push('every axis x label/.style={at={(0.5,0)}, below, yshift=-15pt}', 'every axis y label/.style={at={(0,0.5)}, xshift=-35pt, rotate=90}');
    else if (s.axisLines === 'middle' && !s.labelCompat) {
      o.push('every axis x label/.style={at={(current axis.right of origin)}, anchor=west}', `every axis y label/.style={at={(current axis.above origin)}, anchor=south${s.ylabel && s.title ? ', name=ylabel' : ''}}`);
      // the y label is on top of the axis, where the title would go: the title goes above it
      if (s.ylabel && s.title) o.push('every axis title shift=0pt', 'title style={at={(ylabel.north -| current axis.north)}}');
    }
  }
  // a line width for the whole axis: its lines, and drawing in it that sets none (its plots each say theirs)
  if (s.lineWidth != null) o.push(`line width=${X.pt(s.lineWidth)}`);
  if (s.grid) {
    if (!flat || (!s.gridOnly && !s.gridMinor)) o.push('grid=major');
    else if (!s.gridOnly) o.push('grid=both');
    else o.push(`${s.gridOnly}majorgrids=true`, ...(s.gridMinor ? [`${s.gridOnly}minorgrids=true`] : []));
  }
  if (flat && s.onTop) o.push('axis on top');
  for (const a of ['x', 'y', ...(s.dim === 3 ? ['z'] : [])]) if (s['hide' + a.toUpperCase()]) o.push(`hide ${a} axis`);
  if (s.axisLineNone) o.push('axis line style={draw=none}');
  for (const a of ['x', 'y']) if (s[a + 'ticklabelsNone']) o.push(`${a}ticklabels={}`);
  // labels of their own (symbolic coords: the symbols, at the ticks at their places), for the ticks written above
  if (flat) for (const a of ['x', 'y'] as const) if ((s[a + 'sym'] || Array.isArray(s[a + 'ticklabels'])) && !s[a + 'ticklabelsNone']) {
    o.push(`${a}ticklabels={${tickSet(s, a, L).major.map((v: any) => `{${tickLabel(s, a, v)}}`).join(',')}}`);
  }
  if (s.name && !panel) o.push(`name={${s.name}}`);
  if (s.noClip || (s.annot?.length && s.annotClip === false)) o.push('clip=false');
  if (s.title) o.push(`title=${texArg(s.title)}`);
  if (s.xlabel) o.push(`xlabel=${texArg(s.xlabel)}`);
  if (s.ylabel) o.push(`ylabel=${texArg(s.ylabel)}`);
  if (s.dim === 3 && s.zlabel) o.push(`zlabel=${texArg(s.zlabel)}`);
  const way = stackWay(s);
  if (way != null) { o.push(`stack plots=${'xy'[way]}`, ...(s.stackNeg === 'previous' ? [] : ['stack negative=separate'])); }
  const needsMap = s.series.some((q: any) => GRID_KINDS.includes(q.kind)) || s.colorbar;
  if (needsMap) o.push(cmapTikz(mapOf(s)), `point meta min=${f4(L.mmin)}`, `point meta max=${f4(L.mmax)}`);
  if (s.colorbar) o.push('colorbar');
  if (s.series.some((q: any) => q.legend) && !look.legendAway) {
    if (s.legendPos === 'none') o.push('legend style={draw=none}', 'legend entries={}');
    else if (s.legendPos && s.legendPos !== 'default') o.push(`legend pos=${s.legendPos}`);
  }
  // the axis' other options, as written
  if (String(s.opts || '').trim() && balanced(s.opts)) o.push(...readOpts(s.opts).map((q) => (q.v == null ? q.k : `${q.k}={${q.v}}`)));
  const lines: string[] = [];
  const bars = s.series.filter((q: any) => q.kind === 'bar');
  // fill between, first (pgfplots draws it under the plots): the region as a filled polygon
  for (const ser of s.series) if (ser.kind === 'fill') {
    const P = fillBetween(s, L, ser);
    if (!P || P.length < 3) continue;
    const po = [`fill=${X.col(ser.fill || ser.color)}`, ser.stroke ? `draw=${X.col(ser.color)}, line width=${X.pt(ser.width ?? 1)}` : 'draw=none', 'forget plot'];
    if (ser.fillOpacity != null) po.push(`fill opacity=${f(ser.fillOpacity)}`);
    if ((ser.opacity ?? 1) < 1) po.push(`opacity=${f(ser.opacity)}`);
    lines.push(`  \\addplot[${po.join(', ')}] coordinates {${P.map((p: any) => `(${fx(p[0])},${fy(p[1])})`).join(' ')}} --cycle;`);
  }
  // TikZ in the axis, as written, in its place among the plots
  const annot = (i: number, last = false) => { for (const a of s.annot || []) if (last ? a.at >= i : a.at === i) lines.push(...String(a.code).split('\n').map((l) => '  ' + l.trim())); };
  s.series.forEach((ser: any, i: any) => {
    annot(i);
    const r = L.ev[i];
    if (ser.kind === 'fill' && ser.legend && s.legendPos !== 'none') lines.push(`  \\addlegendimage{area legend, fill=${X.col(ser.fill || ser.color)}, draw=${ser.stroke ? `${X.col(ser.color)}, line width=${X.pt(ser.width ?? 1)}` : 'none'}${ser.fillOpacity != null ? `, fill opacity=${f(ser.fillOpacity)}` : ''}}`, `  \\addlegendentry${texArg(ser.legend)}`);
    if (r.error) return;
    const col = X.col(ser.color), w = ser.width ?? 1;
    const po: any[] = [];
    const legend = ser.legend && s.legendPos !== 'none';
    const style = () => {
      po.push(`color=${col}`, `line width=${X.pt(w)}`);
      if (ser.dash && ser.dash !== 'solid' && dashOf(ser.dash, 1)) po.push(ser.dash);
      if ((ser.opacity ?? 1) < 1) po.push(`opacity=${f(ser.opacity)}`);
    };
    const mark = (m: any) => {
      if (!m || m === 'none') return ['no marks'];
      // (the marks' outline takes the line's dash unless told otherwise)
      const mo = [...(ser.dash && ser.dash !== 'solid' && !ser.markDash ? ['solid'] : []), ...(ser.markFill && /\*$/.test(m) ? [`fill=${X.col(ser.markFill)}`] : [])];
      return [`mark=${m}`, ...(ser.markSize != null && Math.abs(ser.markSize - 2) > 1e-3 ? [`mark size=${f(ser.markSize)}pt`] : []), ...(mo.length ? [`mark options={${mo.join(', ')}}`] : []),
        ...(ser.markRepeat > 1 ? [`mark repeat=${ser.markRepeat}`, ...(ser.markPhase > 1 ? [`mark phase=${ser.markPhase}`] : [])] : [])];
    };
    // what ends a plot's options: its own others as written, then its error bars
    const last = () => {
      if (ser.values && r.pts && !r.xs) {
        // (pgfplots writes a stacked bar's own value in its middle under this name only)
        if (r.raw && ser.kind === 'bar') po.push(`nodes near coords ${'xy'[way!]}bar stacked configuration`);
        po.push('nodes near coords');
      }
      if (way != null && ser.unstacked) po.push('stack plots=false');
      if (String(ser.opts || '').trim() && balanced(ser.opts)) po.push(...readOpts(ser.opts).map((q) => (q.v == null ? q.k : `${q.k}={${q.v}}`)));
      if (!legend) po.push('forget plot');
      if (hasErrors(ser)) po.push(...errorOpts(ser, X));
    };
    const fromExpr = r.pgf && !r.xs;
    const span = () => (Array.isArray(ser.at) && ser.at.length ? [`samples at={${ser.at.map(fx).join(',')}}`] : [`domain=${fx(r.domain[0])}:${fx(r.domain[1])}`, `samples=${Math.max(2, Math.min(400, Math.round(ser.samples || 25)))}`]);
    // a hatch over the fill (or alone)
    const hatched = () => { if (!ser.hatch || !hatchFill(ser.hatch, '#000000')) return; X.libs.add('patterns'); const q = `pattern=${ser.hatch.name}, pattern color=${X.col(ser.hatch.color || '#000000')}`; po.push(ser.fill === 'none' ? q : `postaction={${q}}`); };
    for (const a of ['x', 'y'] as const) if (ser.restrict?.[a]) po.push(`restrict ${a} to domain=${f(ser.restrict[a][0])}:${f(ser.restrict[a][1])}`);
    const coords = () => {
      const ye = hasErrors(ser) ? ser.yerr : null, xe = hasErrors(ser) ? ser.xerr : null, two = ye?.by === 'data2' || xe?.by === 'data2', from = /^data/;
      const at = (e: any, i0: number, row: number[], minus: boolean) => (e && from.test(e.by) ? (e.by === 'data2' && minus ? row[i0 + 1] : row[i0]) : 0);
      const ny = ye && from.test(ye.by) ? (ye.by === 'data2' ? 2 : 1) : 0, any = ny || (xe && from.test(xe.by));
      const fin = (v: number) => (isFinite(v) ? v : 0);
      return (r.raw || r.pts).map((p: any, k: number) => {
        const row = (r.rows || [])[k] || [], e = (minus: boolean) => `(${fx(fin(at(xe, 2 + ny, row, minus)))},${fy(fin(at(ye, 2, row, minus)))})`;
        const q = isFinite(p[0]) ? p : row.length ? row : p; // (a point left out by restrict … to domain, which is written too)
        return `(${fx(q[0])},${fy(q[1])})${!any || !r.rows ? '' : two ? ` += ${e(false)} -= ${e(true)}` : ` +- ${e(false)}`}`;
      }).join(' ');
    };
    const okPt = (p: any) => isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) < 1e6 && Math.abs(p[1]) < 1e6;
    const coordsOf = (list: any) => list.filter(okPt).map((p: any) => `(${fx(p[0])},${fy(p[1])})`).join(' ');
    // a curve with gaps (asymptotes, undefined points): pgfplots lifts the pen at `nan` with unbounded coords=jump
    const curveOf = (opts: any, list: any) => {
      const parts = []; let gap = false, open = false;
      for (const p of list) {
        if (okPt(p)) { parts.push(`(${fx(p[0])},${fy(p[1])})`); open = true; }
        else if (open) { parts.push('(nan,nan)'); open = false; gap = true; }
      }
      while (parts.length && parts[parts.length - 1] === '(nan,nan)') parts.pop();
      return `\\addplot[${[...opts, ...(gap ? ['unbounded coords=jump'] : [])].join(', ')}] coordinates {${parts.join(' ')}};`;
    };
    const keyOf = (q: any) => { const p = picOf(q); return /bar$/.test(p) ? `${way != null ? 'single ' : ''}${p} legend` : `${p === 'area' ? 'area' : 'line'} legend`; };
    let cmd = '';
    switch (ser.kind) {
      case 'key': { // an entry of the legend alone
        if (!legend) return;
        style();
        const p = picOf(ser);
        if (p === 'line' || p === 'scatter') po.push(...(p === 'scatter' ? ['only marks'] : []), ...mark(p === 'scatter' && (!ser.mark || ser.mark === 'none') ? '*' : ser.mark), 'line legend');
        else { po.push(`fill=${ser.fill === 'none' ? 'none' : ser.fill ? X.col(ser.fill) : col}`, ...(ser.drawNone ? ['draw=none'] : []), ...(ser.fillOpacity != null ? [`fill opacity=${f(ser.fillOpacity)}`] : []), keyOf(ser)); hatched(); }
        cmd = `\\addlegendimage{${po.join(', ')}}`;
        break;
      }
      case 'line': case 'scatter': case 'area': {
        style();
        if (ser.drawNone) po.push('draw=none');
        if (ser.kind === 'scatter') po.push('only marks', ...mark(!ser.mark || ser.mark === 'none' ? '*' : ser.mark));
        else { if (ser.steps) po.push(ser.steps === 'stem' ? 'ycomb' : ser.steps === 'left' ? 'const plot' : `const plot mark ${ser.steps}`); else if (ser.smooth) po.push('smooth', ...(ser.tension != null ? [`tension=${f(ser.tension)}`] : [])); po.push(...mark(ser.mark)); }
        if (ser.kind === 'area') po.push(`fill=${ser.fill === 'none' ? 'none' : ser.fill ? X.col(ser.fill) : col}`, `fill opacity=${f(ser.fillOpacity ?? (ser.fill ? 1 : 0.3))}`, ...(legend && ser.key !== 'line' ? [keyOf(ser)] : []));
        if (ser.kind === 'area') hatched(); else if (legend && ser.key) po.push(keyOf(ser));
        if (fromExpr) po.push(...span());
        last();
        cmd = `\\addplot[${po.join(', ')}] ${fromExpr ? `{${r.pgf}}` : `coordinates {${coords()}}`}${ser.kind === 'area' ? ' \\closedcycle' : ''};`;
        break;
      }
      case 'bar': {
        const bw = ser.barWidth || 12, shift = barShift(s, bars, ser);
        po.push(isAcross(ser) ? 'xbar' : 'ybar', `bar width=${X.len(bw)}cm`, `bar shift=${X.len(shift)}cm`, `fill=${ser.fill === 'none' ? 'none' : ser.fill ? X.col(ser.fill) : col}`, `draw=${ser.drawNone ? 'none' : col}`);
        if (ser.fill) po.push(`line width=${X.pt(w)}`);
        hatched();
        if ((ser.fillOpacity ?? 1) < 1) po.push(`fill opacity=${f(ser.fillOpacity)}`);
        if ((ser.opacity ?? 1) < 1) po.push(`opacity=${f(ser.opacity)}`);
        if (legend) po.push(keyOf(ser));
        if (fromExpr) po.push(...span());
        last();
        cmd = `\\addplot[${po.join(', ')}] ${fromExpr ? `{${r.pgf}}` : `coordinates {${coords()}}`};`;
        break;
      }
      case 'contour': {
        cmd = r.lines.map((l: any) => `\\addplot[draw=${X.col(cmap(mapOf(s), (l.level - L.mmin) / (L.mmax - L.mmin)))}, line width=${X.pt(w)}, no marks, forget plot] coordinates {${l.pts.map((p: any) => `(${fx(p[0])},${fy(p[1])})`).join(' ')}};`).join('\n');
        break;
      }
      case 'heatmap': {
        const rows: any[] = [];
        r.ys.forEach((yv: any, j: any) => r.xs.forEach((xv: any, k: any) => rows.push(`    ${fx(xv)} ${fy(yv)} ${f4(r.z[j][k])}`)));
        cmd = `\\addplot[matrix plot*, mesh/cols=${r.xs.length}, point meta=explicit${legend ? '' : ', forget plot'}] table[meta=z] {\n    x y z\n${rows.join('\n')}\n  };`;
        break;
      }
      case 'param3d': {
        po.push('surf', 'shader=faceted', 'z buffer=sort', `domain=${f4(r.domain[0])}:${f4(r.domain[1])}`, `y domain=${f4(r.ydomain[0])}:${f4(r.ydomain[1])}`, `samples=${r.samples}`);
        if (!legend) po.push('forget plot');
        cmd = `\\addplot3[${po.join(', ')}] ({${r.pgf3[0]}}, {${r.pgf3[1]}}, {${r.pgf3[2]}});`;
        break;
      }
      case 'curve3d': {
        style(); po.push('no marks', `domain=${f4(r.domain[0])}:${f4(r.domain[1])}`, `samples=${r.curve3.length}`, 'samples y=0');
        if (!legend) po.push('forget plot');
        cmd = `\\addplot3[${po.join(', ')}] ({${r.pgf3[0]}}, {${r.pgf3[1]}}, {${r.pgf3[2]}});`;
        break;
      }
      case 'surface': case 'mesh': {
        po.push(ser.kind === 'surface' ? 'surf' : 'mesh', ser.kind === 'surface' ? 'shader=faceted' : `line width=${X.pt(w)}`,
          `domain=${f4(r.domain[0])}:${f4(r.domain[1])}`, `y domain=${f4(r.ydomain[0])}:${f4(r.ydomain[1])}`, `samples=${r.xs.length}`);
        if (!legend) po.push('forget plot');
        cmd = `\\addplot3[${po.join(', ')}] {${r.pgf}};`;
        break;
      }
      case 'param': case 'polar': case 'xofy': {
        style(); po.push('no marks');
        if (!legend) po.push('forget plot');
        cmd = curveOf(po, r.pts);
        break;
      }
      case 'ineq': case 'between': {
        const A = r.pts.filter(okPt), up = ser.rel === '>' || ser.rel === '>=';
        const cl = (p: any) => [p[0], Math.max(L.ymin, Math.min(L.ymax, p[1]))];
        const poly = ser.kind === 'between' ? [...A.map(cl), ...(r.pts2 || []).filter(okPt).reverse().map(cl)]
          : A.length ? [[A[0][0], up ? L.ymax : L.ymin], ...A.map(cl), [A[A.length - 1][0], up ? L.ymax : L.ymin]] : [];
        const out = [];
        if (poly.length > 2) out.push(`\\addplot[draw=none, fill=${col}, fill opacity=${f(ser.fillOpacity ?? 0.25)}, forget plot] coordinates {${coordsOf(poly)}};`);
        const strict = ser.kind === 'ineq' && (ser.rel === '<' || ser.rel === '>');
        style(); po.push('no marks');
        if (strict && !po.includes('dashed')) po.push('dashed');
        const curves = ser.kind === 'between' ? [r.pts2 || [], r.pts] : [r.pts];
        curves.forEach((c, ci) => out.push(curveOf([...po, ...(ci < curves.length - 1 || !legend ? ['forget plot'] : [])], c)));
        cmd = out.join('\n');
        break;
      }
      case 'implicit': case 'field': case 'phase': case 'vectors': {
        style();
        const out = (r.lines || []).map((l: any, li: any) => `\\addplot[${[...po, 'no marks', ...(li < r.lines.length - 1 || !legend ? ['forget plot'] : [])].join(', ')}] coordinates {${coordsOf(l.pts)}};`);
        if (r.vecs && r.vecs.length) {
          X.libs.add('arrows.meta');
          const rows = r.vecs.map((v: any) => `${fx(v[0])} ${fy(v[1])} ${fx(v[2])} ${fy(v[3])}\\\\`).join(' ');
          const named = !(r.lines || []).length && legend;
          out.push(`\\addplot[${[...po, 'quiver={u=\\thisrow{u}, v=\\thisrow{v}}', '-{Stealth}', ...(named ? [] : ['forget plot'])].join(', ')}] table[row sep=\\\\] {x y u v\\\\ ${rows}};`);
        }
        cmd = out.join('\n');
        break;
      }
      case 'scatter3d': {
        po.push(`color=${col}`, 'only marks', ...mark(ser.mark === 'none' ? '*' : ser.mark));
        if (!legend) po.push('forget plot');
        cmd = `\\addplot3[${po.join(', ')}] coordinates {${r.pts3.map((p: any) => `(${f4(p[0])},${f4(p[1])},${f4(p[2])})`).join(' ')}};`;
        break;
      }
    }
    if (cmd) {
      if (ser.after && r.pts && balanced(ser.after)) cmd = cmd.replace(/;\s*$/, ` ${String(ser.after).trim()};`);
      lines.push(...cmd.split('\n').map((l) => '  ' + l));
      if (legend) lines.push(`  \\addlegendentry${texArg(ser.legend)}`);
    }
  });
  annot(s.series.length, true);
  return { opts: o, body: lines };
}

// =====================================================================
// plot shape type
// =====================================================================
const newSeries = (o: any) => ({
  kind: 'line', source: 'expr', expr: 'sin(x)', data: '', domain: ['-5', '5'], ydomain: ['-5', '5'], samples: 60,
  color: SERIES_COLORS[0], width: 1, dash: 'solid', mark: 'none', legend: '', levels: 8, barWidth: 12, opacity: 1, ...o,
});
TD.newSeries = newSeries;
TD.plotLimits = limits; // the axis' limits as drawn (pgfplots' enlargement, axis equal …)
TD.fillBetween = fillBetween;
const PRESETS: Record<string, any> = {
  function: { w: 280, h: 200, axisLines: 'middle', xlabel: '$x$', ylabel: '$y$', series: [newSeries({ expr: 'sin(x)', domain: ['-2*pi', '2*pi'], samples: 100 }), newSeries({ expr: 'cos(x)', domain: ['-2*pi', '2*pi'], samples: 100, color: SERIES_COLORS[1], dash: 'dashed' })] },
  line: { w: 280, h: 200, grid: true, xlabel: '$t$ (s)', ylabel: '$v$ (m/s)', series: [newSeries({ kind: 'line', source: 'data', mark: '*', data: '0 0\n1 1.8\n2 3.1\n3 3.9\n4 4.6\n5 4.9', legend: 'measured' })] },
  scatter: { w: 280, h: 200, xlabel: '$x$', ylabel: '$y$', series: [newSeries({ kind: 'scatter', source: 'data', mark: '*', data: '0.5 1.2\n1 1.9\n1.5 2.1\n2 3.2\n2.5 3.1\n3 4.4\n3.5 4.2\n4 5.3\n4.5 5.1\n5 6.2', color: SERIES_COLORS[1] })] },
  area: { w: 280, h: 200, xlabel: '$x$', ylabel: '$f(x)$', series: [newSeries({ kind: 'area', expr: 'exp(-x^2/2)', domain: ['-3', '3'], samples: 80, color: SERIES_COLORS[2] })] },
  bar: { w: 280, h: 200, ylabel: 'count', series: [newSeries({ kind: 'bar', source: 'data', data: '1 3\n2 5\n3 2\n4 6\n5 4', barWidth: 16, color: SERIES_COLORS[0] })] },
  contour: { w: 240, h: 240, colorbar: true, colormap: 'viridis', xlabel: '$x$', ylabel: '$y$', series: [newSeries({ kind: 'contour', expr: 'sin(x)*cos(y)', domain: ['-3', '3'], ydomain: ['-3', '3'], samples: 50, levels: 10 })] },
  heatmap: { w: 240, h: 240, colorbar: true, colormap: 'hot', xlabel: '$x$', ylabel: '$y$', series: [newSeries({ kind: 'heatmap', expr: 'exp(-(x^2+y^2)/2)', domain: ['-3', '3'], ydomain: ['-3', '3'], samples: 24 })] },
  param3d: { dim: 3, w: 280, h: 220, grid: true, xlabel: '$x$', ylabel: '$y$', zlabel: '$z$', view: [30, 35], series: [newSeries({ kind: 'param3d', ...KIND_DEF.param3d })] },
  curve3d: { dim: 3, w: 280, h: 220, grid: true, xlabel: '$x$', ylabel: '$y$', zlabel: '$z$', series: [newSeries({ kind: 'curve3d', ...KIND_DEF.curve3d, width: 1.2 })] },
  function3d: { dim: 3, w: 280, h: 220, grid: true, xlabel: '$x$', ylabel: '$y$', zlabel: '$z$', series: [newSeries({ kind: 'surface', expr: 'sin(x)*cos(y)', domain: ['-3', '3'], ydomain: ['-3', '3'], samples: 25 })] },
  surface3d: { dim: 3, w: 280, h: 220, grid: true, colormap: 'viridis', xlabel: '$x$', ylabel: '$y$', zlabel: '$z$', series: [newSeries({ kind: 'surface', expr: 'exp(-(x^2+y^2))', domain: ['-2', '2'], ydomain: ['-2', '2'], samples: 25 })] },
  mesh3d: { dim: 3, w: 280, h: 220, grid: true, xlabel: '$x$', ylabel: '$y$', zlabel: '$z$', series: [newSeries({ kind: 'mesh', expr: 'x^2-y^2', domain: ['-2', '2'], ydomain: ['-2', '2'], samples: 20 })] },
  scatter3d: {
    dim: 3, w: 280, h: 220, grid: true, xlabel: '$x$', ylabel: '$y$', zlabel: '$z$',
    series: [newSeries({ kind: 'scatter3d', source: 'data', mark: '*', color: SERIES_COLORS[1], data: Array.from<any, any>({ length: 30 }, (_, i) => { const t = i / 4; return `${f(Math.cos(t))} ${f(Math.sin(t))} ${f(t / 7.5)}`; }).join('\n') })],
  },
};

/** Puts a data file's sheet on a plot: its series after the plot's own, or in place of the sample ones a new plot has. */
function putSheet(s: any, sheet: Sheet) {
  for (const ser of s.series) delete ser.from; // (another file's series are the plot's own now)
  if (s.sheetNames) { delete s.sheetNames; delete s.sheetAxis; }
  const sample = Object.values(PRESETS).some((p) => JSON.stringify(p.series) === JSON.stringify(s.series)), x = sheet.roles.indexOf('x'), ys = sheet.heads.filter((_h, c) => sheet.roles[c] === 'y');
  if (sample) { s.series = []; if (s.axisLines === 'middle') s.axisLines = 'box'; s.xlabel = s.ylabel = ''; delete s.xsym; delete s.xtick; }
  s.sheet = sheet;
  applySheet(s, newSeries, seriesColours(s));
  if (!s.xlabel && x >= 0) s.xlabel = sheet.heads[x];
  if (!s.ylabel && ys.length === 1) { s.ylabel = ys[0]; if (sample) s.series[0].legend = ''; }
  return s.series.filter((q: any) => q.from != null).length;
}
TD.plotPalettes = { PALETTES, paletteOf, recolour, seriesColours, newSeries };
TD.plotData = { readSheet, putSheet, release: releaseSeries, applySheet: (s: any) => applySheet(s, newSeries, seriesColours(s)) };

T.plot = {
  name: 'Plot',
  pts: [['x', 'y']],
  create(p: any, d: any, tool: any) {
    const pr = JSON.parse(JSON.stringify(PRESETS[tool.split(':')[1]] || PRESETS.function));
    return {
      type: 'plot', x: p.x, y: p.y, w: 0, h: 0, dim: 2, title: '', xlabel: '', ylabel: '', zlabel: '', axisLines: 'box', grid: false,
      xmin: '', xmax: '', ymin: '', ymax: '', zmin: '', zmax: '', view: [25, 30], colormap: 'hot', colorbar: false, legendPos: 'north east',
      ...pr, _pw: pr.w, _ph: pr.h,
    };
  },
  drag(s: any, a: any, q: any, e: any) { Object.assign(s, TD.box.drag(a, q, e)); },
  fix(s: any) {
    if (s.w < 30 || s.h < 30) { s.w = s._pw || 280; s.h = s._ph || 200; }
    delete s._pw; delete s._ph;
  },
  valid: () => true,
  handles: (s: any) => TD.box.handles(s),
  setHandle(s: any, k: any, q: any, e: any, o: any) { const b = TD.box.resize(o, k, q, e); if (b.w >= 40 && b.h >= 40) Object.assign(s, b); },
  anchors: (s: any) => TD.box.handles(s).map((h: any) => ({ x: h.x, y: h.y })),
  // what it is scaled about: the middle of the box with this much round it, whatever its texts are
  pivot: (s: any) => {
    const mid = s.dim !== 3 && s.axisLines === 'middle', xl = mid && s.xlabel ? TD.textBox(s.xlabel, NORMAL).w + 4 : 0;
    return [{ x: s.x - 50, y: s.y - (s.title ? (mid && s.ylabel ? 44 : 24) : 8) }, { x: s.x + s.w + xl + (s.colorbar ? 60 : 8), y: s.y + s.h + 40 }];
  },
  samples: (s: any) => {
    if (s.dim === 3) return [{ x: s.x - 50, y: s.y - (s.title ? 24 : 8) }, { x: s.x + s.w + (s.colorbar ? 60 : 8), y: s.y + s.h + 40 }];
    const b = bounds2d(s), m = 3; // (the axis' lines, and a marker on them, reach a little past the box)
    return [{ x: s.x + Math.min(b.l, -m), y: s.y + Math.min(b.t, -m) }, { x: s.x + Math.max(b.r, s.w + m), y: s.y + Math.max(b.b, s.h + m) }];
  },
  svg(s: any, ctx: any) {
    const inner = s.dim === 3 ? render3d(s, ctx) : render2d(s, ctx);
    const hit = ctx.export ? '' : `<rect class="hitfill" x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"/>`;
    return inner + hit;
  },
  tikz: plotTikz,
};

// =====================================================================
// pie chart
// =====================================================================
const PIE_COLORS = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];
function pieSlices(s: any) {
  const rows: any[] = [];
  String(s.data || '').split('\n').forEach((line, i) => {
    let t = line.trim();
    if (!t) return;
    let color = null;
    const cm = t.match(/\s+(#[0-9a-fA-F]{6})$/);
    if (cm) { color = cm[1]; t = t.slice(0, cm.index).trim(); }
    const m = t.match(/^(.*?)[\s,;]+(-?[\d.]+(?:e[+-]?\d+)?)$/i);
    if (!m || !(+m[2] > 0)) return;
    rows.push({ label: m[1], value: +m[2], color: color || PIE_COLORS[rows.length % PIE_COLORS.length] });
  });
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  let a = s.startAngle ?? 90;
  for (const r of rows) { r.frac = r.value / total; r.a1 = a; r.a2 = a - r.frac * 360; a = r.a2; }
  return rows;
}
const pct = (fr: any) => +(fr * 100).toFixed(1);
const pieLabel = (s: any, r: any) => (s.showPercent ? `${r.label}${r.label ? ' ' : ''}(${pct(r.frac)}\\%)` : r.label);
// An outside label's centre: TikZ puts the node's border point at angle mid+180 (anchor=<angle>) on
// the point just outside the rim, so the box (with its 0.3333em inner sep) sits along the ray.
function pieOutside(s: any, r: any, lab: any) {
  const mid = (r.a1 + r.a2) / 2, b = TD.textBox(lab, { size: s.size });
  const c = Math.cos((mid * Math.PI) / 180), sn = Math.sin((mid * Math.PI) / 180), pad = TD.sizePx(s.size) / 3;
  const hw = b.w / 2 + pad, hh = b.h / 2 + pad;
  const t = Math.min(Math.abs(c) > 1e-9 ? hw / Math.abs(c) : Infinity, Math.abs(sn) > 1e-9 ? hh / Math.abs(sn) : Infinity);
  const R = s.r + 6;
  return { x: s.cx + (R + t) * c, y: s.cy - (R + t) * sn, b };
}
T.pie = {
  name: 'Pie chart',
  pts: [['cx', 'cy']],
  create: (p: any) => ({ type: 'pie', cx: p.x, cy: p.y, r: 0, data: 'Physics 35\nMaths 25\nChemistry 20\nBiology 20', showPercent: true, labelPos: 'outside', startAngle: 90, size: 'normalsize' }),
  drag(s: any, a: any, q: any) { s.r = Math.hypot(q.x - a.x, q.y - a.y); },
  fix(s: any) { if (s.r < 10) s.r = 70; },
  valid: () => true,
  handles: (s: any) => [{ k: 'r', x: s.cx + s.r, y: s.cy }],
  setHandle(s: any, k: any, q: any) { s.r = Math.max(10, Math.hypot(q.x - s.cx, q.y - s.cy)); },
  anchors: (s: any) => [{ x: s.cx, y: s.cy }],
  samples: (s: any) => {
    if (s.pgf) return pgfPieSamples(s);
    const pts = [{ x: s.cx - s.r, y: s.cy - s.r }, { x: s.cx + s.r, y: s.cy + s.r }];
    if (s.labelPos === 'outside') for (const r of pieSlices(s)) {
      const lab = pieLabel(s, r);
      if (lab) { const q = pieOutside(s, r, lab); pts.push({ x: q.x - q.b.w / 2, y: q.y - q.b.h / 2 }, { x: q.x + q.b.w / 2, y: q.y + q.b.h / 2 }); }
    }
    return pts;
  },
  svg(s: any, ctx: any) {
    if (s.pgf) return pgfPieSvg(s, ctx) + (ctx.export ? '' : `<circle class="hitfill" cx="${s.cx}" cy="${s.cy}" r="${s.r}"/>`);
    const rows = pieSlices(s);
    const P = (a: any, rr: any) => ({ x: s.cx + rr * Math.cos((a * Math.PI) / 180), y: s.cy - rr * Math.sin((a * Math.PI) / 180) });
    let out = '';
    for (const r of rows) {
      const col = TD.css(r.color);
      if (r.frac > 0.9999) out += `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" fill="${col}" stroke="#fff" stroke-width="1.4"/>`;
      else {
        const p1 = P(r.a1, s.r), p2 = P(r.a2, s.r);
        out += `<path d="M${r2(s.cx)},${r2(s.cy)}L${r2(p1.x)},${r2(p1.y)}A${r2(s.r)},${r2(s.r)} 0 ${r.frac > 0.5 ? 1 : 0},1 ${r2(p2.x)},${r2(p2.y)}Z" fill="${col}" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>`;
      }
    }
    for (const r of rows) {
      const mid = (r.a1 + r.a2) / 2, lab = pieLabel(s, r);
      if (!lab) continue;
      const st = { size: s.size };
      if (s.labelPos === 'outside') {
        const q = pieOutside(s, r, lab);
        out += txt(lab, q.x, q.y, ctx, st);
      } else { const p = P(mid, s.r * 0.62); out += txt(lab, p.x, p.y, ctx, st); }
    }
    if (!ctx.export) out += `<circle class="hitfill" cx="${s.cx}" cy="${s.cy}" r="${s.r}"/>`;
    return out;
  },
  tikz(s: any, X: any) {
    if (s.pgf) return pgfPieTikz(s, X);
    const rows = pieSlices(s), out = [];
    const pc = (a: any, rr: any) => X.c(s.cx + rr * Math.cos((a * Math.PI) / 180), s.cy - rr * Math.sin((a * Math.PI) / 180));
    for (const r of rows) {
      if (r.frac > 0.9999) out.push(`\\fill[${X.col(r.color)}, draw=white, line width=1pt] ${X.c(s.cx, s.cy)} circle (${X.len(s.r)});`);
      else out.push(`\\fill[${X.col(r.color)}, draw=white, line width=1pt, line join=round] ${X.c(s.cx, s.cy)} -- ${pc(r.a1, s.r)} arc[start angle=${f(r.a1)}, end angle=${f(r.a2)}, radius=${X.len(s.r)}] -- cycle;`);
    }
    const fo = TD.textOpts({ size: s.size }, X);
    for (const r of rows) {
      const mid = (r.a1 + r.a2) / 2, lab = pieLabel(s, r);
      if (!lab) continue;
      if (s.labelPos === 'outside') out.push(`\\node[anchor=${f(mid + 180)}${fo.length ? ', ' + fo.join(', ') : ''}] at ${pc(mid, s.r + 6)} {${TD.tikzText(lab)}};`);
      else out.push(`\\node${fo.length ? `[${fo.join(', ')}]` : ''} at ${pc(mid, s.r * 0.62)} {${TD.tikzText(lab)}};`);
    }
    return out.join('\n');
  },
};

// =====================================================================
// property panels
// =====================================================================



export { limits, axisTicks, CMAPS, usesExprOnly, usesDataOnly, GRID_KINDS, evalSeries, withVars, KINDS3, KINDS2, MARKS, KIND_DEF, newSeries, seriesColours, recolour, isAcross, layBars };
