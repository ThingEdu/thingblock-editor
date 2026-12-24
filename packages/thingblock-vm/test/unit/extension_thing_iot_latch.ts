import {test} from 'tap';
import type {AddressInfo} from 'net';
import dispatch from '../../src/dispatch/central-dispatch';
import VirtualMachine from '../../src/virtual-machine/index.ts';
import {iotProject} from '../fixtures/iot-project.ts';

// Real devices move only after the green flag or a click on a block. These tests run a saved project in the VM
// against the mock server of scripts/thing-iot-mock.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {createMockServer} = require('../../../../scripts/thing-iot-mock/mock.cjs');

const wait = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms));

const setUp = async (t: any) => {
    const {server} = createMockServer({latencyMs: 0});
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (path: string, body: unknown, headers = {}) => fetch(`${base}${path}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', ...headers},
        body: JSON.stringify(body)
    }).then(r => r.json());
    const {data} = await post('/v1/auth/login', {username: 'hs01', password: '123'});

    const vm = new VirtualMachine();
    vm.runtime.currentStepTime = 1000 / 30;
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

    const lamp = async () => (await fetch(`${base}/sim/state`).then(r => r.json())).data.states['den-rgb-1'].on['0'];
    const press = () => post('/sim/press', {deviceId: 'cong-tac-2', element: 1});
    // Lets the extension read the states, then runs the VM long enough for hats and commands.
    const run = async () => {
        for (let i = 0; i < 4; i++) {
            vm.runtime._step();
            await wait(20);
        }
    };
    // The next scheduled poll, without waiting for its timer.
    const poll = async () => {
        await extension().pollStates();
    };
    return {vm, lamp, press, run, poll};
};

test('"when … turns" does not run before the green flag', async t => {
    const {lamp, press, run, poll} = await setUp(t);
    await run();
    await press();
    await poll();
    await run();
    t.equal(await lamp(), false, 'opening a project moves nothing, even when somebody presses the switch');
});

test('"when … turns" runs after the green flag and not after stop', async t => {
    const {vm, lamp, press, run, poll} = await setUp(t);
    vm.runtime.greenFlag();
    await run();
    t.equal(await lamp(), true, 'the green flag script drives the lamp');
    vm.runtime.toggleScript('clicked', {stackClick: true});
    await run();
    t.equal(await lamp(), false);
    await poll();
    await run();
    await press();
    await poll();
    await run();
    t.equal(await lamp(), true, 'the switch turns the lamp on while the project runs');

    vm.runtime.stopAll();
    vm.runtime.toggleScript('clicked', {stackClick: true});
    await run();
    t.equal(await lamp(), false, 'a click on a block still works after stop');
    await press();
    await poll();
    await run();
    await press();
    await poll();
    await run();
    t.equal(await lamp(), false, 'the switch moves nothing after stop');
});

test('a script started without the flag or a click sends nothing', async t => {
    const {vm, lamp, run} = await setUp(t);
    vm.runtime.toggleScript('first');
    await run();
    t.equal(await lamp(), false);
    vm.runtime.toggleScript('clicked', {stackClick: true});
    await run();
    t.equal(await lamp(), true, 'clicking the block is allowed');
});
