// Browser automation for the test suites over WebDriver (selenium-webdriver), in four engines:
//
//   chromium   Google Chrome (CHROME=/path, or the installed Chrome; Selenium Manager fetches Chrome for Testing
//              when there is none) and its chromedriver
//   firefox    Firefox (FIREFOX=/path, or the installed one) and geckodriver
//   webkit     macOS: Safari over safaridriver (enable it once: `safaridriver --enable`; Safari allows one
//              session at a time and always shows its window). Linux: WebKitGTK's MiniBrowser over WebKitWebDriver
//              (apt install webkit2gtk-driver; WEBKIT_WEBDRIVER and WEBKIT_MINIBROWSER override the paths)
//   ladybird   Ladybird over its own WebDriver server, ladybird-driver (LADYBIRD_WEBDRIVER=/path; on macOS the one in
//              /Applications/Ladybird.app, on Linux ladybird-driver on PATH)
//
// WEBDRIVER_URL_<ENGINE> (e.g. WEBDRIVER_URL_WEBKIT=http://127.0.0.1:4444) uses a WebDriver server that is already
// running instead of starting one.
//
// The objects follow the part of Playwright's API the suites use (page.evaluate, page.locator(…).click(),
// page.mouse, page.keyboard, screenshots…), so a suite reads the same in every engine. What WebDriver has no command
// for is done in the page by tests/webdriver-page.js, which the proxy below puts at the top of every page: console
// messages and exceptions, downloads, exposed functions, media emulation outside Chromium. Chromium also uses its
// DevTools commands (through chromedriver) for the viewport, the device pixel ratio, media emulation, PDF and wheel
// input, as Playwright did.
//
// Each context serves the app through its own local proxy (a new origin, so a new context starts with empty storage):
// it adds the in-page script, answers route() handlers and reports failed requests. A URL on 127.0.0.1 or localhost
// goes through the proxy; page.url() names the server's own address again. Requests to other origins are not proxied
// (the app's CSP keeps it to its own origin).
//
// Differences from Playwright that a suite can see:
//   - pointer positions are whole CSS pixels (WebDriver's pointer actions take integers)
//   - Safari, WebKitGTK and Ladybird draw at their screen's device pixel ratio (deviceScaleFactor is not available);
//     Safari's viewport can't be larger than the screen
//   - page.pdf() works in Chromium and Firefox only
//   - a download is recorded (suggestedFilename(), url()), not saved
import { Builder, Origin, Button, Key } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';
import firefox from 'selenium-webdriver/firefox.js';
import safari from 'selenium-webdriver/safari.js';
import { EventEmitter } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';

export const ENGINES = Object.freeze(['chromium', 'webkit', 'firefox', 'ladybird']);
const IS_MAC = process.platform === 'darwin';
const PAGE_SCRIPT = fs.readFileSync(path.join(import.meta.dirname, 'webdriver-page.js'), 'utf8');
const TRACE = !!process.env.WEBDRIVER_TRACE;
const SLICE = 100; // ms an in-page job is waited for before Node asks again (other commands can run in between)
const TAG = '\u0000wd';
// Firefox headless: a large virtual screen, so a window (and its viewport) can be as big as a test asks
process.env.MOZ_HEADLESS_WIDTH ||= '3840';
process.env.MOZ_HEADLESS_HEIGHT ||= '2400';

export class TimeoutError extends Error { constructor(message) { super(message); this.name = 'TimeoutError'; } }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const which = (name) => { try { return execFileSync('which', [name], { encoding: 'utf8' }).trim() || null; } catch { return null; } };
const firstFile = (files) => files.find((f) => f && fs.existsSync(f)) || null;
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.unref(); s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const children = new Set();
process.on('exit', () => { for (const c of children) try { c.kill('SIGKILL'); } catch { /* gone */ } });

async function startDriverServer(file, args, env) {
  if (!file || !fs.existsSync(file)) return null;
  const port = await freePort();
  const proc = spawn(file, [...args(port)], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...env } });
  children.add(proc);
  let log = '';
  proc.stderr.on('data', (d) => { log = (log + d).slice(-4000); });
  proc.on('exit', () => children.delete(proc));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    if (proc.exitCode !== null) throw new Error(`${path.basename(file)} exited (${proc.exitCode}): ${log}`);
    try { const r = await fetch(url + '/status'); if (r.ok) return { url, proc }; } catch { /* not listening yet */ }
    await sleep(50);
  }
  proc.kill();
  throw new Error(`${path.basename(file)} did not start: ${log}`);
}

// ---------------------------------------------------------------- values between Node and the page
function ser(v, seen = new Set()) {
  if (v === undefined) return { [TAG]: 'u' };
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return { [TAG]: 'n', v: 'NaN' };
    if (!Number.isFinite(v)) return { [TAG]: 'n', v: v > 0 ? 'Infinity' : '-Infinity' };
    if (Object.is(v, -0)) return { [TAG]: 'n', v: '-0' };
    return v;
  }
  if (typeof v === 'bigint') return { [TAG]: 'b', v: String(v) };
  if (v instanceof Date) return { [TAG]: 'd', v: v.toISOString() };
  if (v instanceof RegExp) return { [TAG]: 'r', v: [v.source, v.flags] };
  if (typeof v === 'function' || typeof v === 'symbol') return { [TAG]: 'u' };
  if (seen.has(v)) throw new Error('Cannot pass a circular value to the page');
  seen.add(v);
  try {
    if (Buffer.isBuffer(v) || ArrayBuffer.isView(v)) return Array.from(v);
    if (Array.isArray(v)) return v.map((x) => ser(x, seen));
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x, seen)]));
  } finally { seen.delete(v); }
}
function des(v) {
  if (Array.isArray(v)) return v.map(des);
  if (v && typeof v === 'object') {
    if (TAG in v) {
      const t = v[TAG];
      if (t === 'u') return undefined;
      if (t === 'n') return v.v === '-0' ? -0 : Number(v.v);
      if (t === 'b') return BigInt(v.v);
      if (t === 'd') return new Date(v.v);
      if (t === 'r') return new RegExp(v.v[0], v.v[1]);
      if (t === 'e') return Object.assign(new Error(v.v.message), v.v);
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, des(x)]));
  }
  return v;
}
const argCode = (arg) => `window.__wd.des(JSON.parse(${JSON.stringify(JSON.stringify(ser(arg)))}))`;
// a page function as an expression the script can call: a Node function's source, or a string expression
function functionCode(fn) {
  if (typeof fn === 'function') {
    const src = fn.toString();
    try { new Function(`return (${src}\n)`); return src; } catch { /* not an expression on its own */ }
    // a method written as `name(…) {…}`
    return `({ ${src} })[${JSON.stringify(fn.name)}]`;
  }
  return null;
}
function expressionOrScript(source) {
  try { new Function(`return (${source}\n)`); return { expression: source }; } catch { return { script: source }; }
}
function pageError(e, what) {
  const err = new Error(`${what}: ${e.message}${e.stack && !e.stack.includes(e.message) ? '\n' + e.stack : e.stack ? '\n' + e.stack.split('\n').slice(1).join('\n') : ''}`);
  if (e.name === 'TimeoutError') err.name = 'TimeoutError';
  return err;
}

