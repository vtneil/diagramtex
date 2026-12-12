// Colour arithmetic for the colour picker: hue (0–360), saturation and value (0–1) to and from red, green, blue (0–255);
// reading CSS colours and the values typed into the picker's fields.
export function hsv2rgb(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5) * 255, f(3) * 255, f(1) * 255];
}
export function rgb2hsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = 60 * (((g - b) / d) % 6);
    else if (mx === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  return [(h + 360) % 360, mx ? d / mx : 0, mx];
}

/** A colour as the picker holds it: hue 0–360, saturation, value and alpha 0–1. */
export interface Hsva { h: number; s: number; v: number; a: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const hex2 = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
/** #rrggbb, or #rrggbbaa when it is see-through */
export const hexOf = (r: number, g: number, b: number, a = 1) => '#' + hex2(r) + hex2(g) + hex2(b) + (a < 0.999 ? hex2(a * 255) : '');
/** The picker's colour as #rrggbb or #rrggbbaa. */
export const hexOfHsva = (c: Hsva) => { const [r, g, b] = hsv2rgb(c.h, c.s, c.v); return hexOf(r, g, b, c.a); };

let probe: CanvasRenderingContext2D | null | undefined;
/** Red, green, blue (0–255) and alpha (0–1) of a CSS colour: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb() / rgba(), or (in
 *  a browser) any other colour CSS knows, such as a name. null when it isn't one. */
export function parseColour(c: string | null | undefined): { r: number; g: number; b: number; a: number } | null {
  let s = String(c ?? '').trim();
  if (!s) return null;
  let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = h.split('').map((x) => x + x).join('');
    const n = parseInt(h.slice(0, 6), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(s);
  if (m) return { r: clamp(+m[1], 0, 255), g: clamp(+m[2], 0, 255), b: clamp(+m[3], 0, 255), a: m[4] == null ? 1 : clamp(m[5] ? +m[4] / 100 : +m[4], 0, 1) };
  if (probe === undefined) probe = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!probe) return null;
  // the canvas answers #rrggbb or rgba(…) for any colour it knows, and keeps its last colour for one it doesn't
  probe.fillStyle = '#010203'; probe.fillStyle = s;
  s = String(probe.fillStyle);
  if (s === '#010203' && !/^#?010203$/i.test(String(c).trim())) return null;
  return parseColour(s);
}
/** Set the picker's colour from red, green, blue (0–255) and alpha. A grey (or black) keeps the hue it had, so dragging
 *  back out of it returns to the same colour family. */
export function setHsvaFromRgb(c: Hsva, r: number, g: number, b: number, a: number) {
  const [h, s, v] = rgb2hsv(r, g, b);
  if (s > 0 && v > 0) c.h = h;
  c.s = s; c.v = v; c.a = a;
}
/** A value typed into the picker's fields: hex (with or without #; 3, 6 or 8 digits), r, g or b (0–255) or a (0–100).
 *  Changes `c` and answers true, or answers false (and leaves it) for hex that can't be read. */
export function applyColourField(c: Hsva, f: 'hex' | 'r' | 'g' | 'b' | 'a', raw: string): boolean {
  let v = raw.trim();
  if (f === 'hex') {
    v = v.replace('#', '');
    if (/^[0-9a-f]{3}$/i.test(v)) v = v.split('').map((x) => x + x).join('');
    if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return false;
    const p = parseColour('#' + v)!;
    setHsvaFromRgb(c, p.r, p.g, p.b, p.a);
  } else if (f === 'a') c.a = clamp(+v || 0, 0, 100) / 100;
  else {
    const rgb = hsv2rgb(c.h, c.s, c.v);
    rgb[{ r: 0, g: 1, b: 2 }[f]] = clamp(+v || 0, 0, 255);
    setHsvaFromRgb(c, rgb[0], rgb[1], rgb[2], c.a);
  }
  return true;
}
