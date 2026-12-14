// Spreading a graph's nodes out by its edges: the Graph and Network editors' auto layout ("Spread Out", "By
// Springs") and the graphs read from other formats. Stress majorization (Gansner, Koren & North 2004): every pair of
// nodes is pulled towards the distance their shortest path gives, so neighbours sit one step apart and the rest as far
// as the edges between them say, with no repulsion to tune and no drift. Each connected part is laid out on its own
// from a few deterministic starts (classical scaling, a circle in reading order, seeded scatters) and the start that
// ends with the fewest crossing edges, then the lowest stress, wins. Nodes closer than their sizes allow are pushed
// apart; each part is turned to lie wider than tall, with directed edges running rightwards and down; and the parts
// are packed in rows, the largest first, the lone nodes in a row of their own under them.
// Deterministic: the same graph always spreads the same way. Positions are in cm, y up, centred on the origin.

type Pt = [number, number];
export interface SpreadOpts {
  /** the length of one edge (cm) */
  step: number;
  /** a node's width and height (cm), to keep wide labels apart; nodes are step-sized points without it */
  size?: (i: number) => Pt;
  /** the edges with a direction (from, to): parts are flipped so most of them run rightwards and down */
  directed?: [number, number][];
}

// a small seeded generator, so the scattered starts are the same every time
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function crosses(p: Pt, q: Pt, r: Pt, s: Pt) {
  const o = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = o(r, s, p), d2 = o(r, s, q), d3 = o(p, q, r), d4 = o(p, q, s);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}
/** How many pairs of edges (not sharing a node) cross. */
export function crossings(P: Pt[], E: [number, number][]) {
  let c = 0;
  for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
    const [a, b] = E[i], [u, v] = E[j];
    if (a === u || a === v || b === u || b === v) continue;
    if (crosses(P[a], P[b], P[u], P[v])) c++;
  }
  return c;
}

/** How many times an edge passes through a node that isn't one of its ends (within the node's half size and a margin). */
export function edgeNodeHits(P: Pt[], E: [number, number][], half: Pt[], margin: number) {
  let c = 0;
  for (const [a, b] of E) {
    const ax = P[a][0], ay = P[a][1], dx = P[b][0] - ax, dy = P[b][1] - ay, L = dx * dx + dy * dy || 1e-12;
    for (let k = 0; k < P.length; k++) {
      if (k === a || k === b) continue;
      const u = Math.max(0, Math.min(1, ((P[k][0] - ax) * dx + (P[k][1] - ay) * dy) / L));
      if (Math.hypot(ax + u * dx - P[k][0], ay + u * dy - P[k][1]) < Math.max(half[k][0], half[k][1]) + margin) c++;
    }
  }
  return c;
}

