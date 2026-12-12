// The kit's catalog on its own, built from src/ with nothing of DiagramTeX's:
//   node scripts/catalog.mjs              serve it (http://127.0.0.1:5174/), rebuilding as files change
//   node scripts/catalog.mjs --out <dir>  write it to <dir> once (index.html, catalog.js, catalog.css, the fonts)
//   --port <n>                            another port
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { compile, compileModule } from 'svelte/compiler';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const outArg = arg('--out');
const outdir = path.resolve(outArg ?? path.join(ROOT, '.catalog'));
const port = +(arg('--port') ?? 5174);

// .svelte components, and .svelte.ts modules (runes in TypeScript: types stripped first, then compiled)
const svelte = {
  name: 'svelte',
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path: file }) => {
      const { js, warnings } = compile(await fs.promises.readFile(file, 'utf8'), { filename: file, css: 'injected', dev: !outArg });
      return { contents: js.code, loader: 'js', resolveDir: path.dirname(file), warnings: warnings.map((w) => ({ text: w.message })) };
    });
    build.onLoad({ filter: /\.svelte\.ts$/ }, async ({ path: file }) => {
      const ts = await esbuild.transform(await fs.promises.readFile(file, 'utf8'), { loader: 'ts', sourcefile: file });
      const { js } = compileModule(ts.code, { filename: file, dev: !outArg });
      return { contents: js.code, loader: 'js', resolveDir: path.dirname(file) };
    });
  },
};

fs.mkdirSync(outdir, { recursive: true });
fs.writeFileSync(path.join(outdir, 'index.html'), `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>@diagramtex/kit</title>
  <link rel="stylesheet" href="catalog.css">
</head>
<body>
  <script src="catalog.js"></script>
</body>
</html>
`);
const options = {
  entryPoints: { catalog: path.join(ROOT, 'catalog/main.ts') },
  bundle: true, outdir, format: 'iife', target: 'es2022', sourcemap: !outArg, minify: !!outArg,
  conditions: ['svelte', 'browser', outArg ? 'production' : 'development'],
  loader: { '.woff2': 'file' }, assetNames: 'fonts/[name]',
  plugins: [svelte], logLevel: 'info',
};
if (outArg) {
  await esbuild.build(options);
  console.log(`[PASSED] catalog written to ${outdir}`);
} else {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  const { hosts, port: p } = await ctx.serve({ servedir: outdir, port, host: '127.0.0.1' });
  console.log(`The kit's catalog: http://${hosts[0]}:${p}/`);
}
