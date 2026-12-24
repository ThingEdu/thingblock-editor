import {test} from 'tap';
import type {AddressInfo} from 'net';
import dispatch from '../../src/dispatch/central-dispatch';
import VirtualMachine from '../../src/virtual-machine/index.ts';
import {iotProject} from '../fixtures/iot-project.ts';

// The editor's one run button reads "Stop" while the VM reports a running project, so a waiting "when …" hat
// must not count as running before the green flag, and must be stoppable after it.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {createMockServer} = require('../../../../scripts/thing-iot-mock/mock.cjs');

const wait = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms));

const setUp = async (t: any) => {
    const {server} = createMockServer({latencyMs: 0});
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (path: string, body: unknown) => fetch(`${base}${path}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)
    }).then(r => r.json());
    const {data} = await post('/v1/auth/login', {username: 'hs01', password: '123'});

    const vm = new VirtualMachine();
    vm.runtime.currentStepTime = 1000 / 30;
    let running = false;
    vm.events.on('PROJECT_RUN_START', () => {
        running = true;
    });
    vm.events.on('PROJECT_RUN_STOP', () => {
        running = false;
    });
    await vm.project.load(iotProject());
    vm.setThingIdSession({server: base, token: data.token});
    await wait();

    const extension = () => {
        const service = (vm.extensionManager as any)._loadedExtensions.get('thingIot');
        return (dispatch as any).services[service];
    };
    t.teardown(async () => {
        vm.runtime.dispose();
        extension().dispose();
        vm.setThingIdSession(null);
        await new Promise(resolve => server.close(resolve));
    });

    const run = async () => {
        for (let i = 0; i < 4; i++) {
            vm.runtime._step();
            await wait(20);
        }
    };
    const lamp = async () => (await fetch(`${base}/sim/state`).then(r => r.json())).data.states['den-rgb-1'].on['0'];
    const press = () => post('/sim/press', {deviceId: 'cong-tac-2', element: 1});
    const poll = () => extension().pollStates();
    const removeHat = () => vm.runtime.targets[0].blocks.deleteBlock('hat');
    return {vm, run, lamp, press, poll, removeHat, running: () => running};
};

test('a "when …" block alone does not report a running project', async t => {
    const {run, running} = await setUp(t);
    await run();
    t.equal(running(), false);
});

test('a waiting "when …" block keeps the project running from the green flag until stop', async t => {
    const {vm, run, lamp, press, poll, running} = await setUp(t);
    vm.runtime.greenFlag();
    await run();
    await run();
    t.equal(await lamp(), true, 'the green flag script ran');
    t.equal(running(), true, 'the hat still listens, so it can be stopped');

    vm.runtime.toggleScript('clicked', {stackClick: true});
    await run();
    await poll();
    await run();
    await press();
    await poll();
    await run();
    t.equal(await lamp(), true, 'the hat answered the switch');

    vm.runtime.stopAll();
    await run();
    t.equal(running(), false);
});

test('without a "when …" block the run ends with its scripts', async t => {
    const {vm, run, removeHat, running} = await setUp(t);
    vm.runtime.greenFlag();
    await run();
    t.equal(running(), true);
    removeHat();
    await run();
    t.equal(running(), false);
});

test('signing out ends the listening', async t => {
    const {vm, run, running} = await setUp(t);
    vm.runtime.greenFlag();
    await run();
    vm.setThingIdSession(null);
    await run();
    t.equal(running(), false);
});

// The editor keeps the flag's latch open after its scripts end, so a "when …" block built afterwards must not
// show as running, nor answer, until the flag is clicked again.
test('a "when …" block built after the flag\'s scripts ended waits for the next flag', async t => {
    const {vm, run, lamp, press, poll, running} = await setUp(t);
    const {blocks} = vm.runtime.targets[0];
    const then = blocks.getBlock('then');
    // The child is not yet under the hat
    blocks.getBlock('hat').next = null;
    vm.runtime.greenFlag();
    await run();
    await run();
    t.equal(running(), false, 'the green flag script ran and ended');

    blocks.getBlock('hat').next = then.id;
    await run();
    t.equal(running(), false, 'the button still reads Run');

    vm.runtime.toggleScript('clicked', {stackClick: true});
    await run();
    await poll();
    await run();
    await press();
    await poll();
    await run();
    t.equal(await lamp(), false, 'the block did not command the lamp');
    t.equal(running(), false);

    vm.runtime.greenFlag();
    await run();
    await run();
    t.equal(running(), true, 'the next flag makes it listen');
});