// ---------------------------------------------------------------- keys
const KEYS = {
  Backspace: Key.BACK_SPACE, Tab: Key.TAB, Enter: Key.ENTER, Shift: Key.SHIFT, Control: Key.CONTROL, Alt: Key.ALT,
  Pause: Key.PAUSE, Escape: Key.ESCAPE, Space: ' ', PageUp: Key.PAGE_UP, PageDown: Key.PAGE_DOWN, End: Key.END, Home: Key.HOME,
  ArrowLeft: Key.ARROW_LEFT, ArrowUp: Key.ARROW_UP, ArrowRight: Key.ARROW_RIGHT, ArrowDown: Key.ARROW_DOWN, Insert: Key.INSERT,
  Delete: Key.DELETE, Meta: Key.META, ControlOrMeta: IS_MAC ? Key.META : Key.CONTROL,
  ShiftLeft: Key.SHIFT, ShiftRight: Key.SHIFT, ControlLeft: Key.CONTROL, AltLeft: Key.ALT, MetaLeft: Key.META,
};
for (let i = 1; i <= 12; i++) KEYS['F' + i] = Key['F' + i];
function keyValue(name) {
  if (Object.hasOwn(KEYS, name)) return KEYS[name];
  if (/^Key[A-Z]$/.test(name)) return name.slice(3).toLowerCase();
  if (/^Digit\d$/.test(name)) return name.slice(5);
  if ([...name].length === 1) return name;
  throw new Error(`Unknown key: ${JSON.stringify(name)}`);
}
// 'Control+Shift+z', and '+' itself as 'Shift++'
function chord(keys) {
  const parts = [];
  let rest = keys;
  while (rest.length) {
    const i = rest.indexOf('+', 1);
    if (i < 0) { parts.push(rest); break; }
    parts.push(rest.slice(0, i)); rest = rest.slice(i + 1);
  }
  return parts.map(keyValue);
}
const BUTTONS = { left: Button.LEFT, middle: Button.MIDDLE, right: Button.RIGHT };

// ---------------------------------------------------------------- launching
const CHROMIUM_ARGS = ['--disable-field-trial-config', '--disable-background-networking', '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows', '--disable-back-forward-cache', '--disable-breakpad', '--disable-client-side-phishing-detection',
  '--disable-component-extensions-with-background-pages', '--disable-component-update', '--no-default-browser-check', '--disable-default-apps',
  '--disable-dev-shm-usage', '--disable-extensions', '--disable-features=Translate,PaintHolding,LazyFrameLoading,MediaRouter,DialMediaRouteProvider,HttpsUpgrades,AutoExpandDetailsElement',
  '--allow-pre-commit-input', '--disable-hang-monitor', '--disable-ipc-flooding-protection', '--disable-popup-blocking', '--disable-prompt-on-repost',
  '--disable-renderer-backgrounding', '--force-color-profile=srgb', '--metrics-recording-only', '--no-first-run', '--password-store=basic',
  '--use-mock-keychain', '--no-service-autorun', '--disable-search-engine-choice-screen', '--mute-audio', '--window-size=1600,1000'];
const CHROMIUM_HEADLESS = ['--headless=new', '--hide-scrollbars',
  '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'];
const FIREFOX_PREFS = {
  'dom.min_background_timeout_value': 4, 'dom.timeout.enable_budget_timer_throttling': false, 'browser.tabs.warnOnClose': false,
  'browser.shell.checkDefaultBrowser': false, 'app.update.enabled': false, 'datareporting.policy.dataSubmissionEnabled': false,
  'browser.startup.homepage_override.mstone': 'ignore', 'browser.download.panel.shown': true, 'dom.disable_open_during_load': false,
};

/**
 * Start a browser. options: headless (true), locale ('en-GB'), deviceScaleFactor (1; Chromium and Firefox),
 * args (extra command-line arguments, Chromium and Firefox), firefoxUserPrefs.
 */
export async function launch(engine, options = {}) {
  if (!ENGINES.includes(engine)) throw new Error(`Unknown browser: ${engine} (known: ${ENGINES.join(', ')})`);
  const headless = options.headless ?? true, locale = options.locale || 'en-GB', dpr = options.deviceScaleFactor || 1;
  const caps = { unhandledPromptBehavior: 'dismiss', pageLoadStrategy: 'normal' };
  const remote = process.env['WEBDRIVER_URL_' + engine.toUpperCase()];
  let builder = new Builder(), server = null, tmp = null;
  if (engine === 'chromium') {
    const o = new chrome.Options();
    o.addArguments(...CHROMIUM_ARGS, ...(headless ? CHROMIUM_HEADLESS : []), `--lang=${locale}`, ...(options.args || []));
    o.setUserPreferences({ 'intl.accept_languages': locale, 'download.prompt_for_download': false });
    const binary = process.env.CHROME || firstFile(['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium']);
    if (binary) o.setChromeBinaryPath(binary);
    for (const [k, v] of Object.entries(caps)) o.set(k, v);
    builder = builder.forBrowser('chrome').setChromeOptions(o);
  } else if (engine === 'firefox') {
    const o = new firefox.Options();
    if (headless) o.addArguments('-headless');
    if (options.args?.length) o.addArguments(...options.args);
    const prefs = { ...FIREFOX_PREFS, 'intl.accept_languages': locale, 'intl.locale.requested': locale, 'layout.css.devPixelsPerPx': String(dpr),
      'toolkit.legacyUserProfileCustomizations.stylesheets': true, ...options.firefoxUserPrefs };
    for (const [k, v] of Object.entries(prefs)) o.setPreference(k, v);
    // Firefox keeps its window 450 to 500 px wide at least, even headless: a profile whose browser window has no
    // minimum size lets a test ask for a phone's width (375 px)
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webdriver-firefox-'));
    fs.mkdirSync(path.join(tmp, 'chrome'));
    fs.writeFileSync(path.join(tmp, 'chrome', 'userChrome.css'), ':root, #main-window, #nav-bar, #TabsToolbar, #toolbar-menubar, #PersonalToolbar { min-width: 0 !important; min-height: 0 !important; }\n');
    o.setProfile(tmp);
    if (process.env.FIREFOX) o.setBinary(process.env.FIREFOX);
    for (const [k, v] of Object.entries(caps)) o.set(k, v);
    builder = builder.forBrowser('firefox').setFirefoxOptions(o);
  } else if (engine === 'webkit' && IS_MAC && !remote) {
    const o = new safari.Options();
    for (const [k, v] of Object.entries(caps)) o.set(k, v);
    builder = builder.forBrowser('safari').setSafariOptions(o);
  } else if (engine === 'webkit') {
    if (!remote) {
      const driver = process.env.WEBKIT_WEBDRIVER || which('WebKitWebDriver');
      const mini = process.env.WEBKIT_MINIBROWSER || firstFile(['x86_64-linux-gnu', 'aarch64-linux-gnu'].flatMap((t) => [`/usr/lib/${t}/webkit2gtk-4.1/MiniBrowser`, `/usr/lib/${t}/webkitgtk-6.0/MiniBrowser`]));
      if (!driver || !mini) throw new Error('WebKit needs WebKitWebDriver and MiniBrowser (apt install webkit2gtk-driver), or WEBKIT_WEBDRIVER and WEBKIT_MINIBROWSER');
      // MiniBrowser's toolbar keeps its window 447 px wide at least: a GTK style sheet (its own config folder) shrinks
      // the toolbar to nothing, so a test can ask for a phone's width (375 px). The page's own drawing is untouched.
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webdriver-webkitgtk-'));
      const css = 'headerbar, headerbar *, toolbar, toolbar *, .toolbar, .toolbar *, entry, button, box { min-width: 0; min-height: 0; padding: 0; margin: 0; font-size: 1px; border-width: 0; }\n';
      for (const gtk of ['gtk-3.0', 'gtk-4.0']) { fs.mkdirSync(path.join(tmp, gtk)); fs.writeFileSync(path.join(tmp, gtk, 'gtk.css'), css); }
      // its language (navigator.language, collation) comes from the environment: the one asked for, not the machine's
      // (CI's C.UTF-8 sorted capitals first)
      const lang = locale.replace('-', '_');
      server = await startDriverServer(driver, (port) => [`--port=${port}`], { XDG_CONFIG_HOME: tmp, LANGUAGE: lang, LANG: `${lang}.UTF-8`, LC_ALL: '' });
      // MiniBrowser draws on a display (CI runs it under xvfb-run); WEBKIT_HEADLESS=1 asks it for its own headless mode
      caps['webkitgtk:browserOptions'] = { binary: mini, args: ['--automation', ...(headless && process.env.WEBKIT_HEADLESS === '1' ? ['--headless'] : [])] };
    }
    // WebKitWebDriver matches browserName against the browser it drives (MiniBrowser), and Selenium needs one to start
    builder = builder.usingServer(remote || server.url).withCapabilities({ browserName: process.env.WEBKIT_BROWSER_NAME || 'MiniBrowser', ...caps });
  } else if (engine === 'ladybird') {
    if (!remote) {
      // the driver is ladybird-driver since 2026.49 (WebDriver before)
      const file = process.env.LADYBIRD_WEBDRIVER || firstFile(['/Applications/Ladybird.app/Contents/MacOS/ladybird-driver', '/Applications/Ladybird.app/Contents/MacOS/WebDriver'])
        || which('ladybird-driver');
      if (!file) throw new Error('Ladybird not found: install it (https://ladybird.org/download) or set LADYBIRD_WEBDRIVER=/path/to/WebDriver');
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webdriver-ladybird-'));
      server = await startDriverServer(file, (port) => ['--port', String(port), '--profiles-directory', tmp, ...(headless ? ['--headless'] : [])]);
    }
    builder = builder.usingServer(remote || server.url).withCapabilities({ browserName: 'ladybird', ...caps });
  }
  if (remote && engine !== 'webkit' && engine !== 'ladybird') builder = builder.usingServer(remote);
  let driver;
  // Safari's driver sometimes times out connecting to a Safari it has just started (a CI runner, a Safari still
  // closing from the last session): asked again, up to three times in all
  for (let tries = engine === 'webkit' && IS_MAC && !remote ? 3 : 1; !driver; tries--) {
    try { driver = await builder.build(); }
    catch (error) {
      if (tries > 1 && /timed out while connecting to a Safari/i.test(String(error))) { await sleep(3000); continue; }
      server?.proc.kill();
      if (engine === 'webkit' && IS_MAC && /remote automation|Allow Remote Automation|safaridriver --enable/i.test(String(error))) error.message += '\nRun `safaridriver --enable` once (it asks for your password).';
      throw error;
    }
  }
  const browser = new Browser(engine, driver, { server, tmp, locale, deviceScaleFactor: dpr });
  // WebKitGTK's driver (WebKitWebDriver) releases a middle or right button as the left one, and the page keeps the
  // button held (in every event's buttons, and in its pointer capture) until it's closed. Tests ask leftButtonOnly
  // and use a left-button gesture there instead. Safari's driver releases each button as it should.
  browser.leftButtonOnly = engine === 'webkit' && !/safari/i.test(String((await driver.getCapabilities()).get('browserName') || ''));
  // in-page jobs are waited for in short slices (SLICE), so a script that runs 2 minutes means a stuck page: it fails
  // then, instead of holding every later command for 10 minutes
  await driver.manage().setTimeouts({ script: 120000, pageLoad: 30000, implicit: 0 });
  browser.spare = await driver.getWindowHandle();
  browser.current = browser.spare;
  return browser;
}

