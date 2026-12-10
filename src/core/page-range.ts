// A list of pages as people type it in a print dialog: "1–3, 5", "2", "4-" (4 to the last). Numbers are 1-based in
// the text and 0-based in the list; the list is sorted, each page once.

/** The pages `text` names, out of `n`, or null where it names one that isn't there or can't be read. Empty text is every page. */
export function parsePages(text: string, n: number): number[] | null {
  const parts = text.replace(/\s*([-–—])\s*/g, '$1').split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return Array.from({ length: n }, (_, k) => k);
  const on = new Set<number>();
  for (const p of parts) {
    const m = /^(\d+)(?:[-–—](\d*))?$/.exec(p);
    if (!m) return null;
    const a = +m[1], b = m[2] === undefined ? a : m[2] === '' ? n : +m[2];
    if (a < 1 || b > n || a > b) return null;
    for (let k = a; k <= b; k++) on.add(k - 1);
  }
  return [...on].sort((x, y) => x - y);
}

/** The pages written back as text, runs joined with an en dash: [0, 1, 2, 4] is "1–3, 5". */
export function formatPages(pages: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(j > i ? `${pages[i] + 1}–${pages[j] + 1}` : String(pages[i] + 1));
    i = j;
  }
  return out.join(', ');
}
