import {test} from 'tap';
import dispatch from '../../src/dispatch/central-dispatch';
import VirtualMachine from '../../src/virtual-machine/index.ts';
import {ThingIotEvent} from '../../src/event/event-name.ts';
import type {MenuItem} from '../../src/extensions/extension.ts';
import {FakeIotProvider, LAMP, PANEL} from '../fixtures/fake-iot-provider.ts';
import {iotProject} from '../fixtures/iot-project.ts';

const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));

const setUp = async (t: any, {provider = new FakeIotProvider(), project = {}} = {}) => {
    const vm = new VirtualMachine();
    vm.runtime.currentStepTime = 1000 / 30;
    let redraws = 0;
    vm.runtime.requestBlocksUpdate = () => {
        redraws++;
    };
    vm.setIotProvider(provider);
    await vm.project.load(iotProject({lamp: 'lamp', button: 'panel#1', ...project}));
    await wait();
    const ext = (dispatch as any).services[(vm.extensionManager as any)._loadedExtensions.get('thingIot')];
    t.teardown(() => {
        vm.runtime.dispose();
        ext.dispose();
    });
    const run = async () => {
        for (let i = 0; i < 4; i++) {
            vm.runtime._step();
            await wait(5);
        }
    };
    const info = () => ext.getInfo();
    const block = (opcode: string) => info().blocks.find((b: any) => b.opcode === opcode);
    const shown = () => info().blocks.filter((b: any) => b !== '---' && !b.hideFromPalette).map((b: any) => b.opcode);
    const text = (menu: MenuItem[]) => menu.map(i => (typeof i === 'string' ? i : `${i.value}=${i.text}`));
    const click = async (id: string) => {
        vm.runtime.toggleScript(id, {stackClick: true});
        await run();
    };
    const emitted = (name: string) => {
        const seen: any[] = [];
        vm.events.on(name, (payload: any) => seen.push(payload));
        return seen;
    };
    return {vm, ext, provider, run, block, shown, text, click, emitted, info, redraws: () => redraws};
};

test('a provider replaces the Thing ID sign-in', async t => {
    const {vm, ext, provider, click} = await setUp(t);
    vm.setThingIdSession({server: 'http://127.0.0.1:9', token: 'x'});
    await wait();
    vm.setThingIdSession(null);
    t.equal(ext._status, 'connected', 'the sign-in is not followed');
    await click('clicked');
    t.same(provider.sent.map(s => [s.id, s.command.action]), [['lamp', 'toggle']]);
    t.equal(ext.status(), '', 'no text about signing in');
    t.equal(ext._pollMs(), 1000);
});

test('the category is "Devices" and keeps its ids', async t => {
    const {info} = await setUp(t);
    t.equal(info().id, 'thingIot');
    t.equal(info().name, 'Devices');
});