class Lock {
  constructor() { this.tail = Promise.resolve(); this.busy = 0; }
  run(fn) {
    this.busy++;
    const result = this.tail.then(() => fn());
    this.tail = result.then(() => {}, () => {}).finally(() => { this.busy--; });
    return result;
  }
}

export class Browser {
  constructor(engine, driver, extra) {
    Object.assign(this, { engine, driver, lock: new Lock(), contexts: [], spare: null, current: null, closed: false, ...extra });
    // Chromium: DevTools commands give the viewport, device pixel ratio and media emulation directly
    this.cdp = engine === 'chromium';
    this.warned = new Set();
  }
  warn(message) { if (!this.warned.has(message)) { this.warned.add(message); console.warn(`[webdriver] ${this.engine}: ${message}`); } }
  version() { return this.driver.getCapabilities().then((c) => c.get('browserVersion')); }
  /** run fn(driver) with this page's window current, one command at a time (WEBDRIVER_TRACE=1 logs each one) */
  exec(page, fn) {
    const caller = TRACE ? new Error().stack.split('\n').slice(2, 4).map((l) => l.trim().replace(/^at /, '').replace(/\(?file:\/\/[^)]*\/tests\//, '(')).join(' < ') : '';
    return this.lock.run(async () => {
      if (this.closed) throw new Error('Browser has been closed');
      const t0 = Date.now();
      if (TRACE) console.error(`[webdriver] ${this.engine} → ${caller}`);
      try {
        if (page && page.handle !== this.current) { await this.driver.switchTo().window(page.handle); this.current = page.handle; }
        return await fn(this.driver);
      } finally { if (TRACE) console.error(`[webdriver] ${this.engine} ← ${Date.now() - t0} ms`); }
    });
  }
  async newContext(options = {}) { const c = new Context(this, options); this.contexts.push(c); return c; }
  async newPage(options = {}) { const c = await this.newContext(options); const p = await c.newPage(); p.ownsContext = true; return p; }
  async close() {
    if (this.closed) return;
    for (const c of [...this.contexts]) await c.close({ keepWindows: true }).catch(() => {});
    this.closed = true;
    await Promise.race([this.driver.quit().catch(() => {}), sleep(15000)]);
    if (this.server) { this.server.proc.kill(); children.delete(this.server.proc); }
    if (this.tmp) setTimeout(() => fs.rmSync(this.tmp, { recursive: true, force: true }), 500);
  }
}

// ---------------------------------------------------------------- the proxy a context serves the app through
const proxyOrigins = new Set();
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') { re += '/?'; i++; } }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}
const urlMatcher = (pattern) => typeof pattern === 'function' ? pattern : pattern instanceof RegExp ? (u) => pattern.test(u) : ((re) => (u) => re.test(u))(globToRegExp(pattern));
const INJECT = '<script src="/__webdriver__/init.js"></script>';

async function startProxy(context, upstream) {
  const up = new URL(upstream);
  const server = http.createServer(async (req, res) => {
    const target = new URL(req.url, upstream);
    if (target.pathname === '/__webdriver__/init.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(context.initScript());
      return;
    }
    const request = { url: () => target.href, method: () => req.method, headers: () => ({ ...req.headers }), failure: () => null };
    for (const r of context.routes) {
      if (!r.match(target.href)) continue;
      const decision = await new Promise((resolve) => {
        const route = {
          request: () => request,
          continue: async () => resolve({ type: 'continue' }), fallback: async () => resolve({ type: 'continue' }),
          abort: async (code = 'failed') => resolve({ type: 'abort', code }),
          fulfill: async (o = {}) => resolve({ type: 'fulfill', ...o }),
        };
        Promise.resolve(r.handler(route, request)).catch((e) => resolve({ type: 'abort', code: String(e) }));
      });
      if (decision.type === 'abort') { context.emitRequest('requestfailed', { ...request, failure: () => ({ errorText: 'net::ERR_' + String(decision.code).toUpperCase() }) }); req.socket.destroy(); return; }
      if (decision.type === 'fulfill') {
        const headers = { ...(decision.headers || {}) };
        if (decision.contentType) headers['Content-Type'] = decision.contentType;
        res.writeHead(decision.status || 200, headers);
        res.end(decision.body ?? (decision.path ? fs.readFileSync(decision.path) : ''));
        return;
      }
      break;
    }
    const headers = { ...req.headers, host: up.host };
    delete headers['accept-encoding'];
    const forward = http.request({ hostname: up.hostname, port: up.port, method: req.method, path: req.url, headers }, (answer) => {
      const status = answer.statusCode, out = { ...answer.headers };
      if (status >= 400) context.emitRequest('response', { url: () => target.href, status: () => status, request: () => request });
      if (out.location) out.location = out.location.replace(upstream, context.started.get(upstream)?.origin || upstream);
      if (/text\/html/i.test(out['content-type'] || '') && req.method === 'GET') {
        const chunks = [];
        answer.on('data', (c) => chunks.push(c));
        answer.on('end', () => {
          let html = Buffer.concat(chunks).toString('utf8');
          const head = /<head(\s[^>]*)?>/i.exec(html), root = /<html(\s[^>]*)?>/i.exec(html);
          const at = head ? head.index + head[0].length : root ? root.index + root[0].length : 0;
          html = html.slice(0, at) + INJECT + html.slice(at);
          delete out['content-length'];
          res.writeHead(status, out);
          res.end(html);
        });
      } else { res.writeHead(status, out); answer.pipe(res); }
    });
    forward.on('error', (e) => {
      context.emitRequest('requestfailed', { ...request, failure: () => ({ errorText: e.message }) });
      if (!res.headersSent) { res.writeHead(502); res.end(); }
    });
    req.pipe(forward);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  proxyOrigins.add(origin);
  return { origin, upstream, close: () => { proxyOrigins.delete(origin); server.closeAllConnections?.(); server.close(); } };
}

export class Context extends EventEmitter {
  constructor(browser, options) {
    super();
    this._browser = browser;
    this.options = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, locale: browser.locale, serviceWorkers: 'allow', ...options };
    this.proxies = new Map(); // upstream origin → the proxy starting
    this.started = new Map(); // upstream origin → the proxy
    this.routes = [];
    this.scripts = [];
    this.bindings = new Map();
    this._pages = [];
    this.media = { media: null, colorScheme: options.colorScheme === undefined ? 'light' : options.colorScheme,
      reducedMotion: options.reducedMotion === undefined ? 'no-preference' : options.reducedMotion, forcedColors: options.forcedColors === undefined ? 'none' : options.forcedColors };
    if (this.options.deviceScaleFactor !== browser.deviceScaleFactor && browser.engine !== 'chromium') {
      browser.warn(`deviceScaleFactor ${this.options.deviceScaleFactor} is set when the browser starts (it started with ${browser.deviceScaleFactor})`);
    }
  }
  browser() { return this._browser; }
  pages() { return [...this._pages]; }
  config() {
    return { locale: this.options.locale, blockServiceWorkers: this.options.serviceWorkers === 'block', bindings: [...this.bindings.keys()],
      media: this._browser.cdp ? null : this.media };
  }
  initScript() {
    return `${PAGE_SCRIPT}\n;window.__wdBoot(${JSON.stringify(this.config())});\n` + this.scripts.map((s) => `;try { ${s} } catch (e) { console.error(e); }\n`).join('');
  }
  async proxyFor(upstream) {
    if (!this.proxies.has(upstream)) this.proxies.set(upstream, startProxy(this, upstream).then((p) => { this.started.set(upstream, p); return p; }));
    return this.proxies.get(upstream);
  }
  async mapIn(url) {
    let u;
    try { u = new URL(url); } catch { return url; }
    if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) || proxyOrigins.has(u.origin)) return url;
    const proxy = await this.proxyFor(u.origin);
    return proxy.origin + url.slice(u.origin.length);
  }
  mapOut(url) {
    for (const p of this.started.values()) if (url === p.origin || url.startsWith(p.origin + '/')) return p.upstream + url.slice(p.origin.length);
    return url;
  }
  emitRequest(name, request) { for (const p of this._pages) p.emit(name, request); this.emit(name, request); }
  async route(pattern, handler) { this.routes.push({ pattern, match: urlMatcher(pattern), handler }); }
  async unroute(pattern) { this.routes = this.routes.filter((r) => r.pattern !== pattern); }
  async addInitScript(script, arg) {
    const code = typeof script === 'function' ? `(${functionCode(script)})(${JSON.stringify(arg)});` : typeof script === 'string' ? script : fs.readFileSync(script.path, 'utf8');
    this.scripts.push(code);
  }
  async exposeFunction(name, fn) {
    this.bindings.set(name, fn);
    for (const p of this._pages) await p.evaluate((n) => window.__wd?.bind(n), name).catch(() => {});
  }
  async exposeBinding(name, fn) { return this.exposeFunction(name, (...args) => fn({ context: this }, ...args)); }
  async newCDPSession(page) {
    if (!this._browser.cdp) throw new Error(`DevTools sessions are only available in Chromium, not ${this._browser.engine}`);
    return { send: (method, params = {}) => this._browser.exec(page, (d) => d.sendAndGetDevToolsCommand(method, params)), detach: async () => {} };
  }
  async newPage() {
    const b = this._browser;
    const handle = await b.exec(null, async (d) => {
      if (b.spare) { const h = b.spare; b.spare = null; if (b.current !== h) { await d.switchTo().window(h); b.current = h; } return h; }
      await d.switchTo().newWindow('window');
      b.current = await d.getWindowHandle();
      return b.current;
    });
    const page = new Page(this, handle);
    this._pages.push(page);
    await page.setup();
    return page;
  }
  async close({ keepWindows = false } = {}) {
    for (const p of [...this._pages]) await (keepWindows ? Promise.resolve() : p.close()).catch(() => {});
    this._pages = [];
    for (const p of this.proxies.values()) (await p).close();
    this.proxies.clear(); this.started.clear();
    const list = this._browser.contexts;
    if (list.includes(this)) list.splice(list.indexOf(this), 1);
  }
}

// ---------------------------------------------------------------- pages
class ConsoleMessage {
  constructor(type, text) { this._type = type; this._text = text; }
  type() { return this._type; }
  text() { return this._text; }
  args() { return []; }
  location() { return {}; }
  toString() { return this._text; }
}
class Download {
  constructor(page, url, name) { this._page = page; this._url = url; this._name = name; }
  url() { return this._url; }
  suggestedFilename() { return this._name; }
  page() { return this._page; }
  async failure() { return null; }
  async path() { return null; }
  async saveAs() { throw new Error('Downloads are recorded, not saved, in these tests'); }
}

export class Page extends EventEmitter {
  constructor(context, handle) {
    super();
    this._context = context;
    this.browser = context.browser();
    this.handle = handle;
    this._url = 'about:blank';
    this._viewport = { ...context.options.viewport };
    this._timeout = 30000;
    this._navigationTimeout = 30000;
    this._replies = [];
    this._media = { ...context.media };
    this._closed = false;
    this.mouse = new Mouse(this);
    this.keyboard = new Keyboard(this);
  }
  context() { return this._context; }
  url() { return this._context.mapOut(this._url); }
  viewportSize() { return { ...this._viewport }; }
  isClosed() { return this._closed; }
  setDefaultTimeout(ms) { this._timeout = ms; }
  setDefaultNavigationTimeout(ms) { this._navigationTimeout = ms; }
  exec(fn) { return this.browser.exec(this, fn); }

