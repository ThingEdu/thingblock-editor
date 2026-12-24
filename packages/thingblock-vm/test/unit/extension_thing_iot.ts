import {test} from 'tap';
import {EventEmitter} from 'events';
import type {AddressInfo} from 'net';
import ThingIotExtension, {hexToHueSaturation} from '../../src/extensions/scratch3_thing_iot/index.ts';
import {IotClient} from '../../src/extensions/scratch3_thing_iot/iot-client.ts';
import type {FetchLike} from '../../src/extensions/scratch3_thing_iot/iot-client.ts';
import type {MenuItem} from '../../src/extensions/extension.ts';
import type {ThingIdSession} from '../../src/engine/runtime.ts';
import {RuntimeEvent, ThingIdEvent} from '../../src/event/event-name.ts';
import VirtualMachine from '../../src/virtual-machine/index.ts';

// The blocks talk real HTTP to the mock id.thing.ai.vn that the demo uses (scripts/thing-iot-mock),
// so the tests check the same contract the mock serves.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {createMockServer} = require('../../../../scripts/thing-iot-mock/mock.cjs');

const startServer = async () => {
    const {server, mock} = createMockServer({latencyMs: 0});
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return {base, mock, close: () => new Promise(resolve => server.close(resolve))};
};

const httpFetch = globalThis.fetch.bind(globalThis) as unknown as FetchLike;

