// Untrusted documents (share links, opened or pasted files, stored copies) go straight into SVG and HTML strings,
// so a field that is a number by default must be a finite number, and a colour must not carry markup. The app page's
// Content-Security-Policy allows no inline script (the build swaps 'unsafe-inline' for the preflight's hash), but
// inline styles still apply there, and SVG/HTML exports and downloaded files carry no policy at all: keeping markup
// out of the strings is the protection, not the policy.
import { tidySteps } from '../domain/steps';
import type { Shape } from './contracts';

type Loose = Record<string, unknown>;
/** Fields that are numbers on every shape that has them. */
const NUMERIC = new Set(['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'w', 'h', 'r', 'rx', 'ry', 'width', 'rot', 'opacity', 'a1', 'a2', 'tw', 'th', 'radius']);
const COLOUR = new Set(['stroke', 'fill', 'color', 'ballColor']);
const SHEET_ROLE = /^(?:x|y|err|plus|minus|xerr|skip)$/; // (plot-data.ts's Role)
const MARKUP = /[<>"'`&]/;

const finite = (value: unknown, fallback: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
const colourOr = (value: unknown, fallback: string) => (typeof value === 'string' && !MARKUP.test(value) ? value : fallback);

/** A gradient ({ g, stops }) or pattern ({ p, color }) fill rebuilt from the fields src/domain/fills.ts reads. */
function conformFill(v: Loose): Loose | undefined {
  const out: Loose = {};
  const num = (k: string, d: number) => { if (v[k] != null) out[k] = finite(v[k], d); };
  if (v.g) {
    out.g = v.g === 'radial' ? 'radial' : 'linear';
    num('angle', 0); num('scale', 100); num('cx', 50); num('cy', 50);
    out.stops = (Array.isArray(v.stops) ? v.stops : []).filter(Array.isArray).map(([o, c]) => [finite(o, 0), colourOr(c, '#000000')]);
    return out;
  }
  if (typeof v.p === 'string') {
    out.p = /^\w+$/.test(v.p) ? v.p : 'ne';
    num('size', 8); num('lw', 0.75);
    if (v.color != null) out.color = colourOr(v.color, '#000000');
    return out;
  }
  return undefined;
}
/** A colour field's value without markup (gradients and patterns rebuilt); undefined when it can't be kept. */
export function conformColour(value: unknown): unknown {
  if (!value) return value;
  if (typeof value === 'string') return MARKUP.test(value) ? undefined : value;
  if (typeof value === 'object' && !Array.isArray(value)) return conformFill(value as Loose) ?? value;
  return undefined;
}

/** Every own field of `target` whose value in `template` is a number becomes a finite number (the template's when unreadable). */
export function conformNumbers(target: Loose, template: Loose) {
  for (const key of Object.keys(target)) {
    const fallback = template[key];
    if (typeof fallback === 'number' && !(typeof target[key] === 'number' && Number.isFinite(target[key]))) target[key] = finite(target[key], fallback);
  }
}

// a plot's series: written into its SVG as a shape's own fields are
const SERIES_NUMBER = ['width', 'opacity', 'fillOpacity', 'samples', 'levels', 'barWidth', 'barShift', 'markSize', 'markRepeat', 'markPhase', 'tension'], SERIES_COLOUR = ['color', 'fill', 'markFill', 'errColor'];
function conformSeries(list: unknown[]) {
  return list.filter((q) => q && typeof q === 'object' && !Array.isArray(q)).map((q) => {
    const ser = q as Loose;
    for (const k of SERIES_NUMBER) if (ser[k] != null) { const n = finite(ser[k], undefined); if (n === undefined) delete ser[k]; else ser[k] = n; }
    for (const k of SERIES_COLOUR) if (ser[k] != null && (typeof ser[k] !== 'string' || MARKUP.test(ser[k] as string))) { if (k === 'color') ser[k] = '#000000'; else delete ser[k]; }
    const pair = (v: unknown) => (numbers(v)?.length === 2 ? numbers(v) : undefined);
    if (ser.at != null) keep(ser, 'at', numbers(ser.at));
    if (ser.restrict != null) { const r = ser.restrict as Loose, x = pair(r.x), y = pair(r.y); keep(ser, 'restrict', x || y ? { ...(x ? { x } : {}), ...(y ? { y } : {}) } : undefined); }
    if (ser.hatch != null) { const h = ser.hatch as Loose; keep(ser, 'hatch', typeof h.name === 'string' && /^[a-z ]+$/.test(h.name) ? { name: h.name, ...(typeof h.color === 'string' && !MARKUP.test(h.color) ? { color: h.color } : {}) } : undefined); }
    return ser;
  });
}
const numbers = (v: unknown) => (Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v as number[]) : undefined);
const keep = (o: Loose, k: string, v: unknown) => { if (v === undefined) delete o[k]; else o[k] = v; };
/** What a plot of its own colours and colour range holds: numbers, or nothing. */
function conformPlot(s: Loose) {
  s.series = conformSeries(s.series as unknown[]);
  if (s.sheet != null) keep(s, 'sheet', conformSheet(s.sheet));
  if (s.cmap != null) keep(s, 'cmap', Array.isArray(s.cmap) && s.cmap.length > 1 && s.cmap.every((c) => numbers(c)?.length === 3 && (c as number[]).every((n) => n >= 0 && n <= 255)) ? s.cmap : undefined);
  for (const k of ['cmin', 'cmax']) if (s[k] != null) keep(s, k, finite(s[k], undefined));
}

/** A plot's data file (src/domain/plot-data.ts) as it can be shown: text in every place; undefined when it isn't one. */
function conformSheet(sheet: unknown) {
  const s = sheet as Loose, text = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
  if (!s || typeof s !== 'object' || !Array.isArray(s.heads) || !Array.isArray(s.roles) || !Array.isArray(s.rows)) return undefined;
  return { name: text(s.name), heads: s.heads.map(text), roles: s.heads.map((_h, i) => { const r = text((s.roles as unknown[])[i]); return SHEET_ROLE.test(r) ? r : 'skip'; }), rows: s.rows.filter(Array.isArray).map((r) => (r as unknown[]).map(text)) };
}

/** Repair a shape in place against its type's freshly created defaults and the style defaults. */
export function conformShape(shape: Shape, template: Loose, styleDefaults: Loose) {
  const s = shape as unknown as Loose;
  for (const key of Object.keys(s)) {
    const value = s[key], fallback = key in template ? template[key] : styleDefaults[key];
    if (typeof fallback === 'number' || (NUMERIC.has(key) && fallback === undefined && value !== undefined && value !== null && typeof fallback !== 'string')) {
      if (!(typeof value === 'number' && Number.isFinite(value))) s[key] = finite(value, typeof fallback === 'number' ? fallback : 0);
    } else if (COLOUR.has(key) && value) {
      const v = conformColour(value);
      s[key] = v === undefined ? (fallback === undefined ? null : fallback) : v;
    }
  }
  if (s.type === 'plot' && Array.isArray(s.series)) conformPlot(s);
  // (written into the code as \visible<…>: numbers only)
  if (s.steps !== undefined) { const v = tidySteps(s.steps); if (v) s.steps = v; else delete s.steps; }
}

/** A named style's fields (src/core/named-styles.ts STYLE_KEYS) with values a shape can hold; the rest are left out. */
export function conformStyleKeys(keys: Loose, allowed: readonly string[]): Loose {
  const out: Loose = {};
  for (const k of allowed) {
    if (!Object.prototype.hasOwnProperty.call(keys, k)) continue;
    const v = keys[k];
    let ok: unknown;
    if (k === 'width' || k === 'opacity') ok = finite(v, undefined);
    else if (k === 'bold' || k === 'italic') ok = typeof v === 'boolean' ? v : undefined;
    else if (COLOUR.has(k)) ok = conformColour(v);
    else if (k === 'size') ok = typeof v === 'number' ? finite(v, undefined) : typeof v === 'string' && /^[A-Za-z]+$/.test(v) ? v : undefined;
    else ok = typeof v === 'string' && !MARKUP.test(v) ? v : undefined;
    if (ok !== undefined) out[k] = ok;
  }
  return out;
}
