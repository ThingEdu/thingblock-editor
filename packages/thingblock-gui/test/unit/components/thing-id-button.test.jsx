import '@testing-library/jest-dom';
import React from 'react';
import {EventEmitter} from 'events';
import userEvent from '@testing-library/user-event';
import {screen, waitFor} from '@testing-library/react';

import ThingIdButton from '../../../src/components/menu-bar/thing-id-button.jsx';
import {DEFAULT_SERVER, NAME_KEY, SERVER_KEY, TOKEN_KEY} from '../../../src/lib/thing-id';
import {renderWithIntl} from '../../helpers/intl-helpers.jsx';

const memoryStore = (initial = {}) => {
    const data = new Map(Object.entries(initial));
    return {
        data,
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
        removeItem: key => void data.delete(key)
    };
};

// The VM's side: who is signed in, as extensions such as Thing IoT see it.
const fakeVm = () => {
    const vm = {events: new EventEmitter(), sessions: []};
    vm.setThingIdSession = session => vm.sessions.push(session);
    return vm;
};

// /v1/me as id.thing.ai.vn answers it: the account behind a token, or 401.
const meServer = accounts => jest.fn((url, init) => {
    const token = init.headers.Authorization.replace('Bearer ', '');
    if (!accounts[token]) return Promise.resolve({status: 401, json: () => Promise.resolve({ok: false})});
    return Promise.resolve({status: 200, json: () => Promise.resolve({ok: true, data: accounts[token]})});
});

const renderButton = props => renderWithIntl(
    <ThingIdButton
        search=""
        {...props}
    />
);

describe('ThingIdButton', () => {
    beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
    afterEach(() => jest.restoreAllMocks());

    test('signing in hands one session to the VM and remembers it', async () => {
        const vm = fakeVm();
        const store = memoryStore();
        const openSignIn = jest.fn(() => Promise.resolve('t-hs01'));
        renderButton({vm, store, openSignIn, fetch: meServer({'t-hs01': {name: 'Minh An', role: 'student'}})});

        await userEvent.click(screen.getByRole('button', {name: 'Sign in to Thing ID'}));

        expect(await screen.findByRole('button', {name: 'Thing ID · Minh An'})).toBeInTheDocument();
        expect(openSignIn).toHaveBeenCalledWith(DEFAULT_SERVER, expect.anything());
        expect(vm.sessions).toEqual([{server: DEFAULT_SERVER, token: 't-hs01', name: 'Minh An', role: 'student'}]);
        expect(store.data.get(TOKEN_KEY)).toBe('t-hs01');
    });

    test('a closed sign-in window leaves everyone signed out', async () => {
        const vm = fakeVm();
        renderButton({vm, store: memoryStore(), openSignIn: () => Promise.resolve(null), fetch: meServer({})});
        await userEvent.click(screen.getByRole('button', {name: 'Sign in to Thing ID'}));
        expect(await screen.findByRole('button', {name: 'Sign in to Thing ID'})).toBeInTheDocument();
        expect(vm.sessions).toEqual([]);
    });

    test('a remembered sign-in comes back on load', async () => {
        const vm = fakeVm();
        const store = memoryStore({[TOKEN_KEY]: 't-hs01', [NAME_KEY]: 'Minh An'});
        renderButton({vm, store, fetch: meServer({'t-hs01': {name: 'Minh An', role: 'student'}})});
        expect(await screen.findByRole('button', {name: 'Thing ID · Minh An'})).toBeInTheDocument();
        expect(vm.sessions[0].token).toBe('t-hs01');
    });

    test('a remembered token the server refuses is forgotten', async () => {
        const vm = fakeVm();
        const store = memoryStore({[TOKEN_KEY]: 'old', [NAME_KEY]: 'Minh An'});
        renderButton({vm, store, fetch: meServer({})});
        await waitFor(() => expect(vm.sessions).toEqual([null]));
        expect(screen.getByRole('button', {name: 'Sign in to Thing ID'})).toBeInTheDocument();
        expect(store.data.has(TOKEN_KEY)).toBe(false);
    });

    test('clicking while signed in signs out everywhere', async () => {
        const vm = fakeVm();
        const store = memoryStore({[TOKEN_KEY]: 't-hs01'});
        renderButton({vm, store, fetch: meServer({'t-hs01': {name: 'Minh An'}})});
        await userEvent.click(await screen.findByRole('button', {name: 'Thing ID · Minh An'}));
        expect(vm.sessions.at(-1)).toBeNull();
        expect(store.data.has(TOKEN_KEY)).toBe(false);
        expect(screen.getByRole('button', {name: 'Sign in to Thing ID'})).toBeInTheDocument();
    });

    test('an extension finding the token expired signs the menu bar out', async () => {
        const vm = fakeVm();
        const store = memoryStore({[TOKEN_KEY]: 't-hs01'});
        renderButton({vm, store, fetch: meServer({'t-hs01': {name: 'Minh An'}})});
        await screen.findByRole('button', {name: 'Thing ID · Minh An'});
        vm.events.emit('THING_ID_SESSION_EXPIRED');
        expect(await screen.findByRole('button', {name: 'Sign in to Thing ID'})).toBeInTheDocument();
        expect(vm.sessions.at(-1)).toBeNull();
    });

    test('?thingIdServer= points the sign-in at a test server and is remembered', async () => {
        const vm = fakeVm();
        const store = memoryStore();
        const openSignIn = jest.fn(() => Promise.resolve('t'));
        renderButton({
            vm,
            store,
            openSignIn,
            search: '?thingIdServer=http://127.0.0.1:4790/',
            fetch: meServer({t: {name: 'A'}})
        });
        await userEvent.click(screen.getByRole('button', {name: 'Sign in to Thing ID'}));
        await screen.findByRole('button', {name: 'Thing ID · A'});
        expect(openSignIn).toHaveBeenCalledWith('http://127.0.0.1:4790', expect.anything());
        expect(vm.sessions[0].server).toBe('http://127.0.0.1:4790');
        expect(store.data.get(SERVER_KEY)).toBe('http://127.0.0.1:4790');
    });
});
