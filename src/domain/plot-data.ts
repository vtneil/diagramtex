import { parseNum } from './table/numbers';
// A plot's data file (.csv, .tsv, .xlsx dropped on it or picked in its panel): the file's columns kept with the plot
// (s.sheet), each with what it is used for, and the series made from them (ser.from: the column). Changing a column's
// use makes the series again; what was set on a series (colour, marks, legend …) stays with its column. No DOM.

/** What a column is: the x values, a series, or the error bars of the series before it (both ways, up, down, sideways). */
export type Role = 'x' | 'y' | 'err' | 'plus' | 'minus' | 'xerr' | 'skip';
export interface Sheet { name: string; heads: string[]; roles: Role[]; rows: string[][] }
const ERRORS: Role[] = ['err', 'plus', 'minus', 'xerr'];
export const ROLES: Role[] = ['x', 'y', 'err', 'plus', 'minus', 'xerr', 'skip'];
/** The most lines a plot takes from a file: past it LaTeX runs out of time or memory long before the reader sees more. */
export const MAX_ROWS = 5000;
const MAX_COLS = 60, MAX_CELLS = 100000; // (they are kept with the file)

/** A cell's number, NaN when it isn't one (1,955.98 · 12,5 · 45% · 1.2e-3). */
export function cellNumber(t: string): number {
  const s = String(t ?? '').trim();
  if (!s) return NaN;
  const n = Number(s);
  if (Number.isFinite(n)) return n;
  const q = parseNum(s.replace(/\\?%$/, ''));
  if (!q || q.unc) return NaN;
  const v = Number(`${q.neg ? '-' : ''}${q.int || '0'}.${q.frac || '0'}e${q.exp ?? 0}`);
  return Number.isFinite(v) ? v : NaN;
}
const ERR = /(?:^|[\s_(\-.])(?:err|error|errors|std|stdev|sd|se|sem|unc|uncertainty|sigma|ci|±)(?:$|[\s_)\-.])|^(?:±|δ|d[xy]$)|(?:err|std)$/i;

/** A file's cells read as a sheet: its header (or Column n), and what each column is most likely for. null: no numbers in it. */
export function readSheet(name: string, cells: string[][]): Sheet | null {
  const rows = cells.map((r) => r.map((c) => String(c ?? '').trim())).filter((r) => r.some(Boolean));
  if (!rows.length) return null;
  const nc = Math.min(MAX_COLS, Math.max(...rows.map((r) => r.length))), at = (r: string[], c: number) => r[c] ?? '';
  const cols = Array.from({ length: nc }, (_, c) => c), numeric = (list: string[][], c: number) => { const v = list.map((r) => at(r, c)).filter(Boolean); return v.length > 0 && v.filter((t) => Number.isFinite(cellNumber(t))).length >= 0.8 * v.length; };
  // a first line with no numbers over columns of numbers is the header
  const head = rows.length > 1 && cols.every((c) => !Number.isFinite(cellNumber(at(rows[0], c)))) && cols.some((c) => numeric(rows.slice(1), c));
  const body = (head ? rows.slice(1) : rows).slice(0, Math.min(MAX_ROWS, Math.floor(MAX_CELLS / nc))).map((r) => cols.map((c) => at(r, c)));
  if (!cols.some((c) => numeric(body, c))) return null;
  const heads = cols.map((c) => (head ? at(rows[0], c) : '') || (nc === 1 ? '' : `Column ${c + 1}`));
  const roles: Role[] = cols.map(() => 'skip');
  if (nc > 1) roles[0] = 'x';
  for (const c of cols.slice(nc > 1 ? 1 : 0)) {
    if (!numeric(body, c)) continue;
    roles[c] = head && ERR.test(heads[c]) && roles.slice(0, c).includes('y') ? 'err' : 'y';
  }
  if (!roles.includes('y')) { const c = cols.findIndex((k) => numeric(body, k)); roles[c] = 'y'; }
  return { name, heads, roles, rows: body };
}

/** The x column's values: numbers, or names placed at 0, 1, 2 … in the order they come. */
export function sheetX(sheet: Sheet): { x: number[]; names: string[] | null } {
  const c = sheet.roles.indexOf('x');
  if (c < 0) return { x: sheet.rows.map((_r, i) => i + 1), names: null };
  const v = sheet.rows.map((r) => r[c]), n = v.map(cellNumber);
  if (v.every((t, i) => !t || Number.isFinite(n[i]))) return { x: n, names: null };
  const names: string[] = [];
  return { x: v.map((t) => { if (!t) return NaN; let k = names.indexOf(t); if (k < 0) k = names.push(t) - 1; return k; }), names };
}

