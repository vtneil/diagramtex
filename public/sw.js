// Service worker: makes DiagramTeX installable and usable offline.
// Strategy: network first (so a deploy shows up on the next load), falling back to the cached copy when
// offline or when the network is too slow. Every same-origin file is precached on install, so the app,
// both maths engines and their fonts work offline from the first visit. Cross-origin requests (the CDN
// fallback for HTML export fonts) pass straight through.
// Bump CACHE when the file list below changes; stale caches are deleted on activate. (This literal is for the
// dev server only: scripts/build.js names dist/sw.js's cache after a hash of everything it precaches.)
const CACHE = 'diagramtex-v171';
const SLOW_MS = 4000;
// The in-browser pdfLaTeX (tex/: the engine and its TeX Live bundle) is not precached: it is downloaded the first time
// someone compiles, into a cache of its own that a deploy doesn't clear. The bundle's chunks are named after their
// contents, so they come from that cache once there; the rest of tex/ is checked with the server like the app.
const TEX_CACHE = 'diagramtex-tex';
// TikZ code drawn by that LaTeX (src/application/kept-preview.ts), kept by the page across visits
const PREVIEW_CACHE = 'diagramtex-previews';
const PRECACHE = [
    './',
    'math-render-worker.js',
    'manifest.webmanifest',
    'guide/',
    'css/fonts.css',
    'css/tokens.css',
    'css/kit.css',
    'css/style.css',
    'css/kmap.css',
    'css/bytefield.css',
    'css/table.css',
    'fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2',
    'fonts/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2',
    'fonts/atkinson-hyperlegible-next-latin-wght-italic.woff2',
    'fonts/atkinson-hyperlegible-next-latin-ext-wght-italic.woff2',
    'fonts/atkinson-hyperlegible-mono-latin-wght-normal.woff2',
    'fonts/atkinson-hyperlegible-mono-latin-ext-wght-normal.woff2',
    'fonts/atkinson-hyperlegible-mono-latin-wght-italic.woff2',
    'fonts/atkinson-hyperlegible-mono-latin-ext-wght-italic.woff2',
    'fonts/sarabun-thai-500-normal.woff2',
    'fonts/sarabun-thai-600-normal.woff2',
    'fonts/sarabun-thai-700-normal.woff2',
    'fonts/sarabun-thai-800-normal.woff2',
    'fonts/tlwg-garuda.woff2',
    'fonts/tlwg-garuda-bold.woff2',
    'fonts/tlwg-garuda-oblique.woff2',
    'fonts/tlwg-garuda-boldoblique.woff2',
    'fonts/tlwg-kinnari.woff2',
    'fonts/tlwg-kinnari-bold.woff2',
    'fonts/tlwg-kinnari-italic.woff2',
    'fonts/tlwg-kinnari-bolditalic.woff2',
    'fonts/tlwg-laksaman.woff2',
    'fonts/tlwg-laksaman-bold.woff2',
    'fonts/tlwg-laksaman-italic.woff2',
    'fonts/tlwg-laksaman-bolditalic.woff2',
    'icons/apple-touch-icon.png',
    'icons/favicon-32.png',
    'icons/favicon.svg',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
    'icons/icon-maskable.svg',
    'icons/icon.svg',
    'js/app.bundle.js',
    'math-fonts/katex-palatino.js',
    'math-fonts/katex-times.js',
    'math-fonts/palatino.js',
    'math-fonts/sans.js',
    'math-fonts/times.js',
    'vendor/katex/fonts/KaTeX_AMS-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2',
    'vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2',
    'vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Main-Bold.woff2',
    'vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2',
    'vendor/katex/fonts/KaTeX_Main-Italic.woff2',
    'vendor/katex/fonts/KaTeX_Main-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2',
    'vendor/katex/fonts/KaTeX_Math-Italic.woff2',
    'vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2',
    'vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2',
    'vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Script-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Size1-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Size2-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Size3-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Size4-Regular.woff2',
    'vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2',
    'vendor/katex/fonts/TDScript_Caligraphic5-Regular.woff2',
    'vendor/katex/fonts/TDScript_Caligraphic6-Regular.woff2',
    'vendor/katex/fonts/TDScript_Caligraphic7-Regular.woff2',
    'vendor/katex/fonts/TDScript_Caligraphic8-Regular.woff2',
    'vendor/katex/fonts/TDScript_Caligraphic9-Regular.woff2',
    'vendor/katex/fonts/TDScript_Main12-Bold.woff2',
    'vendor/katex/fonts/TDScript_Main12-Italic.woff2',
    'vendor/katex/fonts/TDScript_Main12-Regular.woff2',
    'vendor/katex/fonts/TDScript_Main17-Regular.woff2',
    'vendor/katex/fonts/TDScript_Main5-Bold.woff2',
    'vendor/katex/fonts/TDScript_Main5-Regular.woff2',
    'vendor/katex/fonts/TDScript_Main6-Bold.woff2',
    'vendor/katex/fonts/TDScript_Main6-Regular.woff2',
    'vendor/katex/fonts/TDScript_Main7-Bold.woff2',
    'vendor/katex/fonts/TDScript_Main7-Italic.woff2',
    'vendor/katex/fonts/TDScript_Main7-Regular.woff2',
    'vendor/katex/fonts/TDScript_Main8-Bold.woff2',
    'vendor/katex/fonts/TDScript_Main8-Italic.woff2',
    'vendor/katex/fonts/TDScript_Main8-Regular.woff2',
    'vendor/katex/fonts/TDScript_Main9-Bold.woff2',
    'vendor/katex/fonts/TDScript_Main9-Italic.woff2',
    'vendor/katex/fonts/TDScript_Main9-Regular.woff2',
    'vendor/katex/fonts/TDScript_Math12-Italic.woff2',
    'vendor/katex/fonts/TDScript_Math5-Italic.woff2',
    'vendor/katex/fonts/TDScript_Math6-Italic.woff2',
    'vendor/katex/fonts/TDScript_Math7-Italic.woff2',
    'vendor/katex/fonts/TDScript_Math8-Italic.woff2',
    'vendor/katex/fonts/TDScript_Math9-Italic.woff2',
    'vendor/katex/katex.min.css',
    'vendor/katex/katex-scripts-td3.css',
    'vendor/katex/katex-td4.min.js',
    'vendor/katex/contrib/mhchem.min.js',
    'vendor/temml/Temml-Latin-Modern.css',
    'vendor/temml/Temml.woff2',
    'vendor/temml/latinmodernmath.woff2',
    'vendor/mathlive/mathlive.min.js',
    'vendor/temml/temml.min.js',
    'vendor/temml/contrib/mhchem.min.js',
    'math-fonts/cm-designs.js',
];

