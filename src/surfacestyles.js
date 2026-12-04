'use strict';

// Style mirroring for portal surfaces (HP9). A surface document starts empty; this keeps the page's styling
// in it, in order and in sync:
//   - every <style> and <link rel="stylesheet"> of the page, wherever it sits, including ones added later;
//   - rules inserted through the CSSOM (insertRule, deleteRule, replace, replaceSync), which is how
//     CSS-in-JS libraries (emotion, styled-components, goober) write in production and which leaves no DOM trace;
//   - document.adoptedStyleSheets (Lit, constructable sheets);
//   - the attributes of <html> (Tailwind's `class="dark"`, `data-theme`, CSS variables in `style`, `dir`, `lang`).
// Mirrored nodes carry data-despia-mirror and sit at the start of the surface <head>, before anything the page
// adds there itself, so a surface's own styles win over the page's at equal specificity.
// Changes are batched into one sync per microtask: a change on the page shows in the surface before the next frame.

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
    if (name === 'style') return true;
    return name === 'link' && /(^|\s)stylesheet(\s|$)/i.test(node.getAttribute('rel') || '');
}

// One page-wide hook on the CSSOM, shared by every mirror of that window.
const cssomHooks = new WeakMap(); // window -> { listeners: Set, restore() }

function hookCssom(win, listener) {
    let hook = cssomHooks.get(win);
    if (!hook) {
        const proto = win.CSSStyleSheet && win.CSSStyleSheet.prototype;
        const listeners = new Set();
        const originals = {};
        const names = ['insertRule', 'deleteRule', 'replace', 'replaceSync', 'addRule', 'removeRule'];
        if (proto) {
            names.forEach((name) => {
                const original = proto[name];
                if (typeof original !== 'function') return;
                originals[name] = original;
                proto[name] = function () {
                    const result = original.apply(this, arguments);
                    listeners.forEach((fn) => fn());
                    if (result && typeof result.then === 'function') result.then(() => listeners.forEach((fn) => fn()), () => {});
                    return result;
                };
            });
        }
        hook = {
            listeners: listeners,
            restore: () => { Object.keys(originals).forEach((name) => { proto[name] = originals[name]; }); }
        };
        cssomHooks.set(win, hook);
    }
    hook.listeners.add(listener);
    return () => {
        hook.listeners.delete(listener);
        if (hook.listeners.size === 0) {
            hook.restore();
            cssomHooks.delete(win);
        }
    };
}

function mirrorStyles(srcWin, dstWin) {
    const src = srcWin.document;
    const dst = dstWin.document;
    const clones = new Map(); // page node -> mirrored node
    let adopted = [];         // [page sheet, text, surface sheet]
    let scheduled = false;
    let stopped = false;

    function cloneFor(node) {
        let clone = clones.get(node);
        if (node.localName === 'link') {
            const href = node.href;
            if (!clone || clone.localName !== 'link' || clone.getAttribute('href') !== href ||
                clone.media !== node.media) {
                clone = dst.createElement('link');
                clone.setAttribute('rel', 'stylesheet');
                clone.setAttribute('href', href); // absolute, so it resolves the same in the surface
                if (node.media) clone.setAttribute('media', node.media);
                if (node.crossOrigin) clone.crossOrigin = node.crossOrigin;
            }
        } else {
            const text = sheetText(node.sheet, node.textContent);
            if (!clone || clone.localName !== 'style') clone = dst.createElement('style');
            if (clone.textContent !== text) clone.textContent = text;
            if (node.media && clone.getAttribute('media') !== node.media) clone.setAttribute('media', node.media);
            else if (!node.media && clone.hasAttribute('media')) clone.removeAttribute('media');
        }
        clone.setAttribute(MIRROR_ATTR, '');
        clones.set(node, clone);
        return clone;
    }

    function syncHtmlAttributes() {
        const from = src.documentElement;
        const to = dst.documentElement;
        if (!from || !to) return;
        for (let i = to.attributes.length - 1; i >= 0; i--) {
            const name = to.attributes[i].name;
            if (KEEP_HTML_ATTRS.indexOf(name) < 0 && !from.hasAttribute(name)) to.removeAttribute(name);
        }
        for (let i = 0; i < from.attributes.length; i++) {
            const a = from.attributes[i];
            if (KEEP_HTML_ATTRS.indexOf(a.name) >= 0) continue;
            if (to.getAttribute(a.name) !== a.value) to.setAttribute(a.name, a.value);
        }
    }

    const mine = new Set(); // surface sheets this mirror made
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
        adopted = next;
        const kept = new Set(next.map((entry) => entry[2]));
        mine.forEach((copy) => { if (!kept.has(copy)) mine.delete(copy); });
        const own = Array.prototype.filter.call(dst.adoptedStyleSheets, (s) => !mine.has(s) && !kept.has(s));
        dst.adoptedStyleSheets = next.map((entry) => entry[2]).concat(own);
    }

    function sync() {
        scheduled = false;
        if (stopped || !dst.documentElement) return;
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
        let anchor = head.firstChild;
        wanted.forEach((clone) => {
            if (clone === anchor) { anchor = anchor.nextSibling; return; }
            head.insertBefore(clone, anchor);
        });
        // Any mirrored node left after the run is stale (from a node the page removed).
        while (anchor && anchor.nodeType === 1 && anchor.hasAttribute(MIRROR_ATTR) && wanted.indexOf(anchor) < 0) {
            const stale = anchor;
            anchor = anchor.nextSibling;
            head.removeChild(stale);
        }
        syncHtmlAttributes();
        syncAdopted();
    }

    function schedule() {
        if (scheduled || stopped) return;
        scheduled = true;
        Promise.resolve().then(sync);
    }

    function relevant(records) {
        for (let i = 0; i < records.length; i++) {
            const r = records[i];
            if (r.type === 'attributes') {
                if (isStyleNode(r.target) || (r.target.localName === 'link' && r.attributeName === 'rel')) return true;
                continue;
            }
            let t = r.target;
            if (t && t.nodeType !== 1) t = t.parentNode; // text inside a <style>
            if (isStyleNode(t)) return true;
            const lists = [r.addedNodes, r.removedNodes];
            for (let l = 0; l < 2; l++) {
                for (let n = 0; n < lists[l].length; n++) {
                    const node = lists[l][n];
                    if (isStyleNode(node)) return true;
                    if (node.nodeType === 1 && node.querySelector && node.querySelector('style, link')) return true;
                }
            }
        }
        return false;
    }

    // Two observers keep the cost low on busy pages: every attribute of <html>, and below it only the
    // structure, text and the few attributes that change what a stylesheet node applies.
    const observer = new srcWin.MutationObserver((records) => { if (relevant(records)) schedule(); });
    observer.observe(src.documentElement, {
        subtree: true, childList: true, characterData: true,
        attributes: true, attributeFilter: ['media', 'href', 'rel', 'disabled']
    });
    const htmlObserver = new srcWin.MutationObserver(schedule);
    htmlObserver.observe(src.documentElement, { attributes: true });
    // A <link> that finishes loading changes nothing in the DOM, but a <style> that @imports does; load events
    // bubble through capture on the document.
    const onLoad = (event) => { if (isStyleNode(event.target)) schedule(); };
    src.addEventListener('load', onLoad, true);
    const unhook = hookCssom(srcWin, schedule);

    sync();

    return function stop() {
        if (stopped) return;
        stopped = true;
        observer.disconnect();
        htmlObserver.disconnect();
        src.removeEventListener('load', onLoad, true);
        unhook();
    };
}

module.exports = { mirrorStyles, MIRROR_ATTR };