test('blocks the provider cannot serve are hidden, kept, and do nothing', async t => {
    const {vm, ext, provider, shown, click} = await setUp(t);
    t.same(shown(), ['turn', 'toggle', 'isOn', 'whenTurned', 'setBrightness', 'setHue']);
    t.ok(vm.runtime.getOpcodeFunction('thingIot_setColor'), 'a hidden block still runs in a saved project');
    const xml = vm.runtime.getBlocksXML().find(c => c.id === 'thingIot')?.xml ?? '';
    t.notMatch(xml, /thingIot_setColor"/);
    await click('colour');
    await ext.setColorTemp({LIGHT: 'lamp', KELVIN: 3000}, {thread: {stackClick: true}});
    t.same(provider.sent, [], 'a picker colour would come out as another colour, so nothing is sent');
    t.equal(ext.isOnline({DEVICE: 'lamp'}), false);
});

test('brightness and hue show only with a device that has them', async t => {
    const provider = new FakeIotProvider();
    provider.list = [PANEL];
    const {shown} = await setUp(t, {provider});
    t.same(shown(), ['turn', 'toggle', 'isOn', 'whenTurned']);
});

test('the colour picker shows once the service takes saturation', async t => {
    const provider = new FakeIotProvider();
    provider.features = {...provider.features, saturation: true};
    const {shown, click} = await setUp(t, {provider});
    t.ok(shown().includes('setColor'));
    await click('colour');
    t.equal(provider.sent.length, 1);
});

test('a student sees a locked, empty category; the project opens and nothing is read or sent', async t => {
    const provider = new FakeIotProvider();
    provider.locked = true;
    const {vm, ext, shown, click, run} = await setUp(t, {provider});
    t.equal(ext._status, 'locked');
    t.same(shown(), []);
    t.ok(vm.runtime.getOpcodeFunction('thingIot_turn'));
    t.ok(vm.runtime.targets[0].blocks.getBlock('first'), 'the blocks are there to read');
    vm.runtime.greenFlag();
    await run();
    await click('clicked');
    t.equal(provider.reads, 0);
    t.same(provider.sent, []);
});

test('unlocking is a new setIotProvider call', async t => {
    const provider = new FakeIotProvider();
    provider.locked = true;
    const {vm, ext} = await setUp(t, {provider});
    provider.locked = false;
    vm.setIotProvider(provider);
    await wait();
    t.equal(ext._status, 'connected');
});

test('a device of another account is "Unknown device", keeps its value and is never replaced', async t => {
    const {vm, ext, provider, text, click, run, redraws} =
        await setUp(t, {project: {lamp: 'stranger', button: 'panel#7'}});
    t.same(text(ext.powerMenu()),
        ['lamp=Lamp', 'panel#1=Panel · left', 'panel#2=Panel · right', 'stranger=Unknown device',
            'panel#7=Unknown device']);
    t.ok(redraws() > 0, 'the blocks are redrawn once the list is read');
    await click('clicked');
    vm.runtime.greenFlag();
    await run();
    t.same(provider.sent, []);
    t.match(vm.project.toJSON(), /"DEVICE":\["stranger"/, 'the saved value is unchanged');
});

test('a list that is not read yet says "Device", not "Unknown device", and is read again', async t => {
    const provider = new FakeIotProvider();
    provider.notReady = true;
    const {ext, text, click} = await setUp(t, {provider});
    t.equal(ext._status, 'unreachable');
    t.ok(text(ext.powerMenu()).includes('lamp=Device'));
    t.ok(text(ext.powerMenu()).includes('=(none)'), 'and never points to a sign-in');
    await click('clicked');
    t.same(provider.sent, []);
    provider.notReady = false;
    await wait(1200);
    t.equal(ext._status, 'connected');
    t.ok(text(ext.powerMenu()).includes('lamp=Lamp'));
});

test('a device without the capability a menu asks for keeps its name', async t => {
    const {ext, text} = await setUp(t, {project: {lamp: 'panel'}});
    t.ok(text(ext.colorMenu()).includes('panel=Panel'));
});

test('stop tells the provider; the green flag arms again after it', async t => {
    const {vm, provider, run} = await setUp(t);
    const before = provider.stops;
    vm.runtime.greenFlag();
    await run();
    t.equal(provider.sent.length, 1, 'greenFlag stops first and then starts');
    vm.runtime.stopAll();
    t.equal(provider.stops, before + 2);
    vm.runtime.toggleScript('first');
    await run();
    t.equal(provider.sent.length, 1);
});

test('loading a project closes the latch', async t => {
    const {vm, ext, provider, run} = await setUp(t);
    vm.runtime.greenFlag();
    await run();
    await vm.project.load(iotProject({lamp: 'lamp'}));
    t.equal(ext._armed, false);
    const sent = provider.sent.length;
    vm.runtime.toggleScript('first');
    await run();
    t.equal(provider.sent.length, sent);
});

test('another account closes the latch and forgets the devices', async t => {
    const {vm, ext, provider, run} = await setUp(t);
    vm.runtime.greenFlag();
    await run();
    const next = new FakeIotProvider();
    next.list = [PANEL];
    vm.setIotProvider(next);
    t.same(ext._devices, [], 'at once, before the new list arrives');
    t.ok(provider.stops > 0, 'the old provider drops what it has queued');
    await wait();
    vm.runtime.toggleScript('first');
    await run();
    t.same(next.sent, []);
});

test('a signed-out provider empties the list and closes the latch', async t => {
    const {vm, ext, provider} = await setUp(t);
    vm.runtime.greenFlag();
    provider.states = () => Promise.reject({status: 401, code: 'signed_out'});
    await ext.pollStates();
    t.equal(ext._status, 'signedOut');
    t.equal(ext._armed, false);
    t.same(ext._devices, []);
});

test('"when … turns" waits for states read after the green flag', async t => {
    const provider = new FakeIotProvider();
    provider.current = {panel: {on: {1: false}}};
    const {vm, ext} = await setUp(t, {provider});
    t.equal(ext.whenTurned({DEVICE: 'panel#1', STATE: 'on'}), false);
    vm.runtime.greenFlag();
    const util = {thread: {stackClick: false}};
    // Switched on before the flag, but the last states read say off.
    provider.current = {panel: {on: {1: true}}};
    t.equal(ext.whenTurned({DEVICE: 'panel#1', STATE: 'on'}, util), false);
    await wait();
    t.equal(ext.whenTurned({DEVICE: 'panel#1', STATE: 'on'}, util), false, 'already on is no change');
});

test('a silent device is reported with a retry; an answer is reported too', async t => {
    const {vm, provider, click, emitted} = await setUp(t);
    const silent = emitted(ThingIotEvent.NO_ANSWER);
    const answered = emitted(ThingIotEvent.ANSWERED);
    provider.answer = () => Promise.reject({status: 504, code: 'NO_ANSWER'});
    await click('clicked');
    t.equal(silent.length, 1);
    t.match(silent[0], {deviceId: 'lamp', name: 'Lamp'});
    provider.answer = null;
    await silent[0].retry();
    t.same(provider.sent[1].options, {retry: true});
    t.same(answered, [{deviceId: 'lamp'}]);
    vm.runtime.stopAll();
    await silent[0].retry();
    t.equal(provider.sent.length, 2, 'stop withdraws the retry');
});

test('dropped and rate-limited commands are silent', async t => {
    const {ext, provider, click, emitted} = await setUp(t);
    const silent = emitted(ThingIotEvent.NO_ANSWER);
    for (const error of [{status: 429, code: 'RATE_LIMITED'}, {status: 409, code: 'DROPPED'}]) {
        provider.answer = () => Promise.reject(error);
        await click('clicked');
    }
    t.equal(provider.sent.length, 2);
    t.same(silent, []);
    t.equal(ext._status, 'connected');
});

test('a command block waits at most 5 s', async t => {
    const {ext, provider, emitted} = await setUp(t);
    const silent = emitted(ThingIotEvent.NO_ANSWER);
    provider.answer = () => new Promise(() => {});
    const started = Date.now();
    await ext.toggle({DEVICE: 'lamp'}, {thread: {stackClick: true}});
    const waited = Date.now() - started;
    t.ok(waited >= 4900 && waited < 6000, `went on after ${waited} ms`);
    t.equal(silent.length, 1);
});

test('the chosen device is what palette blocks start on, and the project is untouched', async t => {
    const {vm, block, redraws} = await setUp(t);
    const saved = vm.project.toJSON();
    const before = redraws();
    vm.setIotDefaultDevice({id: 'panel', element: 2});
    t.equal(block('turn').arguments.DEVICE.defaultValue, 'panel#2');
    t.equal(block('setBrightness').arguments.LIGHT.defaultValue, 'lamp', 'a panel cannot be dimmed');
    vm.setIotDefaultDevice({id: 'nobody'});
    t.equal(block('turn').arguments.DEVICE.defaultValue, LAMP.id);
    t.equal(vm.project.toJSON(), saved);
    t.equal(redraws(), before);
});

test('a service error while connecting is retried, not shown as signed out', async t => {
    const provider = new FakeIotProvider();
    const me = provider.me.bind(provider);
    let failures = 1;
    provider.me = () => (failures-- > 0 ? Promise.reject({status: 503, code: 'UNAVAILABLE'}) : me());
    const {ext} = await setUp(t, {provider});
    t.equal(ext._status, 'unreachable');
    await wait(1200);
    t.equal(ext._status, 'connected');
});

test('a read that began before a command does not overwrite what the command answered', async t => {
    const provider = new FakeIotProvider();
    provider.current = {lamp: {on: {0: false}}};
    const {ext} = await setUp(t, {provider});
    let answerRead: (states: any) => void = () => {};
    provider.states = () => new Promise(resolve => {
        answerRead = resolve;
    });
    const reading = ext.pollStates();
    provider.answer = () => Promise.resolve({on: {0: true}} as any);
    await ext.turn({DEVICE: 'lamp', STATE: 'on'}, {thread: {stackClick: true}});
    answerRead({lamp: {on: {0: false}}});
    await reading;
    t.equal(ext.isOn({DEVICE: 'lamp'}), true);

    provider.states = () => Promise.resolve({lamp: {on: {0: false}}} as any);
    await ext.pollStates();
    t.equal(ext.isOn({DEVICE: 'lamp'}), false, 'a later read counts again');
});
