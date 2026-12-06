// A wrapped label with formulas (a text width; bold runs, prose and maths) is drawn as a picture of outlines
// (src/domain/vector-label.ts), each word where the browser laid it out. Its words must keep their lines at any width:
// a run that began a line after a space ("(TP):␣Distribute…") was drawn on the line above, over its words.
T.test('Wrapped labels: every word is drawn on its own line, at any text width', async () => {
  const source = String.raw`\textbf{Data parallelism (DP)}: Model fits, train too slow, \textbf{Model/Tensor parallelism (TP)}: Distribute layers to multiple ranks, \textbf{Pipeline parallelism (PP)}: 
$M$ micro-batches: \%bubble $=(P-1)/(M+P-1)$,\quad speedup $=MP/(M+P-1)$`;
  await TD.math.whenReady();
  for (const font of ['cmr', 'palatino', 'times']) {
    const bad = [];
    for (let tw = 300; tw <= 900; tw += 6) {
      const markup = TD.textSvg(source, { size: 'normalsize', font, tw, align: 'left' }, '#000', 0, 0, { export: true });
      const href = /href="([^"]+)"/.exec(markup)?.[1];
      if (!href) { bad.push(`${tw}px: no picture`); continue; }
      const svg = new DOMParser().parseFromString(decodeURIComponent(escape(atob(href.split(',')[1]))), 'image/svg+xml');
      const words = [...svg.querySelectorAll('path[data-label-text]')].map((p) => ({
        s: p.getAttribute('data-label-text'), x: +/translate\(([-\d.e]+) /.exec(p.getAttribute('transform'))[1],
        w: +p.getAttribute('data-advance'), y: +p.getAttribute('data-baseline'),
      }));
      outer: for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
        const a = words[i], b = words[j];
        if (Math.abs(a.y - b.y) > 2) continue;
        if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > Math.min(a.w, b.w) * 0.3) { bad.push(`${tw}px: "${a.s}" over "${b.s}"`); break outer; }
      }
    }
    T.eq(bad.join('; '), '', `${font}: no two words drawn on each other`);
  }
});