// one connected part: local indices 0..m-1, its edges, target distances D and sizes R (half extents)
function layoutPart(m: number, E: [number, number][], D: number[][], half: Pt[], step: number, directed: [number, number][]): Pt[] {
  if (m === 1) return [[0, 0]];
  const W = D.map((row) => row.map((d) => (d > 0 ? 1 / (d * d) : 0)));
  const stress = (P: Pt[]) => {
    let s = 0;
    for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) { const e = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) - D[i][j]; s += W[i][j] * e * e; }
    return s;
  };
  const majorize = (P: Pt[], iters: number) => {
    let last = stress(P);
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < m; i++) {
        let nx = 0, ny = 0, den = 0;
        for (let j = 0; j < m; j++) {
          if (j === i) continue;
          let dx = P[i][0] - P[j][0], dy = P[i][1] - P[j][1], d = Math.hypot(dx, dy);
          if (d < 1e-9) { dx = 1e-3 * (i - j); dy = 1e-3 * ((i * 7 + j) % 5 - 2); d = Math.hypot(dx, dy) || 1e-3; }
          const w = W[i][j];
          nx += w * (P[j][0] + (D[i][j] * dx) / d); ny += w * (P[j][1] + (D[i][j] * dy) / d); den += w;
        }
        if (den > 0) P[i] = [nx / den, ny / den];
      }
      const s = stress(P);
      if (Math.abs(last - s) <= 1e-6 * Math.max(1, last)) break;
      last = s;
    }
    return P;
  };
  // the starts
  const starts: Pt[][] = [];
  // classical scaling: the two leading eigenvectors of the double-centred squared distances (power iteration)
  {
    const B = D.map((row) => row.map((d) => -0.5 * d * d));
    const rm = B.map((row) => row.reduce((a, b) => a + b, 0) / m), all = rm.reduce((a, b) => a + b, 0) / m;
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) B[i][j] = B[i][j] - rm[i] - rm[j] + all;
    const vecs: number[][] = [], vals: number[] = [];
    for (let k = 0; k < 2; k++) {
      let v = Array.from({ length: m }, (_, i) => Math.cos(i * (1.3 + k)) + (k ? 0.5 : 1) * Math.sin(i * 0.7 + k));
      let lam = 0;
      for (let it = 0; it < 120; it++) {
        // take out what the first vector already holds
        for (const u of vecs) { const dot = u.reduce((a, x, i) => a + x * v[i], 0); v = v.map((x, i) => x - dot * u[i]); }
        const w = B.map((row) => row.reduce((a, x, j) => a + x * v[j], 0));
        const nrm = Math.hypot(...w) || 1;
        lam = w.reduce((a, x, i) => a + x * v[i], 0);
        v = w.map((x) => x / nrm);
      }
      vecs.push(v); vals.push(Math.max(lam, 1e-9));
    }
    starts.push(vecs[0].map((x, i) => [x * Math.sqrt(vals[0]), vecs[1][i] * Math.sqrt(vals[1])] as Pt));
  }
  const R = Math.max(step * 0.8, (step * m) / (2 * Math.PI));
  starts.push(Array.from({ length: m }, (_, k) => { const a = Math.PI / 2 - (2 * Math.PI * k) / m; return [R * Math.cos(a), R * Math.sin(a)] as Pt; }));
  const extra = m <= 40 ? 8 : m <= 120 ? 2 : 0;
  for (let s = 0; s < extra; s++) { const r = rng(97 + s * 131 + m); starts.push(Array.from({ length: m }, () => [(r() - 0.5) * 2 * R, (r() - 0.5) * 2 * R] as Pt)); }
  const iters = m <= 120 ? 300 : 120;
  let best: Pt[] | null = null, bestC = Infinity, bestS = Infinity;
  for (const st of starts) {
    const P = majorize(st.map((p) => [p[0], p[1]] as Pt), iters);
    // an edge through a node reads worse than two edges crossing
    const c = E.length <= 1500 ? crossings(P, E) + 2 * edgeNodeHits(P, E, half, step * 0.08) : 0, s = stress(P);
    if (c < bestC || (c === bestC && s < bestS - 1e-9)) { best = P; bestC = c; bestS = s; }
  }
  let P = best as Pt[];
  // a node an edge runs through is moved off it, sideways, and the edge's ends the other way a little
  const clear = step * 0.12;
  for (let round = 0; round < 40; round++) {
    let moved = false;
    for (const [a, b] of E) {
      const ax = P[a][0], ay = P[a][1], dx = P[b][0] - ax, dy = P[b][1] - ay, L = Math.hypot(dx, dy) || 1e-9;
      for (let k = 0; k < m; k++) {
        if (k === a || k === b) continue;
        const u = ((P[k][0] - ax) * dx + (P[k][1] - ay) * dy) / (L * L);
        if (u <= 0 || u >= 1) continue;
        const nx = -dy / L, ny = dx / L, off = (P[k][0] - ax) * nx + (P[k][1] - ay) * ny;
        const need = Math.max(half[k][0], half[k][1]) + clear - Math.abs(off);
        if (need <= 0) continue;
        moved = true;
        const sgn = off >= 0 ? 1 : -1, push = need * 0.6, back = need * 0.4;
        P[k][0] += sgn * nx * push; P[k][1] += sgn * ny * push;
        P[a][0] -= sgn * nx * back * (1 - u); P[a][1] -= sgn * ny * back * (1 - u);
        P[b][0] -= sgn * nx * back * u; P[b][1] -= sgn * ny * back * u;
      }
    }
    if (!moved) break;
  }
  // nodes whose boxes come closer than a fifth of a step are pushed apart along the axis that frees them soonest
  const gap = step * 0.2;
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
      const dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1];
      const ox = half[i][0] + half[j][0] + gap - Math.abs(dx), oy = half[i][1] + half[j][1] + gap - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      if (ox < oy) { const s = (dx >= 0 ? 1 : -1) * ox / 2; P[i][0] -= s; P[j][0] += s; }
      else { const s = (dy >= 0 ? 1 : -1) * oy / 2; P[i][1] -= s; P[j][1] += s; }
    }
    if (!moved) break;
  }
  // wider than tall: the main axis turned to the horizontal
  const cx = P.reduce((a, p) => a + p[0], 0) / m, cy = P.reduce((a, p) => a + p[1], 0) / m;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of P) { const x = p[0] - cx, y = p[1] - cy; sxx += x * x; syy += y * y; sxy += x * y; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), c = Math.cos(-th), s = Math.sin(-th);
  P = P.map((p) => { const x = p[0] - cx, y = p[1] - cy; return [x * c - y * s, x * s + y * c] as Pt; });
  // turned the way it reads: directed edges rightwards and down, else the first node towards the top left
  let fx = 0, fy = 0;
  if (directed.length) for (const [a, b] of directed) { fx += P[b][0] - P[a][0]; fy += P[b][1] - P[a][1]; }
  else { fx = -P[0][0]; fy = -P[0][1]; }
  const flipX = fx < -1e-9, flipY = fy > 1e-9; // (y runs up)
  return P.map((p) => [flipX ? -p[0] : p[0], flipY ? -p[1] : p[1]] as Pt);
}