  async setup() {
    await this.applyViewport();
    if (this.browser.cdp) await this.applyMedia();
  }

  // -------- navigation
  async goto(url, { timeout } = {}) {
    const target = await this._context.mapIn(url);
    await this.exec(async (d) => {
      await d.manage().setTimeouts({ pageLoad: timeout ?? this._navigationTimeout });
      await d.get(target);
      this._url = await d.getCurrentUrl();
    });
    await this.afterNavigation();
    return null;
  }
  async reload({ timeout } = {}) {
    await this.exec(async (d) => {
      await d.manage().setTimeouts({ pageLoad: timeout ?? this._navigationTimeout });
      await d.navigate().refresh();
      this._url = await d.getCurrentUrl();
    });
    await this.afterNavigation();
    return null;
  }
  async afterNavigation() {
    if (this._url.startsWith('about:') || this._url.startsWith('data:')) return;
    // a page the proxy didn't serve gets the in-page script now (missing() in script())
    await this.drain();
  }
  async waitForURL(pattern, { timeout } = {}) {
    const match = typeof pattern === 'string' && !/[*?]/.test(pattern) ? (u) => u === pattern : urlMatcher(pattern);
    const end = Date.now() + (timeout ?? this._navigationTimeout);
    for (;;) {
      const now = this._context.mapOut(await this.exec((d) => d.getCurrentUrl()));
      this._url = await this._context.mapIn(now);
      if (match(now)) {
        // and the page at that address has loaded, as Playwright's waits for its load event: Safari's driver reports
        // the new address while the old page is still the one scripts run in (a guide link read the last page's lang)
        await this.waitForFunction((u) => location.href === u && document.readyState === 'complete', this._url, { timeout: Math.max(1000, end - Date.now()) });
        return;
      }
      if (Date.now() > end) throw new TimeoutError(`Timeout waiting for URL ${pattern} (at ${now})`);
      await sleep(50);
    }
  }
  async title() { return this.exec((d) => d.getTitle()); }
  async content() { return this.evaluate(() => document.documentElement.outerHTML); }
  async setContent(html, { timeout } = {}) {
    await this.evaluate((html) => { document.open(); document.write(html); document.close(); }, html);
    await this.exec((d) => d.executeScript(`${PAGE_SCRIPT}\n;window.__wd ? window.__wd.relisten && window.__wd.relisten() : window.__wdBoot(arguments[0]);`, this._context.config()));
    await this.waitForFunction(() => document.readyState === 'complete', null, { timeout: timeout ?? this._navigationTimeout });
  }
  async bringToFront() { await this.exec(() => {}); }
  async close() {
    if (this._closed) return;
    this._closed = true;
    const pages = this._context._pages;
    if (pages.includes(this)) pages.splice(pages.indexOf(this), 1);
    if (this.browser.closed) return;
    await this.exec(async (d) => {
      const handles = await d.getAllWindowHandles();
      if (handles.length <= 1) { await d.get('about:blank'); this.browser.spare = this.handle; return; }
      await d.close();
      // a closed window can't be the current one: new windows open from the current one (Firefox refuses otherwise)
      const rest = handles.filter((h) => h !== this.handle);
      await d.switchTo().window(rest[0]);
      this.browser.current = rest[0];
    });
    if (this.ownsContext) await this._context.close();
  }

