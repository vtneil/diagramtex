    // Browser storage moved from texdiagram.* to diagramtex.* (v1.8.0): carry every file and setting across once,
    // before anything reads them. A key already under the new name wins; an old key that cannot be copied stays.
    (function () {
      try {
        var old: string[] = [];
        for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf('texdiagram.') === 0) old.push(k); }
        old.forEach(function (k: string) {
          var nk = 'diagramtex.' + k.slice(11), v = localStorage.getItem(k);
          if (localStorage.getItem(nk) !== null) { localStorage.removeItem(k); return; }
          try { localStorage.setItem(nk, v as string); localStorage.removeItem(k); }
          catch (e) { // no room for two copies: move it instead, and put it back if even that fails
            localStorage.removeItem(k);
            try { localStorage.setItem(nk, v as string); } catch (e2) { try { localStorage.setItem(k, v as string); } catch (e3) { /* nothing more to do */ } }
          }
        });
      } catch (e) { /* storage blocked */ }
    })();

    // Appearance: System follows the OS; Light / Dark override it. Runs before the stylesheet so there is no flash.
    (function () {
      var KEY = 'diagramtex.theme', pick: string | null = null, mq = matchMedia('(prefers-color-scheme: dark)');
      try { pick = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
      function apply() {
        var t = pick === 'light' || pick === 'dark' ? pick : mq.matches ? 'dark' : 'light';
        document.documentElement.dataset.theme = t;
        // installed-app title bar follows the appearance (the top bar's --sheet colour)
        var m = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
        if (m) m.content = t === 'dark' ? '#272320' : '#fbf8f1';
      }
      // A change after the first paint crossfades a picture of the whole page from the old appearance to the new one
      // (a view transition), so every pixel goes straight from one to the other: no half-switched colours, and the
      // things CSS can't ease (scroll bars, form controls, gradients) fade with the rest. Instant under reduced motion
      // and where the browser has no view transitions. Its length is in css/tokens.css (::view-transition-group).
      function fade() {
        if (typeof document.startViewTransition !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) apply();
        else document.startViewTransition(apply);
      }
      apply();
      mq.addEventListener('change', fade);
      window.TDTheme = {
        get: function () { return pick === 'light' || pick === 'dark' ? pick : 'system'; },
        set: function (v) {
          pick = v === 'light' || v === 'dark' ? v : null;
          try { pick ? localStorage.setItem(KEY, pick) : localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
          fade();
        },
      };
    })();

    // Too small for the editor: html.small-screen shows the phone page (#phoneWall) instead. Set here, before the page
    // draws, so the editor never flashes. A window under 600 px wide or 500 px tall is too small. On a touch screen
    // the height comes from the screen's shorter side, not the window: the on-screen keyboard shortens the window
    // while typing and must not swap the page under the caret. So a phone gets the phone page either way round,
    // and a tablet keeps the editor with its keyboard up. quick.ts listens for 'td-smallscreen'.
    (function () {
      var root = document.documentElement, touch = matchMedia('(pointer: coarse)');
      function small() {
        if (innerWidth < 600) return true;
        return touch.matches ? Math.min(screen.width, screen.height) < 600 : innerHeight < 500;
      }
      function apply() {
        var on = small();
        if (on === root.classList.contains('small-screen')) return;
        root.classList.toggle('small-screen', on);
        window.dispatchEvent(new Event('td-smallscreen'));
      }
      apply();
      addEventListener('resize', apply);
      touch.addEventListener('change', apply);
    })();

    // An editor embedded in another page of the site (?embed=<block>, a package page's "Edit this example here"):
    // html.embed shows Quick's editor for that block and nothing else. Set here, as small-screen is, so the rest of
    // the app never flashes. app.ts reads the block from the address.
    if (/[?&]embed=/.test(location.search)) document.documentElement.classList.add('embed');

export {};
