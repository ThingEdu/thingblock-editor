/**
 * The Thing ID sign-in (id.thing.ai.vn) shared by the whole editor: one account for saving projects
 * (later) and for extensions that reach the learner's devices, such as Thing IoT. The menu bar owns it
 * and hands it to the VM with `vm.setThingIdSession`.
 *
 * How ThingBlock gets the token is not settled with id.thing.ai.vn yet. Here the sign-in page opens in a
 * window and posts `{type: 'thingiot:token', token}` back, as `scripts/thing-iot-mock` does; a redirect
 * with OAuth + PKCE (web) or a deep link (desktop) would replace `openSignIn` only.
 */

export const DEFAULT_SERVER = 'https://id.thing.ai.vn';
export const SERVER_KEY = 'thingId.server';
export const TOKEN_KEY = 'thingId.token';
export const NAME_KEY = 'thingId.name';
/** `?thingIdServer=http://127.0.0.1:4790` points the editor at a test server and remembers it. */
export const SERVER_PARAM = 'thingIdServer';
const SIGN_IN_TIMEOUT_MS = 120000;

const read = (store, key) => {
    try {
        return store?.getItem(key) ?? null;
    } catch {
        return null;
    }
};

const write = (store, key, value) => {
    try {
        if (value) store?.setItem(key, value);
        else store?.removeItem(key);
    } catch {
        // Storage can be unavailable (private window): the learner signs in again next time.
    }
};

/**
 * @param {string} search - the page's query string.
 * @param {Storage} store - where the server is remembered.
 * @returns {string} base URL of the Thing ID server, without a trailing slash.
 */
export const resolveServer = (search, store) => {
    let fromPage = null;
    try {
        fromPage = new URLSearchParams(search || '').get(SERVER_PARAM);
    } catch {
        fromPage = null;
    }
    if (fromPage && /^https?:\/\//.test(fromPage)) {
        const server = fromPage.replace(/\/+$/, '');
        write(store, SERVER_KEY, server);
        return server;
    }
    return (read(store, SERVER_KEY) || DEFAULT_SERVER).replace(/\/+$/, '');
};

/**
 * @param {Storage} store - where the sign-in is remembered.
 * @returns {{token: string, name: (string|null)}|null} the remembered sign-in, if any.
 */
export const readSignIn = store => {
    const token = read(store, TOKEN_KEY);
    return token ? {token, name: read(store, NAME_KEY)} : null;
};

export const saveSignIn = (store, token, name) => {
    write(store, TOKEN_KEY, token);
    write(store, NAME_KEY, name);
};

export const clearSignIn = store => saveSignIn(store, null, null);

/**
 * Asks the server who the token belongs to.
 * @param {string} server - base URL.
 * @param {string} token - the sign-in token.
 * @param {Function} fetchImpl - fetch.
 * @returns {Promise<{status: ('ok'|'expired'|'unreachable'), user?: object}>} who, or why not.
 */
export const fetchMe = async (server, token, fetchImpl) => {
    let response;
    try {
        response = await fetchImpl(`${server}/v1/me`, {headers: {Authorization: `Bearer ${token}`}});
    } catch {
        return {status: 'unreachable'};
    }
    if (response.status === 401) return {status: 'expired'};
    const reply = await response.json().catch(() => null);
    if (response.status !== 200 || !reply?.ok) return {status: 'unreachable'};
    return {status: 'ok', user: reply.data};
};

/**
 * Opens the Thing ID sign-in page; resolves to the token it posts back, or null when the window is
 * closed, blocked or left open too long. Call it from a click, or the browser blocks the window.
 * @param {string} server - base URL.
 * @param {Window} win - the editor's window.
 * @returns {Promise<string|null>} the token.
 */
export const openSignIn = (server, win) => new Promise(resolve => {
    const popup = win.open(`${server}/login?origin=${encodeURIComponent(win.location.origin)}`,
        'thing-id-sign-in', 'width=440,height=600');
    if (!popup) {
        resolve(null);
        return;
    }
    const serverOrigin = new URL(server).origin;
    let done = false;
    let closedTimer = null;
    let giveUpTimer = null;
    let onMessage = null;
    const finish = token => {
        if (done) return;
        done = true;
        win.removeEventListener('message', onMessage);
        clearInterval(closedTimer);
        clearTimeout(giveUpTimer);
        resolve(token);
    };
    onMessage = event => {
        if (event.origin !== serverOrigin) return;
        if (event.data?.type === 'thingiot:token' && typeof event.data.token === 'string') finish(event.data.token);
    };
    win.addEventListener('message', onMessage);
    closedTimer = setInterval(() => {
        if (popup.closed) finish(null);
    }, 500);
    giveUpTimer = setTimeout(() => finish(null), SIGN_IN_TIMEOUT_MS);
});
