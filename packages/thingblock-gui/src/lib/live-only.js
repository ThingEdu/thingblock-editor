/**
 * Live-only editor: a host that sets `globalThis.__THINGBLOCK_LIVE_ONLY__` (the web build for tablets)
 * has no link helper, so nothing is compiled or uploaded. Blocks run in the editor and drive a ThingBot
 * that already has its live firmware, over Web Bluetooth. The editor then offers no board picker, firmware
 * install or link settings, opens with the ThingBot live blocks, and lists only lessons and examples that need
 * no board.
 */
const LIVE_ONLY = Boolean(globalThis.__THINGBLOCK_LIVE_ONLY__);

/** The extension whose blocks drive a ThingBot over Bluetooth in live mode. */
const LIVE_EXTENSION_ID = 'thingbotTelemetrix';

const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const appleMobile = /iPhone|iPad|iPod/.test(userAgent);

/** The live-only editor on a phone or tablet. */
const TOUCH_WEB = LIVE_ONLY && (
    appleMobile || /Android|ThingEduApp\//.test(userAgent) ||
    Boolean(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
);

/**
 * The live-only editor inside an app's web view (the ThingEdu app, an Android WebView, or an iOS web view,
 * which unlike Safari does not name itself). A web view ignores downloads and has no save dialog.
 */
const WEB_VIEW = LIVE_ONLY && (
    /ThingEduApp\/|; wv\)/.test(userAgent) || (appleMobile && !/Safari\//.test(userAgent))
);

export {LIVE_ONLY, LIVE_EXTENSION_ID, TOUCH_WEB, WEB_VIEW};
