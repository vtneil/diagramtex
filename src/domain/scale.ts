import { runtime as TD } from '../runtime';
import type { Shape } from '../core/contracts';

// A separate field avoids colliding with source-language scale settings.
export const objectScale = (s: Shape) => typeof s.objectScale === 'number' && Number.isFinite(s.objectScale) && s.objectScale > 0 ? s.objectScale : 1;
export const canScale = (s: Shape) => !!TD.TYPES[s.type]?.objectScalable && !(s.type === 'tikz' && s.kind === 'defs');

/** The lines of a shape drawn k times as large: width, rounded corners, a double line's gap and the dashes. TikZ's scale
 *  leaves all of them as they are, so an export writes them scaled and an import divides them by the scale. */
export function scaleInk(s: any, k: number) {
  const pt = typeof s.width === 'number' ? s.width * TD.PT_PER_PX : 0, named = (w: number): [string, number[]][] => [['dashed', [3, 3]], ['dotted', [w, 2]], ['dashdot', [3, 2, w, 2]]];
  const on = named(pt).find(([n]) => n === s.dash)?.[1] || TD.dashPat?.(s.dash);
  if (on?.length) {
    const q: number[] = on.map((n: number) => +(n * k).toFixed(4));
    s.dash = named(pt * k).find(([, p]) => p.length === q.length && p.every((n, i) => Math.abs(n - q[i]) < 1e-3))?.[0] || 'p:' + q.join(' ');
  }
  for (const key of ['width', 'radius', 'ddist']) if (typeof s[key] === 'number') s[key] *= k;
  return s;
}
TD.scaleInk = scaleInk;

// Where a point of the shape's own geometry is drawn (its raw samples' centre is the fixed point).
const sampled: Record<string, (s: Shape) => any[]> = {};
const rawCentre = (s: Shape) => {
  const b = TD.bboxOf(sampled[s.type]({ ...s, objectScale: 1 }), 0);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
};
/** The point a shape is scaled about: the middle of its samples, or of its `pivot` (a plot's, which its texts don't move). */
TD.scaleCentre = (s: Shape) => {
  if (sampled[s.type]) return rawCentre(s);
  const b = TD.bboxOf(TD.TYPES[s.type].samples({ ...s, objectScale: 1 }), 0);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
};
export function drawnAt(s: Shape): (x: number, y: number) => [number, number] {
  const k = objectScale(s);
  if (k === 1 || !sampled[s.type]) return (x, y) => [x, y];
  const c = rawCentre(s);
  return (x, y) => [c.x + (x - c.x) * k, c.y + (y - c.y) * k];
}
TD.drawnAt = drawnAt;
/** Change a line, curve or spring with its points where they are drawn (an attached end goes to a place on the canvas):
 *  `edit` sees and sets x1 … y2 there, and they are kept again in the shape's own, unscaled geometry. */
export function editDrawn(s: any, edit: () => void) {
  const k = objectScale(s);
  if (k === 1 || !sampled[s.type]) { edit(); return; }
  const scaleBy = (f: number) => {
    const c = rawCentre(s), mid = s.type === 'line' && s.mc != null && (TD.routeDir(s) === 'hh' ? 'x' : 'y');
    for (const [X, Y] of TD.TYPES[s.type].pts) { s[X] = c.x + (s[X] - c.x) * f; s[Y] = c.y + (s[Y] - c.y) * f; }
    if (mid) { s.mc = c[mid] + (s.mc - c[mid]) * f; if (Array.isArray(s.mr)) s.mr = s.mr.map((v: number) => v * f); }
  };
  scaleBy(k);
  edit();
  const { x1, y1 } = s;
  scaleBy(1 / k);
  // the centre may not scale exactly (an elbow's middle keeps clear of its ends): the same for every point
  const [x, y] = drawnAt(s)(s.x1, s.y1);
  if (Math.abs(x1 - x) > 1e-9 || Math.abs(y1 - y) > 1e-9) TD.translate(s, x1 - x, y1 - y);
}

