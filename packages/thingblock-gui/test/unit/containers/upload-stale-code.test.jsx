import React from 'react';
import {fireEvent, render} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import configureStore from 'redux-mock-store';

import {Blocks} from '../../../src/containers/blocks.jsx';
import DeviceControls from '../../../src/containers/device-controls.jsx';
import {registerCodeFlush} from '../../../src/lib/code-flush';

// The controls only matter here for what their Upload button sends.
jest.mock('../../../src/components/device-controls/device-controls.jsx', () => {
    const Controls = props => (
        <div>
            <button onClick={props.onUpload}>{'upload'}</button>
            <p>{props.uploadError}</p>
        </div>
    );
    return Controls;
});

// A program is a list of top blocks, each with the blocks stacked under it. Like the Arduino generator,
// the fake emits only the stacks under start blocks and throws on a block it has no generator for.
const HATS = ['event_whenarduinobegin', 'event_whenflagclicked', 'thingIot_whenTurned'];
const block = (type, next) => ({type, getNextBlock: () => next || null});
const chain = block_ => (block_ ? [block_, ...chain(block_.getNextBlock())] : []);
const stack = (...types) => types.reduceRight((next, type) => block(type, next), null);

const generate = workspace => {
    const body = workspace.getTopBlocks()
        .filter(top => HATS.includes(top.type) && !top.type.startsWith('thingIot_'))
        .flatMap(top => chain(top.getNextBlock()))
        .map(({type}) => {
            if (type.startsWith('thingIot_') || type === 'broken') throw new Error(`no generator for ${type}`);
            return `  ${type}();\n`;
        });
    return `void loop() {\n${body.join('')}}\n`;
};

describe('Upload sends the code of the blocks on screen or nothing', () => {
    let program;
    let blocks;
    let vm;
    let unregister;

    const open = (...tops) => {
        program = tops;
        Blocks.prototype.onWorkspaceUpdate.call(blocks, {xml: '<xml/>'});
    };

    const upload = () => {
        const store = configureStore()({
            scratchGui: {
                board: {connectedBoard: {id: 'port', name: 'board'}, selectedDeviceId: 'uno'},
                code: {generatedCode: 'previous();'},
                vmStatus: {running: false},
                vm
            }
        });
        const view = render(
            <Provider store={store}>
                <IntlProvider locale="en">
                    <DeviceControls />
                </IntlProvider>
            </Provider>
        );
        fireEvent.click(view.getByText('upload'));
        return view;
    };

    beforeEach(() => {
        vm = {
            events: {on: jest.fn(), removeListener: jest.fn()},
            devices: {getDeviceList: () => []},
            link: {compile: jest.fn(() => new Promise(() => {}))}
        };
        const workspace = {
            getTopBlocks: () => program,
            getAllBlocks: () => program.flatMap(chain),
            removeChangeListener: jest.fn(),
            addChangeListener: jest.fn(),
            clearUndo: jest.fn()
        };
        blocks = Object.assign(Object.create(Blocks.prototype), {
            getToolboxXML: () => null,
            updateGeneratedCodeDebounced: {cancel: jest.fn()},
            props: {
                selectedDeviceId: 'uno',
                onSetGeneratedCode: jest.fn(),
                vm: {workspace: {editingTarget: null}},
                workspaceMetrics: {targets: {}}
            },
            workspace,
            ScratchBlocks: {
                Events: {disable: jest.fn(), enable: jest.fn()},
                utils: {xml: {textToDom: jest.fn()}},
                clearWorkspaceAndLoadFromXml: jest.fn(),
                arduinoGenerator: {workspaceToCode: generate}
            }
        });
        unregister = registerCodeFlush(() => {
            blocks.updateGeneratedCode();
            return blocks.lastGeneratedCode;
        });
        open(stack('event_whenarduinobegin', 'projectA'));
    });

    afterEach(() => unregister());

    test('sends the current program', () => {
        upload();
        expect(vm.link.compile.mock.calls[0][1]).toContain('projectA();');
    });

    test('sends nothing when the next project fails to generate, and forgets the previous code', () => {
        open(stack('event_whenarduinobegin', 'broken'));
        const view = upload();
        expect(vm.link.compile).not.toHaveBeenCalled();
        expect(blocks.lastGeneratedCode.generatedCode).toBe('');
        view.getByText(/nothing was uploaded/);
    });

    test('sends nothing once every block is deleted', () => {
        program = [];
        const view = upload();
        expect(vm.link.compile).not.toHaveBeenCalled();
        view.getByText(/no program to upload/);
    });

    test('sends nothing when an edit makes generation fail', () => {
        program = [stack('event_whenarduinobegin', 'broken')];
        upload();
        expect(vm.link.compile).not.toHaveBeenCalled();
    });

    test('sends nothing when no workspace can generate the code', () => {
        unregister();
        upload();
        expect(vm.link.compile).not.toHaveBeenCalled();
    });

    test.each([
        ['in the program', [stack('event_whenarduinobegin', 'thingIot_turn')]],
        ['as a hat', [stack('event_whenarduinobegin', 'projectB'), stack('thingIot_whenTurned', 'wait')]],
        ['loose in the workspace', [stack('event_whenarduinobegin', 'projectB'), stack('thingIot_turn')]]
    ])('sends nothing with a device block %s', (_, tops) => {
        program = tops;
        const view = upload();
        expect(vm.link.compile).not.toHaveBeenCalled();
        view.getByText(/Device blocks run on the computer/);
    });
});
