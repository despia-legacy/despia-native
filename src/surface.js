'use strict';

const { mirrorStyles } = require('./surfacestyles');

// Portal surfaces: despia.surface.open(options) -> Promise<DespiaSurface>.
// A surface is a same-origin blank child window that the app shows in a native host. The page keeps all
// state and draws into surface.document. The app provides only the message channel used here:
//   iOS:     window.webkit.messageHandlers.despiaSurface (postMessage returns a Promise)
//   Android: window.__despiaSurfaceNative (JSON strings, replies matched by `call`)
// Without either channel, open rejects with code "unsupported".
const SURFACE_CODES = ['bad_options', 'unsupported', 'forbidden_frame', 'forbidden_origin', 'claim_failed', 'limit_reached'];

function surfaceError(code, cause) {
    const known = SURFACE_CODES.indexOf(code) >= 0 ? code : 'claim_failed';
    const error = new Error('despia.surface: ' + known);
    error.code = known;
    if (cause) error.cause = cause;
    return error;
}

function badSurfaceOptions(o) {
    if (!o || typeof o !== 'object') return true;
    if (o.host !== 'sheet' && o.host !== 'drawer' && o.host !== 'slot') return true;
    if (o.host === 'slot' && !o.target) return true;
    // An unknown value is refused whatever the host; a known one the host does not use is passed on and ignored by the app.
    if (o.detent !== undefined && o.detent !== 'half' && o.detent !== 'full') return true;
    if (o.edge !== undefined && o.edge !== 'start' && o.edge !== 'end') return true;
    if (o.styles !== undefined && typeof o.styles !== 'boolean') return true;
    return o.layer !== undefined && !(Number.isInteger(o.layer) && o.layer >= 0);
}

// The slot id of a mounted despia element: despia-ui-slot (it wins over its data- alias), and despia-ui-state
// "mounted" while the native view is there. Empty or null for anything else.
function slotOf(el) {
    if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function' || el.isConnected === false) return null;
    if (el.getAttribute('despia-ui-state') !== 'mounted') return null;
    let id = el.getAttribute('despia-ui-slot');
    if (id === null) id = el.getAttribute('data-despia-ui-slot');
    return id;
}

function surfaceChannel(w) {
    const ios = w.webkit && w.webkit.messageHandlers && w.webkit.messageHandlers.despiaSurface;
    const android = w.__despiaSurfaceNative;
    const calls = {};
    let next = 0;
    if (!ios && android) {
        android.onmessage = (event) => {
            const reply = JSON.parse(event.data);
            const call = calls[reply.call];
            if (!call) return;
            delete calls[reply.call];
            if (reply.ok) call.resolve({});
            else call.reject(surfaceError(reply.code));
        };
    }
    function send(action, args) {
        const message = Object.assign({ action: action }, args);
        if (ios) return ios.postMessage(message).catch((e) => { throw surfaceError(e && e.message, e); });
        return new Promise((resolve, reject) => {
            message.call = String(++next);
            calls[message.call] = { resolve: resolve, reject: reject };
            android.postMessage(JSON.stringify(message));
        });
    }
    return {
        platform: ios ? 'ios' : android ? 'android' : 'web',
        page: w.document ? w : null,
        send: send,
        openWindow: (url, target) => w.open(url, target),
        // Whether a window opened now would carry a tap; undefined where the engine cannot tell.
        userActivation: () => {
            const activation = w.navigator && w.navigator.userActivation;
            return activation ? !!activation.isActive : undefined;
        },
        random: () => Array.from(w.crypto.getRandomValues(new Uint8Array(16)),
            (b) => (256 + b).toString(16).slice(1)).join(''),
        whenClosed: (id) => send('surface.watch', { id: id })
    };
}

function makeSurface(env, id, host, win, styles) {
    const surface = new EventTarget();
    let closed = false;
    // The page's styles follow it into the surface unless the page opts out with styles: false (HP9).
    let stopStyles = () => {};
    if (styles !== false && env.page) {
        try { stopStyles = mirrorStyles(env.page, win); } catch (e) { /* a surface without the page's styles still works */ }
    }
    function gone(tellNative) {
        if (closed) return;
        closed = true;
        stopStyles();
        if (tellNative) env.send('surface.close', { id: id }).catch(() => {});
        try { win.close(); } catch (e) { /* the window is already gone */ }
        surface.dispatchEvent(new Event('close'));
    }
    Object.defineProperties(surface, {
        id: { value: id, enumerable: true },
        host: { value: host, enumerable: true },
        window: { value: win, enumerable: true },
        document: { value: win.document, enumerable: true },
        close: { value: () => gone(true) }
    });
    env.whenClosed(id).then(() => gone(false), () => {});
    return surface;
}