  // -------- scripts in the page
  /** run a script that ends with done(JSON) under the lock; boots the in-page script when the page has none */
  async script(code, args = []) {
    for (let attempt = 0; ; attempt++) {
      const replies = this._replies.splice(0);
      let text;
      try { text = await this.exec((d) => d.executeAsyncScript(code, ...args, replies)); }
      catch (error) {
        this._replies.unshift(...replies);
        // (Safari's driver says "no such window", with no message, while a link swaps the tab to the next page's process)
        if (/unload|navigat|detached|context was destroyed|document.*(changed|gone)|no such (frame|window)|stale/i.test(String(error.message)) || (error.name === 'NoSuchWindowError' && !this._closed)) return { lost: true };
        // a browser that stopped answering (Chrome's "Timed out receiving message from renderer") says which test it was in
        if (this.currentTest && !String(error.message).includes('(during ')) error.message += ` (during ${this.currentTest})`;
        throw error;
      }
      const result = JSON.parse(text);
      if (result.missing) {
        this._replies.unshift(...replies);
        if (attempt) throw new Error('The in-page test script could not start');
        await this.exec((d) => d.executeScript(`${PAGE_SCRIPT}\n;window.__wdBoot(arguments[0]);`, this._context.config()));
        continue;
      }
      this.handleEvents(result);
      return result;
    }
  }
  handleEvents(result) {
    if (result.href) this._url = result.href;
    for (const e of result.events || []) {
      if (e.t === 'console') this.emit('console', new ConsoleMessage(e.type, e.text));
      else if (e.t === 'test') this.currentTest = e.name; // tests/lib.js: the shared test now running
      else if (e.t === 'pageerror') {
        // the test that was running (window.__testName, set by tests/lib.js and tests/browser-ui.mjs), so a report names it
        const during = e.test ? ` (during ${e.test})` : '';
        this.emit('pageerror', Object.assign(new Error(e.message + during), { name: e.name || 'Error', stack: e.stack ? e.stack + during : '' }));
      }
      else if (e.t === 'download') this.emit('download', new Download(this, e.url, e.suggestedFilename));
      else if (e.t === 'call') this.answer(e);
    }
  }
  async answer(call) {
    const fn = this._context.bindings.get(call.name);
    try {
      if (!fn) throw new Error(`No function ${call.name} is exposed`);
      const value = await fn(...des(call.args));
      this._replies.push({ id: call.id, value: ser(value) });
    } catch (e) { this._replies.push({ id: call.id, error: { message: e.message, stack: e.stack } }); }
    if (!this._polling) setTimeout(() => { if (this._replies.length && !this._closed) this.drain().catch(() => {}); }, 0);
  }
  async drain() {
    if (this._closed || this.browser.closed) return;
    return this.script(`var __wd$done = arguments[arguments.length - 1]; var __wd$W = window.__wd;
      if (!__wd$W) { __wd$done('{"missing":true}'); return; } __wd$W.reply(arguments[0]); __wd$done(__wd$W.drain());`);
  }
  /** run `body` (the source of a function of no arguments, which may use __wd$W) in the page and return its value */
  async run(body, { timeout = 0, what = 'page.evaluate' } = {}) {
    const deadline = timeout ? Date.now() + timeout + 5000 : 0;
    this._polling = (this._polling || 0) + 1;
    try {
      let r = await this.script(`var __wd$done = arguments[arguments.length - 1]; var __wd$W = window.__wd;
        if (!__wd$W) { __wd$done('{"missing":true}'); return; } __wd$W.reply(arguments[1]); __wd$W.start((${body}), arguments[0], __wd$done);`, [SLICE]);
      while (r.pending) {
        if (deadline && Date.now() > deadline) throw new TimeoutError(`${what}: timeout ${timeout}ms exceeded`);
        const id = r.id;
        r = await this.script(`var __wd$done = arguments[arguments.length - 1]; var __wd$W = window.__wd;
          if (!__wd$W) { __wd$done('{"lost":true}'); return; } __wd$W.reply(arguments[2]); __wd$W.wait(arguments[0], arguments[1], __wd$done);`, [id, SLICE]);
      }
      if (r.lost) throw new Error(`${what}: Execution context was destroyed, most likely because of a navigation`);
      if (r.error) throw pageError(r.error, what);
      return des(r.value);
    } finally { this._polling--; }
  }
  async evaluate(fn, arg) {
    if (typeof fn === 'function') return this.run(`() => (${functionCode(fn)})(${argCode(arg)})`);
    const { expression, script } = expressionOrScript(String(fn));
    if (expression !== undefined) return this.run(`() => (${expression}\n)`);
    if (await this.run(`() => __wd$W.inject(${JSON.stringify(script)})`)) return undefined;
    return this.run(`() => { ${script}\n}`);
  }
  async evaluateHandle(fn, arg) { const value = await this.evaluate(fn, arg); return { jsonValue: async () => value, dispose: async () => {} }; }
  async waitForFunction(fn, arg, { timeout, polling = 'raf' } = {}) {
    const ms = timeout ?? this._timeout;
    const call = typeof fn === 'function' ? `() => (${functionCode(fn)})(${argCode(arg)})` : `() => (${fn}\n)`;
    // one deadline, however many navigations restart the wait (a page that kept navigating waited for ever)
    const end = ms ? Date.now() + ms : 0;
    for (;;) {
      const left = end ? Math.max(1, end - Date.now()) : 0;
      try {
        const value = await this.run(`() => __wd$W.poll(${call}, ${JSON.stringify(polling)}, ${left || 1e9})`, { timeout: left, what: 'page.waitForFunction' });
        return { jsonValue: async () => value, dispose: async () => {}, value };
      } catch (e) {
        if (/Execution context was destroyed/.test(e.message) && (!end || Date.now() < end)) { await sleep(50); continue; } // a navigation: wait in the new page
        if (/Execution context was destroyed/.test(e.message)) throw new TimeoutError(`page.waitForFunction: timeout ${ms}ms exceeded (the page kept navigating)`);
        if (/Timeout/.test(e.message)) throw new TimeoutError(e.message);
        throw e;
      }
    }
  }
  async waitForTimeout(ms) { await sleep(ms); await this.drain().catch(() => {}); }
  async waitForLoadState() { await this.waitForFunction(() => document.readyState === 'complete'); }
  async waitForEvent(name, options = {}) {
    const { predicate, timeout } = typeof options === 'function' ? { predicate: options } : options;
    const ms = timeout ?? this._timeout;
    return new Promise((resolve, reject) => {
      const listener = (event) => { if (!predicate || predicate(event)) { finish(); resolve(event); } };
      const timer = ms ? setTimeout(() => { finish(); reject(new TimeoutError(`Timeout ${ms}ms exceeded while waiting for event "${name}"`)); }, ms) : null;
      // events are collected from the page whenever a command runs; while waiting, also ask now and then
      const poll = setInterval(() => { if (!this.browser.lock.busy) this.drain().catch(() => {}); }, 100);
      const finish = () => { clearTimeout(timer); clearInterval(poll); this.off(name, listener); };
      this.on(name, listener);
    });
  }

