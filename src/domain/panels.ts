// Panels: plots set out as pgfplots' groupplots library sets them out (tikzlibrarypgfplots.groupplots.code.tex): the
// first where it is, the rest of the first row to its right, each centred on the one before it, and every later one
// centred under the one above it, with one gap across and one gap down. A group of plots that stands so is written as
// one groupplot (src/domain/shapes.ts); moved out of it, as axes of their own, which draw the same picture.

/** A plot's box, the axis' frame (px, y down), as a panel has it. */
export interface PanelBox { x: number; y: number; w: number; h: number; name?: string }
export interface PanelGrid<T> {
  cols: number; rows: number;
  /** the gaps between frames, px */
  hsep: number; vsep: number;
  /** row by row; the last row may be short */
  cells: T[];
  /** groupplots' group name (its nodes are `name c1r1` …) */
  name: string;
}

/** pgfplots' own gap, 1cm. */
export const PANEL_GAP = 40;
const TOL = 0.2; // px: half the 0.01 cm a size is written to
const mx = (p: PanelBox) => p.x + p.w / 2, my = (p: PanelBox) => p.y + p.h / 2;
const near = (a: number, b: number) => Math.abs(a - b) <= TOL;

/** The plots as columns (left to right) of plots with one centre (top to bottom). */
function columnsOf<T extends PanelBox>(plots: T[]): T[][] {
  const out: T[][] = [];
  for (const p of [...plots].sort((a, b) => mx(a) - mx(b) || a.y - b.y)) {
    const c = out[out.length - 1];
    if (c && near(mx(c[0]), mx(p))) c.push(p); else out.push([p]);
  }
  return out.map((c) => c.sort((a, b) => a.y - b.y));
}

/** How `plots` stand as a groupplot's panels, or null when they don't. */
export function panelGrid<T extends PanelBox>(plots: T[]): PanelGrid<T> | null {
  if (plots.length < 2 || !plots.every((p) => [p.x, p.y, p.w, p.h].every(Number.isFinite) && p.w > 0 && p.h > 0)) return null;
  const C = columnsOf(plots), cols = C.length, rows = C[0].length;
  // every column is full, or (from some column on) one short: the last row is filled from the left
  if (C.some((c, k) => c.length > rows || c.length < rows - 1 || (k > 0 && c.length > C[k - 1].length))) return null;
  if (rows === 1 && plots.length !== cols) return null;
  let hsep = NaN, vsep = NaN;
  for (let k = 1; k < cols; k++) {
    const a = C[k - 1][0], b = C[k][0], gap = b.x - a.x - a.w;
    if (!near(my(a), my(b)) || gap < -TOL || !(isNaN(hsep) || near(gap, hsep))) return null;
    if (isNaN(hsep)) hsep = gap;
  }
  for (const c of C) for (let r = 1; r < c.length; r++) {
    const gap = c[r].y - c[r - 1].y - c[r - 1].h;
    if (gap < -TOL || !(isNaN(vsep) || near(gap, vsep))) return null;
    if (isNaN(vsep)) vsep = gap;
  }
  const cells: T[] = [];
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) if (C[k][r]) cells.push(C[k][r]);
  // a name of its own would break the library's (each panel is placed by the name of the one before it)
  let name: string | null = null;
  for (let k = 0; k < cells.length; k++) {
    const nm = String(cells[k].name || '').trim();
    if (!nm) continue;
    const m = /^(.*\S) c(\d+)r(\d+)$/.exec(nm);
    if (!m || +m[2] !== (k % cols) + 1 || +m[3] !== Math.floor(k / cols) + 1 || (name != null && m[1] !== name)) return null;
    name = m[1];
  }
  return { cols, rows, hsep: isNaN(hsep) ? PANEL_GAP : Math.max(0, hsep), vsep: isNaN(vsep) ? PANEL_GAP : Math.max(0, vsep), cells, name: name ?? 'group' };
}

/** Where one more panel goes: at the right end of `of`'s row, or under the last one of its column. `gap`: to leave where the group has none yet. */
export function nextPanel(plots: PanelBox[], of: PanelBox, way: 'right' | 'below', gap = PANEL_GAP): { x: number; y: number } {
  const G = panelGrid(plots);
  if (way === 'right') {
    const end = plots.filter((p) => near(my(p), my(of))).reduce((a, p) => (p.x + p.w > a.x + a.w ? p : a), of);
    return { x: end.x + end.w + (G && G.cols > 1 ? G.hsep : gap), y: my(of) - of.h / 2 };
  }
  const end = plots.filter((p) => near(mx(p), mx(of))).reduce((a, p) => (p.y + p.h > a.y + a.h ? p : a), of);
  return { x: mx(of) - of.w / 2, y: end.y + end.h + (G && G.rows > 1 ? G.vsep : gap) };
}
