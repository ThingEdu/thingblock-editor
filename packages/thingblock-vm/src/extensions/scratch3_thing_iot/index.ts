import ArgumentType from '../../extension-support/argument-type';
import BlockType from '../../extension-support/block-type';
import formatMessage from 'format-message';
import type {Extension, ExtensionInfo, MenuItem} from '../extension';
import {IotClient, IotError} from './iot-client';
import type {Capability, Command, DeviceState, FetchLike, IotContext, IotDevice, KeyValueStore, Me} from './iot-client';

/** A block argument as Scratch delivers it: a field's string, or a reporter's number. */
type ArgValue = string | number;

export const EXTENSION_ID = 'thingIot';
/** States are read this often while a program runs or a "when" block waits. */
export const STATE_POLL_MS = 2000;
/** And this often otherwise, so that menus and reporters stay roughly current. */
export const IDLE_POLL_MS = 10000;
const DEVICE_REFRESH_MS = 30000;
/** The sign-in window may stay open this long. */
const LOGIN_TIMEOUT_MS = 120000;
const SERVER_PARAM = 'thingIotServer';

// eslint-disable-next-line @stylistic/max-len
const blockIconURI = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0MCA0MCI+PHJlY3Qgd2lkdGg9IjQwIiBoZWlnaHQ9IjQwIiByeD0iOCIgZmlsbD0iIzBlOWY4ZSIvPjxwYXRoIGQ9Ik0yMCA3YTkgOSAwIDAgMC01IDE2LjVWMjdoMTB2LTMuNUE5IDkgMCAwIDAgMjAgN3oiIGZpbGw9IiNmZmQ3NGQiLz48cGF0aCBkPSJNMTYgMzBoOE0xNyAzM2g2IiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PHBhdGggZD0iTTkgMTJhMTQgMTQgMCAwIDEgMy00TTMxIDEyYTE0IDE0IDAgMCAwLTMtNCIgc3Ryb2tlPSIjZmZmIiBzdHJva2Utd2lkdGg9IjIiIGZpbGw9Im5vbmUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPjwvc3ZnPgo=';

const msg = (id: string, def: string, description: string, values?: Record<string, string>) =>
    formatMessage({id: `thingIot.${id}`, default: def, description}, values);

// "id" for a whole device, "id#element" for one channel of a multi-channel switch.
const encodeTarget = (deviceId: string, element?: number): string =>
    (typeof element === 'number' ? `${deviceId}#${element}` : deviceId);

const decodeTarget = (value: ArgValue): {deviceId: string, element?: number} => {
    const [deviceId, element] = String(value).split('#');
    return typeof element === 'string' ? {deviceId, element: Number(element)} : {deviceId};
};

const clamp = (value: ArgValue, min: number, max: number): number => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min;
};

/**
 * '#rrggbb' from the colour picker to hue 0–360 and saturation 0–100; brightness stays a separate block.
 * @param {string} hex - the picker's colour.
 * @returns {{hue: number, saturation: number}} the colour without its brightness.
 */
export const hexToHueSaturation = (hex: ArgValue): {hue: number, saturation: number} => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return {hue: 0, saturation: 0};
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255;
    const g = ((n >> 8) & 255) / 255;
    const b = (n & 255) / 255;
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    let hue = 0;
    if (d > 0) {
        if (max === r) hue = 60 * (((g - b) / d) % 6);
        else if (max === g) hue = 60 * (((b - r) / d) + 2);
        else hue = 60 * (((r - g) / d) + 4);
    }
    if (hue < 0) hue += 360;
    return {hue: Math.round(hue) % 360, saturation: max === 0 ? 0 : Math.round((d / max) * 100)};
};

export type Status = 'signedOut' | 'signingIn' | 'connected' | 'unlinked' | 'unreachable';

/** Opens the ThingEdu sign-in page and resolves to the token it hands back, or null. */
export type OpenLogin = (url: string, serverOrigin: string) => Promise<string | null>;