  // -------- page setup
  async applyViewport() {
    const { width, height } = this._viewport, dpr = this._context.options.deviceScaleFactor || 1;
    if (this.browser.cdp) {
      await this.exec((d) => d.sendAndGetDevToolsCommand('Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: dpr, mobile: false, screenWidth: width, screenHeight: height }));
      return;
    }
    // The window is sized so the page gets the size asked for. Its frame (window minus page) is read with the page's size
    // in one go, and after each resize the page's size is waited for until it holds still: WebKitGTK resizes a window
    // after the command returns, and a page size read before then counted the change twice (a window of minus 600 px,
    // "Invalid width value", on CI).
    const measure = (d) => d.executeScript('return [innerWidth, innerHeight, outerWidth, devicePixelRatio]');
    let inner;
    for (let i = 0; i < 6; i++) {
      inner = await this.exec(measure);
      if (inner[0] === width && inner[1] === height) break;
      const before = inner;
      await this.exec(async (d) => {
        const rect = await d.manage().window().getRect();
        const k = before[2] ? rect.width / before[2] : 1; // window units per CSS pixel
        const w = Math.round(rect.width + (width - before[0]) * k), h = Math.round(rect.height + (height - before[1]) * k);
        if (!(w > 0 && h > 0)) { this.browser.warn(`window ${JSON.stringify(rect)} with page ${before.join('×')}: measuring again`); return; }
        await d.manage().window().setRect({ x: i ? rect.x : 0, y: i ? rect.y : 0, width: w, height: h });
      });
      for (let last = '', end = Date.now() + 2000; Date.now() < end;) {
        const now = await this.exec(measure), key = now.slice(0, 2).join('×');
        if (key === last && key !== before.slice(0, 2).join('×')) break;
        last = key; await sleep(50);
      }
    }
    if (inner[0] !== width || inner[1] !== height) this.browser.warn(`viewport ${width}×${height} asked, got ${inner[0]}×${inner[1]} (the screen may be too small)`);
    if (inner[3] !== dpr) this.browser.warn(`draws at devicePixelRatio ${inner[3]}; the test asked for ${dpr}`);
  }
  async setViewportSize(size) { this._viewport = { width: size.width, height: size.height }; await this.applyViewport(); }
  async emulateMedia(options = {}) {
    for (const k of ['media', 'colorScheme', 'reducedMotion', 'forcedColors']) if (k in options) this._media[k] = options[k];
    await this.applyMedia();
  }
  async applyMedia() {
    const m = this._media;
    if (this.browser.cdp) {
      await this.exec((d) => d.sendAndGetDevToolsCommand('Emulation.setEmulatedMedia', { media: m.media || '', features: [
        { name: 'prefers-color-scheme', value: m.colorScheme || '' }, { name: 'prefers-reduced-motion', value: m.reducedMotion || '' },
        { name: 'forced-colors', value: m.forcedColors || '' }] }));
      return;
    }
    Object.assign(this._context.media, m); // later navigations in this context start emulated the same way
    await this.evaluate((m) => window.__wd.emulateMedia(m), m);
  }
  async addInitScript(script, arg) { return this._context.addInitScript(script, arg); }
  async exposeFunction(name, fn) { return this._context.exposeFunction(name, fn); }
  async addStyleTag({ content, url, path: file } = {}) {
    const css = content ?? (file ? fs.readFileSync(file, 'utf8') : null);
    const id = 'wd' + Math.random().toString(36).slice(2);
    await this.evaluate(({ css, url, id }) => new Promise((resolve, reject) => {
      const el = document.createElement(css !== null ? 'style' : 'link');
      el.dataset.wdStyle = id;
      if (css !== null) { el.textContent = css; document.head.append(el); resolve(); }
      else { el.rel = 'stylesheet'; el.href = url; el.onload = resolve; el.onerror = () => reject(new Error('Could not load ' + url)); document.head.append(el); }
    }), { css, url: url ?? null, id });
    return this.locator(`[data-wd-style="${id}"]`);
  }

  // -------- output
  async screenshot({ path: file, clip, fullPage, animations, caret = 'hide' } = {}) {
    const restore = await this.evaluate(({ animations, caret }) => {
      const style = document.createElement('style');
      if (caret === 'hide') { style.textContent = '*,*::before,*::after{caret-color:transparent!important}'; (document.head || document.documentElement).append(style); }
      if (animations === 'disabled') for (const a of document.getAnimations()) { try { a.finish(); } catch { a.cancel(); } }
      window.__wdShotStyle = style;
      return { width: Math.max(document.documentElement.scrollWidth, innerWidth), height: Math.max(document.documentElement.scrollHeight, innerHeight) };
    }, { animations, caret });
    const was = this.viewportSize();
    try {
      if (fullPage && restore.height > was.height) await this.setViewportSize({ width: was.width, height: restore.height });
      let png = Buffer.from(await this.exec((d) => d.takeScreenshot()), 'base64');
      if (clip) png = await this.crop(png, clip);
      if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, png); }
      return png;
    } finally {
      if (fullPage && restore.height > was.height) await this.setViewportSize(was);
      await this.evaluate(() => { window.__wdShotStyle?.remove(); delete window.__wdShotStyle; }).catch(() => {});
    }
  }
  /** cut a CSS-pixel rectangle out of a viewport screenshot */
  async crop(png, clip) {
    const image = PNG.sync.read(png), scale = image.width / this._viewport.width;
    const x = Math.max(0, Math.round(clip.x * scale)), y = Math.max(0, Math.round(clip.y * scale));
    const w = Math.max(1, Math.min(image.width - x, Math.round(clip.width * scale))), h = Math.max(1, Math.min(image.height - y, Math.round(clip.height * scale)));
    const out = new PNG({ width: w, height: h });
    PNG.bitblt(image, out, x, y, w, h, 0, 0);
    return PNG.sync.write(out);
  }
  async pdf({ path: file, printBackground, preferCSSPageSize, landscape, scale, format, width, height, margin, pageRanges } = {}) {
    let data;
    if (this.browser.cdp) {
      const inches = (v) => (typeof v === 'number' ? v / 96 : v && /px$/.test(v) ? parseFloat(v) / 96 : v && /in$/.test(v) ? parseFloat(v) : v && /mm$/.test(v) ? parseFloat(v) / 25.4 : v && /cm$/.test(v) ? parseFloat(v) / 2.54 : undefined);
      const sizes = { Letter: [8.5, 11], Legal: [8.5, 14], A4: [8.27, 11.7], A3: [11.7, 16.54], A5: [5.83, 8.27] };
      const [pw, ph] = format ? sizes[format] : [inches(width) ?? 8.5, inches(height) ?? 11];
      ({ data } = await this.exec((d) => d.sendAndGetDevToolsCommand('Page.printToPDF', {
        printBackground: !!printBackground, preferCSSPageSize: !!preferCSSPageSize, landscape: !!landscape, scale: scale || 1, paperWidth: pw, paperHeight: ph,
        marginTop: inches(margin?.top) ?? 0, marginBottom: inches(margin?.bottom) ?? 0, marginLeft: inches(margin?.left) ?? 0, marginRight: inches(margin?.right) ?? 0,
        pageRanges: pageRanges || '' })));
    } else if (this.browser.engine === 'firefox') {
      data = await this.exec((d) => d.printPage({ background: !!printBackground, orientation: landscape ? 'landscape' : 'portrait', scale: scale || 1 }));
    } else throw new Error(`page.pdf() is not available in ${this.browser.engine}`);
    const buffer = Buffer.from(data, 'base64');
    if (file) fs.writeFileSync(file, buffer);
    return buffer;
  }

