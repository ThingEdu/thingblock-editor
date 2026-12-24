import {test} from 'tap';
import dispatch from '../../src/dispatch/central-dispatch';
import VirtualMachine from '../../src/virtual-machine/index.ts';
import {iotProject} from '../fixtures/iot-project.ts';
import {FakeIotProvider} from '../fixtures/fake-iot-provider.ts';

// A click on a block is one person's go-ahead: it ends when the latch closes, also for a loop it started.

const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));

// "forever: toggle the lamp" and "stop all", both only ever run by a click.
const project = () => {
    const json = JSON.parse(iotProject({lamp: 'lamp', button: 'panel#1'}));
    const blocks = json.targets[0].blocks;
    const block = (opcode: string, rest: object) => ({
        opcode, next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: false, ...rest
    });
    blocks.loop = block('control_forever', {topLevel: true, x: 0, y: 0, inputs: {SUBSTACK: [2, 'body']}});
    blocks.body = block('thingIot_toggle', {parent: 'loop', fields: {DEVICE: ['lamp']}});
    blocks.halt = block('control_stop', {topLevel: true, x: 0, y: 0, fields: {STOP_OPTION: ['all']}});
    return JSON.stringify(json);
};

const setUp = async (t: any) => {
    const provider = new FakeIotProvider();
    const vm = new VirtualMachine();
    vm.runtime.currentStepTime = 1000 / 30;
    vm.setIotProvider(provider);
    await vm.project.load(project());
    await wait();
    t.teardown(() => {
        vm.runtime.dispose();
        vm.setIotProvider(null);
        const service = (vm.extensionManager as any)._loadedExtensions.get('thingIot');
        (dispatch as any).services[service].dispose();
    });
    const run = async (steps = 6) => {
        for (let i = 0; i < steps; i++) {
            vm.runtime._step();
            await wait(5);
        }
    };
    const click = (id: string) => vm.runtime.toggleScript(id, {stackClick: true});
    return {vm, provider, run, click};
};

test('a clicked loop commands nothing of the next account', async t => {
    const {vm, provider, run, click} = await setUp(t);
    click('loop');
    await run();
    t.ok(provider.sent.length > 0, 'the loop runs for the person who clicked it');

    const other = new FakeIotProvider();
    vm.setIotProvider(other);
    await wait();
    await run();
    t.equal(other.sent.length, 0);

    click('body');
    await run(2);
    t.equal(other.sent.length, 1, 'a new click is the new account\'s own go-ahead');
});

test('a clicked loop commands nothing after the account is locked and unlocked', async t => {
    const {vm, provider, run, click} = await setUp(t);
    click('loop');
    await run();
    provider.locked = true;
    vm.setIotProvider(provider);
    await run();
    provider.locked = false;
    vm.setIotProvider(provider);
    await wait();
    const sent = provider.sent.length;
    await run();
    t.equal(provider.sent.length, sent);
});

test('"stop all" lets no command of a clicked loop through', async t => {
    const {provider, run, click} = await setUp(t);
    click('halt');
    click('loop');
    await run();
    t.equal(provider.sent.length, 0);
});
