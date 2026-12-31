const IOS_WEB_VIEW = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) ' +
    'AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IOS_SAFARI = `${IOS_WEB_VIEW} Version/27.0 Safari/604.1`;
const ANDROID_WEB_VIEW = 'Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';

const flags = (userAgent, liveOnly = true) => {
    const spy = jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    globalThis.__THINGBLOCK_LIVE_ONLY__ = liveOnly;
    let loaded;
    jest.isolateModules(() => {
        loaded = require('../../../src/lib/live-only');
    });
    spy.mockRestore();
    delete globalThis.__THINGBLOCK_LIVE_ONLY__;
    return {touch: loaded.TOUCH_WEB, webView: loaded.WEB_VIEW};
};

test.each([
    ['iOS web view', IOS_WEB_VIEW, true, true],
    ['iOS Safari', IOS_SAFARI, true, false],
    ['ThingEdu app', `${IOS_SAFARI} ThingEduApp/1.0.1`, true, true],
    ['Android web view', ANDROID_WEB_VIEW, true, true],
    ['Android Chrome', ANDROID_CHROME, true, false],
    ['desktop browser', DESKTOP, false, false]
])('%s', (name, userAgent, touch, webView) => {
    expect(flags(userAgent)).toEqual({touch, webView});
});

test('the desktop app and other hosts that are not live-only get neither', () => {
    expect(flags(ANDROID_WEB_VIEW, false)).toEqual({touch: false, webView: false});
});
