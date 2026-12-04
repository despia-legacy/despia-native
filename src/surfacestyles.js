'use strict';

// Style mirroring for portal surfaces (HP9). A surface document starts empty; this keeps the page's styling
// in it, in order and in sync:
//   - every <style> and stylesheet <link> of the page, wherever it sits, including ones added later, with the
//     same rel, title, media and disabled state (an alternate or disabled sheet stays off in the surface);
//   - rules inserted through the CSSOM (insertRule, deleteRule, replace, replaceSync), which is how
//     CSS-in-JS libraries (emotion, styled-components, goober) write in production and which leaves no DOM trace;
//   - document.adoptedStyleSheets (Lit, constructable sheets), including sheets adopted or dropped on their own;
//   - the attributes of <html> (Tailwind's `class="dark"`, `data-theme`, CSS variables in `style`, `dir`, `lang`).
//     Attributes the surface sets on its own <html>, and its data-despia-surface marker, are never touched.
// Mirrored nodes carry data-despia-mirror and sit at the start of the surface <head>, before anything the page
// adds there itself, so a surface's own styles win over the page's at equal specificity.
// Changes are batched into one sync per microtask, so they show before the next frame. A push onto
// document.adoptedStyleSheets, which no hook can see, is picked up at the next animation frame.

const MIRROR_ATTR = 'data-despia-mirror';
const KEEP_HTML_ATTRS = ['data-despia-surface']; // the surface's own marker is never overwritten or removed

function sheetText(sheet, fallback) {
    try {
        const rules = sheet && sheet.cssRules;
        if (!rules) return fallback;
        let text = '';
        for (let i = 0; i < rules.length; i++) text += rules[i].cssText + '\n';
        return text;
    } catch (e) {
        return fallback; // a cross-origin sheet: its rules are not readable, so its source text is used
    }
}

function isStyleNode(node) {
    if (!node || node.nodeType !== 1) return false;
    const name = node.localName;
    if (name === 'style') {
        const type = (node.getAttribute('type') || '').trim().toLowerCase();
        return type === '' || type === 'text/css'; // a <style type="text/x-template"> is not CSS
    }
    return name === 'link' && /(^|\s)stylesheet(\s|$)/i.test(node.getAttribute('rel') || '');
}

// One page-wide hook on the CSSOM and on document.adoptedStyleSheets, shared by every mirror of that window.
// Each wrapper calls through to whatever was there before it, so a page that wraps these methods itself, before
// or after, keeps its wrapper. When the last mirror stops, a wrapper is put back only if it is still the one
// installed; otherwise it stays as a pass-through with no listeners.
const pageHooks = new WeakMap(); // window -> { listeners: Set, restore() }

function hookPage(win, listener) {
    let hook = pageHooks.get(win);
    if (!hook) {
        const listeners = new Set();
        const notify = () => listeners.forEach((fn) => fn());
        const undo = [];
        const proto = win.CSSStyleSheet && win.CSSStyleSheet.prototype;
        if (proto) {
            ['insertRule', 'deleteRule', 'replace', 'replaceSync', 'addRule', 'removeRule'].forEach((name) => {
                const original = proto[name];
                if (typeof original !== 'function') return;
                const wrapper = function () {
                    const result = original.apply(this, arguments);
                    notify();
                    if (result && typeof result.then === 'function') result.then(notify, () => {});
                    return result;
                };
                proto[name] = wrapper;
                undo.push(() => { if (proto[name] === wrapper) proto[name] = original; });
            });
        }
        const docProto = win.Document && win.Document.prototype;
        const desc = docProto && Object.getOwnPropertyDescriptor(docProto, 'adoptedStyleSheets');
        if (desc && desc.set && desc.configurable) {
            const set = function (value) { desc.set.call(this, value); notify(); };
            Object.defineProperty(docProto, 'adoptedStyleSheets', Object.assign({}, desc, { set: set }));
            undo.push(() => {
                const now = Object.getOwnPropertyDescriptor(docProto, 'adoptedStyleSheets');
                if (now && now.set === set) Object.defineProperty(docProto, 'adoptedStyleSheets', desc);
            });
        }
        // sheet.disabled = true switches a sheet off with no DOM change.
        const sheetProto = win.StyleSheet && win.StyleSheet.prototype;
        const dis = sheetProto && Object.getOwnPropertyDescriptor(sheetProto, 'disabled');
        if (dis && dis.set && dis.configurable) {
            const setDisabled = function (value) { dis.set.call(this, value); notify(); };
            Object.defineProperty(sheetProto, 'disabled', Object.assign({}, dis, { set: setDisabled }));
            undo.push(() => {
                const now = Object.getOwnPropertyDescriptor(sheetProto, 'disabled');
                if (now && now.set === setDisabled) Object.defineProperty(sheetProto, 'disabled', dis);
            });
        }
        hook = { listeners: listeners, restore: () => undo.forEach((fn) => fn()) };
        pageHooks.set(win, hook);
    }
    hook.listeners.add(listener);
    return () => {
        hook.listeners.delete(listener);
        if (hook.listeners.size === 0) {
            hook.restore();
            pageHooks.delete(win);
        }
    };
}