async function openOneSurface(env, options) {
    // Read when this open's turn comes: the element may have been released while it waited in the queue.
    const slot = options.host === 'slot' ? slotOf(options.target) : null;
    if (options.host === 'slot' && !slot) throw surfaceError('bad_options');
    const id = env.random();
    const token = env.random();
    const args = { id: id, token: token, host: options.host };
    if (options.detent !== undefined) args.detent = options.detent;
    if (options.edge !== undefined) args.edge = options.edge;
    if (slot) args.slot = slot;
    if (options.layer !== undefined) args.layer = options.layer;
    // Android: the app only learns whether a window carries a tap, so it is told what this open will carry.
    // Left out where the engine has no navigator.userActivation: the app then takes the next window.
    const tap = env.platform === 'android' ? env.userActivation() : undefined;
    if (typeof tap === 'boolean') args.gesture = tap;
    try {
        await env.send('surface.expect', args);
    } catch (e) {
        throw surfaceError(e && e.code, e); // nothing is armed: window.open is never called
    }
    let win = null;
    try {
        // Nothing may be awaited between the reply above and this call. On iOS the app has already opened the
        // window and this finds it by name; on Android this call opens it.
        win = env.openWindow('', env.platform === 'ios' ? 'despia-surface-' + id : '_blank');
        if (!win) throw surfaceError('claim_failed');
        win.document.documentElement.dataset.despiaSurface = token;
        await env.send('surface.confirm', { id: id });
    } catch (e) {
        try { if (win) win.close(); } catch (ignored) { /* refused windows may already be closed */ }
        env.send('surface.close', { id: id }).catch(() => {}); // disarm
        if (env.platform === 'android' && surfaceError(e && e.code).code === 'claim_failed') {
            console.warn('despia.surface: claim failed. On Android a window.open from another script or frame that runs ' +
                'between surface.open and its own window takes the claim; that window is destroyed, never shown.');
        }
        throw surfaceError(e && e.code, e);
    }
    return makeSurface(env, id, options.host, win, options.styles);
}

// The channel is looked up at the first open, so importing the package touches nothing (server rendering).
let surfaceEnv = null;
let surfaceQueue = Promise.resolve(); // at most one open is pending at a time

function open(options) {
    if (badSurfaceOptions(options)) return Promise.reject(surfaceError('bad_options'));
    if (!surfaceEnv) {
        const env = surfaceChannel(typeof window !== 'undefined' ? window : {});
        if (env.platform === 'web') return Promise.reject(surfaceError('unsupported'));
        surfaceEnv = env; // one reply listener per page
    }
    const env = surfaceEnv;
    const run = surfaceQueue.then(() => openOneSurface(env, options));
    surfaceQueue = run.catch(() => {}); // a failure does not block the queue
    return run;
}

const surfaceApi = { open: open };

// Up to 1.1, despia.surface read window.surface. A page that has that variable keeps reading it (deprecated).
const noticed = {};

function notice(kind, text) {
    if (noticed[kind]) return;
    noticed[kind] = true;
    console.warn('despia-native: ' + text);
}

// Adds a hidden `open` to the page's value, so the same object serves the old read and despia.surface.open.
function carryOpen(value) {
    try {
        if ('open' in value) return value.open === open;
        Object.defineProperty(value, 'open', { value: open, writable: true, configurable: true });
        return true;
    } catch (e) {
        return false; // a primitive or null, a value that takes no new property, or another origin's window
    }
}

function readSurface() {
    if (typeof window === 'undefined' || !('surface' in window)) return surfaceApi;
    const value = window.surface;
    if (value === undefined || value === surfaceApi) return surfaceApi;
    if (carryOpen(value)) {
        notice('alias', 'reading window.surface through despia.surface is deprecated; ' +
            "use window.surface or despia.legacy.variable('surface').");
    } else {
        notice('collision', 'despia.surface still reads window.surface (deprecated), so despia.surface.open ' +
            'is not available on this page. Rename window.surface to use it.');
    }
    return value;
}

module.exports = { readSurface };