export function spread(n: number, pairs: [number, number][], opts: SpreadOpts): Pt[] {
  const step = opts.step, out: Pt[] = Array.from({ length: n }, () => [0, 0] as Pt);
  if (!n) return out;
  const half: Pt[] = Array.from({ length: n }, (_, i) => { const s = opts.size?.(i) || [step * 0.4, step * 0.4]; return [s[0] / 2, s[1] / 2] as Pt; });
  const nb: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (const [a, b] of pairs) if (a !== b && a >= 0 && b >= 0 && a < n && b < n) { nb[a].add(b); nb[b].add(a); }
  // the connected parts, each in reading order
  const part = new Array(n).fill(-1), parts: number[][] = [];
  for (let i = 0; i < n; i++) {
    if (part[i] >= 0) continue;
    const list = [i]; part[i] = parts.length;
    for (let k = 0; k < list.length; k++) for (const v of nb[list[k]]) if (part[v] < 0) { part[v] = parts.length; list.push(v); }
    parts.push(list.sort((a, b) => a - b));
  }
  type Placed = { ids: number[]; P: Pt[]; box: [number, number, number, number] };
  const placed: Placed[] = [], lone: number[] = [];
  for (const ids of parts) {
    if (ids.length === 1) { lone.push(ids[0]); continue; }
    const m = ids.length, loc = new Map(ids.map((g, k) => [g, k]));
    const E: [number, number][] = [];
    for (const g of ids) for (const v of nb[g]) if (g < v) E.push([loc.get(g)!, loc.get(v)!]);
    // hops by breadth-first search, then cm: a step a hop, more where wide nodes meet
    const D = ids.map((g) => {
      const d = new Array(m).fill(Infinity), q = [loc.get(g)!]; d[q[0]] = 0;
      for (let k = 0; k < q.length; k++) for (const v of nb[ids[q[k]]]) { const j = loc.get(v)!; if (d[j] === Infinity) { d[j] = d[q[k]] + 1; q.push(j); } }
      return d;
    });
    const H = ids.map((g) => half[g]);
    const base = step * 0.4;
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
      if (i === j) { D[i][j] = 0; continue; }
      const wide = Math.max(0, H[i][0] + H[j][0] - 2 * base);
      D[i][j] = D[i][j] * step + wide;
    }
    const dir = (opts.directed || []).filter(([a, b]) => loc.has(a) && loc.has(b) && a !== b).map(([a, b]) => [loc.get(a)!, loc.get(b)!] as [number, number]);
    const P = layoutPart(m, E, D, H, step, dir);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    P.forEach((p, k) => { x0 = Math.min(x0, p[0] - H[k][0]); x1 = Math.max(x1, p[0] + H[k][0]); y0 = Math.min(y0, p[1] - H[k][1]); y1 = Math.max(y1, p[1] + H[k][1]); });
    placed.push({ ids, P, box: [x0, y0, x1, y1] });
  }
  // packed in rows, the largest part first; rows no wider than the widest part or a square's side, whichever is more
  placed.sort((a, b) => b.ids.length - a.ids.length || a.ids[0] - b.ids[0]);
  const wOf = (p: Placed) => p.box[2] - p.box[0], hOf = (p: Placed) => p.box[3] - p.box[1];
  const gap = step * 0.2, reach = (g: number, axis: 0 | 1) => Math.max(step, 2 * half[g][axis] + gap); // the room a node on its own takes
  const area = placed.reduce((a, p) => a + (wOf(p) + step) * (hOf(p) + step), 0) + lone.reduce((a, g) => a + reach(g, 0) * reach(g, 1), 0);
  const rowW = Math.max(...placed.map(wOf), Math.sqrt(area) * 1.4, step);
  let x = 0, top = 0, rowH = 0;
  for (const p of placed) {
    if (x > 0 && x + wOf(p) > rowW) { top -= rowH + step; x = 0; rowH = 0; }
    const dx = x - p.box[0], dy = top - p.box[3];
    p.ids.forEach((g, k) => { out[g] = [p.P[k][0] + dx, p.P[k][1] + dy]; });
    x += wOf(p) + step; rowH = Math.max(rowH, hOf(p));
  }
  if (lone.length) {
    if (placed.length) { top -= rowH + step; }
    // in rows and columns a step apart, further where the nodes are wider or taller; no wider than the rows above
    const cols = (n: number) => {
      const w = new Array(n).fill(0), xs = [0];
      lone.forEach((g, k) => { w[k % n] = Math.max(w[k % n], half[g][0]); });
      for (let c = 1; c < n; c++) xs[c] = xs[c - 1] + Math.max(step, w[c - 1] + w[c] + gap);
      return xs;
    };
    let perRow = Math.min(lone.length, Math.max(1, placed.length ? Math.floor(rowW / step) + 1 : Math.ceil(Math.sqrt(lone.length))));
    while (placed.length && perRow > 1 && cols(perRow)[perRow - 1] > rowW + 1e-9) perRow--;
    const xs = cols(perRow), tall: number[] = [];
    lone.forEach((g, k) => { const r = Math.floor(k / perRow); tall[r] = Math.max(tall[r] || 0, half[g][1]); });
    let yc = placed.length ? top + step - Math.max(step, tall[0] + gap) : top;
    lone.forEach((g, k) => {
      const c = k % perRow, r = Math.floor(k / perRow);
      if (r && !c) yc -= Math.max(step, tall[r - 1] + tall[r] + gap);
      out[g] = [xs[c], yc];
    });
  }
  // centred on the origin
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of out) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  return out.map((p) => [p[0] - mx, p[1] - my] as Pt);
}