self.addEventListener('install', (e) => {
  // asked of the server, not taken from the browser's HTTP cache, which may keep a file for a long while (dist/_headers)
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((url) => new Request(url, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('diagramtex-') && k !== CACHE && k !== TEX_CACHE && k !== PREVIEW_CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const tex = new URL(req.url).pathname.startsWith(new URL('tex/', self.registration.scope).pathname);
  e.respondWith((async () => {
    const cache = await caches.open(tex ? TEX_CACHE : CACHE);
    if (tex && /\/bundle\/.+\.(?:gz|bin)$/.test(new URL(req.url).pathname)) {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') await cache.put(req, res.clone());
      return res;
    }
    const fromCache = async () => (await cache.match(req, { ignoreSearch: true }))
      || (req.mode === 'navigate' ? cache.match('./') : undefined);
    // checked with the server (a 304 when unchanged), except files named after their contents, which never change
    const named = /\.[0-9a-f]{10}\.(?:js|css)$/.test(new URL(req.url).pathname);
    const net = fetch(req.mode === 'navigate' || named ? req : new Request(req, { cache: 'no-cache' })).then((res) => {
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    });
    net.catch(() => {}); // handled below; stops an unhandled rejection when the cache wins the race
    // a slow network loses to a cached copy, but still refreshes the cache in the background
    const slow = new Promise((r) => setTimeout(r, SLOW_MS)).then(fromCache);
    try {
      const res = await Promise.race([net, slow.then((c) => c || net)]);
      return res || (await net);
    } catch (err) {
      const c = await fromCache();
      if (c) return c;
      throw err;
    }
  })());
});