// The sign-in page posts {type: 'thingiot:token', token} to the window that opened it. A real
// id.thing.ai.vn may settle on a redirect with a code (OAuth with PKCE) instead; only this function changes.
const browserLogin: OpenLogin = (url, serverOrigin) => new Promise(resolve => {
    const win = globalThis.window;
    if (!win?.open) {
        resolve(null);
        return;
    }
    const popup = win.open(url, 'thingiot-login', 'width=440,height=600');
    if (!popup) {
        console.warn('thingIot.login: the sign-in window was blocked; click the block again');
        resolve(null);
        return;
    }
    let done = false;
    let closed: ReturnType<typeof setInterval> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let onMessage: ((event: MessageEvent) => void) | null = null;
    const finish = (token: string | null) => {
        if (done) return;
        done = true;
        if (onMessage) win.removeEventListener('message', onMessage);
        if (closed) clearInterval(closed);
        if (timer) clearTimeout(timer);
        resolve(token);
    };
    onMessage = (event: MessageEvent) => {
        if (event.origin !== serverOrigin) return;
        if (event.data?.type === 'thingiot:token' && typeof event.data.token === 'string') finish(event.data.token);
    };
    win.addEventListener('message', onMessage);
    closed = setInterval(() => {
        if (popup.closed) finish(null);
    }, 500);
    timer = setTimeout(() => finish(null), LOGIN_TIMEOUT_MS);
});

export interface ThingIotOptions {
    fetch?: FetchLike
    store?: KeyValueStore | null
    /** Server base URL; otherwise `?thingIotServer=` of the page, the remembered one, then id.thing.ai.vn. */
    server?: string
    openLogin?: OpenLogin
    /** Whether to restore a remembered sign-in and start polling at once (default true). */
    autoStart?: boolean
}

/**
 * Thing IoT: the smart-home devices of the learner's class as blocks — RGB lights, multi-button switches,
 * outlets. A Live-mode extension: the blocks run in the editor and call id.thing.ai.vn, which holds the
 * device owner's Rogo session; nothing is compiled to a board. A failed command never stops the program,
 * waits at most 3 s, and the stop button leaves devices as they are.
 */
class ThingIotExtension implements Extension {
    runtime;
    _client: IotClient;
    _openLogin: OpenLogin;
    _status: Status = 'signedOut';
    _me: Me | null = null;
    _context: IotContext | null = null;
    _devices: IotDevice[] = [];
    _states: Record<string, DeviceState> = {};
    /** Bumped on every (re)connection, so that polling loops of an earlier one stop. */
    _session = 0;
    _timers: ReturnType<typeof setTimeout>[] = [];
    _disposed = false;
    _signingIn: Promise<void> | null = null;
    /** "when … turns …" hats that have seen their device in the other state. */
    _sawOther = new Set<string>();


