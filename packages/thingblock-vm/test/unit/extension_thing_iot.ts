import {test} from 'tap';
import type {AddressInfo} from 'net';
import ThingIotExtension, {hexToHueSaturation} from '../../src/extensions/scratch3_thing_iot/index.ts';
import {IotClient, TOKEN_KEY} from '../../src/extensions/scratch3_thing_iot/iot-client.ts';
import type {FetchLike, KeyValueStore} from '../../src/extensions/scratch3_thing_iot/iot-client.ts';
import type {MenuItem} from '../../src/extensions/extension.ts';

// The blocks talk real HTTP to the mock id.thing.ai.vn that the demo uses (scripts/thing-iot-mock),
// so the tests check the same contract the mock serves.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {createMockServer} = require('../../../../scripts/thing-iot-mock/mock.cjs');

const memoryStore = (): KeyValueStore & {data: Map<string, string>} => {
    const data = new Map<string, string>();
    return {
        data,
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
        removeItem: key => void data.delete(key)
    };
};

const startServer = async () => {
    const {server, mock} = createMockServer({latencyMs: 0});
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return {base, mock, close: () => new Promise(resolve => server.close(resolve))};
};

const httpFetch = globalThis.fetch.bind(globalThis) as unknown as FetchLike;

// The sign-in window, played by posting the account to the mock's sign-in endpoint.
const loginAs = (base: string, username: string) => async () => {
    const reply = await fetch(`${base}/v1/auth/login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({username, password: '123'})
    }).then(r => r.json());
    return reply.ok ? reply.data.token as string : null;
};

const makeExtension = (base: string, username = 'hs01', fetchImpl: FetchLike = httpFetch) => {
    const store = memoryStore();
    const runtime = {
        threads: [],
        targets: [],
        paletteUpdates: 0,
        requestToolboxExtensionsUpdate () {
            this.paletteUpdates++;
        }
    };
    const ext = new ThingIotExtension(runtime, {
        fetch: fetchImpl,
        store,
        server: base,
        openLogin: loginAs(base, username),
        autoStart: false
    });
    return {ext, store, runtime};
};

const values = (menu: MenuItem[]) => menu.map(item => (typeof item === 'string' ? item : item.value));

const sim = async (base: string, path: string, body: unknown) => {
    await fetch(`${base}${path}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
};

const deviceState = async (base: string, id: string) => {
    const reply = await fetch(`${base}/sim/state`).then(r => r.json());
    return reply.data.states[id];
};

test('before signing in, menus ask to sign in and commands do nothing', async t => {
    let calls = 0;
    const {ext} = makeExtension('http://127.0.0.1:9', 'hs01', async () => {
        calls++;
        throw new Error('no network expected');
    });
    t.match(ext.status(), /not signed in/);
    t.same(values(ext.powerMenu()), ['']);
    await ext.turn({DEVICE: 'den-rgb-1', STATE: 'on'});
    t.equal(calls, 0, 'no request without a token');
    ext.dispose();
});

test('signing in shows the class, the group and its devices', async t => {
    const server = await startServer();
    const {ext, store, runtime} = makeExtension(server.base);
    await ext.login();
    t.equal(ext._status, 'connected');
    t.ok(runtime.paletteUpdates > 0, 'the palette is rebuilt with the device menus');
    const turn = ext.getInfo().blocks?.find(b => b !== '---' && b.opcode === 'turn');
    t.equal(turn !== '---' && turn?.arguments?.DEVICE.defaultValue, 'den-rgb-1',
        'blocks in the palette start on a real device, so the palette changes after signing in');
    t.match(ext.status(), /Minh An · Lớp Maker 6A · Nhóm Đèn thông minh/);
    t.ok(store.data.get(TOKEN_KEY), 'token remembered');
    t.same(values(ext.powerMenu()), ['den-rgb-1', 'cong-tac-2#1', 'cong-tac-2#2'],
        'a two-button switch lists each button');
    t.same(values(ext.colorMenu()), ['den-rgb-1'], 'only the RGB light takes a colour');
    t.same(values(ext.classMenu()), ['lop-6a']);
    t.same(values(ext.groupMenu()), ['nhom-den', 'nhom-cong-tac']);
    t.equal(ext.isOnline({DEVICE: 'den-rgb-1'}), true);
    ext.dispose();
    await server.close();
});

test('light blocks drive the RGB light', async t => {
    const server = await startServer();
    const {ext} = makeExtension(server.base);
    await ext.login();
    await ext.turn({DEVICE: 'den-rgb-1', STATE: 'on'});
    t.equal(ext.isOn({DEVICE: 'den-rgb-1'}), true, 'known at once, before the next poll');
    await ext.setColor({LIGHT: 'den-rgb-1', COLOR: '#00ff00'});
    let light = await deviceState(server.base, 'den-rgb-1');
    t.same([light.on['0'], light.mode, light.hue, light.saturation], [true, 'color', 120, 100]);
    await ext.setBrightness({LIGHT: 'den-rgb-1', VALUE: 150});
    t.equal(ext.brightnessOf({LIGHT: 'den-rgb-1'}), 100, 'brightness is kept within 0–100');
    await ext.setColorTemp({LIGHT: 'den-rgb-1', KELVIN: 9000});
    light = await deviceState(server.base, 'den-rgb-1');
    t.same([light.mode, light.kelvin], ['white', 6500], 'white is kept within 2700–6500 K');
    await ext.setHue({LIGHT: 'den-rgb-1', HUE: -30});
    light = await deviceState(server.base, 'den-rgb-1');
    t.same([light.mode, light.hue], ['color', 330]);
    ext.dispose();
    await server.close();
});

test('switch blocks drive one button at a time', async t => {
    const server = await startServer();
    const {ext} = makeExtension(server.base);
    await ext.login();
    await ext.turn({DEVICE: 'cong-tac-2#2', STATE: 'on'});
    let sw = await deviceState(server.base, 'cong-tac-2');
    t.same(sw.on, {1: false, 2: true});
    t.equal(ext.isOn({DEVICE: 'cong-tac-2#1'}), false);
    t.equal(ext.isOn({DEVICE: 'cong-tac-2#2'}), true);
    await ext.toggle({DEVICE: 'cong-tac-2#2'});
    sw = await deviceState(server.base, 'cong-tac-2');
    t.same(sw.on, {1: false, 2: false});
    ext.dispose();
    await server.close();
});

test('"when … turns on" sees a button pressed by hand', async t => {
    const server = await startServer();
    const {ext} = makeExtension(server.base);
    await ext.login();
    t.equal(ext.whenTurned({DEVICE: 'cong-tac-2#1', STATE: 'on'}), false);
    await sim(server.base, '/sim/press', {deviceId: 'cong-tac-2', element: 1});
    t.equal(ext.whenTurned({DEVICE: 'cong-tac-2#1', STATE: 'on'}), false, 'not before the next poll');
    await ext.pollStates();
    t.equal(ext.whenTurned({DEVICE: 'cong-tac-2#1', STATE: 'on'}), true);
    t.equal(ext.whenTurned({DEVICE: 'cong-tac-2#1', STATE: 'off'}), false);
    ext.dispose();
    await server.close();
});

test('"when … turns off" does not fire for a switch that was already off', async t => {
    const server = await startServer();
    const {ext} = makeExtension(server.base);
    await ext.login();
    t.equal(ext.whenTurned({DEVICE: 'cong-tac-2#1', STATE: 'off'}), false, 'off from the start is no change');
    await sim(server.base, '/sim/press', {deviceId: 'cong-tac-2', element: 1});
    await ext.pollStates();
    t.equal(ext.whenTurned({DEVICE: 'cong-tac-2#1', STATE: 'off'}), false, 'now on');
    await sim(server.base, '/sim/press', {deviceId: 'cong-tac-2', element: 1});
    await ext.pollStates();
    t.equal(ext.whenTurned({DEVICE: 'cong-tac-2#1', STATE: 'off'}), true, 'turned off');
    ext.dispose();
    await server.close();
});

test('a learner of another class cannot see or drive this class\'s devices', async t => {
    const server = await startServer();
    const {ext} = makeExtension(server.base, 'hs09');
    await ext.login();
    t.same(values(ext.powerMenu()), ['den-7b']);
    await ext.turn({DEVICE: 'den-rgb-1', STATE: 'on'});
    t.equal((await deviceState(server.base, 'den-rgb-1')).on['0'], false, 'command refused');
    t.equal(ext._status, 'connected', 'a refused command does not stop anything');
    ext.dispose();
    await server.close();
});

test('changing group changes the devices', async t => {
    const server = await startServer();
    const {ext} = makeExtension(server.base);
    await ext.login();
    await ext.selectGroup({GROUP: 'nhom-cong-tac'});
    t.same(values(ext.powerMenu()), ['cong-tac-2#1', 'cong-tac-2#2']);
    t.match(ext.status(), /Nhóm Công tắc/);
    ext.dispose();
    await server.close();
});

test('commands beyond 5 per second are dropped without stopping the program', async t => {
    const server = await startServer();
    const {ext} = makeExtension(server.base);
    await ext.login();
    for (let i = 0; i < 6; i++) await ext.toggle({DEVICE: 'cong-tac-2#1'});
    // 5 toggles reach the switch, the 6th is refused: odd count → on.
    t.equal((await deviceState(server.base, 'cong-tac-2')).on['1'], true);
    t.equal(ext._status, 'connected');
    ext.dispose();
    await server.close();
});

test('an unplugged device reports offline and refuses commands', async t => {
    const server = await startServer();
    const {ext} = makeExtension(server.base);
    await ext.login();
    await sim(server.base, '/sim/online', {deviceId: 'den-rgb-1', online: false});
    await ext.pollStates();
    t.equal(ext.isOnline({DEVICE: 'den-rgb-1'}), false);
    await ext.turn({DEVICE: 'den-rgb-1', STATE: 'on'});
    t.equal((await deviceState(server.base, 'den-rgb-1')).on['0'], false);
    ext.dispose();
    await server.close();
});

test('a token the server no longer accepts signs the learner out', async t => {
    const server = await startServer();
    const {ext, store, runtime} = makeExtension(server.base);
    await ext.login();
    store.data.set(TOKEN_KEY, 'expired');
    const before = runtime.paletteUpdates;
    await ext.pollStates();
    t.ok(runtime.paletteUpdates > before, 'the palette goes back to "sign in first"');
    t.equal(ext._status, 'signedOut');
    t.equal(store.data.has(TOKEN_KEY), false, 'the bad token is forgotten');
    t.same(values(ext.powerMenu()), ['']);
    ext.dispose();
    await server.close();
});

test('a remembered sign-in is restored on load', async t => {
    const server = await startServer();
    const first = makeExtension(server.base);
    await first.ext.login();
    first.ext.dispose();
    const store = first.store;
    const ext = new ThingIotExtension({threads: [], targets: []}, {fetch: httpFetch, store, server: server.base});
    await new Promise(resolve => setTimeout(resolve, 100));
    t.equal(ext._status, 'connected');
    ext.dispose();
    await server.close();
});

test('a closed sign-in window leaves the learner signed out', async t => {
    const store = memoryStore();
    const ext = new ThingIotExtension({threads: [], targets: []}, {
        fetch: httpFetch, store, server: 'http://127.0.0.1:9', openLogin: async () => null, autoStart: false
    });
    await ext.login();
    t.equal(ext._status, 'signedOut');
    ext.dispose();
});

test('an unreachable server is reported, not thrown', async t => {
    const store = memoryStore();
    store.setItem(TOKEN_KEY, 'x');
    const ext = new ThingIotExtension({threads: [], targets: []}, {
        fetch: async () => {
            throw new TypeError('fetch failed');
        },
        store,
        server: 'http://127.0.0.1:9',
        autoStart: false
    });
    await ext._connect();
    t.equal(ext._status, 'unreachable');
    t.match(ext.status(), /cannot reach/);
    ext.dispose();
});

test('a command waits at most 3 s', async t => {
    const store = memoryStore();
    store.setItem(TOKEN_KEY, 'x');
    const client = new IotClient(() => new Promise(() => {}), store, 'http://127.0.0.1:9');
    const started = Date.now();
    await t.rejects(client.control('den-rgb-1', {action: 'toggle'}), {code: 'TIMEOUT'});
    const waited = Date.now() - started;
    t.ok(waited >= 2900 && waited < 4000, `gave up after ${waited} ms`);
});

test('picker colours become hue and saturation', async t => {
    t.same(hexToHueSaturation('#ff0000'), {hue: 0, saturation: 100});
    t.same(hexToHueSaturation('#00ff00'), {hue: 120, saturation: 100});
    t.same(hexToHueSaturation('#0000ff'), {hue: 240, saturation: 100});
    t.same(hexToHueSaturation('#ff8080'), {hue: 0, saturation: 50});
    t.same(hexToHueSaturation('#ffffff'), {hue: 0, saturation: 0});
    t.same(hexToHueSaturation('nonsense'), {hue: 0, saturation: 0});
});

test('every block has its function and every menu exists', async t => {
    const {ext} = makeExtension('http://127.0.0.1:9');
    const info = ext.getInfo();
    const record = ext as unknown as Record<string, unknown>;
    for (const block of info.blocks ?? []) {
        if (block === '---') continue;
        t.type(record[block.opcode as string], 'function', block.opcode);
        for (const arg of Object.values(block.arguments ?? {})) {
            if (arg.menu) t.ok(info.menus?.[arg.menu], `${block.opcode} menu ${arg.menu}`);
        }
    }
    for (const [name, menu] of Object.entries(info.menus ?? {})) {
        if (typeof menu.items === 'string') t.type(record[menu.items], 'function', `menu ${name}`);
    }
    ext.dispose();
});
