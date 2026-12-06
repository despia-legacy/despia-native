// The web behaviour class of the drawer (row NR15, HANDOFF/NATIVE-UI-COMPONENTS.md section 11): <despia-ui-drawer>.
//   require('./drawer-element.js')(win, { surfaces? }) -> the element class (it also defines the tag once per window)
//   surfaces: { open(options) } like despia.surface (surface-open.js). Left out: win.despia.surface, then window.despiaSurfaceOpen.
//
// One element, three ways to draw, and the page markup is the same in all of them:
//   - modal="true" in an app: the system presents it. A sheet (side="bottom") is a UIKit page sheet on iOS; a drawer (side="leading" or
//     "trailing") is the platform's side drawer. On Android main today has a default BottomSheetDialog and a plain Dialog; the Material 3
//     bottom and side sheets arrive with PR #626 (open). The content is a <template> (or templates, by slot) or one same-origin `src`,
//     cloned into the surface's own document (surface-open.js, HYPERVIEW-PORTALS.md). The surface document draws no background, so the
//     host's own look shows. Drawers opened while others are open stack: each one is one level higher (the surface `layer`).
//   - modal="true" in a browser (and in an app whose surfaces are unsupported): the CSS of drawer.css draws it, with the same
//     templates cloned into the element and the same events.
//   - modal="false": the children stay live DOM in the page and drawer.css draws the panel (strategy A; the native chrome of
//     strategy A needs NC14 and is not built).
// Not done here, and said so in the row: a live detent change, the user's drag detent, a non-dismissible sheet and the
// native close button need native host work (the surface API has no such call). See HANDOFF/evidence/nr15/README.md.
(function (root) {
  'use strict';

  var TAG = 'despia-ui-drawer';
  var DETENTS = ['closed', 'half', 'full'];
  var SIDES = ['bottom', 'leading', 'trailing'];
  var BUTTON_POSITIONS = ['leading', 'trailing'];
  // `dismiss`: the system closed the surface (a swipe, a tap beside it, the escape gesture, back): native does not say which.
  var REASONS = ['button', 'swipe', 'backdrop', 'escape', 'method', 'dismiss'];
  // Attribute names as the HTML parser lowercases them, and the property each one is.
  var ATTRS = ['open', 'detent', 'detents', 'closebutton', 'closebuttonposition', 'grabber', 'modal', 'src', 'dismissible', 'side', 'title', 'a11ylabel'];

  function coded(code, message) {
    var e = new Error('despia-ui-drawer: ' + (message || code));
    e.code = code;
    return e;
  }

  // 7.2 of the design: absent is the default, no value or any word but `false` is true.
  function bool(el, name, dflt) {
    var v = el.getAttribute(name);
    if (v === null) return dflt;
    return v.trim().toLowerCase() !== 'false';
  }

  function word(el, name, allowed, dflt) {
    var v = el.getAttribute(name);
    return v !== null && allowed.indexOf(v.trim().toLowerCase()) >= 0 ? v.trim().toLowerCase() : dflt;
  }

  // closed, half, full or a number from 0 to 1; anything else is null.
  function fraction(v) {
    if (v === null || v === undefined) return null;
    var t = String(v).trim().toLowerCase();
    if (DETENTS.indexOf(t) >= 0) return t;
    if (t === '' || !/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    var n = Number(t);
    return n >= 0 && n <= 1 ? n : null;
  }

  function same(a, b) { return String(a) === String(b); }

  // Per window: the drawers the system presents. A new one draws one level above the highest of them.
  var stacks = typeof WeakMap === 'function' ? new WeakMap() : null;
  function stackOf(win) {
    var s = stacks.get(win);
    if (!s) { s = []; stacks.set(win, s); }
    return s;
  }

  // Per window: the drawers drawn by drawer.css, in open order. The last is on top: it has the highest level, its scrim dims the
  // ones below it, and it alone answers Escape.
  var webStacks = typeof WeakMap === 'function' ? new WeakMap() : null;
  function webStackOf(win) {
    var s = webStacks.get(win);
    if (!s) { s = []; webStacks.set(win, s); }
    return s;
  }

  // No background on html or body: the host draws the sheet (UIKit's own sheet background on iOS, the host dialog's surface on Android)
  // and the page shows through it.
  var SURFACE_CSS =
    ':root{color-scheme:light dark}' +
    'html,body{margin:0;padding:0;height:100%;color:CanvasText;font:-apple-system-body;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
    '.dd{display:flex;flex-direction:column;min-height:100%;box-sizing:border-box;padding:env(safe-area-inset-top,0) env(safe-area-inset-right,0) env(safe-area-inset-bottom,0) env(safe-area-inset-left,0)}' +
    '.dd-head{display:flex;align-items:center;gap:12px;padding:16px 16px 8px}' +
    '.dd-head.dd-trailing{flex-direction:row}.dd-head.dd-leading{flex-direction:row-reverse}' +
    '.dd-title{flex:1;margin:0;font-size:1.0625rem;font-weight:600;line-height:1.3}' +
    '.dd-close{flex:none;width:30px;height:30px;border:0;border-radius:50%;padding:0;display:inline-flex;align-items:center;justify-content:center;' +
    'background:color-mix(in srgb,CanvasText 12%,transparent);color:color-mix(in srgb,CanvasText 60%,transparent);font:inherit}' +
    '.dd-close:active{opacity:.6}.dd-close svg{width:12px;height:12px}' +
    '.dd-body{flex:1;overflow:auto;padding:8px 16px 16px;-webkit-overflow-scrolling:touch}' +
    '.dd-foot{padding:8px 16px 16px}' +
    '.dd-frame{display:block;width:100%;height:100%;min-height:50vh;border:0}';

  var CLOSE_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';

  function define(win, options) {
    var doc = win.document;
    var existing = win.customElements && win.customElements.get(TAG);
    if (existing) return existing;
    var given = options && options.surfaces;

    function surfacesOf() {
      if (given) return given;
      if (win.despia && win.despia.surface && typeof win.despia.surface.open === 'function') return win.despia.surface;
      if (typeof win.despiaSurfaceOpen === 'function' && win.despiaSurfaceOpen.browserEnv) {
        return win.despiaSurfaceOpen(win.despiaSurfaceOpen.browserEnv(win));
      }
      return null;
    }

    function event(el, type, detail) {
      el.dispatchEvent(new win.CustomEvent(type, { detail: detail, bubbles: true }));
    }

    var Base = win.HTMLElement;
    class DespiaUiDrawer extends Base {
      static get observedAttributes() { return ATTRS.slice(); }

      constructor() {
        super();
        this._phase = 'closed';      // closed, opening, open
        this._gen = 0;               // moves with every open and close, so a late answer knows it is stale
        this._mode = null;           // 'surface' or 'inline' while open
        this._surface = null;
        this._chrome = [];           // the nodes this element added to itself in inline mode
        this._waiters = [];
        this._reason = null;         // why the next close happens, when this code closes it
        this._quiet = false;         // the open attribute is being written by this code
        this._layer = 0;
        this._level = 0;
        this._restore = null;
        this._onKey = null;
      }

      // ---- attributes and properties (the same names in markup and in script, spec 8.1)
      get open() { return this.hasAttribute('open') && bool(this, 'open', false); }
      set open(v) { this._write('open', !!v, false); }
      get detent() { var f = fraction(this.getAttribute('detent')); return f === null ? 'half' : f; }
      set detent(v) {
        var f = fraction(v);
        if (f === null) throw coded('bad_attribute', 'detent: ' + v);
        this.setAttribute('detent', String(f));
      }
      get detents() {
        var raw = this.getAttribute('detents');
        var list = (raw === null ? 'half,full' : raw).split(',').map(fraction).filter(function (f) { return f !== null && f !== 'closed'; });
        return list.length ? list : ['half', 'full'];
      }
      set detents(v) { this.setAttribute('detents', Array.isArray(v) ? v.join(',') : String(v)); }
      get closeButton() { return bool(this, 'closebutton', true); }
      set closeButton(v) { this._write('closebutton', !!v, true); }
      get closeButtonPosition() { return word(this, 'closebuttonposition', BUTTON_POSITIONS, 'trailing'); }
      set closeButtonPosition(v) { this.setAttribute('closebuttonposition', String(v)); }
      get grabber() { return bool(this, 'grabber', true); }
      set grabber(v) { this._write('grabber', !!v, true); }
      get modal() { return bool(this, 'modal', false); }
      set modal(v) { this._write('modal', !!v, false); }
      get dismissible() { return bool(this, 'dismissible', true); }
      set dismissible(v) { this._write('dismissible', !!v, true); }
      get side() { return word(this, 'side', SIDES, 'bottom'); }
      set side(v) { this.setAttribute('side', String(v)); }
      get src() { return this.getAttribute('src'); }
      set src(v) { if (v === null || v === undefined) this.removeAttribute('src'); else this.setAttribute('src', String(v)); }
      get title() { return this.getAttribute('title') || ''; }
      set title(v) { this.setAttribute('title', String(v)); }
      get a11yLabel() { return this.getAttribute('a11ylabel'); }
      set a11yLabel(v) { if (v === null || v === undefined) this.removeAttribute('a11ylabel'); else this.setAttribute('a11ylabel', String(v)); }

      // A boolean written from script: the default needs no attribute, the other value is written out, so markup shows it.
      _write(name, value, dflt) {
        if (value === dflt) {
          if (dflt === false) this.removeAttribute(name); else this.setAttribute(name, 'true');
        } else {
          this.setAttribute(name, dflt ? 'false' : '');
        }
      }

      connectedCallback() {
        if (this.open && this._phase === 'closed') this._begin();
      }

      disconnectedCallback() {
        if (this._phase !== 'closed') this._end('method', true);
      }

      attributeChangedCallback(name, was, now) {
        if (this._quiet || was === now) return;
        if (name === 'open') {
          if (!this.isConnected) return;
          if (this.open && this._phase === 'closed') this._begin();
          else if (!this.open && this._phase !== 'closed') this._end(this._reason || 'method');
        } else if (name === 'detent' && this._phase === 'open' && this._mode === 'inline') {
          this._applyDetent(fraction(was) === null ? 'half' : fraction(was));
        }
      }

      // The surface the system presents this drawer in (a despia.surface handle with its own document), null in any other mode.
      get surface() { return this._surface; }

      // ---- methods (spec 11.5): every one returns a promise
      show(detent) {
        if (detent !== undefined && detent !== null) {
          var f = fraction(detent);
          if (f === null) return Promise.reject(coded('bad_attribute', 'detent: ' + detent));
          if (f === 'closed') return this.close().then(function (r) { return { detent: 'closed', reason: r.reason }; });
          this.setAttribute('detent', String(f));
        }
        if (this._phase === 'open') return Promise.resolve({ detent: this.detent });
        var self = this;
        var waiting = new Promise(function (resolve, reject) { self._waiters.push({ resolve: resolve, reject: reject }); });
        if (this._phase === 'closed') {
          if (!this.isConnected) return Promise.reject(coded('not_mounted', 'the drawer is not in the page'));
          this._write('open', true, false);
        }
        return waiting;
      }

      close() {
        if (this._phase === 'closed') return Promise.resolve({ reason: 'method' });
        var self = this;
        return new Promise(function (resolve) {
          self.addEventListener('close', function once(e) {
            self.removeEventListener('close', once);
            resolve({ reason: e.detail.reason });
          });
          self._reason = 'method';
          self._write('open', false, false);
        });
      }

      setDetent(detent) {
        var f = fraction(detent);
        if (f === null) return Promise.reject(coded('bad_attribute', 'detent: ' + detent));
        if (f === 'closed') return this.close().then(function () { return { detent: 'closed' }; });
        if (this._phase === 'open' && this._mode === 'surface') {
          // The system owns the height of a sheet it presents; the surface API fixes the detents when it opens.
          return Promise.reject(coded('unsupported_platform', 'a system-presented drawer takes its detent when it opens'));
        }
        this.setAttribute('detent', String(f));
        return Promise.resolve({ detent: f });
      }

      // ---- opening
      _begin() {
        this._phase = 'opening';
        var g = ++this._gen;
        if (this.modal && surfacesOf()) {
          this._openSurface(g);
        } else {
          this._openInline(g);
        }
      }

      _fail(g, err) {
        if (g !== this._gen) return;
        this._phase = 'closed';
        this._reason = null;
        this._quiet = true;
        this.removeAttribute('open');
        this._quiet = false;
        var waiters = this._waiters;
        this._waiters = [];
        waiters.forEach(function (w) { w.reject(err); });
        event(this, 'error', { code: err.code || 'claim_failed', message: String(err.message || err) });
      }

      _opened(g) {
        if (g !== this._gen) return false;
        this._phase = 'open';
        var waiters = this._waiters;
        this._waiters = [];
        var detent = this.detent;
        event(this, 'open', { detent: detent });
        waiters.forEach(function (w) { w.resolve({ detent: detent }); });
        return true;
      }

      _surfaceOptions(layer) {
        var side = this.side;
        var o = { host: side === 'bottom' ? 'sheet' : 'drawer', layer: layer };
        if (side !== 'bottom') {
          // Leading and trailing follow the layout direction, as the surface edge does.
          o.edge = side === 'leading' ? 'start' : 'end';
        } else {
          var list = this.detents;
          var detent = this.detent;
          var has = function (w) { return list.indexOf(w) >= 0; };
          // A system sheet opens at its smallest detent. With both allowed only `full` asks for one detent; a number is not a
          // system detent, the nearest word is used.
          var full = detent === 'full' || (typeof detent === 'number' && detent > 0.7);
          if (has('half') && has('full')) { if (full) o.detent = 'full'; }
          else o.detent = has('full') ? 'full' : 'half';
        }
        return o;
      }

      _openSurface(g) {
        var self = this;
        var stack = stackOf(win);
        // Counted from the moment it is asked for, so two opens in a row never get the same level.
        var layer = stack.reduce(function (top, d) { return Math.max(top, d._layer); }, 0) + 1; // one above the highest
        this._layer = layer;
        stack.push(this);
        function leave() {
          var at = stack.indexOf(self);
          if (at >= 0) stack.splice(at, 1);
          self._layer = 0;
        }
        surfacesOf().open(this._surfaceOptions(layer)).then(function (surface) {
          if (g !== self._gen) { surface.close(); return; } // closed while it opened: the closer already left the stack
          self._surface = surface;
          self._mode = 'surface';
          try {
            self._fillSurface(surface);
          } catch (e) {
            surface.close();
            leave();
            self._surface = null;
            return self._fail(g, e && e.code ? e : coded('bad_attribute', String(e && e.message || e)));
          }
          surface.addEventListener('close', function () {
            if (self._surface !== surface) return;
            self._finish(self._reason || 'dismiss');
          });
          self._opened(g);
        }, function (e) {
          // A rejection of an open that was closed meanwhile is none of this element's business any more: whoever closed it left the
          // stack, and a later open of the same element may hold a level that leave() would take.
          if (g !== self._gen) return;
          leave();
          if (e && e.code === 'unsupported') return self._openInline(g); // a browser, or a GeckoView build without the channel
          self._fail(g, e && e.code ? e : coded('claim_failed'));
        });
      }

      _fillSurface(surface) {
        var d = surface.document;
        var self = this;
        var meta = d.createElement('meta');
        meta.name = 'viewport';
        meta.content = 'width=device-width,initial-scale=1,viewport-fit=cover';
        d.head.appendChild(meta);
        var style = d.createElement('style');
        style.setAttribute('data-despia-drawer', '');
        style.textContent = SURFACE_CSS;
        d.head.appendChild(style);
        // The page's own styles, so cloned content looks as it does in the page. Same-origin sheets only.
        if (!d.querySelector('[data-despia-mirror]')) {
          doc.querySelectorAll('style, link[rel="stylesheet"]').forEach(function (n) {
            if (n.hasAttribute('data-despia-drawer')) return;
            if (n.tagName === 'LINK' && !sameOrigin(n.href)) return;
            d.head.appendChild(d.importNode(n, true));
          });
        }
        var shell = d.createElement('div');
        shell.className = 'dd';
        shell.setAttribute('role', 'dialog');
        var label = this.a11yLabel || this.title;
        if (label) shell.setAttribute('aria-label', label);
        var title = this.title;
        var head = d.createElement('header');
        head.className = 'dd-head dd-' + this.closeButtonPosition;
        var h = d.createElement('h2');
        h.className = 'dd-title';
        h.textContent = title;
        head.appendChild(h);
        if (this.closeButton) {
          var b = d.createElement('button');
          b.type = 'button';
          b.className = 'dd-close';
          b.setAttribute('aria-label', 'Close');
          b.innerHTML = CLOSE_SVG;
          b.addEventListener('click', function () { self._reason = 'button'; surface.close(); });
          head.appendChild(b);
        }
        var headSlot = d.createElement('div');
        var body = d.createElement('main');
        body.className = 'dd-body';
        var foot = d.createElement('footer');
        foot.className = 'dd-foot';
        if (title || this.closeButton) shell.appendChild(head);
        shell.appendChild(headSlot);
        shell.appendChild(body);
        shell.appendChild(foot);
        this._actions(shell);
        this._clone(d, { header: headSlot, default: body, footer: foot });
        if (!foot.firstChild) foot.remove();
        d.body.appendChild(shell);
      }

      // Content the page cannot attach listeners to (a cloned template) asks for two things in markup:
      // data-despia-drawer-open="<id>" shows the drawer with that id (a stacked drawer), data-despia-drawer-close closes this one.
      _actions(root) {
        var self = this;
        if (root === this) { if (this._wired) return; this._wired = true; }
        root.addEventListener('click', function (e) {
          for (var n = e.target; n && n !== root.parentNode; n = n.parentNode) {
            if (!n.getAttribute) continue;
            var id = n.getAttribute('data-despia-drawer-open');
            if (id !== null) {
              var next = doc.getElementById(id);
              if (next && typeof next.show === 'function') next.show().catch(function () { /* the element fires error */ });
              return;
            }
            if (n.hasAttribute('data-despia-drawer-close')) { self._userClose('button'); return; }
          }
        });
      }

      // The slot content of a modal drawer: <template slot="header|footer"> and <template> (or one `src`), copied, never moved.
      _clone(target, parts) {
        var kids = Array.prototype.slice.call(this.children);
        var any = false;
        kids.forEach(function (t) {
          if (t.tagName !== 'TEMPLATE') return;
          var slot = t.getAttribute('slot') || 'default';
          var into = parts[slot];
          if (!into) return;
          any = true;
          into.appendChild(target.importNode(t.content, true));
        });
        var src = this.src;
        if (src) {
          var url = resolve(src);
          if (!url || !sameOrigin(url)) throw coded('bad_attribute', 'src must be a page of this app: ' + src);
          var f = target.createElement('iframe');
          f.className = 'dd-frame';
          f.setAttribute('src', url);
          f.setAttribute('title', this.title || 'content');
          parts.default.appendChild(f);
          any = true;
        }
        return any;
      }

      _openInline(g) {
        var self = this;
        this._mode = 'inline';
        try {
          if (this.modal) {
            var made = [];
            var parts = {};
            ['header', 'default', 'footer'].forEach(function (n) {
              var box = doc.createElement('div');
              box.setAttribute('data-despia-clone', n);
              if (n !== 'default') box.setAttribute('slot', n);
              parts[n] = box;
              made.push(box);
            });
            this._clone(doc, parts);
            made.forEach(function (box) {
              if (box.firstChild) { self.appendChild(box); self._chrome.push(box); }
            });
          }
        } catch (e) {
          this._chrome.forEach(function (n) { n.remove(); });
          this._chrome = [];
          return this._fail(g, e && e.code ? e : coded('bad_attribute', String(e && e.message || e)));
        }
        if (this.title) this._add('h2', { 'data-despia-chrome': 'title' }, true).textContent = this.title;
        if (this.grabber && this.side === 'bottom') this._add('div', { 'data-despia-chrome': 'grabber', 'aria-hidden': 'true' }, true);
        if (this.closeButton) {
          var b = this._add('button', { 'data-despia-chrome': 'close', type: 'button', 'aria-label': 'Close' }, true);
          b.setAttribute('data-position', this.closeButtonPosition);
          b.innerHTML = CLOSE_SVG;
          b.addEventListener('click', function () { self._userClose('button'); });
        }
        var web = webStackOf(win);
        this._level = web.reduce(function (top, d) { return Math.max(top, d._level); }, 0) + 1;
        web.push(this);
        // Scrim of level n is 1000 + 2n, the drawer 1001 + 2n: a drawer opened later dims the ones below it and draws above them,
        // whatever the order of the elements in the document.
        this.style.setProperty('--despia-ui-drawer-z', String(1001 + 2 * this._level));
        if (this.modal) {
          var scrim = doc.createElement('div');
          scrim.setAttribute('data-despia-chrome', 'scrim');
          scrim.style.setProperty('--despia-ui-drawer-z', String(1000 + 2 * this._level));
          scrim.addEventListener('click', function () { self._userClose('backdrop'); });
          this.parentNode.insertBefore(scrim, this);
          this._chrome.push(scrim);
        }
        this._actions(this);
        this.setAttribute('role', 'dialog');
        if (this.modal) this.setAttribute('aria-modal', 'true');
        var label = this.a11yLabel || this.title;
        if (label) this.setAttribute('aria-label', label);
        this._restore = doc.activeElement || null;
        this._onKey = function (e) {
          var open = webStackOf(win);
          if (e.key === 'Escape' && open[open.length - 1] === self) self._userClose('escape'); // the top drawer only
        };
        doc.addEventListener('keydown', this._onKey);
        this._applyDetent(null);
        // The browser draws the closed state first, so a transition from it has a start.
        Promise.resolve().then(function () { self._opened(g); });
      }

      _add(tag, attrs, first) {
        var n = doc.createElement(tag);
        Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
        if (first && this.firstChild) this.insertBefore(n, this.firstChild); else this.appendChild(n);
        this._chrome.push(n);
        return n;
      }

      _applyDetent(from) {
        var d = this.detent;
        if (typeof d === 'number') this.style.setProperty('--despia-ui-drawer-fraction', String(d));
        else this.style.removeProperty('--despia-ui-drawer-fraction');
        if (from !== null && !same(from, d)) event(this, 'detentchange', { detent: d, from: from });
      }

      _userClose(reason) {
        if (!this.dismissible && reason !== 'button') return;
        this._reason = reason;
        this._write('open', false, false);
      }

      // ---- closing
      _end(reason, disconnected) {
        ++this._gen;
        var surface = this._surface;
        if (this._phase === 'opening' && this._mode === 'inline') {
          // Drawn already, the open event not yet: undo it without a close event for an open that never was told.
          this._finish(reason, true);
          return;
        }
        if (this._phase === 'opening') {
          // Nothing is shown yet; whoever waits for the open hears that it did not happen.
          this._phase = 'closed';
          var held = stackOf(win);
          if (held.indexOf(this) >= 0) held.splice(held.indexOf(this), 1);
          this._layer = 0;
          var waiters = this._waiters;
          this._waiters = [];
          waiters.forEach(function (w) { w.reject(coded('claim_failed', 'closed before it opened')); });
          this._reason = null;
          return;
        }
        if (surface) {
          this._reason = reason;
          surface.close(); // its close event finishes this
          if (disconnected && this._surface === surface) this._finish(reason);
          return;
        }
        this._finish(reason);
      }

      _finish(reason, silent) {
        var stack = stackOf(win);
        var at = stack.indexOf(this);
        if (at >= 0) stack.splice(at, 1);
        this._layer = 0;
        this._surface = null;
        if (this._onKey) { doc.removeEventListener('keydown', this._onKey); this._onKey = null; }
        this._chrome.forEach(function (n) { n.remove(); });
        this._chrome = [];
        var web = webStackOf(win);
        if (web.indexOf(this) >= 0) web.splice(web.indexOf(this), 1);
        this._level = 0;
        if (this._mode === 'inline') {
          this.style.removeProperty('--despia-ui-drawer-z');
          this.removeAttribute('role');
          this.removeAttribute('aria-modal');
          this.removeAttribute('aria-label');
          this.style.removeProperty('--despia-ui-drawer-fraction');
        }
        this._mode = null;
        this._phase = 'closed';
        this._reason = null;
        if (this.hasAttribute('open')) {
          // The system closed it: the attribute follows (two-way state).
          this._quiet = true;
          this.removeAttribute('open');
          this._quiet = false;
        }
        var back = this._restore;
        this._restore = null;
        if (back && typeof back.focus === 'function' && back.isConnected) back.focus();
        var waiters = this._waiters;
        this._waiters = [];
        waiters.forEach(function (w) { w.reject(coded('claim_failed', 'closed before it opened')); });
        if (!silent) event(this, 'close', { reason: REASONS.indexOf(reason) >= 0 ? reason : 'dismiss' });
      }
    }

    function resolve(href) {
      try { return new win.URL(href, doc.baseURI).href; } catch (e) { return null; }
    }
    function sameOrigin(href) {
      var u;
      try { u = new win.URL(href, doc.baseURI); } catch (e) { return false; }
      return u.origin === win.location.origin && (u.protocol === 'https:' || u.protocol === 'http:');
    }

    win.customElements.define(TAG, DespiaUiDrawer);
    return DespiaUiDrawer;
  }

  define.TAG = TAG;
  define.ATTRIBUTES = ATTRS;
  define.fraction = fraction;
  define.SURFACE_CSS = SURFACE_CSS;

  if (typeof module === 'object' && module.exports) module.exports = define;
  else root.despiaUiDrawer = define;
})(this);
