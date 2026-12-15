// Export as TikZ Code (src/domain/tikz-figure.ts): the LaTeX each choice writes, where the page puts the figure,
// and the wrapping compiled with pdflatex (when it is on PATH and --no-tex isn't given). Also the graph spread
// (src/domain/spread.ts): no crossings where none are needed, no edge through a node, parts apart, deterministic.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';

const r = await build({ stdin: { contents: `export * from './src/domain/tikz-figure.ts'; export * from './src/domain/spread.ts';`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'esm', logLevel: 'silent' });
const F = await import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0].text).toString('base64')}`);
const D = F.FIGURE_DEFAULTS;

let failed = 0;
const check = (name, f) => {
  try { f(); console.log(`[PASSED] ${name}`); } catch (e) { failed++; console.log(`[FAILED] ${name}\n  ${e.message.split('\n').join('\n  ')}`); }
};
const SNIP = '% Requires: \\usepackage{tikz}\n\\begin{tikzpicture}\n\\draw (0,0) rectangle (3,2) node[midway] {$x^2$};\n\\end{tikzpicture}\n';

check('tikz export: a figure with its placement, alignment, caption and label', () => {
  const t = F.figureTex(SNIP, { ...D, caption: 'Cost 50% & $x_1$', label: 'fig:a b{}' });
  assert.match(t, /^% Requires: \\usepackage\{tikz\}\n\\begin\{figure\}\[htbp\]\n  \\centering\n  \\begin\{tikzpicture\}/);
  assert.ok(t.includes('  \\caption{Cost 50\\% \\& $x_1$}\n  \\label{fig:a b}\n\\end{figure}'), t);
  assert.ok(F.figureTex(SNIP, { ...D, captionAt: 'above', caption: 'C' }).indexOf('\\caption{C}') < F.figureTex(SNIP, { ...D, captionAt: 'above', caption: 'C' }).indexOf('\\begin{tikzpicture}'), 'caption above');
  assert.ok(F.figureTex(SNIP, { ...D, align: 'right' }).includes('\\raggedleft'));
  assert.ok(F.figureTex(SNIP, { ...D, placement: 't', force: true }).includes('\\begin{figure}[!t]'));
  assert.ok(F.figureTex(SNIP, { ...D, placement: '' }).includes('\\begin{figure}\n'));
});
check('tikz export: plain TikZ is the picture alone, whatever the figure options', () => {
  assert.equal(F.figureTex(SNIP, { ...D, wrap: 'plain', caption: 'x', placement: 'H' }), SNIP);
});
check('tikz export: sizes write scalebox, resizebox or adjustbox and add their package', () => {
  const sc = F.figureTex(SNIP, { ...D, wrap: 'plain', size: 'scale', scale: 1.5 });
  assert.ok(sc.startsWith('% Requires: \\usepackage{tikz} \\usepackage{graphicx}\n\\scalebox{1.5}{%\n  \\begin{tikzpicture}'), sc);
  assert.ok(sc.includes('\\end{tikzpicture}%\n}'), 'no space after the picture');
  assert.ok(F.figureTex(SNIP, { ...D, size: 'fit', width: 80 }).includes('\\resizebox{0.8\\textwidth}{!}{%'));
  assert.ok(F.figureTex(SNIP, { ...D, size: 'fit', height: 5, heightUnit: 'cm' }).includes('\\resizebox{!}{5cm}{%'));
  assert.ok(F.figureTex(SNIP, { ...D, size: 'fit', width: 8, widthUnit: 'cm', height: 50, heightUnit: 'textheight', keepRatio: false }).includes('\\resizebox{8cm}{0.5\\textheight}{%'));
  const both = F.figureTex(SNIP, { ...D, size: 'fit', width: 100, widthUnit: 'linewidth', height: 6, heightUnit: 'cm' });
  assert.ok(both.includes('\\adjustbox{width=1\\linewidth, height=6cm, keepaspectratio}{%') && both.includes('\\usepackage{adjustbox}'), both);
  assert.ok(F.figureTex(SNIP, { ...D, placement: 'H' }).startsWith('% Requires: \\usepackage{tikz} \\usepackage{float}'));
  assert.ok(!F.figureTex(SNIP, { ...D, size: 'scale', scale: 1 }).includes('scalebox'), 'a scale of 1 is no scale');
  assert.ok(!F.figureTex(SNIP, { ...D, size: 'fit' }).includes('resizebox'), 'no size given: as drawn');
});
check('tikz export: labels from file names', () => {
  assert.equal(F.labelFor('Thin lens — Résumé'), 'fig:thin-lens-resume');
  assert.equal(F.labelFor(''), 'fig:diagram');
});
check('tikz export: the page puts the figure where LaTeX would', () => {
  const at = (p, size, extra = {}) => F.figurePreview(size, { ...D, placement: p, ...extra }).at;
  const small = { w: 200, h: 120 }, tall = { w: 200, h: 300 }, huge = { w: 300, h: 500 };
  assert.equal(at('htbp', small), 'here');
  assert.equal(at('t', small), 'top');
  assert.equal(at('b', small), 'bottom');
  assert.equal(at('p', small), 'page');
  assert.equal(at('', small), 'top', 'the default is tbp');
  assert.equal(at('b', tall), 'held', 'a bottom float takes at most .3 of the page');
  assert.equal(at('b', tall, { force: true }), 'bottom', '! lifts it');
  assert.equal(at('t', huge), 'held', 'a top float takes at most .7');
  assert.equal(at('htbp', huge), 'page');
  const h = F.figurePreview(small, { ...D, placement: 'h' });
  assert.ok(h.notes.some((n) => n.key === 'hToHt'), '[h] becomes [ht]');
  const top = F.figurePreview(small, { ...D, placement: 't' });
  assert.equal(top.pic.y, F.PAGE.top);
  assert.ok(top.text[0].y >= F.PAGE.top + 120 + F.PAGE.textfloatsep - 0.01, 'text after the float and its gap');
  const wide = F.figurePreview({ w: 400, h: 100 }, D);
  assert.equal(Math.round(wide.over), 55);
  assert.equal(wide.pic.x, F.PAGE.left, 'an overfull box starts at the margin');
  const fit = F.figurePreview({ w: 400, h: 100 }, { ...D, size: 'fit', width: 50 });
  assert.equal(fit.pic.w, 172.5); assert.equal(fit.pic.h, 43.125);
  const plain = F.figurePreview(small, { ...D, wrap: 'plain' });
  assert.equal(plain.at, 'inline'); assert.equal(plain.pic.x, F.PAGE.left + F.PAGE.parindent);
});

check('tikz export: pages of two columns, figure*, and a slide', () => {
  const ieee = { ...D, page: 'ieee-conf' }, P = F.pageOf('ieee-conf'), small = { w: 200, h: 120 };
  assert.equal(P.colW, 252); assert.equal(F.pageOf('nope').key, 'article');
  assert.ok(Math.abs(F.pageOf('icml').colW - 234.8775) < 1e-3 && Math.abs(F.pageOf('acm').colW - 241.1475) < 1e-3);
  for (const p of F.PAGES) assert.ok(p.left + p.textW <= p.w - 20 && (p.slide || p.top + p.textH < p.h), p.key + ' fits its paper');
  const col = F.figurePreview(small, ieee);
  assert.ok(col.pic.x >= P.left && col.pic.x + col.pic.w <= P.left + P.colW, 'in the first column');
  assert.ok(col.text.some((l) => l.x >= P.left + P.colW + P.colSep), 'text in the second');
  assert.ok(F.figurePreview({ w: 300, h: 100 }, ieee).notes.some((n) => n.key === 'widerColumn'));
  const full = F.figurePreview({ w: 300, h: 100 }, { ...ieee, span: true });
  assert.equal(full.over, 0); assert.equal(full.at, 'top'); assert.ok(full.notes.some((n) => n.key === 'span'));
  assert.ok(full.text.every((l) => l.y >= P.top + 100), 'both columns start under it');
  assert.equal(F.figurePreview({ w: 504, h: 100 }, { ...ieee, size: 'fit', width: 100, widthUnit: 'columnwidth' }).pic.w, 252);
  assert.ok(F.figurePreview({ w: 504, h: 100 }, { ...ieee, size: 'fit', width: 100, widthUnit: 'columnwidth' }).notes.some((n) => n.key === 'textSize' && n.vars.pt === 5 && n.kind === 'warn'));
  assert.ok(F.figureTex(SNIP, { ...ieee, span: true }).includes('\\begin{figure*}[tp]') && F.figureTex(SNIP, { ...ieee, span: true }).includes('\\end{figure*}'));
  assert.ok(F.figureTex(SNIP, { ...ieee, span: true, placement: 'H' }).includes('\\begin{figure*}[t]'), 'figure* has no [H]');
  assert.ok(!F.figureTex(SNIP, { ...ieee, span: true, placement: 'H' }).includes('{float}'));
  assert.equal(F.figureTex(SNIP, { ...D, span: true }), F.figureTex(SNIP, D), 'one column: a plain figure');
  const slide = { ...D, page: 'beamer' };
  assert.ok(F.figureTex(SNIP, slide).includes('\\begin{figure}\n'), 'a slide’s figure does not float');
  assert.equal(F.figurePreview(small, slide).at, 'slide');
  assert.ok(F.figurePreview({ w: 300, h: 260 }, slide).notes.some((n) => n.key === 'tallerSlide'));
});

// ---- the spread
const grid = (w, h) => { const E = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x < w - 1) E.push([i, i + 1]); if (y < h - 1) E.push([i, i + w]); } return [w * h, E]; };
check('graph spread: grids, trees and cycles without crossings, edges about a step long', () => {
  const tree = []; for (let i = 1; i < 15; i++) tree.push([(i - 1) >> 1, i]);
  const cyc = []; for (let i = 0; i < 12; i++) cyc.push([i, (i + 1) % 12]);
  for (const [name, [n, E]] of [['grid', grid(4, 4)], ['tree', [15, tree]], ['cycle', [12, cyc]]]) {
    const P = F.spread(n, E, { step: 1.75 });
    assert.equal(F.crossings(P, E), 0, name + ' crossings');
    const L = E.map(([a, b]) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]));
    assert.ok(Math.min(...L) > 1.4 && Math.max(...L) < 2.6, name + ' edge lengths ' + Math.min(...L).toFixed(2) + '–' + Math.max(...L).toFixed(2));
  }
});
check('graph spread: Petersen with few crossings and no edge through a node', () => {
  const E = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [0, 5], [1, 6], [2, 7], [3, 8], [4, 9], [5, 7], [7, 9], [9, 6], [6, 8], [8, 5]];
  const P = F.spread(10, E, { step: 1.75 });
  assert.ok(F.crossings(P, E) <= 4, 'crossings ' + F.crossings(P, E));
  assert.equal(F.edgeNodeHits(P, E, P.map(() => [0.35, 0.35]), 0.1), 0);
  assert.deepEqual(F.spread(10, E, { step: 1.75 }), P, 'the same every time');
});
check('graph spread: parts side by side, lone nodes apart, directed edges rightwards and down', () => {
  const P = F.spread(9, [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 6]], { step: 1.75 });
  for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) assert.ok(Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) > 0.9, `${i} and ${j} apart`);
  const chain = [[0, 1], [1, 2], [2, 3], [3, 4]], C = F.spread(5, chain, { step: 1.5, directed: chain });
  assert.ok(chain.every(([a, b]) => C[b][0] > C[a][0]), 'a directed chain runs rightwards');
  const wide = F.spread(2, [[0, 1]], { step: 1.5, size: () => [4, 0.7] });
  assert.ok(Math.abs(wide[0][0] - wide[1][0]) >= 4, 'wide labels kept apart');
});

check('graph spread: wide lone nodes keep apart from each other and from the parts above (audit 2026-12-13, 39)', () => {
  const apart = (n, E, size) => {
    const P = F.spread(n, E, { step: 1.5, size });
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const [w1, h1] = size(i), [w2, h2] = size(j), dx = Math.abs(P[i][0] - P[j][0]), dy = Math.abs(P[i][1] - P[j][1]);
      assert.ok(dx >= (w1 + w2) / 2 - 1e-9 || dy >= (h1 + h2) / 2 - 1e-9, `${i} and ${j} overlap: ${dx.toFixed(2)}, ${dy.toFixed(2)}`);
    }
    return P;
  };
  apart(7, [], () => [5, 0.7]);
  apart(8, [[0, 1], [1, 2]], (i) => (i < 3 ? [0.7, 0.7] : [4, 3.2]));
  const same = F.spread(4, [], { step: 1.5 });
  assert.equal(Math.abs(same[0][0] - same[1][0]), 1.5, 'small ones a step apart, as before');
});
check('graph spread: an undirected part has its first node towards the top left (39)', () => {
  for (const E of [[[0, 1], [0, 2]], [[0, 1], [1, 2], [2, 3], [3, 1]], [[0, 1], [0, 2], [0, 3], [3, 4]]]) {
    const n = Math.max(...E.flat()) + 1, P = F.spread(n, E, { step: 1.5 });
    const mean = (k) => P.reduce((a, p) => a + p[k], 0) / n;
    assert.ok(P[0][0] <= mean(0) + 0.01 && P[0][1] >= mean(1) - 0.01, `node 0 at ${P[0]} of ${P.map((p) => p.map((v) => v.toFixed(2)))}`);
  }
});

// ---- the wrapping compiles
const CD = '\\begin{tikzcd}\n  A \\arrow[r] & B \\\\\n  C & D\n\\end{tikzcd}';
check('tikz export: a picture with & in it is sized by \\adjustbox, whose argument keeps its & (audit 2026-12-13, 12)', () => {
  for (const [o, want] of [[{ size: 'scale', scale: 0.5 }, /\\adjustbox\{scale=0?\.5\}/], [{ size: 'fit', width: 50 }, /\\adjustbox\{width=/]]) {
    const t = F.figureTex(CD, { ...D, ...o });
    assert.ok(want.test(t) && !/\\(scale|resize)box/.test(t), t);
  }
  assert.ok(/\\(scale|resize)box/.test(F.figureTex(SNIP, { ...D, size: 'scale', scale: 0.5 })), 'others as before');
});
check('tikz export: a caption\'s \\$ is a dollar, and \\\\ before % a line break (52)', () => {
  const cap = (caption) => /\\caption\{([\s\S]*?)\}\n/.exec(F.figureTex(SNIP, { ...D, caption }) + '\n')[1];
  assert.equal(cap('Costs \\$5 & up'), 'Costs \\$5 \\& up');
  assert.equal(cap('a\\\\% b'), 'a\\\\\\% b');
  assert.equal(cap('50\\% of $a&b$'), '50\\% of $a&b$');
});
const NOTEX = process.argv.includes('--no-tex');
let tex = false;
try { execFileSync('pdflatex', ['--version'], { stdio: 'ignore' }); tex = !NOTEX; } catch { /* no TeX here */ }
if (tex) check('tikz export: every wrapping compiles with pdflatex', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tikzfig-'));
  const variants = [
    { ...D, caption: 'A 50% cut & $x^2$', label: 'fig:a' },
    { ...D, placement: 'H', size: 'fit', width: 80, align: 'left', captionAt: 'above', caption: 'H' },
    { ...D, size: 'fit', width: 8, widthUnit: 'cm', height: 30, heightUnit: 'textheight', keepRatio: true, force: true, placement: 't' },
    { ...D, size: 'fit', width: 5, widthUnit: 'cm', height: 2, heightUnit: 'cm', keepRatio: false, align: 'right', placement: '' },
    { ...D, wrap: 'plain', size: 'scale', scale: 0.5 },
  ];
  const parts = [...variants.map((o) => F.figureTex(SNIP, o)), ...variants.map((o) => F.figureTex(CD, { ...o, label: '' }))];
  const pkgs = new Set(parts.flatMap((t) => [...t.matchAll(/\\usepackage\{([^}]+)\}/g)].map((m) => m[1])));
  const doc = ['\\documentclass[a4paper]{article}', '\\usepackage{tikz-cd}', ...[...pkgs].map((p) => `\\usepackage{${p}}`), '\\begin{document}', 'See Figure~\\ref{fig:a}.', '', ...parts, '\\end{document}', ''].join('\n');
  fs.writeFileSync(path.join(dir, 'f.tex'), doc);
  try { execFileSync('pdflatex', ['-interaction=nonstopmode', '-halt-on-error', 'f.tex'], { cwd: dir, stdio: 'pipe' }); }
  catch (e) { throw new Error('pdflatex failed:\n' + fs.readFileSync(path.join(dir, 'f.log'), 'utf8').split('\n').filter((l) => l.startsWith('!')).join('\n')); }
  assert.ok(fs.existsSync(path.join(dir, 'f.pdf')));
  fs.rmSync(dir, { recursive: true, force: true });
});
else console.log('[SKIPPED] tikz export: compiling (no pdflatex, or --no-tex)');

if (failed) throw new Error(`${failed} Export as TikZ / spread test(s) failed`);