for (const [key, t] of Object.entries<any>(TD.TYPES)) {
  // Geometry engines already expose their own source-backed Scale input.
  if (['geo2d', 'geo3d'].includes(key) || !t.svg || !t.tikz || !t.samples) continue;
  const original = { ...t };
  const raw = (s: Shape): Shape => ({ ...s, objectScale: 1 });
  const centre = rawCentre;
  const point = (s: Shape, p: any, inverse = false) => {
    const c = centre(s), k = inverse ? 1 / objectScale(s) : objectScale(s);
    return { ...p, x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k };
  };
  t.objectScalable = true;
  sampled[key] = (s: Shape) => (original.pivot || original.samples).call(t, s);
  for (const method of ['samples', 'anchors', 'handles', 'frame']) if (original[method]) {
    t[method] = (s: Shape, ...args: any[]) => {
      if (objectScale(s) === 1) return original[method].call(t, s, ...args);
      const points = original[method].call(t, raw(s), ...args);
      const c = centre(s), k = objectScale(s);
      const scale = (x: number, y: number) => ({ x: c.x + (x - c.x) * k, y: c.y + (y - c.y) * k });
      return points.map((p: any) => {
        if (Array.isArray(p)) { const q = scale(p[0], p[1]); return [q.x, q.y]; }
        return { ...p, ...scale(p.x, p.y) };
      });
    };
  }
  if (original.setHandle) t.setHandle = (s: Shape, key: any, q: any, event: any, orig: Shape = { ...s }, start?: any) => {
    if (objectScale(orig) === 1) return original.setHandle.call(t, s, key, q, event, orig, start);
    const target = raw(s);
    original.setHandle.call(t, target, key, point(orig, q, true), event, raw(orig), start && point(orig, start, true));
    Object.assign(s, target, { objectScale: objectScale(orig) });
    // The shape is drawn scaled about its own centre, which the resize moved: put back so it is scaled about the
    // centre it had, and what the handle leaves in place (the opposite side) stays put, the handle under the pointer.
    const k = objectScale(orig), a = centre(orig), b = centre(s);
    TD.translate(s, (b.x - a.x) * (k - 1), (b.y - a.y) * (k - 1));
  };
  if (original.guides) t.guides = (s: Shape, ...args: any[]) => {
    const lines = original.guides.call(t, s, ...args);
    if (objectScale(s) === 1) return lines;
    const at = drawnAt(s);
    return lines.map(([x1, y1, x2, y2]: number[]) => [...at(x1, y1), ...at(x2, y2)]);
  };
  t.svg = (s: Shape, ctx: any) => {
    const k = objectScale(s);
    if (k === 1) return original.svg.call(t, s, ctx);
    const out = original.svg.call(t, raw(s), ctx);
    if (!out) return out;
    const c = centre(s);
    return `<g class="object-scaled" transform="translate(${TD.fmt(c.x)} ${TD.fmt(c.y)}) scale(${k}) translate(${TD.fmt(-c.x)} ${TD.fmt(-c.y)})">${out}</g>`;
  };
  t.tikz = (s: Shape, X: any) => {
    const k = objectScale(s);
    if (k === 1) return original.tikz.call(t, s, X);
    // (TikZ's transforms leave line widths, dashes and rounded corners as they are: written as the canvas draws them)
    const shape = scaleInk(raw(s), k);
    const out = original.tikz.call(t, shape, X);
    if (!out) return out;
    const c = centre(s);
    return `\\begin{scope}[scale around={${k}:${X.c(c.x, c.y)}}, transform shape]\n${out}\n\\end{scope}`;
  };
}

const frame = TD.rotFrame;
TD.rotFrame = (s: Shape) => {
  if (!canScale(s) || objectScale(s) === 1) return frame(s);
  const points = frame({ ...s, objectScale: 1 });
  if (!points) return points;
  const { x: cx, y: cy } = rawCentre(s), k = objectScale(s);
  return points.map(([x, y]: number[]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
};

// Include scaled text labels and stroke padding in document/export bounds too.
const bbox = TD.bbox;
TD.bbox = (s: Shape) => {
  const k = objectScale(s);
  if (!canScale(s) || k === 1) return bbox(s);
  const raw = { ...s, objectScale: 1 };
  const b = bbox(raw), { x: cx, y: cy } = rawCentre(s);
  return { x: cx + (b.x - cx) * k, y: cy + (b.y - cy) * k, w: b.w * k, h: b.h * k };
};