    constructor (runtime: any, options: ThingIotOptions = {}) {
        this.runtime = runtime;
        const fetchImpl = options.fetch ?? (globalThis.fetch?.bind(globalThis) as unknown as FetchLike);
        const store = 'store' in options ? (options.store ?? null) : (globalThis.localStorage ?? null);
        this._client = new IotClient(fetchImpl, store, options.server);
        if (!options.server) {
            // A test server picked by the page address, e.g. ?thingIotServer=http://127.0.0.1:4790
            const fromPage = (() => {
                try {
                    return new URLSearchParams(globalThis.location?.search ?? '').get(SERVER_PARAM);
                } catch {
                    return null;
                }
            })();
            if (fromPage && /^https?:\/\//.test(fromPage)) this._client.setServer(fromPage);
        }
        this._openLogin = options.openLogin ?? browserLogin;
        if (options.autoStart !== false && this._client.token) this._connect();
    }

    // ─── Connection ───

    _later (task: () => void, ms: number) {
        if (!this._disposed) this._timers.push(setTimeout(task, ms));
    }

    dispose () {
        this._disposed = true;
        this._session++;
        for (const timer of this._timers) clearTimeout(timer);
        this._timers = [];
    }

    // Reads who is signed in, the class and group in use, then keeps devices and states fresh.
    async _connect () {
        const session = ++this._session;
        try {
            const me = await this._client.me();
            if (session !== this._session) return;
            this._me = me;
            if (me.rogoLinked === false) {
                this._status = 'unlinked';
                return;
            }
            this._context = await this._client.context();
            await this.refreshDevices();
            await this.pollStates();
            if (session !== this._session) return;
            this._status = 'connected';
            this._menusChanged();
        } catch (error) {
            if (session !== this._session) return;
            this._lost(error);
            // Server unreachable while connecting: start over a bit later.
            if (this._status === 'unreachable') this._later(() => this._connect(), STATE_POLL_MS);
            return;
        }
        const poll = async () => {
            if (session !== this._session) return;
            if (this._status === 'connected' || this._status === 'unreachable') await this.pollStates();
            this._later(poll, this._wantsFastPolling() ? STATE_POLL_MS : IDLE_POLL_MS);
        };
        this._later(poll, STATE_POLL_MS);
        const refresh = async () => {
            if (session !== this._session) return;
            if (this._status === 'connected') await this.refreshDevices();
            this._later(refresh, DEVICE_REFRESH_MS);
        };
        this._later(refresh, DEVICE_REFRESH_MS);
    }

    // Menus are listed when the palette is built; ask for a new palette once devices, classes or the
    // sign-in change, or the menus would keep saying "(sign in first)".
    _menusChanged () {
        this.runtime?.requestToolboxExtensionsUpdate?.();
    }

    // Fast while a script runs, or while the project has a "when …" block of this extension waiting.
    _wantsFastPolling (): boolean {
        if ((this.runtime?.threads?.length ?? 0) > 0) return true;
        for (const target of this.runtime?.targets ?? []) {
            const blocks = target?.blocks?._blocks ?? {};
            for (const id in blocks) {
                if (String(blocks[id]?.opcode).startsWith(`${EXTENSION_ID}_when`)) return true;
            }
        }
        return false;
    }

    async refreshDevices () {
        try {
            const devices = await this._client.devices();
            const changed = JSON.stringify(devices) !== JSON.stringify(this._devices);
            this._devices = devices;
            if (changed && this._status === 'connected') this._menusChanged();
        } catch (error) {
            this._lost(error);
        }
    }

    async pollStates () {
        try {
            this._states = await this._client.states();
            if (this._status === 'unreachable') this._status = 'connected';
        } catch (error) {
            this._lost(error);
        }
    }

    // 401: signed out or the token expired. Status 0: the server could not be reached, keep trying.
    _lost (error: unknown) {
        if (!(error instanceof IotError)) return;
        if (error.status === 401) {
            this._session++;
            this._status = 'signedOut';
            this._me = null;
            this._context = null;
            this._devices = [];
            this._states = {};
            this._menusChanged();
        } else if (error.status === 0) {
            this._status = 'unreachable';
        }
    }

    // ─── Blocks: account and class ───

    login () {
        if (this._status === 'connected') return;
        if (this._signingIn) return this._signingIn;
        this._signingIn = (async () => {
            try {
                this._status = 'signingIn';
                const server = this._client.server;
                const origin = globalThis.location?.origin ?? '';
                const token = await this._openLogin(`${server}/login?origin=${encodeURIComponent(origin)}`,
                    new URL(server).origin);
                if (token) {
                    this._client.token = token;
                    await this._connect();
                } else if (this._status === 'signingIn') {
                    this._status = 'signedOut';
                }
            } finally {
                this._signingIn = null;
            }
        })();
        return this._signingIn;
    }

    logout () {
        this._client.token = null;
        this._lost(new IotError(401, 'SIGNED_OUT', 'Signed out'));
    }

    async selectClass (args: {CLASS: ArgValue}) {
        const classId = String(args.CLASS);
        if (!classId || this._status !== 'connected' || classId === this._context?.classId) return;
        await this._changeContext(classId);
    }

    async selectGroup (args: {GROUP: ArgValue}) {
        const groupId = String(args.GROUP);
        const classId = this._context?.classId;
        if (!groupId || !classId || this._status !== 'connected' || groupId === this._context?.groupId) return;
        await this._changeContext(classId, groupId);
    }

    async _changeContext (classId: string, groupId?: string) {
        try {
            this._context = await this._client.selectContext(classId, groupId);
            await this.refreshDevices();
            await this.pollStates();
            this._menusChanged();
        } catch (error) {
            this._lost(error);
            console.warn('thingIot: could not change class or group', error);
        }
    }

    _className (): string {
        const klass = this._context?.classes.find(c => c.id === this._context?.classId);
        const group = klass?.groups.find(g => g.id === this._context?.groupId);
        return [klass?.name, group?.name].filter(Boolean).join(' · ');
    }

    status (): string {
        switch (this._status) {
        case 'connected':
            return msg('status.connected', 'connected: {who} · {where}', 'Signed in; who is the account name, ' +
                'where is "class · group"', {who: this._me?.name ?? '', where: this._className()});
        case 'signingIn':
            return msg('status.signingIn', 'signing in…', 'The sign-in window is open');
        case 'unlinked':
            return msg('status.unlinked', 'this account has no Rogo account linked',
                'Signed in, but no Rogo account is linked at id.thing.ai.vn');
        case 'unreachable':
            return msg('status.unreachable', 'cannot reach the server; check the network', 'Server unreachable');
        default:
            return msg('status.signedOut', 'not signed in: use the sign-in block', 'Status before signing in');
        }
    }

    isOnline (args: {DEVICE: ArgValue}): boolean {
        return this._states[decodeTarget(args.DEVICE).deviceId]?.online === true;
    }

    // ─── Menus (from what was last read, as menus must answer at once) ───

    _hint (): MenuItem[] {
        const text = this._status === 'connected' ?
            msg('menu.none', '(none)', 'Empty menu') :
            msg('menu.signedOut', '(sign in first)', 'Menu before signing in');
        return [{text, value: ''}];
    }

    _deviceMenu (capability: Capability | null, perChannel: boolean): MenuItem[] {
        const items: MenuItem[] = [];
        for (const device of this._devices) {
            if (capability && !device.capabilities.includes(capability)) continue;
            if (perChannel && device.channels.length > 1) {
                for (const channel of device.channels) {
                    const value = encodeTarget(device.id, channel.element);
                    items.push({text: `${device.name} · ${channel.label}`, value});
                }
            } else {
                items.push({text: device.name, value: encodeTarget(device.id)});
            }
        }
        return items.length > 0 ? items : this._hint();
    }

    powerMenu () {
        return this._deviceMenu('power', true);
    }

    deviceMenu () {
        return this._deviceMenu(null, false);
    }

    dimmableMenu () {
        return this._deviceMenu('brightness', false);
    }

    colorMenu () {
        return this._deviceMenu('color', false);
    }

    whiteMenu () {
        return this._deviceMenu('color_temp', false);
    }

    classMenu (): MenuItem[] {
        const items = (this._context?.classes ?? []).map(c => ({text: c.name, value: c.id}));
        return items.length > 0 ? items : this._hint();
    }

    groupMenu (): MenuItem[] {
        const klass = this._context?.classes.find(c => c.id === this._context?.classId);
        const items = (klass?.groups ?? []).map(g => ({text: g.name, value: g.id}));
        return items.length > 0 ? items : this._hint();
    }

    // ─── Blocks: devices ───

    async _send (target: ArgValue, command: Command) {
        const {deviceId} = decodeTarget(target);
        if (!deviceId || this._status !== 'connected') return;
        try {
            const state = await this._client.control(deviceId, command);
            // Shown at once by "is on?" and the reporters, without waiting for the next poll.
            if (state) this._states = {...this._states, [deviceId]: state};
        } catch (error) {
            // Refused, rate-limited, offline or slow: the child's program goes on.
            this._lost(error);
            console.warn(`thingIot: ${command.action} on ${deviceId} failed`, error);
        }
    }

    turn (args: {DEVICE: ArgValue, STATE: ArgValue}) {
        const {element} = decodeTarget(args.DEVICE);
        const on = args.STATE === 'on';
        const command: Command = typeof element === 'number' ? {action: 'power', on, element} : {action: 'power', on};
        return this._send(args.DEVICE, command);
    }

    toggle (args: {DEVICE: ArgValue}) {
        const {element} = decodeTarget(args.DEVICE);
        return this._send(args.DEVICE, typeof element === 'number' ? {action: 'toggle', element} : {action: 'toggle'});
    }

    setBrightness (args: {LIGHT: ArgValue, VALUE: ArgValue}) {
        return this._send(args.LIGHT, {action: 'brightness', value: clamp(args.VALUE, 0, 100)});
    }

    setColor (args: {LIGHT: ArgValue, COLOR: ArgValue}) {
        return this._send(args.LIGHT, {action: 'color', ...hexToHueSaturation(args.COLOR)});
    }

    setHue (args: {LIGHT: ArgValue, HUE: ArgValue}) {
        const hue = ((Math.round(Number(args.HUE) || 0) % 360) + 360) % 360;
        return this._send(args.LIGHT, {action: 'color', hue, saturation: 100});
    }

    setColorTemp (args: {LIGHT: ArgValue, KELVIN: ArgValue}) {
        return this._send(args.LIGHT, {action: 'color_temp', kelvin: clamp(args.KELVIN, 2700, 6500)});
    }

    isOn (args: {DEVICE: ArgValue}): boolean {
        const {deviceId, element} = decodeTarget(args.DEVICE);
        const on = this._states[deviceId]?.on;
        if (!on) return false;
        if (typeof element === 'number') return on[String(element)] === true;
        return Object.values(on).some(Boolean);
    }

    brightnessOf (args: {LIGHT: ArgValue}): number {
        const value = this._states[decodeTarget(args.LIGHT).deviceId]?.brightness;
        return typeof value === 'number' ? value : 0;
    }

    // Fires on a change only: a switch that is already off when the project starts does not count as
    // "turned off". The hat must first have seen the other state.
    whenTurned (args: {DEVICE: ArgValue, STATE: ArgValue}): boolean {
        const {deviceId} = decodeTarget(args.DEVICE);
        if (!this._states[deviceId]?.on) return false;
        const key = `${args.DEVICE}|${args.STATE}`;
        const matches = this.isOn(args) === (args.STATE === 'on');
        if (!matches) this._sawOther.add(key);
        return matches && this._sawOther.has(key);
    }

    // ─── Extension metadata ───

    getInfo (): ExtensionInfo {
        // The first item of a menu as the default: the palette is redrawn only when its blocks change, so
        // this is what turns "(sign in first)" into a real device once the learner is signed in.
        const first = (items: MenuItem[]): string => {
            const item = items[0];
            return typeof item === 'string' ? item : (item?.value ?? '');
        };
        const defaults: Record<string, string> = {
            classes: first(this.classMenu()),
            groups: first(this.groupMenu()),
            devices: first(this.deviceMenu()),
            powerDevices: first(this.powerMenu()),
            dimmable: first(this.dimmableMenu()),
            colorLights: first(this.colorMenu()),
            whiteLights: first(this.whiteMenu())
        };
        const device = (menu: string) => ({type: ArgumentType.STRING, menu, defaultValue: defaults[menu]});
        return {
            id: EXTENSION_ID,
            name: msg('name', 'Thing IoT', 'Name of the Thing IoT extension'),
            blockIconURI,
            color1: '#0e9f8e',
            color2: '#0b8a7b',
            color3: '#08766a',
            blocks: [
                {
                    opcode: 'login',
                    blockType: BlockType.COMMAND,
                    text: msg('login', 'sign in to ThingEdu', 'Open the ThingEdu sign-in window')
                },
                {
                    opcode: 'logout',
                    blockType: BlockType.COMMAND,
                    text: msg('logout', 'sign out of ThingEdu', 'Forget the ThingEdu sign-in')
                },
                {
                    opcode: 'status',
                    blockType: BlockType.REPORTER,
                    text: msg('statusBlock', 'Thing IoT status', 'Reporter: signed in, and to which class')
                },
                {
                    opcode: 'selectClass',
                    blockType: BlockType.COMMAND,
                    text: msg('selectClass', 'use class [CLASS]', 'Pick the class whose devices the blocks control'),
                    arguments: {CLASS: device('classes')}
                },
                {
                    opcode: 'selectGroup',
                    blockType: BlockType.COMMAND,
                    text: msg('selectGroup', 'use group [GROUP]', 'Pick the project group within the class'),
                    arguments: {GROUP: device('groups')}
                },
                {
                    opcode: 'isOnline',
                    blockType: BlockType.BOOLEAN,
                    text: msg('isOnline', '[DEVICE] is online?', 'Whether a device answers'),
                    arguments: {DEVICE: device('devices')}
                },
                '---',
                {
                    opcode: 'turn',
                    blockType: BlockType.COMMAND,
                    text: msg('turn', 'turn [DEVICE] [STATE]', 'Turn a light or a switch button on or off'),
                    arguments: {
                        DEVICE: device('powerDevices'),
                        STATE: {type: ArgumentType.STRING, menu: 'onOff', defaultValue: 'on'}
                    }
                },
                {
                    opcode: 'toggle',
                    blockType: BlockType.COMMAND,
                    text: msg('toggle', 'toggle [DEVICE]', 'Switch a device to its other state'),
                    arguments: {DEVICE: device('powerDevices')}
                },
                {
                    opcode: 'isOn',
                    blockType: BlockType.BOOLEAN,
                    text: msg('isOn', '[DEVICE] is on?', 'Whether a device or button is on'),
                    arguments: {DEVICE: device('powerDevices')}
                },
                {
                    opcode: 'whenTurned',
                    blockType: BlockType.HAT,
                    isEdgeActivated: true,
                    text: msg('whenTurned', 'when [DEVICE] turns [STATE]', 'A device or button changed'),
                    arguments: {
                        DEVICE: device('powerDevices'),
                        STATE: {type: ArgumentType.STRING, menu: 'onOff', defaultValue: 'on'}
                    }
                },
                '---',
                {
                    opcode: 'setBrightness',
                    blockType: BlockType.COMMAND,
                    text: msg('setBrightness', 'set brightness of [LIGHT] to [VALUE] %', 'Dim a light'),
                    arguments: {LIGHT: device('dimmable'), VALUE: {type: ArgumentType.NUMBER, defaultValue: 50}}
                },
                {
                    opcode: 'setColor',
                    blockType: BlockType.COMMAND,
                    text: msg('setColor', 'set color of [LIGHT] to [COLOR]', 'Colour a light with the picker'),
                    arguments: {
                        LIGHT: device('colorLights'),
                        COLOR: {type: ArgumentType.COLOR, defaultValue: '#ff0000'}
                    }
                },
                {
                    opcode: 'setHue',
                    blockType: BlockType.COMMAND,
                    text: msg('setHue', 'set color of [LIGHT] to hue [HUE]', 'Colour a light by a number 0–360'),
                    arguments: {LIGHT: device('colorLights'), HUE: {type: ArgumentType.NUMBER, defaultValue: 120}}
                },
                {
                    opcode: 'setColorTemp',
                    blockType: BlockType.COMMAND,
                    text: msg('setColorTemp', 'set white of [LIGHT] to [KELVIN] K',
                        'Warm (2700 K) to cool (6500 K) white'),
                    arguments: {LIGHT: device('whiteLights'), KELVIN: {type: ArgumentType.NUMBER, defaultValue: 4000}}
                },
                {
                    opcode: 'brightnessOf',
                    blockType: BlockType.REPORTER,
                    text: msg('brightnessOf', 'brightness of [LIGHT]', 'A light\'s brightness 0–100'),
                    arguments: {LIGHT: device('dimmable')}
                }
            ],
            menus: {
                classes: {acceptReporters: false, items: 'classMenu'},
                groups: {acceptReporters: false, items: 'groupMenu'},
                devices: {acceptReporters: false, items: 'deviceMenu'},
                powerDevices: {acceptReporters: false, items: 'powerMenu'},
                dimmable: {acceptReporters: false, items: 'dimmableMenu'},
                colorLights: {acceptReporters: false, items: 'colorMenu'},
                whiteLights: {acceptReporters: false, items: 'whiteMenu'},
                onOff: {
                    acceptReporters: false,
                    items: [
                        {text: msg('state.on', 'on', 'Power on'), value: 'on'},
                        {text: msg('state.off', 'off', 'Power off'), value: 'off'}
                    ]
                }
            }
        };
    }
}

export default ThingIotExtension;
