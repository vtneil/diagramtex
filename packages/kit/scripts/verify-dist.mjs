// Checks the built package (dist/, from svelte-package) stands on its own before it is packed:
//  - every path package.json exports (outside the source condition) is there, with types for the entry points
//  - every relative import in dist resolves to a file in dist, and every other import is svelte's
//  - no import reaches back into DiagramTeX (its runtime, src/, the source condition)
//  - every url() in the stylesheets names a file that is there
//   node scripts/verify-dist.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const failures = [];
let checks = 0;
const fail = (msg) => failures.push(msg);

if (!fs.existsSync(DIST)) { console.error('[FAILED] dist/ is missing: run svelte-package first'); process.exit(1); }
const files = [];
(function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p); else files.push(p);
  }
})(DIST);
const rel = (p) => path.relative(ROOT, p);

// 1. exports
function targets(entry, out = []) {
  if (typeof entry === 'string') out.push(entry);
  else if (entry && typeof entry === 'object') for (const [cond, v] of Object.entries(entry)) if (cond !== 'diagramtex-source') targets(v, out);
  return out;
}
for (const [key, entry] of Object.entries(pkg.exports)) {
  for (const t of targets(entry)) {
    checks++;
    if (t.includes('*')) {
      const dir = path.join(ROOT, path.dirname(t));
      if (!fs.existsSync(dir) || !fs.readdirSync(dir).length) fail(`exports["${key}"]: nothing at ${t}`);
    } else if (!fs.existsSync(path.join(ROOT, t))) fail(`exports["${key}"]: ${t} is missing`);
  }
  if (typeof entry === 'object' && entry.default?.endsWith('.js')) {
    checks++;
    if (!entry.types) fail(`exports["${key}"]: no types`);
  }
}

// 2. imports
const IMPORT = /(?:^|[\s;])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|(?:^|[\s;(])import\s*\(?\s*['"]([^'"]+)['"]/gm;
for (const f of files.filter((p) => /\.(js|svelte|d\.ts)$/.test(p))) {
  const text = fs.readFileSync(f, 'utf8');
  for (const m of text.matchAll(IMPORT)) {
    const spec = m[1] ?? m[2];
    checks++;
    if (spec.startsWith('.')) {
      const to = path.resolve(path.dirname(f), spec);
      // a .d.ts names the module it types (./x.js), whose types are ./x.d.ts
      const ok = fs.existsSync(to) || (f.endsWith('.d.ts') && fs.existsSync(to.replace(/\.js$/, '.d.ts')));
      if (!ok) fail(`${rel(f)}: imports ${spec}, which is not in dist`);
      if (!path.resolve(to).startsWith(DIST)) fail(`${rel(f)}: imports ${spec}, outside dist`);
    } else if (!/^svelte(\/|$)/.test(spec)) fail(`${rel(f)}: imports ${spec} (only svelte may be imported)`);
  }
  checks++;
  if (/runtime as TD|['"][^'"]*\/runtime['"]|diagramtex-source|\.\.\/\.\.\/src\//.test(text)) fail(`${rel(f)}: reaches into DiagramTeX`);
}

// 3. url() in the stylesheets
for (const f of files.filter((p) => p.endsWith('.css'))) {
  const text = fs.readFileSync(f, 'utf8');
  for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
    if (/^(data:|#|https?:)/.test(m[1])) continue;
    checks++;
    if (!fs.existsSync(path.resolve(path.dirname(f), m[1]))) fail(`${rel(f)}: url(${m[1]}) is not in dist`);
  }
  for (const m of text.matchAll(/@import\s+['"]([^'"]+)['"]/g)) {
    checks++;
    if (!fs.existsSync(path.resolve(path.dirname(f), m[1]))) fail(`${rel(f)}: @import ${m[1]} is not in dist`);
  }
}

if (failures.length) {
  for (const f of failures) console.error('[FAILED] ' + f);
  process.exit(1);
}
console.log(`[PASSED] dist: ${files.length} files, ${checks} checks`);