/** Frees the columns a series came from (its data was written over, or it is gone): the file no longer makes it. */
export function releaseSeries(s: any, ser: any) {
  const c = ser.from;
  delete ser.from;
  if (!s.sheet || !Number.isInteger(c)) return;
  const roles: Role[] = [...s.sheet.roles];
  roles[c] = 'skip';
  for (let k = c + 1; k < roles.length && roles[k] !== 'y'; k++) if (ERRORS.includes(roles[k])) roles[k] = 'skip';
  s.sheet = { ...s.sheet, roles };
}

/** Writes the series a plot's sheet asks for into s.series: those it has stay in their places, new ones come last. */
export function applySheet(s: any, newSeries: (o: any) => any, colours: string[]) {
  const sheet: Sheet | undefined = s.sheet;
  if (!sheet) return;
  const { x, names } = sheetX(sheet), across = s.series.some((q: any) => q.kind === 'bar' && q.across), had = new Map<number, any>();
  for (const ser of s.series) if (Number.isInteger(ser.from)) had.set(ser.from, ser);
  const made: any[] = [], num = (r: string[], c: number) => cellNumber(r[c]), fmt = (n: number) => String(+n.toPrecision(12));
  sheet.roles.forEach((role, c) => {
    if (role !== 'y') return;
    // the error columns that belong to it: up to the next series
    const errs: Partial<Record<Role, number>> = {};
    for (let k = c + 1; k < sheet.roles.length && sheet.roles[k] !== 'y'; k++) if (ERRORS.includes(sheet.roles[k])) errs[sheet.roles[k]] ??= k;
    const two = errs.plus != null || errs.minus != null, up = errs.plus ?? errs.err, down = errs.minus ?? errs.err, amount = (r: string[], k?: number) => { const v = k == null ? NaN : num(r, k); return Number.isFinite(v) ? fmt(Math.abs(v)) : '0'; };
    const data: string[] = [];
    sheet.rows.forEach((r, i) => {
      const y = num(r, c);
      if (!Number.isFinite(x[i]) || !Number.isFinite(y)) return;
      const along = two ? [amount(r, up), amount(r, down)] : errs.err != null ? [amount(r, errs.err)] : [], side = errs.xerr != null ? [amount(r, errs.xerr)] : [];
      data.push((across ? [fmt(y), fmt(x[i]), ...side, ...along] : [fmt(x[i]), fmt(y), ...along, ...side]).join(' ')); // (bars lying down: "value place")
    });
    const before = had.get(c), n = s.series.filter((q: any) => !Number.isInteger(q.from)).length + made.length;
    const ser = before || newSeries({ kind: names ? 'bar' : 'line', mark: names ? 'none' : '*', color: colours[n % colours.length], legend: sheet.heads[c], from: c });
    ser.source = 'data'; ser.data = data.join('\n');
    if (across && ser.kind === 'bar') ser.across = true;
    const [ye, xe] = across ? ['xerr', 'yerr'] : ['yerr', 'xerr'];
    if (two) ser[ye] = { by: 'data2' }; else if (errs.err != null) ser[ye] = { by: 'data' }; else if (/^data/.test(ser[ye]?.by)) delete ser[ye];
    if (errs.xerr != null) ser[xe] = { by: 'data' }; else if (/^data/.test(ser[xe]?.by)) delete ser[xe];
    made.push(ser);
  });
  s.series = [...s.series.filter((q: any) => !Number.isInteger(q.from) || made.includes(q)), ...made.filter((q) => !s.series.includes(q))];
  // names on the x axis: a tick at each, or at every few where they would run together
  const a = across ? 'y' : 'x', room = across ? s.h / 16 : s.w / 36;
  if (s.sheetNames) {
    // Remove only ticks generated by the previous sheet, including after changing direction.
    const old = s.sheetAxis || (s.ysym && !s.xsym ? 'y' : 'x');
    delete s[old + 'sym']; delete s[old + 'tick']; delete s.sheetAxis; delete s.sheetNames;
  }
  if (names) { const step = Math.ceil(names.length / Math.max(2, Math.floor(room))); s[a + 'sym'] = names; s[a + 'tick'] = names.map((_n, i) => i).filter((i) => i % step === 0); s.sheetNames = true; s.sheetAxis = a; }
  // bars beside each other share the room between two places
  const bars = s.series.filter((q: any) => q.kind === 'bar' && Number.isInteger(q.from));
  if (bars.length && names && bars.some((q: any) => !had.has(q.from))) { const w = Math.max(2, Math.min(24, Math.floor((0.8 * (across ? s.h : s.w)) / names.length / s.series.filter((q: any) => q.kind === 'bar').length))); for (const q of bars) q.barWidth = w; }
}