// What the menu bar's "Sign in to Thing ID" ends with: a token from the server.
const tokenFor = async (base: string, username: string) => {
    const reply = await fetch(`${base}/v1/auth/login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({username, password: '123'})
    }).then(r => r.json());
    return reply.data.token as string;
};

// The part of the runtime the extension uses, with the menu bar's side of the Thing ID session.
const makeRuntime = () => {
    const runtime = {
        events: new EventEmitter(),
        threads: [],
        targets: [],
        thingIdSession: null as ThingIdSession | null,
        paletteUpdates: 0,
        expired: 0,
        requestToolboxExtensionsUpdate () {
            this.paletteUpdates++;
        },
        // As VirtualMachine.setThingIdSession does.
        setSession (session: ThingIdSession | null) {
            this.thingIdSession = session;
            this.events.emit(ThingIdEvent.SESSION, session);
        }
    };
    runtime.events.on(ThingIdEvent.SESSION_EXPIRED, () => {
        runtime.expired++;
    });
    return runtime;
};

// Resolves once the extension has finished (re)reading the account, devices and states.
const settle = () => new Promise(resolve => setTimeout(resolve, 60));

const makeExtension = (fetchImpl: FetchLike = httpFetch) => {
    const runtime = makeRuntime();
    const ext = new ThingIotExtension(runtime, {fetch: fetchImpl});
    // Signs in from the menu bar.
    const signIn = async (base: string, username = 'hs01') => {
        runtime.setSession({server: base, token: await tokenFor(base, username), name: username});
        await settle();
        // As the green flag does.
        runtime.events.emit(RuntimeEvent.PROJECT_START);
        await settle();
    };
    return {ext, runtime, signIn};
};

const values = (menu: MenuItem[]) => menu.map(item => (typeof item === 'string' ? item : item.value));

const sim = async (base: string, path: string, body: unknown) => {
    await fetch(`${base}${path}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
};

const deviceState = async (base: string, id: string) => {
    const reply = await fetch(`${base}/sim/state`).then(r => r.json());
    return reply.data.states[id];
};

test('before signing in, menus point to the menu bar and commands do nothing', async t => {
    let calls = 0;
    const {ext} = makeExtension(async () => {
        calls++;
        throw new Error('no network expected');
    });
    t.match(ext.status(), /not signed in/);
    t.same(values(ext.powerMenu()), ['']);
    await ext.turn({DEVICE: 'den-rgb-1', STATE: 'on'});
    t.equal(calls, 0, 'no request without a Thing ID session');
    ext.dispose();
});

test('signing in from the menu bar shows the class, the group and its devices', async t => {
    const server = await startServer();
    const {ext, runtime, signIn} = makeExtension();
    await signIn(server.base);
    t.equal(ext._status, 'connected');
    t.match(ext.status(), /Minh An · Lớp Maker 6A · Nhóm Đèn thông minh/);
    t.ok(runtime.paletteUpdates > 0, 'the palette is rebuilt with the device menus');
    const turn = ext.getInfo().blocks?.find(b => b !== '---' && b.opcode === 'turn');
    t.equal(turn !== '---' && turn?.arguments?.DEVICE.defaultValue, 'den-rgb-1',
        'blocks in the palette start on a real device, so the palette changes after signing in');
    t.same(values(ext.powerMenu()), ['den-rgb-1', 'cong-tac-2#1', 'cong-tac-2#2'],
        'a two-button switch lists each button');
    t.same(values(ext.colorMenu()), ['den-rgb-1'], 'only the RGB light takes a colour');
    t.same(values(ext.classMenu()), ['lop-6a']);
    t.same(values(ext.groupMenu()), ['nhom-den', 'nhom-cong-tac']);
    t.equal(ext.isOnline({DEVICE: 'den-rgb-1'}), true);
    ext.dispose();
    await server.close();
});

test('an extension added after signing in uses that sign-in at once', async t => {
    const server = await startServer();
    const runtime = makeRuntime();
    runtime.thingIdSession = {server: server.base, token: await tokenFor(server.base, 'hs01')};
    const ext = new ThingIotExtension(runtime, {fetch: httpFetch});
    await settle();
    t.equal(ext._status, 'connected');
    ext.dispose();
    await server.close();
});

test('signing out in the menu bar empties the menus and stops commands', async t => {
    const server = await startServer();
    const {ext, runtime, signIn} = makeExtension();
    await signIn(server.base);
    runtime.setSession(null);
    t.equal(ext._status, 'signedOut');
    t.same(values(ext.powerMenu()), ['']);
    await ext.turn({DEVICE: 'den-rgb-1', STATE: 'on'});
    t.equal((await deviceState(server.base, 'den-rgb-1')).on['0'], false, 'no command after signing out');
    ext.dispose();
    await server.close();
});

test('switching account in the menu bar switches the devices', async t => {
    const server = await startServer();
    const {ext, signIn} = makeExtension();
    await signIn(server.base, 'hs01');
    await signIn(server.base, 'hs09');
    t.match(ext.status(), /Gia Huy · Lớp Maker 7B/);
    t.same(values(ext.powerMenu()), ['den-7b']);
    ext.dispose();
    await server.close();
});

test('light blocks drive the RGB light', async t => {
    const server = await startServer();
    const {ext, signIn} = makeExtension();
    await signIn(server.base);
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
    const {ext, signIn} = makeExtension();
    await signIn(server.base);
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
    const {ext, signIn} = makeExtension();
    await signIn(server.base);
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
    const {ext, signIn} = makeExtension();
    await signIn(server.base);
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
    const {ext, signIn} = makeExtension();
    await signIn(server.base, 'hs09');
    t.same(values(ext.powerMenu()), ['den-7b']);
    await ext.turn({DEVICE: 'den-rgb-1', STATE: 'on'});
    t.equal((await deviceState(server.base, 'den-rgb-1')).on['0'], false, 'command refused');
    t.equal(ext._status, 'connected', 'a refused command does not stop anything');
    ext.dispose();
    await server.close();
});

test('changing group changes the devices', async t => {
    const server = await startServer();
    const {ext, signIn} = makeExtension();
    await signIn(server.base);
    await ext.selectGroup({GROUP: 'nhom-cong-tac'});
    t.same(values(ext.powerMenu()), ['cong-tac-2#1', 'cong-tac-2#2']);
    t.match(ext.status(), /Nhóm Công tắc/);
    ext.dispose();
    await server.close();
});

test('commands beyond 5 per second are dropped without stopping the program', async t => {
    const server = await startServer();
    const {ext, signIn} = makeExtension();
    await signIn(server.base);
    for (let i = 0; i < 6; i++) await ext.toggle({DEVICE: 'cong-tac-2#1'});
    // 5 toggles reach the switch, the 6th is refused: odd count → on.
    t.equal((await deviceState(server.base, 'cong-tac-2')).on['1'], true);
    t.equal(ext._status, 'connected');
    ext.dispose();
    await server.close();
});

test('an unplugged device reports offline and refuses commands', async t => {
    const server = await startServer();
    const {ext, signIn} = makeExtension();
    await signIn(server.base);
    await sim(server.base, '/sim/online', {deviceId: 'den-rgb-1', online: false});
    await ext.pollStates();
    t.equal(ext.isOnline({DEVICE: 'den-rgb-1'}), false);
    await ext.turn({DEVICE: 'den-rgb-1', STATE: 'on'});
    t.equal((await deviceState(server.base, 'den-rgb-1')).on['0'], false);
    ext.dispose();
    await server.close();
});

test('a token the server no longer accepts asks the menu bar to sign out', async t => {
    const server = await startServer();
    const {ext, runtime, signIn} = makeExtension();
    await signIn(server.base);
    runtime.thingIdSession = {server: server.base, token: 'expired'};
    const before = runtime.paletteUpdates;
    await ext.pollStates();
    t.equal(ext._status, 'signedOut');
    t.equal(runtime.expired, 1, 'the menu bar is told the sign-in expired');
    t.ok(runtime.paletteUpdates > before, 'the palette goes back to "sign in at the top"');
    t.same(values(ext.powerMenu()), ['']);
    ext.dispose();
    await server.close();
});

test('an unreachable server is reported, not thrown', async t => {
    const runtime = makeRuntime();
    runtime.thingIdSession = {server: 'http://127.0.0.1:9', token: 'x'};
    const ext = new ThingIotExtension(runtime, {
        fetch: async () => {
            throw new TypeError('fetch failed');
        }
    });
    await settle();
    t.equal(ext._status, 'unreachable');
    t.match(ext.status(), /cannot reach/);
    t.equal(runtime.expired, 0, 'a network failure is not a sign-out');
    ext.dispose();
});

test('a command waits at most 3 s', async t => {
    const client = new IotClient(() => new Promise(() => {}), () => ({server: 'http://127.0.0.1:9', token: 'x'}));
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

test('every block has its function, every menu exists, and no block signs in', async t => {
    const {ext} = makeExtension();
    const info = ext.getInfo();
    const record = ext as unknown as Record<string, unknown>;
    const opcodes: string[] = [];
    for (const block of info.blocks ?? []) {
        if (block === '---') continue;
        opcodes.push(block.opcode as string);
        t.type(record[block.opcode as string], 'function', block.opcode);
        for (const arg of Object.values(block.arguments ?? {})) {
            if (arg.menu) t.ok(info.menus?.[arg.menu], `${block.opcode} menu ${arg.menu}`);
        }
    }
    for (const [name, menu] of Object.entries(info.menus ?? {})) {
        if (typeof menu.items === 'string') t.type(record[menu.items], 'function', `menu ${name}`);
    }
    t.notOk(opcodes.some(op => /login|logout/i.test(op)), 'signing in happens in the menu bar, not in a program');
    ext.dispose();
});

test('the VM hands the menu bar\'s sign-in to extensions', async t => {
    const vm = new VirtualMachine();
    const seen: (ThingIdSession | null)[] = [];
    vm.events.on(ThingIdEvent.SESSION, (session: ThingIdSession | null) => seen.push(session));
    const session = {server: 'https://id.thing.ai.vn', token: 't', name: 'Minh An'};
    vm.setThingIdSession(session);
    t.same(vm.runtime.thingIdSession, session);
    vm.setThingIdSession(null);
    t.equal(vm.runtime.thingIdSession, null);
    t.same(seen, [session, null]);
});