function mirrorStyles(srcWin, dstWin) {
    const src = srcWin.document;
    const dst = dstWin.document;
    const clones = new Map();      // page node -> mirrored node
    let adopted = [];              // [page sheet, text, surface sheet]
    const mine = new Set();        // surface sheets this mirror made
    const setAttrs = new Set();    // <html> attribute names this mirror set on the surface
    let scheduled = false;
    let stopped = false;
    let frame = 0;

    function sameLink(clone, node) {
        return clone && clone.localName === 'link' &&
            clone.getAttribute('href') === node.href &&
            clone.getAttribute('rel') === node.getAttribute('rel') &&
            clone.getAttribute('media') === node.getAttribute('media') &&
            clone.getAttribute('title') === node.getAttribute('title');
    }

    function cloneFor(node) {
        let clone = clones.get(node);
        if (node.localName === 'link') {
            if (!sameLink(clone, node)) {
                clone = dst.createElement('link');
                clone.setAttribute('rel', node.getAttribute('rel'));
                ['media', 'title', 'crossorigin', 'referrerpolicy'].forEach((name) => {
                    if (node.hasAttribute(name)) clone.setAttribute(name, node.getAttribute(name));
                });
                clone.setAttribute('href', node.href); // absolute, so it resolves the same in the surface
                clone.addEventListener('load', schedule); // its sheet exists only once loaded
            }
            if (clone.disabled !== node.disabled) clone.disabled = node.disabled;
        } else {
            const text = sheetText(node.sheet, node.textContent);
            if (!clone || clone.localName !== 'style') {
                clone = dst.createElement('style');
                if (node.nonce) clone.nonce = node.nonce; // a page under a nonce CSP keeps its styles
            }
            if (clone.textContent !== text) clone.textContent = text;
            ['media', 'title'].forEach((name) => {
                const v = node.getAttribute(name);
                if (v === null) { if (clone.hasAttribute(name)) clone.removeAttribute(name); }
                else if (clone.getAttribute(name) !== v) clone.setAttribute(name, v);
            });
        }
        clone.setAttribute(MIRROR_ATTR, '');
        clones.set(node, clone);
        return clone;
    }

    function syncHtmlAttributes() {
        const from = src.documentElement;
        const to = dst.documentElement;
        if (!from || !to) return;
        setAttrs.forEach((name) => {
            if (!from.hasAttribute(name)) { to.removeAttribute(name); setAttrs.delete(name); }
        });
        for (let i = 0; i < from.attributes.length; i++) {
            const a = from.attributes[i];
            if (KEEP_HTML_ATTRS.indexOf(a.name) >= 0) continue;
            if (!setAttrs.has(a.name) && to.hasAttribute(a.name)) continue; // the surface's own value wins
            if (to.getAttribute(a.name) !== a.value) to.setAttribute(a.name, a.value);
            setAttrs.add(a.name);
        }
    }

    function syncAdopted() {
        let pageSheets;
        try { pageSheets = src.adoptedStyleSheets; } catch (e) { return; }
        if (!pageSheets || !('adoptedStyleSheets' in dst) || !dstWin.CSSStyleSheet) return;
        const next = [];
        let changed = pageSheets.length !== adopted.length;
        for (let i = 0; i < pageSheets.length; i++) {
            const sheet = pageSheets[i];
            const text = sheetText(sheet, '');
            const old = adopted.find((entry) => entry[0] === sheet);
            if (old && old[1] === text) {
                if (adopted[i] !== old) changed = true;
                next.push(old);
                continue;
            }
            const copy = old ? old[2] : new dstWin.CSSStyleSheet();
            copy.replaceSync(text);
            mine.add(copy);
            next.push([sheet, text, copy]);
            changed = true;
        }
        if (!changed) return;
        // The surface's own adopted sheets are the ones this mirror never made: worked out before `mine` is pruned.
        const own = Array.prototype.filter.call(dst.adoptedStyleSheets, (s) => !mine.has(s));
        adopted = next;
        const kept = new Set(next.map((entry) => entry[2]));
        mine.forEach((copy) => { if (!kept.has(copy)) mine.delete(copy); });
        dst.adoptedStyleSheets = next.map((entry) => entry[2]).concat(own);
    }

    function sync() {
        scheduled = false;
        if (stopped) return;
        if (dstWin.closed || !dst.documentElement) { stop(); return; } // the host closed the window first
        let head = dst.head;
        if (!head) {
            head = dst.createElement('head');
            dst.documentElement.insertBefore(head, dst.documentElement.firstChild);
        }
        const nodes = Array.prototype.filter.call(src.querySelectorAll('style, link'), isStyleNode);
        const wanted = nodes.map(cloneFor);
        const live = new Set(nodes);
        clones.forEach((clone, node) => {
            if (live.has(node)) return;
            clones.delete(node);
            if (clone.parentNode) clone.parentNode.removeChild(clone);
        });
        // Place the mirrored nodes, in page order, at the start of the surface head. Nodes already in place are
        // not moved, so a <link> does not reload.
        const wantedSet = new Set(wanted);
        let anchor = head.firstChild;
        wanted.forEach((clone) => {
            while (anchor && anchor.nodeType === 1 && anchor.hasAttribute(MIRROR_ATTR) && !wantedSet.has(anchor)) {
                const stale = anchor;
                anchor = anchor.nextSibling;
                head.removeChild(stale);
            }
            if (clone === anchor) { anchor = anchor.nextSibling; return; }
            head.insertBefore(clone, anchor);
        });
        while (anchor && anchor.nodeType === 1 && anchor.hasAttribute(MIRROR_ATTR) && !wantedSet.has(anchor)) {
            const stale = anchor;
            anchor = anchor.nextSibling;
            head.removeChild(stale);
        }
        // A sheet switched off from script (sheet.disabled) stays off in the surface. Done after placement,
        // because a sheet exists only once its node is in the document (and, for a <link>, loaded).
        nodes.forEach((node, i) => {
            const clone = wanted[i];
            const off = !!(node.sheet && node.sheet.disabled);
            if (clone.sheet && clone.sheet.disabled !== off) clone.sheet.disabled = off;
        });
        syncHtmlAttributes();
        syncAdopted();
    }

    function schedule() {
        if (scheduled || stopped) return;
        scheduled = true;
        Promise.resolve().then(sync);
    }

    // A push or splice on document.adoptedStyleSheets changes the array in place and calls no setter: a cheap
    // identity check each frame catches it.
    function watchAdopted() {
        if (stopped || typeof srcWin.requestAnimationFrame !== 'function') return;
        frame = srcWin.requestAnimationFrame(() => {
            let pageSheets = null;
            try { pageSheets = src.adoptedStyleSheets; } catch (e) { /* not supported */ }
            if (pageSheets && (pageSheets.length !== adopted.length ||
                pageSheets.some((s, i) => !adopted[i] || adopted[i][0] !== s))) schedule();
            watchAdopted();
        });
    }

    function relevant(records) {
        for (let i = 0; i < records.length; i++) {
            const r = records[i];
            if (r.type === 'attributes') {
                const t = r.target;
                if (t.localName === 'style' || t.localName === 'link') return true;
                continue;
            }
            let t = r.target;
            if (t && t.nodeType !== 1) t = t.parentNode; // text inside a <style>
            if (t && t.localName === 'style') return true;
            const lists = [r.addedNodes, r.removedNodes];
            for (let l = 0; l < 2; l++) {
                for (let n = 0; n < lists[l].length; n++) {
                    const node = lists[l][n];
                    if (node.nodeType !== 1) continue;
                    if (node.localName === 'style' || node.localName === 'link') return true;
                    if (node.querySelector && node.querySelector('style, link')) return true;
                }
            }
        }
        return false;
    }

    // Two observers keep the cost low on busy pages: every attribute of <html>, and below it only the
    // structure, text and the attributes that change what a stylesheet node applies.
    const observer = new srcWin.MutationObserver((records) => { if (relevant(records)) schedule(); });
    const htmlObserver = new srcWin.MutationObserver(schedule);
    const onLoad = (event) => { const t = event.target; if (t && t.localName === 'link') schedule(); };
    let unhook = () => {};

    function stop() {
        if (stopped) return;
        stopped = true;
        observer.disconnect();
        htmlObserver.disconnect();
        src.removeEventListener('load', onLoad, true);
        if (frame && typeof srcWin.cancelAnimationFrame === 'function') srcWin.cancelAnimationFrame(frame);
        unhook();
    }

    try {
        observer.observe(src.documentElement, {
            subtree: true, childList: true, characterData: true,
            attributes: true, attributeFilter: ['media', 'href', 'rel', 'disabled', 'title', 'type']
        });
        htmlObserver.observe(src.documentElement, { attributes: true });
        // A <link> that finishes loading changes nothing in the DOM; load events reach the document in capture.
        src.addEventListener('load', onLoad, true);
        unhook = hookPage(srcWin, schedule);
        sync();
        watchAdopted();
    } catch (e) {
        stop(); // never leave observers or hooks behind when the first sync fails
        throw e;
    }
    return stop;
}

module.exports = { mirrorStyles, MIRROR_ATTR };
