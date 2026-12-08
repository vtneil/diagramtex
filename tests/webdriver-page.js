// In-page half of tests/webdriver.mjs. The test server puts it at the top of every HTML page it serves
// (or tests/webdriver.mjs runs it in a page it did not serve), before the app's own scripts, as window.__wdBoot(config).
// It holds what plain WebDriver can't report or do by itself, the same way in every engine:
//   - console messages (error, warning, log…), uncaught exceptions and unhandled rejections, CSP violations
//   - downloads: a click on an <a download> is recorded (and not saved to disk)
//   - functions exposed from Node (exposeFunction): a call is queued and answered by Node
//   - jobs: evaluate() starts a function here and Node collects its result in short polls, so a long evaluate
//     never blocks the session's other commands (WebDriver runs one command at a time)
//   - locators: CSS selectors with Playwright's hasText and nth, and the checks before a click (visible, stable,
//     enabled, not covered)
//   - media emulation (print/screen, prefers-color-scheme, prefers-reduced-motion) for engines without a protocol for
//     it: @media rules and matchMedia() are rewritten to answer as the emulated media would
/* eslint-disable no-restricted-globals */
(function () {
  if (window.__wdBoot) return;
  const TAG = '\u0000wd';
  window.__wdBoot = function boot(config) {
    if (window.__wd) { window.__wd.configure(config || {}); return window.__wd; }
    const W = (window.__wd = { seq: 0, jobs: new Map(), events: [], calls: new Map(), callSeq: 0 });
    const top = (() => { try { return window.top !== window && window.top.__wd ? window.top.__wd : null; } catch (e) { return null; } })();
    const push = (event) => {
      const sink = top || W;
      if (sink.events.length > 20000) sink.events.splice(0, 10000, { t: 'console', type: 'warning', text: '[webdriver] 10000 page events dropped' });
      sink.events.push(event);
    };
    W.push = push;

    // ---- values to and from Node: JSON with tags for what JSON can't carry
    const ser = (v, seen = new Set()) => {
      if (v === undefined) return { [TAG]: 'u' };
      if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
      if (typeof v === 'number') {
        if (Number.isNaN(v)) return { [TAG]: 'n', v: 'NaN' };
        if (!Number.isFinite(v)) return { [TAG]: 'n', v: v > 0 ? 'Infinity' : '-Infinity' };
        if (Object.is(v, -0)) return { [TAG]: 'n', v: '-0' };
        return v;
      }
      if (typeof v === 'bigint') return { [TAG]: 'b', v: String(v) };
      if (typeof v === 'function' || typeof v === 'symbol') return { [TAG]: 'u' };
      if (v instanceof Date) return { [TAG]: 'd', v: v.toISOString() };
      if (v instanceof RegExp) return { [TAG]: 'r', v: [v.source, v.flags] };
      if (v instanceof Error) return { [TAG]: 'e', v: { name: v.name, message: v.message, stack: v.stack } };
      if (typeof Node !== 'undefined' && v instanceof Node) return { [TAG]: 'u' };
      if (v === window) return { [TAG]: 'u' };
      if (seen.has(v)) return { [TAG]: 'u' };
      seen.add(v);
      try {
        if (ArrayBuffer.isView(v)) return Array.from(v, (x) => ser(x, seen));
        if (Array.isArray(v)) return v.map((x) => ser(x, seen));
        if (v instanceof Map || v instanceof Set) return {};
        const out = {};
        for (const k of Object.keys(v)) out[k] = ser(v[k], seen);
        return out;
      } finally { seen.delete(v); }
    };
    const des = (v) => {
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
        const out = {};
        for (const k of Object.keys(v)) out[k] = des(v[k]);
        return out;
      }
      return v;
    };
    W.ser = ser; W.des = des;
    const describe = (e) => e instanceof Error || (e && typeof e === 'object' && 'message' in e)
      ? { name: e.name || 'Error', message: String(e.message), stack: e.stack ? String(e.stack) : '' }
      : { name: '', message: String(e), stack: '' };
    W.describe = describe;

    // ---- console, exceptions, CSP
    const show = (a) => {
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.stack && a.stack.includes(a.message) ? a.stack : `${a.name}: ${a.message}${a.stack ? '\n' + a.stack : ''}`;
      if (a === undefined) return 'undefined';
      if (typeof a === 'object' && a !== null) {
        if (typeof Node !== 'undefined' && a instanceof Node) return a.nodeName ? `<${a.nodeName.toLowerCase()}>` : String(a);
        try { return JSON.stringify(a); } catch (e) { return String(a); }
      }
      return String(a);
    };
    const format = (args) => {
      if (typeof args[0] !== 'string' || !args[0].includes('%')) return args.map(show).join(' ');
      let i = 1;
      const head = args[0].replace(/%([sdifoOc%])/g, (m, c) => {
        if (c === '%') return '%';
        if (i >= args.length) return m;
        const a = args[i++];
        if (c === 'c') return '';
        if (c === 'd' || c === 'i') return String(parseInt(a, 10));
        if (c === 'f') return String(Number(a));
        return show(a);
      });
      return [head, ...args.slice(i).map(show)].join(' ');
    };
    for (const [method, type] of [['error', 'error'], ['warn', 'warning'], ['log', 'log'], ['info', 'info'], ['debug', 'debug']]) {
      const original = console[method];
      if (typeof original !== 'function') continue;
      console[method] = function (...args) {
        try { push({ t: 'console', type, text: format(args) }); } catch (e) { /* never break the page's logging */ }
        return original.apply(this, args);
      };
    }
    const onError = (e) => {
      if (!(e instanceof ErrorEvent)) return;
      push({ t: 'pageerror', test: window.__testName, ...(e.error !== undefined && e.error !== null ? describe(e.error) : { name: 'Error', message: e.message, stack: '' }) });
    };
    const onRejection = (e) => push({ t: 'pageerror', test: window.__testName, ...describe(e.reason) });
    const onViolation = (e) => {
      if (W.ownViolations && e.blockedURI === 'inline' && /^script-src/.test(e.effectiveDirective || e.violatedDirective || '')) { W.ownViolations--; return; }
      const name = e.effectiveDirective || e.violatedDirective || '';
      const directives = String(e.originalPolicy || '').split(';').map((d) => d.trim()).filter(Boolean);
      const base = name.replace(/-(attr|elem)$/, '');
      const directive = directives.find((d) => d.split(/\s+/)[0] === name) || directives.find((d) => d.split(/\s+/)[0] === base) || name;
      const what = e.blockedURI === 'inline' ? (name.endsWith('-elem') ? 'Executing inline script' : name.endsWith('-attr') || base === 'script-src' ? 'Executing inline event handler' : 'Applying inline style')
        : `Loading the resource '${e.blockedURI}'`;
      push({ t: 'console', type: 'error', csp: true,
        text: `${what} violates the following Content Security Policy directive '${directive}'. The action has been blocked.` });
    };

    // ---- downloads: recorded, not saved
    const counted = new WeakSet();
    const onClick = (e) => {
      if (counted.has(e) || e.defaultPrevented) return;
      const path = e.composedPath ? e.composedPath() : [e.target];
      const a = path.find((n) => n instanceof HTMLAnchorElement && n.hasAttribute('download'));
      if (!a) return;
      counted.add(e); e.preventDefault();
      push({ t: 'download', url: a.href, suggestedFilename: a.download || decodeURIComponent(a.href.split(/[?#]/)[0].split('/').pop() || 'download') });
    };
    // document.open() (setContent) removes a window's listeners: relisten() adds them again (adding one twice is a no-op)
    W.relisten = () => {
      addEventListener('error', onError);
      addEventListener('unhandledrejection', onRejection);
      document.addEventListener('securitypolicyviolation', onViolation);
      addEventListener('click', onClick);
    };
    W.relisten();
    // the browser's own install offer: the suites send their own (untrusted) beforeinstallprompt events, and a real one
    // would depend on how much the profile has been used (Chrome counts engagement)
    addEventListener('beforeinstallprompt', (e) => { if (e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    const anchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.isConnected && this.hasAttribute('download')) this.addEventListener('click', onClick, { once: true });
      return anchorClick.call(this);
    };

    // ---- functions exposed from Node
    W.bind = (name) => {
      window[name] = (...args) => new Promise((resolve, reject) => {
        const id = ++W.callSeq;
        (top || W).calls.set(id, { resolve, reject });
        push({ t: 'call', name, id, args: ser(args) });
      });
    };
    W.reply = (replies) => {
      for (const r of replies || []) {
        const call = W.calls.get(r.id);
        if (!call) continue;
        W.calls.delete(r.id);
        if (r.error) call.reject(Object.assign(new Error(r.error.message), r.error)); else call.resolve(des(r.value));
      }
    };

    // ---- jobs (evaluate)
    const later = (ms) => new Promise((r) => setTimeout(r, ms));
    const frame = () => new Promise((r) => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(go); setTimeout(go, 50); });
    W.frame = frame;
    const pack = (extra) => JSON.stringify({ ...extra, events: W.events.splice(0), href: location.href, vp: [innerWidth, innerHeight, devicePixelRatio] });
    W.pack = pack;
    // Safari's driver runs a script so that the page's callbacks don't see script running: a Trusted Types
    // policy's createHTML, called from it, runs the microtasks queued so far (WebKit; from a page script, a timer or
    // an event it doesn't). Svelte passes each template it builds through a policy, so its flush would run halfway
    // through building a component, and that component would never draw a change again. Where this happens, the
    // test's code runs in a task of its own, as the page's code always does.
    let ownTask = null;
    const needsOwnTask = () => {
      if (ownTask !== null) return ownTask;
      ownTask = false;
      try {
        const policy = window.trustedTypes && trustedTypes.createPolicy('wd-microtask-probe-' + W.seq, { createHTML: (html) => html });
        if (policy) { let ran = false; queueMicrotask(() => { ran = true; }); policy.createHTML(''); ownTask = ran; }
      } catch { /* a CSP that names its policies */ }
      return ownTask;
    };
    W.start = (fn, slice, done) => {
      const id = ++W.seq, job = { done: false };
      W.jobs.set(id, job);
      job.promise = (needsOwnTask() ? new Promise((resolve) => setTimeout(resolve, 0)).then(() => fn()) : (async () => fn())()).then(
        (value) => { job.done = true; job.value = ser(value); },
        (error) => { job.done = true; job.error = describe(error); });
      W.wait(id, slice, done);
    };
    W.wait = (id, slice, done) => {
      const job = W.jobs.get(id);
      if (!job) { done(pack({ lost: true })); return; }
      const finish = () => {
        if (!job.done) { done(pack({ id, pending: true })); return; }
        W.jobs.delete(id);
        done(pack(job.error ? { error: job.error } : { value: job.value }));
      };
      if (job.done) { finish(); return; }
      let settled = false;
      const once = () => { if (!settled) { settled = true; finish(); } };
      job.promise.then(once);
      setTimeout(once, slice);
    };
    W.drain = () => pack({});
    W.poll = async (fn, polling, timeout) => {
      const end = performance.now() + timeout;
      for (;;) {
        const value = await fn();
        if (value) return value;
        if (performance.now() > end) throw Object.assign(new Error(`Timeout ${timeout}ms exceeded while waiting for a function`), { name: 'TimeoutError' });
        await (polling === 'raf' ? frame() : later(polling));
      }
    };
    // a script that is not an expression (statements, declarations): run it as a page script, globals and all; false
    // when the page's CSP blocks inline scripts (Node then runs it as the driver's own script)
    W.inject = (source) => {
      const id = ++W.seq;
      const s = document.createElement('script');
      s.textContent = `window.__wd.ran = ${id};\n${source}`;
      (document.head || document.documentElement).append(s);
      s.remove();
      if (W.ran === id) return true;
      W.ownViolations = (W.ownViolations || 0) + 1; // the violation this attempt reports is not the page's
      return false;
    };

    // ---- locators
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const textMatches = (el, t) => {
      const text = norm(el.textContent);
      if (t && typeof t === 'object' && 'source' in t) return new RegExp(t.source, t.flags).test(text);
      return text.toLowerCase().includes(norm(t).toLowerCase());
    };
    W.query = (chain) => {
      let found = [document];
      for (const step of chain) {
        const next = new Set();
        // ':scope' alone is the elements found so far (filter(), and a pick after a pick)
        // Playwright's :visible at the end of a selector (or of each selector in a list)
        const parts = step.s.split(/,(?![^()[\]]*[)\]])/).map((p) => p.trim());
        const onlyVisible = parts.length && parts.every((p) => p.endsWith(':visible'));
        const selector = onlyVisible ? parts.map((p) => p.slice(0, -':visible'.length) || '*').join(', ') : step.s;
        if (selector === ':scope') for (const root of found) { if (root !== document) next.add(root); }
        // Playwright's '..' (xpath=..): each element's parent
        else if (selector === '..' || selector === 'xpath=..') for (const root of found) { if (root !== document && root.parentElement) next.add(root.parentElement); }
        else for (const root of found) for (const el of root.querySelectorAll(selector)) next.add(el);
        let list = [...next];
        if (onlyVisible) list = list.filter(visible);
        if (step.t !== undefined) list = list.filter((el) => textMatches(el, step.t));
        if (step.n !== undefined && step.n !== null) {
          const i = step.n < 0 ? list.length + step.n : step.n;
          list = i >= 0 && i < list.length ? [list[i]] : [];
        }
        found = list;
      }
      return found;
    };
    const one = (chain, strict, what) => {
      const list = W.query(chain);
      if (strict && list.length > 1) throw new Error(`strict mode violation: ${what} resolved to ${list.length} elements`);
      return list[0] || null;
    };
    W.one = one;
    const visible = (el) => {
      if (!el || !el.isConnected) return false;
      const style = getComputedStyle(el);
      if (style.display === 'contents') return [...el.children].some(visible);
      if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    W.visible = visible;
    const disabled = (el) => {
      if (['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'OPTGROUP'].includes(el.nodeName)) {
        if (el.disabled) return true;
        const fs = el.closest('fieldset[disabled]');
        if (fs && !fs.querySelector(':scope > legend')?.contains(el)) return true;
      }
      return !!el.closest('[aria-disabled="true"]');
    };
    W.disabled = disabled;
    const waitFor = async (chain, state, timeout, what) => {
      const end = performance.now() + timeout;
      for (;;) {
        const list = W.query(chain), el = list[0] || null;
        if (state === 'attached' && el) return el;
        if (state === 'detached' && !el) return null;
        if (state === 'visible' && el && visible(el)) return el;
        if (state === 'hidden' && (!el || !visible(el))) return el;
        if (performance.now() > end) throw Object.assign(new Error(`Timeout ${timeout}ms exceeded waiting for ${what} to be ${state}`), { name: 'TimeoutError' });
        await frame();
      }
    };
    W.waitFor = waitFor;
    W.attached = async (chain, timeout, what) => {
      const el = await waitFor(chain, 'attached', timeout, what);
      const n = W.query(chain).length;
      if (n > 1) throw new Error(`strict mode violation: ${what} resolved to ${n} elements`);
      return el;
    };
    const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
    const inView = (r) => r.x + r.width > 0 && r.y + r.height > 0 && r.x < innerWidth && r.y < innerHeight;
    // in the window, and not cut off by a scrolling box it's in (a panel's own scroll: a row below its fold is in the
    // window, but the click would land on whatever is under the panel)
    const shown = (el) => {
      const r = rectOf(el);
      if (!inView(r)) return false;
      for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (!/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY)) continue;
        const b = p.getBoundingClientRect();
        if (r.y < b.top - 0.5 || r.y + r.height > b.bottom + 0.5 || r.x < b.left - 0.5 || r.x + r.width > b.right + 0.5) return false;
      }
      return true;
    };
    W.scrollIntoView = (el) => {
      if (shown(el)) return;
      if (typeof el.scrollIntoViewIfNeeded === 'function') el.scrollIntoViewIfNeeded(true);
      else el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    };
    const hits = (el, x, y) => {
      let hit = document.elementFromPoint(x, y);
      while (hit && hit.shadowRoot) { const inner = hit.shadowRoot.elementFromPoint(x, y); if (!inner || inner === hit) break; hit = inner; }
      for (let n = hit; n; n = n.parentNode || n.host) if (n === el) return true;
      return false;
    };
    // where a real pointer should land on the element: a whole-pixel point (WebDriver pointers are whole CSS pixels)
    // inside it that is not covered by another element, after it is visible, enabled (unless allowDisabled),
    // stable for a frame and scrolled into view
    const viewTransition = () => {
      if (document.activeViewTransition) return true;
      try { return document.getAnimations().some((a) => a.playState === 'running' && String(a.effect?.pseudoElement || '').startsWith('::view-transition')); }
      catch (e) { return false; }
    };
    const animating = (el) => {
      if (!document.getAnimations) return false;
      for (const an of document.getAnimations()) {
        const target = an.effect && an.effect.target, timing = an.effect && an.effect.getComputedTiming ? an.effect.getComputedTiming() : null;
        if (!target || !(target === el || target.contains(el)) || !timing || !isFinite(timing.endTime)) continue;
        if (an.playState === 'running' || an.pending) return true;
      }
      return false;
    };
    W.animating = animating;
    W.actionPoint = async (chain, opts, what) => {
      const end = performance.now() + opts.timeout;
      let reason = 'not attached';
      for (;;) {
        const list = W.query(chain);
        if (list.length > 1) throw new Error(`strict mode violation: ${what} resolved to ${list.length} elements`);
        const el = list[0];
        if (!el) reason = 'not attached';
        else if (!visible(el)) reason = 'not visible';
        else if (!opts.allowDisabled && disabled(el)) reason = 'disabled';
        // during a view transition the browser hit-tests every pointer event to its overlay (the event goes to <html>),
        // while elementFromPoint still finds the element underneath: wait for the transition to end
        else if (!opts.force && viewTransition()) reason = 'a view transition is running';
        else {
          W.scrollIntoView(el);
          const same = (p, q) => p.left === q.left && p.top === q.top && p.width === q.width && p.height === q.height;
          const a = el.getBoundingClientRect();
          await frame();
          const m = el.getBoundingClientRect();
          await frame();
          const b = el.getBoundingClientRect();
          // the same box over two frames (as Playwright asks), and no finite animation (a menu's pop-in) on it or a parent:
          // one that hasn't started yet looks still, and a fixed submenu opened under a transform lands in the wrong place
          if (!same(a, m) || !same(m, b) || animating(el)) reason = 'not stable';
          else {
            const want = opts.position ? [b.left + opts.position.x, b.top + opts.position.y] : [b.left + b.width / 2, b.top + b.height / 2];
            const lo = (v, min) => Math.max(Math.ceil(min), Math.floor(v)), hi = (v, max) => Math.min(Math.floor(max - 0.001), Math.ceil(v));
            const candidates = [[Math.round(want[0]), Math.round(want[1])], [lo(want[0], b.left), lo(want[1], b.top)], [hi(want[0], b.right), hi(want[1], b.bottom)],
              [lo(want[0], b.left), hi(want[1], b.bottom)], [hi(want[0], b.right), lo(want[1], b.top)]];
            const inside = candidates.filter(([x, y]) => x >= Math.floor(b.left) && y >= Math.floor(b.top) && x < b.right && y < b.bottom && x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
            if (opts.force) { const [x, y] = inside[0] || candidates[0]; return { x, y }; }
            const point = inside.find(([x, y]) => hits(el, x, y));
            if (point) return { x: point[0], y: point[1] };
            const [x, y] = inside[0] || candidates[0];
            const cover = document.elementFromPoint(x, y);
            reason = inside.length ? `covered by ${cover ? cover.outerHTML.slice(0, 160) : 'nothing (outside the page)'}` : 'outside the viewport';
          }
        }
        if (performance.now() > end) throw Object.assign(new Error(`Timeout ${opts.timeout}ms exceeded waiting for ${what} to be actionable: ${reason}`), { name: 'TimeoutError' });
        if (reason !== 'not stable') await frame();
      }
    };
    W.fill = (el, value) => {
      if (el.nodeName === 'SELECT' || (el.nodeName === 'INPUT' && ['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'image'].includes(el.type))) throw new Error(`Cannot fill a <${el.nodeName.toLowerCase()} type=${el.type}>`);
      el.focus();
      if (el.nodeName === 'INPUT' || el.nodeName === 'TEXTAREA') {
        if (['date', 'time', 'datetime-local', 'month', 'week', 'color', 'range'].includes(el.type)) {
          el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return;
        }
        try { el.select(); } catch (e) { /* some input types can't be selected */ }
        const ok = value === '' ? document.execCommand('delete') : document.execCommand('insertText', false, value);
        if (!ok || el.value !== value) {
          const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
          setter.call(el, value);
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
        }
        return;
      }
      if (el.isContentEditable) {
        const range = document.createRange(); range.selectNodeContents(el);
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
        const ok = value === '' ? document.execCommand('delete') : document.execCommand('insertText', false, value);
        if (!ok) { el.textContent = value; el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value })); }
        return;
      }
      throw new Error(`Element is not an <input>, <textarea> or [contenteditable]: <${el.nodeName.toLowerCase()}>`);
    };
    W.selectOption = (el, values) => {
      if (el.nodeName !== 'SELECT') throw new Error('Element is not a <select>');
      const wanted = [values].flat().map((v) => (typeof v === 'object' && v ? v : { value: v, label: v }));
      const options = [...el.options], picked = [];
      for (const w of wanted) {
        const o = options.find((o) => (w.value !== undefined && o.value === w.value) || (w.label !== undefined && o.label === w.label) || (w.index !== undefined && o.index === w.index));
        if (!o) throw new Error(`No option ${JSON.stringify(w)} in <select>`);
        picked.push(o);
      }
      for (const o of options) o.selected = picked.includes(o);
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return picked.map((o) => o.value);
    };
    W.setFiles = (el, files) => {
      if (!(el instanceof HTMLInputElement) || el.type !== 'file') throw new Error('Element is not an <input type=file>');
      const dt = new DataTransfer();
      for (const f of files) {
        const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
        dt.items.add(new File([bytes], f.name, { type: f.mimeType || '', lastModified: f.lastModified || Date.now() }));
      }
      el.files = dt.files;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const eventClass = (type) => {
      if (/^(pointer|gotpointercapture|lostpointercapture)/.test(type)) return [typeof PointerEvent === 'function' ? PointerEvent : MouseEvent, {}];
      if (/^(click|dblclick|auxclick|contextmenu|mouse)/.test(type)) return [MouseEvent, {}];
      if (/^(drag|drop)/.test(type)) return [typeof DragEvent === 'function' ? DragEvent : MouseEvent, {}];
      if (/^key/.test(type)) return [KeyboardEvent, {}];
      if (/^(focus|blur|focusin|focusout)$/.test(type)) return [FocusEvent, { bubbles: type === 'focusin' || type === 'focusout' }];
      if (/^(wheel)$/.test(type)) return [WheelEvent, {}];
      if (/^(input|beforeinput)$/.test(type)) return [InputEvent, {}];
      if (/^touch/.test(type) && typeof TouchEvent === 'function') return [TouchEvent, {}];
      return [Event, {}];
    };
    // a right click made of the page's own events (where the driver can't release a right button)
    W.rightClick = (x, y, modifiers) => {
      const el = document.elementFromPoint(x, y) || document.documentElement;
      const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, screenX: x, screenY: y, view: window, button: 2,
        ctrlKey: modifiers.includes('Control'), shiftKey: modifiers.includes('Shift'), altKey: modifiers.includes('Alt'), metaKey: modifiers.includes('Meta') };
      const pointer = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 2 }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 2 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...pointer, buttons: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
      el.dispatchEvent(new MouseEvent('contextmenu', { ...base, buttons: 0 }));
    };
    W.dispatch = (el, type, init) => {
      const [Kind, defaults] = eventClass(type);
      el.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, composed: true, ...defaults, ...(init || {}) }));
    };

    // ---- media emulation in the page (engines whose protocol can't emulate media)
    const FALSE = '(max-width: -1px)';
    const state = { media: null, colorScheme: null, reducedMotion: null, forcedColors: null };
    const originals = new WeakMap();
    const splitTop = (text) => {
      const parts = []; let depth = 0, start = 0;
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '(') depth++; else if (c === ')') depth--; else if (c === ',' && !depth) { parts.push(text.slice(start, i)); start = i + 1; }
      }
      parts.push(text.slice(start));
      return parts;
    };
    const featureValue = (name, value) => {
      const v = (value || '').trim().toLowerCase();
      if (name === 'prefers-color-scheme') return state.colorScheme === null ? null : v === state.colorScheme;
      if (name === 'prefers-reduced-motion') return state.reducedMotion === null ? null : v ? v === state.reducedMotion : state.reducedMotion === 'reduce';
      if (name === 'forced-colors') return state.forcedColors === null ? null : v ? v === state.forcedColors : state.forcedColors === 'active';
      return null;
    };
    const rewriteQuery = (query) => {
      let q = query.replace(/\(\s*(prefers-color-scheme|prefers-reduced-motion|forced-colors)\s*(?::\s*([a-z-]+)\s*)?\)/gi, (m, name, value) => {
        const r = featureValue(name.toLowerCase(), value);
        return r === null ? m : r ? '(min-width: 0px)' : FALSE;
      });
      if (state.media) {
        const m = /^\s*(not\s+|only\s+)?(all|screen|print|speech|tv|projection|handheld)\b/i.exec(q);
        if (m) {
          const type = m[2].toLowerCase(), ok = type === 'all' || type === state.media;
          q = (m[1] || '') + (ok ? 'all' : 'all and ' + FALSE) + q.slice(m[0].length);
        }
      }
      return q.trim();
    };
    const rewrite = (text) => (text && text.trim() ? splitTop(text).map(rewriteQuery).join(', ') : text);
    W.rewriteMedia = rewrite;
    const fixList = (list) => {
      if (!list) return;
      if (!originals.has(list)) originals.set(list, list.mediaText);
      const original = originals.get(list);
      if (!original) return;
      const next = rewrite(original);
      if (list.mediaText !== next) list.mediaText = next;
    };
    const fixRules = (rules) => {
      for (const rule of rules || []) {
        if (rule.media && typeof rule.media === 'object' && 'mediaText' in rule.media) fixList(rule.media);
        if (rule.styleSheet) fixSheet(rule.styleSheet);
        let inner = null;
        try { inner = rule.cssRules; } catch (e) { /* not readable */ }
        if (inner && inner.length) fixRules(inner);
      }
    };
    const fixSheet = (sheet) => {
      try { if (sheet.media) fixList(sheet.media); } catch (e) { /* ignore */ }
      let rules = null;
      try { rules = sheet.cssRules; } catch (e) { return; }
      fixRules(rules);
    };
    const active = () => state.media || state.colorScheme || state.reducedMotion || state.forcedColors;
    const fixAll = () => {
      if (!W.pageMedia) return;
      for (const sheet of document.styleSheets) fixSheet(sheet);
      for (const sheet of document.adoptedStyleSheets || []) fixSheet(sheet);
      for (const mql of fakeLists) mql._sync(true);
    };
    const nativeMatchMedia = window.matchMedia.bind(window);
    const fakeLists = new Set();
    class FakeMediaQueryList extends EventTarget {
      constructor(query) { super(); this._query = query; this._handler = null; this._onchange = null; this._sync(false); }
      get media() { return this._query; }
      get matches() { return this._real.matches; }
      get onchange() { return this._onchange; }
      set onchange(f) { if (this._onchange) this.removeEventListener('change', this._onchange); this._onchange = f; if (f) this.addEventListener('change', f); }
      addListener(f) { if (f) this.addEventListener('change', f); }
      removeListener(f) { if (f) this.removeEventListener('change', f); }
      _sync(notify) {
        const before = this._real ? this._real.matches : null;
        if (this._real && this._handler) this._real.removeEventListener('change', this._handler);
        this._real = nativeMatchMedia(rewrite(this._query));
        this._handler = () => this._fire();
        this._real.addEventListener('change', this._handler);
        if (notify && before !== this._real.matches) this._fire();
      }
      _fire() {
        const Kind = typeof MediaQueryListEvent === 'function' ? MediaQueryListEvent : Event;
        this.dispatchEvent(new Kind('change', { matches: this.matches, media: this._query }));
      }
    }
    const startPageMedia = () => {
      if (W.pageMedia) return;
      W.pageMedia = true;
      window.matchMedia = (query) => { const list = new FakeMediaQueryList(String(query)); fakeLists.add(list); return list; };
      const watch = (node) => new MutationObserver((records) => {
        let changed = false;
        for (const r of records) for (const n of r.addedNodes) {
          if (n.nodeName === 'STYLE') changed = true;
          else if (n.nodeName === 'LINK') { changed = true; n.addEventListener('load', fixAll); }
          else if (n.nodeName === 'HEAD') { watch(n); changed = true; }
        }
        if (changed) fixAll();
      }).observe(node, { childList: true });
      watch(document.documentElement || document);
      if (document.head) watch(document.head);
      document.addEventListener('DOMContentLoaded', fixAll);
      addEventListener('load', fixAll);
    };
    W.emulateMedia = (next) => {
      Object.assign(state, next);
      if (active()) startPageMedia();
      fixAll();
    };

    // ---- settings that differ per context
    W.configure = (config) => {
      if (config.locale) {
        const languages = [config.locale, config.locale.split('-')[0]].filter((l, i, a) => a.indexOf(l) === i);
        try {
          Object.defineProperty(Navigator.prototype, 'language', { configurable: true, get: () => languages[0] });
          Object.defineProperty(Navigator.prototype, 'languages', { configurable: true, get: () => languages.slice() });
        } catch (e) { /* read-only in this engine */ }
      }
      if (config.blockServiceWorkers && navigator.serviceWorker) {
        try {
          navigator.serviceWorker.register = () => Promise.reject(new DOMException('Service workers are blocked in tests', 'SecurityError'));
        } catch (e) { /* ignore */ }
      }
      for (const name of config.bindings || []) W.bind(name);
      if (config.media) W.emulateMedia(config.media);
    };
    W.configure(config || {});
    return W;
  };
})();