  locator(selector, options = {}) { return new Locator(this, [{ s: selector, ...(options.hasText !== undefined ? { t: options.hasText } : {}) }]); }
}

// ---------------------------------------------------------------- input
class Mouse {
  constructor(page) { this.page = page; this.x = 0; this.y = 0; }
  async perform(build) { await this.page.exec((d) => build(d.actions()).perform()); }
  // chromedriver releases a middle button as if a right one were still held (mouseup reports buttons 2, and no pointerup
  // follows, so a pan never ends): in Chromium a middle button goes down, moves and comes up by DevTools commands
  cdpMiddle() { return this.page.browser.cdp; }
  async cdpMouse(type, x, y, buttons) {
    const event = { type, x: Math.round(x), y: Math.round(y), button: type === 'mouseMoved' && !buttons ? 'none' : 'middle', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 };
    await this.page.exec((d) => d.sendAndGetDevToolsCommand('Input.dispatchMouseEvent', event));
  }
  async move(x, y, { steps = 1 } = {}) {
    const from = [this.x, this.y];
    this.x = x; this.y = y;
    if (this.middleHeld) {
      for (let i = 1; i <= steps; i++) await this.cdpMouse('mouseMoved', from[0] + ((x - from[0]) * i) / steps, from[1] + ((y - from[1]) * i) / steps, 4);
      return;
    }
    await this.perform((a) => {
      for (let i = 1; i <= steps; i++) {
        const px = Math.round(from[0] + ((x - from[0]) * i) / steps), py = Math.round(from[1] + ((y - from[1]) * i) / steps);
        a = a.move({ x: Math.max(0, px), y: Math.max(0, py), origin: Origin.VIEWPORT, duration: 0 });
      }
      return a;
    });
  }
  /** let go of every button and key a failed test left held (tests/browser-ui.mjs recover) */
  async releaseAll() {
    if (this.middleHeld) await this.up({ button: 'middle' }).catch(() => {});
    await this.page.exec((d) => d.actions().clear()).catch(() => {});
  }
  async down({ button = 'left' } = {}) {
    if (button === 'middle' && this.cdpMiddle()) { await this.cdpMouse('mousePressed', this.x, this.y, 4); this.middleHeld = true; return; }
    await this.perform((a) => a.press(BUTTONS[button]));
  }
  async up({ button = 'left' } = {}) {
    if (button === 'middle' && this.cdpMiddle()) { try { await this.cdpMouse('mouseReleased', this.x, this.y, 0); } finally { this.middleHeld = false; } return; }
    await this.perform((a) => a.release(BUTTONS[button]));
  }
  async click(x, y, { button = 'left', clickCount = 1, delay = 0, modifiers = [] } = {}) {
    // WebKitGTK's driver would keep a right button held for good (see leftButtonOnly): the pointer moves there, and the
    // click's events (ending in contextmenu) are the page's own
    if (button === 'right' && this.page.browser.leftButtonOnly) {
      await this.move(x, y);
      const mods = modifiers.map((m) => (m === 'ControlOrMeta' ? (IS_MAC ? 'Meta' : 'Control') : m));
      await this.page.run(`() => __wd$W.rightClick(${Math.round(x)}, ${Math.round(y)}, ${JSON.stringify(mods)})`);
      return;
    }
    if (button === 'middle' && this.cdpMiddle() && !modifiers.length) {
      await this.move(x, y);
      for (let i = 0; i < clickCount; i++) { await this.down({ button }); if (delay) await sleep(delay); await this.up({ button }); }
      return;
    }
    this.x = x; this.y = y;
    await this.perform((a) => {
      const keys = modifiers.map(keyValue);
      for (const k of keys) a = a.keyDown(k);
      a = a.move({ x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)), origin: Origin.VIEWPORT, duration: 0 });
      for (let i = 0; i < clickCount; i++) { a = a.press(BUTTONS[button]); if (delay) a = a.pause(delay); a = a.release(BUTTONS[button]); }
      for (const k of keys.reverse()) a = a.keyUp(k);
      return a;
    });
  }
  async dblclick(x, y, options = {}) { await this.click(x, y, { ...options, clickCount: 2 }); }
  async wheel(deltaX, deltaY) {
    const x = Math.round(this.x), y = Math.round(this.y);
    if (this.page.browser.cdp) {
      // chromedriver's wheel action sends no wheel event here: use the DevTools command, as Playwright did
      await this.page.exec((d) => d.sendAndGetDevToolsCommand('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY }));
      return;
    }
    await this.perform((a) => a.scroll(x, y, Math.round(deltaX), Math.round(deltaY), Origin.VIEWPORT, 0));
  }
}
class Keyboard {
  constructor(page) { this.page = page; }
  async perform(build) { await this.page.exec((d) => build(d.actions()).perform()); }
  async down(key) { await this.perform((a) => a.keyDown(keyValue(key))); }
  async up(key) { await this.perform((a) => a.keyUp(keyValue(key))); }
  async press(keys, { delay = 0 } = {}) {
    const list = chord(keys);
    await this.perform((a) => {
      for (const k of list) a = a.keyDown(k);
      if (delay) a = a.pause(delay);
      for (const k of [...list].reverse()) a = a.keyUp(k);
      return a;
    });
  }
  async type(text, { delay = 0 } = {}) {
    await this.perform((a) => {
      for (const c of text) { const k = c === '\n' ? Key.ENTER : c; a = a.keyDown(k).keyUp(k); if (delay) a = a.pause(delay); }
      return a;
    });
  }
  async insertText(text) { await this.page.evaluate((t) => document.execCommand('insertText', false, t), text); }
}

// ---------------------------------------------------------------- locators
const textArg = (t) => (t instanceof RegExp ? { source: t.source, flags: t.flags } : t);
export class Locator {
  constructor(page, chain) { this.page = page; this.chain = chain; }
  get what() {
    return this.chain.map((s, i) => `${i ? '.locator' : 'locator'}(${JSON.stringify(s.s)}${s.t !== undefined ? `, { hasText: ${s.t instanceof RegExp ? s.t : JSON.stringify(s.t)} }` : ''})${(s.picks || []).map((n) => n === 0 ? '.first()' : n === -1 ? '.last()' : `.nth(${n})`).join('')}`).join('');
  }
  get code() { return JSON.stringify(this.chain.map((s) => ({ s: s.s, ...(s.t !== undefined ? { t: textArg(s.t) } : {}), ...(s.picks?.length ? { n: s.picks[s.picks.length - 1] } : {}) }))); }
  pick(n) {
    const last = this.chain[this.chain.length - 1];
    if (last.picks?.length) return new Locator(this.page, [...this.chain, { s: ':scope', picks: [n] }]);
    return new Locator(this.page, [...this.chain.slice(0, -1), { ...last, picks: [n] }]);
  }
  locator(selector, options = {}) { return new Locator(this.page, [...this.chain, { s: selector, ...(options.hasText !== undefined ? { t: options.hasText } : {}) }]); }
  first() { return this.pick(0); }
  last() { return this.pick(-1); }
  nth(i) { return this.pick(i); }
  filter({ hasText } = {}) { return hasText === undefined ? this : new Locator(this.page, [...this.chain, { s: ':scope', t: hasText }]); }
  async all() { const n = await this.count(); return Array.from({ length: n }, (_, i) => this.nth(i)); }
  run(body, timeout, verb) { return this.page.run(body, { timeout, what: `${this.what}.${verb}` }); }
  timeout(options) { return options?.timeout ?? this.page._timeout; }
  // the element once attached (one only), as `el` inside the body
  withElement(body, options, verb) {
    const t = this.timeout(options);
    return this.run(`async () => { const el = await __wd$W.attached(${this.code}, ${t}, ${JSON.stringify(this.what)}); ${body} }`, t, verb);
  }
  async count() { return this.run(`() => __wd$W.query(${this.code}).length`, 0, 'count'); }
  async evaluate(fn, arg, options) { return this.withElement(`return (${functionCode(fn)})(el, ${argCode(arg)});`, options, 'evaluate'); }
  async evaluateAll(fn, arg) { return this.run(`() => (${functionCode(fn)})(__wd$W.query(${this.code}), ${argCode(arg)})`, 0, 'evaluateAll'); }
  async textContent(options) { return this.withElement('return el.textContent;', options, 'textContent'); }
  async innerText(options) { return this.withElement('return el.innerText;', options, 'innerText'); }
  async innerHTML(options) { return this.withElement('return el.innerHTML;', options, 'innerHTML'); }
  async getAttribute(name, options) { return this.withElement(`return el.getAttribute(${JSON.stringify(name)});`, options, 'getAttribute'); }
  async inputValue(options) {
    return this.withElement(`if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(el.nodeName)) throw new Error('Not an <input>, <textarea> or <select>'); return el.value;`, options, 'inputValue');
  }
  async isVisible() { return this.run(`() => { const el = __wd$W.one(${this.code}, true, ${JSON.stringify(this.what)}); return !!el && __wd$W.visible(el); }`, 0, 'isVisible'); }
  async isHidden() { return !(await this.isVisible()); }
  async isDisabled(options) { return this.withElement('return __wd$W.disabled(el);', options, 'isDisabled'); }
  async isEnabled(options) { return !(await this.isDisabled(options)); }
  async isChecked(options) { return this.withElement(`return el.getAttribute('role') && !('checked' in el) ? el.getAttribute('aria-checked') === 'true' : !!el.checked;`, options, 'isChecked'); }
  async boundingBox(options) {
    return this.withElement('if (!__wd$W.visible(el)) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height };', options, 'boundingBox');
  }
  async waitFor({ state = 'visible', timeout } = {}) {
    const t = timeout ?? this.page._timeout;
    try { await this.run(`async () => { await __wd$W.waitFor(${this.code}, ${JSON.stringify(state)}, ${t}, ${JSON.stringify(this.what)}); }`, t, 'waitFor'); }
    catch (e) { if (/Timeout/.test(e.message)) throw new TimeoutError(e.message); throw e; }
  }
  async scrollIntoViewIfNeeded(options) { await this.withElement('await __wd$W.waitFor(' + this.code + ", 'visible', " + this.timeout(options) + ', ' + JSON.stringify(this.what) + '); __wd$W.scrollIntoView(el); await __wd$W.frame();', options, 'scrollIntoViewIfNeeded'); }
  async focus(options) { await this.withElement('el.focus();', options, 'focus'); }
  async blur(options) { await this.withElement('el.blur();', options, 'blur'); }
  async dispatchEvent(type, init = {}, options) { await this.withElement(`__wd$W.dispatch(el, ${JSON.stringify(type)}, ${argCode(init)});`, options, 'dispatchEvent'); }
  async point(options, allowDisabled) {
    const t = this.timeout(options);
    try {
      return await this.run(`() => __wd$W.actionPoint(${this.code}, ${JSON.stringify({ timeout: t, position: options?.position || null, force: !!options?.force, allowDisabled })}, ${JSON.stringify(this.what)})`, t, 'click');
    } catch (e) { if (/Timeout/.test(e.message)) throw new TimeoutError(e.message); throw e; }
  }
  async click(options = {}) {
    // the pointer goes there first, and the point is found again under it: a control that opens out on hover (the file
    // type switch) moves the one asked for, and the press would land on its neighbour (as Playwright checks the target)
    let p = await this.point(options, false);
    if (!options.force) { await this.page.mouse.move(p.x, p.y); p = await this.point(options, false); }
    await this.page.mouse.click(p.x, p.y, { button: options.button, clickCount: options.clickCount, delay: options.delay, modifiers: options.modifiers });
  }
  async dblclick(options = {}) { await this.click({ ...options, clickCount: 2 }); }
  async tap(options) { await this.click(options); }
  async hover(options = {}) {
    const p = await this.point(options, true);
    const keys = (options.modifiers || []).map(keyValue);
    this.page.mouse.x = p.x; this.page.mouse.y = p.y;
    await this.page.exec((d) => {
      let a = d.actions();
      for (const k of keys) a = a.keyDown(k);
      a = a.move({ x: p.x, y: p.y, origin: Origin.VIEWPORT, duration: 0 });
      for (const k of keys.reverse()) a = a.keyUp(k);
      return a.perform();
    });
  }
  async check(options) { if (!(await this.isChecked(options))) await this.click(options); if (!(await this.isChecked(options))) throw new Error(`${this.what}.check(): did not become checked`); }
  async uncheck(options) { if (await this.isChecked(options)) await this.click(options); if (await this.isChecked(options)) throw new Error(`${this.what}.uncheck(): did not become unchecked`); }
  async setChecked(checked, options) { return checked ? this.check(options) : this.uncheck(options); }
  async fill(value, options) {
    await this.withElement(`await __wd$W.waitFor(${this.code}, 'visible', ${this.timeout(options)}, ${JSON.stringify(this.what)}); __wd$W.fill(el, ${JSON.stringify(String(value))});`, options, 'fill');
  }
  async clear(options) { await this.fill('', options); }
  async press(key, options) { await this.focus(options); await this.page.keyboard.press(key, options); }
  async type(text, options) { await this.focus(options); await this.page.keyboard.type(text, options); }
  async pressSequentially(text, options) { await this.type(text, options); }
  async selectOption(values, options) { return this.withElement(`return __wd$W.selectOption(el, ${argCode(values)});`, options, 'selectOption'); }
  async setInputFiles(files, options) {
    const list = [files].flat().map((f) => typeof f === 'string'
      ? { name: path.basename(f), mimeType: '', base64: fs.readFileSync(f).toString('base64'), lastModified: fs.statSync(f).mtimeMs }
      : { name: f.name, mimeType: f.mimeType || '', base64: Buffer.from(f.buffer).toString('base64') });
    await this.withElement(`__wd$W.setFiles(el, ${JSON.stringify(list)});`, options, 'setInputFiles');
  }
  async screenshot({ path: file, ...options } = {}) {
    const t = this.timeout(options);
    const box = await this.run(`async () => { const el = await __wd$W.waitFor(${this.code}, 'visible', ${t}, ${JSON.stringify(this.what)}); __wd$W.scrollIntoView(el); await __wd$W.frame(); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }`, t, 'screenshot');
    const png = await this.page.screenshot({ ...options, clip: box });
    if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, png); }
    return png;
  }
}
