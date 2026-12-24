import ArgumentType from '../../extension-support/argument-type';
import BlockType from '../../extension-support/block-type';
import formatMessage from 'format-message';
import type BlockUtility from '../../engine/block-utility';
import type {Extension, ExtensionInfo, MenuItem} from '../extension';
import {RuntimeEvent, ThingIdEvent, ThingIotEvent} from '../../event/event-name';
import type {ThingIdSession} from '../../engine/runtime';
import {IotClient, IotError} from './iot-client';
import type {Capability, Command, DeviceState, FetchLike, IotContext, IotDevice, Me} from './iot-client';
import type {ControlOptions, IotProvider} from './iot-provider';

/** A block argument as Scratch delivers it: a field's string, or a reporter's number. */
type ArgValue = string | number;

export const EXTENSION_ID = 'thingIot';
/** States are read this often while a program runs or a "when" block waits. */
export const STATE_POLL_MS = 2000;
/** The same for a host's provider, which answers from the same machine. */
export const HOSTED_POLL_MS = 1000;
/** A command block waits at most this long, then the program goes on. */
export const BLOCK_WAIT_MS = 5000;
/** And this often otherwise, so that menus and reporters stay roughly current. */
export const IDLE_POLL_MS = 10000;
const DEVICE_REFRESH_MS = 30000;

/** The blocks that list their device in each menu, and the argument holding it. */
const MENU_USERS = {
    devices: {argument: 'DEVICE', opcodes: ['isOnline']},
    powerDevices: {argument: 'DEVICE', opcodes: ['turn', 'toggle', 'isOn', 'whenTurned']},
    dimmable: {argument: 'LIGHT', opcodes: ['setBrightness', 'brightnessOf']},
    colorLights: {argument: 'LIGHT', opcodes: ['setColor', 'setHue']},
    whiteLights: {argument: 'LIGHT', opcodes: ['setColorTemp']}
};

// Rejects like a silent device when the provider takes too long.
const withDeadline = <T>(work: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new IotError(504, 'NO_ANSWER', 'No answer in time')), BLOCK_WAIT_MS);
    });
    return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
};

const isDropped = ({status, code}: Partial<IotError>) => status === 429 || code === 'DROPPED';

const isSilent = ({status, code}: Partial<IotError>) =>
    status === 504 || code === 'NO_ANSWER' || code === 'TIMEOUT' || code === 'DEVICE_OFFLINE';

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

export type Status = 'signedOut' | 'connected' | 'unlinked' | 'unreachable' | 'locked';

export interface ThingIotOptions {
    fetch?: FetchLike
}

/**
 * Devices ("Thiết bị"): the lights, switches and outlets of a class as blocks. A Live-mode extension: the blocks
 * run in the editor and reach devices through a provider. The built-in one calls id.thing.ai.vn and follows the
 * Thing ID sign-in of the menu bar (runtime.thingIdSession and ThingIdEvent); a host may give its own with
 * `vm.setIotProvider`, and then the sign-in is not used. Nothing is compiled to a board.
 *
 * Real devices are only commanded after the green flag, or by a click on a block: until then, and again after
 * stop, a new project or another account, commands are dropped and "when …" hats stay false. A failed command
 * never stops the program, and stopping leaves devices as they are.
 */
class ThingIotExtension implements Extension {
    runtime;
    _client: IotClient;
    _status: Status = 'signedOut';
    _me: Me | null = null;
    _context: IotContext | null = null;
    _devices: IotDevice[] = [];
    _states: Record<string, DeviceState> = {};
    /** The device list has been read, so a device missing from it is unknown. */
    _listLoaded = false;
    /** Bumped on every (re)connection, so that polling and answers of an earlier one are ignored. */
    _generation = 0;
    /** The green flag was clicked and nothing stopped the project since. */
    _armed = false;
    /** Since the last green flag its scripts ended with no "when …" block waiting: such blocks stay quiet. */
    _runOver = false;
    /** Threads alive when the latch last closed: a click no longer allows them. */
    _revoked = new WeakSet<object>();
    /** Bumped on every green flag and stop. */
    _run = 0;
    /** The run the states were last read in: "when …" hats wait for states of the current one. */
    _statesRun = 0;
    _pollTimer: ReturnType<typeof setTimeout> | undefined;
    _refreshTimer: ReturnType<typeof setTimeout> | undefined;
    _retryTimer: ReturnType<typeof setTimeout> | undefined;
    _disposed = false;
    /** What device labels on the workspace were last drawn from. */
    _labels = '';
    /** How often each device has been commanded, so that a read begun before a command is not believed. */
    _commands: Record<string, number> = {};
    /** "when … turns …" hats that have seen their device in the other state. */
    _sawOther = new Set<string>();


    constructor (runtime: any, options: ThingIotOptions = {}) {
        this.runtime = runtime;
        const fetchImpl = options.fetch ?? (globalThis.fetch?.bind(globalThis) as unknown as FetchLike);
        this._client = new IotClient(fetchImpl, () => this._session());
        this._onSession = this._onSession.bind(this);
        this._onProvider = this._onProvider.bind(this);
        this._onProjectStart = this._onProjectStart.bind(this);
        this._onStop = this._onStop.bind(this);
        this._menusChanged = this._menusChanged.bind(this);
        this._isListening = this._isListening.bind(this);
        runtime?.runHolds?.add(this._isListening);
        this._listeners().forEach(([name, listener]) => runtime?.events?.on?.(name, listener));
        if (runtime?.iotProvider || this._session()) this._connect();
    }

    _listeners (): [string, (...args: any[]) => void][] {
        return [
            [ThingIdEvent.SESSION, this._onSession],
            [ThingIotEvent.PROVIDER, this._onProvider],
            [ThingIotEvent.DEFAULT_DEVICE, this._menusChanged],
            [RuntimeEvent.PROJECT_START, this._onProjectStart],
            [RuntimeEvent.PROJECT_STOP_ALL, this._onStop]
        ];
    }

    _session (): ThingIdSession | null {
        return this.runtime?.thingIdSession ?? null;
    }

    /** Devices come from the host's provider instead of id.thing.ai.vn. */
    _hosted (): boolean {
        return Boolean(this.runtime?.iotProvider);
    }

    _provider (): IotProvider {
        return this.runtime?.iotProvider ?? this._client;
    }

    // The menu bar signed in, switched account or signed out.
    _onSession (session: ThingIdSession | null) {
        if (this._disposed || this._hosted()) return;
        this._disarm();
        if (session) {
            this._connect();
        } else {
            this._signOut();
        }
    }

    // The host gave another provider, or the same one for another account.
    _onProvider () {
        if (this._disposed) return;
        this._disarm();
        if (this._hosted() || this._session()) {
            this._connect();
        } else {
            this._signOut();
        }
    }

    _onProjectStart () {
        this._armed = true;
        this._runOver = false;
        this._run++;
        this._sawOther.clear();
        // The states at hand may be up to IDLE_POLL_MS old.
        if (this._status === 'connected' || this._status === 'unreachable') this._poll();
    }

    _onStop () {
        this._disarm();
        this._run++;
        this._sawOther.clear();
        this._provider().stop?.();
    }

    // Closes the latch. A loop the user clicked goes on running after a stop or another account, so the go-ahead
    // of the click ends here too: it takes a new click.
    _disarm () {
        this._armed = false;
        for (const thread of this.runtime?.threads ?? []) this._revoked.add(thread);
    }

    // After the green flag a "when …" script waits for its device until stop: the project is still running.
    // The runtime asks after every step, so this also sees the flag's run end; a block built after that is not
    // part of it, and waits for the next flag. Clicks and key presses still command devices until stop.
    _isListening (): boolean {
        if (!this._armed || this._runOver) return false;
        const waiting = (this.runtime?.targets ?? []).some((target: any) =>
            Object.values<any>(target?.blocks?._blocks ?? {}).some(block =>
                block.opcode === `${EXTENSION_ID}_whenTurned` && block.topLevel && block.next));
        if (!waiting) {
            this._runOver = !(this.runtime?.threads ?? []).some((thread: any) =>
                !thread.isHatCheck && !thread.updateMonitor);
        }
        return waiting;
    }

    // A click on a block is the user's own go-ahead.
    _allowed (util?: BlockUtility): boolean {
        if (this._armed) return true;
        const thread = util?.thread;
        return thread?.stackClick === true && !this._revoked.has(thread);
    }

    // ─── Connection ───

    dispose () {
        this._disposed = true;
        this.runtime?.runHolds?.delete(this._isListening);
        this._listeners().forEach(([name, listener]) => this.runtime?.events?.off?.(name, listener));
        this._reset();
    }

    // Forgets the account and its devices, and stops reading them.
    _reset () {
        this._generation++;
        clearTimeout(this._pollTimer);
        clearTimeout(this._refreshTimer);
        clearTimeout(this._retryTimer);
        this._status = 'signedOut';
        this._me = null;
        this._context = null;
        this._devices = [];
        this._states = {};
        this._listLoaded = false;
        this._sawOther.clear();
    }

    _retryConnect () {
        if (this._disposed) return;
        this._retryTimer = setTimeout(() => this._connect(), this._pollMs());
    }

    // Reads who is signed in, the class and group in use, then keeps devices and states fresh.
    async _connect () {
        this._reset();
        const generation = this._generation;
        const provider = this._provider();
        if (provider.locked) {
            this._status = 'locked';
            this._menusChanged();
            return;
        }
        this._menusChanged();
        try {
            const me = await provider.me();
            if (generation !== this._generation) return;
            this._me = me;
            if (me.rogoLinked === false) {
                this._status = 'unlinked';
                return;
            }
            const context = await provider.context();
            if (generation !== this._generation) return;
            this._context = context;
            await this.refreshDevices();
            await this.pollStates();
            if (generation !== this._generation) return;
        } catch (error) {
            if (generation !== this._generation) return;
            this._lost(error);
            // Any other failure but a refused sign-in passes: a later attempt may well succeed.
            if (this._status === 'signedOut' && (error as Partial<IotError> | null)?.status !== 401) {
                this._status = 'unreachable';
                this._menusChanged();
            }
            // Unreachable while connecting: start over a bit later.
            if (this._status === 'unreachable') this._retryConnect();
            return;
        }
        if (!this._listLoaded) {
            this._status = 'unreachable';
            this._retryConnect();
            return;
        }
        this._status = 'connected';
        this._menusChanged();
        this._schedulePoll();
        this._scheduleRefresh();
    }

    _pollMs (): number {
        return this._hosted() ? HOSTED_POLL_MS : STATE_POLL_MS;
    }

    _schedulePoll () {
        clearTimeout(this._pollTimer);
        if (this._disposed) return;
        this._pollTimer = setTimeout(() => this._poll(),
            this._wantsFastPolling() ? this._pollMs() : IDLE_POLL_MS);
    }

    async _poll () {
        const generation = this._generation;
        clearTimeout(this._pollTimer);
        await this.pollStates();
        if (generation === this._generation) this._schedulePoll();
    }

    _scheduleRefresh () {
        const generation = this._generation;
        clearTimeout(this._refreshTimer);
        if (this._disposed) return;
        this._refreshTimer = setTimeout(async () => {
            if (this._status === 'connected') await this.refreshDevices();
            if (generation === this._generation) this._scheduleRefresh();
        }, DEVICE_REFRESH_MS);
    }

    // Menus are listed when the palette is built; ask for a new palette once devices, classes or the
    // sign-in change, or the menus would keep saying "(sign in first)". Blocks already on the workspace
    // are redrawn when the names of their devices change.
    _menusChanged () {
        this.runtime?.requestToolboxExtensionsUpdate?.();
        const labels = JSON.stringify([
            this._knowsDevices(),
            this._devices.map(d => [d.id, d.name, d.channels])
        ]);
        if (labels === this._labels) return;
        this._labels = labels;
        if (Object.values(MENU_USERS).some(users => this._usedTargets(users).length > 0)) {
            this.runtime?.requestBlocksUpdate?.();
        }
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
        const generation = this._generation;
        try {
            const devices = await this._provider().devices();
            if (generation !== this._generation) return;
            const changed = !this._listLoaded || JSON.stringify(devices) !== JSON.stringify(this._devices);
            this._devices = devices;
            this._listLoaded = true;
            if (changed && this._status === 'connected') this._menusChanged();
        } catch (error) {
            if (generation === this._generation) this._lost(error);
        }
    }

    async pollStates () {
        const generation = this._generation;
        const run = this._run;
        const commands = {...this._commands};
        try {
            const states = await this._provider().states();
            if (generation !== this._generation) return;
            for (const [id, count] of Object.entries(this._commands)) {
                if (count !== commands[id] && this._states[id]) states[id] = this._states[id];
            }
            this._states = states;
            this._statesRun = run;
            if (this._status === 'unreachable' && this._listLoaded) {
                this._status = 'connected';
                this._menusChanged();
            }
        } catch (error) {
            if (generation === this._generation) this._lost(error);
        }
    }

    // 401: the token expired or was revoked; the menu bar signs out. Status 0: the server could not be reached,
    // keep trying.
    _lost (error: unknown) {
        const status = (error as Partial<IotError> | null)?.status;
        if (status === 401) {
            this._signOut();
            if (!this._hosted() && this._session()) this.runtime?.events?.emit?.(ThingIdEvent.SESSION_EXPIRED);
        } else if (status === 0 && this._status !== 'unreachable') {
            this._status = 'unreachable';
            this._menusChanged();
        }
    }

    _signOut () {
        this._disarm();
        this._reset();
        this._menusChanged();
    }

    // ─── Blocks: account and class ───

    async selectClass (args: {CLASS: ArgValue}) {
        const classId = String(args.CLASS);
        if (!this._provider().features.contexts) return;
        if (!classId || this._status !== 'connected' || classId === this._context?.classId) return;
        await this._changeContext(classId);
    }

    async selectGroup (args: {GROUP: ArgValue}) {
        const groupId = String(args.GROUP);
        const classId = this._context?.classId;
        if (!this._provider().features.contexts) return;
        if (!groupId || !classId || this._status !== 'connected' || groupId === this._context?.groupId) return;
        await this._changeContext(classId, groupId);
    }

    async _changeContext (classId: string, groupId?: string) {
        try {
            this._context = await this._provider().selectContext(classId, groupId);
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
        // The text is about the Thing ID sign-in, which a host's provider does not use.
        if (this._hosted()) return '';
        switch (this._status) {
        case 'connected':
            return msg('status.connected', 'connected: {who} · {where}', 'Signed in; who is the account name, ' +
                'where is "class · group"', {who: this._me?.name ?? '', where: this._className()});
        case 'unlinked':
            return msg('status.unlinked', 'this account has no Rogo account linked',
                'Signed in, but no Rogo account is linked at id.thing.ai.vn');
        case 'unreachable':
            return msg('status.unreachable', 'cannot reach the server; check the network', 'Server unreachable');
        default:
            return msg('status.signedOut', 'not signed in: use Sign in to Thing ID at the top',
                'Status before signing in to Thing ID in the menu bar');
        }
    }

    isOnline (args: {DEVICE: ArgValue}): boolean {
        if (!this._provider().features.online) return false;
        return this._states[decodeTarget(args.DEVICE).deviceId]?.online === true;
    }

    // ─── Menus (from what was last read, as menus must answer at once) ───

    _hint (): MenuItem[] {
        const text = this._status === 'connected' || this._hosted() ?
            msg('menu.none', '(none)', 'Empty menu') :
            msg('menu.signedOut', '(sign in at the top)', 'Menu before signing in to Thing ID');
        return [{text, value: ''}];
    }

    // A device missing from the list is only "unknown" once the list has been read.
    _knowsDevices (): boolean {
        return this._status === 'connected' && this._listLoaded;
    }

    _known (deviceId: string, element?: number): boolean {
        const device = this._devices.find(d => d.id === deviceId);
        if (!device) return false;
        return typeof element !== 'number' || device.channels.some(c => c.element === element);
    }

    // The devices named by blocks of the project.
    _usedTargets ({argument, opcodes}: {argument: string, opcodes: string[]}): string[] {
        const wanted = new Set(opcodes.map(opcode => `${EXTENSION_ID}_${opcode}`));
        const used = new Set<string>();
        for (const target of this.runtime?.targets ?? []) {
            for (const block of Object.values<any>(target?.blocks?._blocks ?? {})) {
                if (wanted.has(block.opcode) && block.fields?.[argument]?.value) {
                    used.add(String(block.fields[argument].value));
                }
            }
        }
        return [...used];
    }

    _targetName (value: string): string {
        const {deviceId, element} = decodeTarget(value);
        const device = this._devices.find(d => d.id === deviceId);
        if (device && this._known(deviceId, element)) {
            const channel = device.channels.find(c => c.element === element);
            return channel ? `${device.name} · ${channel.label}` : device.name;
        }
        return this._knowsDevices() ?
            msg('menu.unknown', 'Unknown device', 'A device in a project that this account does not have') :
            msg('menu.device', 'Device', 'A device whose name is not known yet');
    }

    _deviceMenu (menu: keyof typeof MENU_USERS, capability: Capability | null, perChannel: boolean): MenuItem[] {
        const items: {text: string, value: string}[] = [];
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
        const listed = new Set(items.map(item => item.value));
        // Devices that blocks already name but the list does not offer keep their value and get a label.
        const others = this._usedTargets(MENU_USERS[menu])
            .filter(value => !listed.has(value))
            .map(value => ({text: this._targetName(value), value}));
        return [...(items.length > 0 ? items : this._hint()), ...others];
    }

    powerMenu () {
        return this._deviceMenu('powerDevices', 'power', true);
    }

    deviceMenu () {
        return this._deviceMenu('devices', null, false);
    }

    dimmableMenu () {
        return this._deviceMenu('dimmable', 'brightness', false);
    }

    colorMenu () {
        return this._deviceMenu('colorLights', 'color', false);
    }

    whiteMenu () {
        return this._deviceMenu('whiteLights', 'color_temp', false);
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

    _send (target: ArgValue, command: Command, util?: BlockUtility) {
        if (!this._allowed(util)) return;
        return this._control(target, command);
    }

    async _control (target: ArgValue, command: Command, options?: ControlOptions) {
        const {deviceId, element} = decodeTarget(target);
        // Only a device of this account's list is ever commanded, never a look-alike.
        if (this._status !== 'connected' || !this._known(deviceId, element)) return;
        const generation = this._generation;
        const run = this._run;
        try {
            const state = await withDeadline(this._provider().control(deviceId, command, options));
            if (generation !== this._generation) return;
            // Shown at once by "is on?" and the reporters, without waiting for the next poll.
            if (state) {
                this._commands[deviceId] = (this._commands[deviceId] ?? 0) + 1;
                this._states = {...this._states, [deviceId]: state};
            }
            this.runtime?.events?.emit?.(ThingIotEvent.ANSWERED, {deviceId});
        } catch (error) {
            // Refused, rate-limited, offline or slow: the child's program goes on.
            if (generation !== this._generation) return;
            this._lost(error);
            const failure = (error ?? {}) as Partial<IotError>;
            if (isDropped(failure)) return;
            console.warn(`thingIot: ${command.action} on ${deviceId} failed`, error);
            if (isSilent(failure) && run === this._run) this._reportSilent(deviceId, target, command, generation);
        }
    }

    // Tells the editor, which offers to try again while neither the run nor the account has changed.
    _reportSilent (deviceId: string, target: ArgValue, command: Command, generation: number) {
        const run = this._run;
        this.runtime?.events?.emit?.(ThingIotEvent.NO_ANSWER, {
            deviceId,
            name: this._targetName(String(target)),
            retry: async () => {
                if (run !== this._run || generation !== this._generation) return;
                await this._control(target, command, {retry: true});
            }
        });
    }

    turn (args: {DEVICE: ArgValue, STATE: ArgValue}, util?: BlockUtility) {
        const {element} = decodeTarget(args.DEVICE);
        const on = args.STATE === 'on';
        const command: Command = typeof element === 'number' ? {action: 'power', on, element} : {action: 'power', on};
        return this._send(args.DEVICE, command, util);
    }

    toggle (args: {DEVICE: ArgValue}, util?: BlockUtility) {
        const {element} = decodeTarget(args.DEVICE);
        return this._send(args.DEVICE,
            typeof element === 'number' ? {action: 'toggle', element} : {action: 'toggle'}, util);
    }

    setBrightness (args: {LIGHT: ArgValue, VALUE: ArgValue}, util?: BlockUtility) {
        return this._send(args.LIGHT, {action: 'brightness', value: clamp(args.VALUE, 0, 100)}, util);
    }

    setColor (args: {LIGHT: ArgValue, COLOR: ArgValue}, util?: BlockUtility) {
        // A service that reads only the hue would turn white into red.
        if (!this._provider().features.saturation) return;
        return this._send(args.LIGHT, {action: 'color', ...hexToHueSaturation(args.COLOR)}, util);
    }

    setHue (args: {LIGHT: ArgValue, HUE: ArgValue}, util?: BlockUtility) {
        const hue = ((Math.round(Number(args.HUE) || 0) % 360) + 360) % 360;
        return this._send(args.LIGHT, {action: 'color', hue, saturation: 100}, util);
    }

    setColorTemp (args: {LIGHT: ArgValue, KELVIN: ArgValue}, util?: BlockUtility) {
        if (!this._provider().features.colorTemp) return;
        return this._send(args.LIGHT, {action: 'color_temp', kelvin: clamp(args.KELVIN, 2700, 6500)}, util);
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
    whenTurned (args: {DEVICE: ArgValue, STATE: ArgValue}, util?: BlockUtility): boolean {
        const {deviceId} = decodeTarget(args.DEVICE);
        if (!this._allowed(util)) return false;
        if (this._runOver && util?.thread?.stackClick !== true) return false;
        if (this._armed && this._statesRun !== this._run) return false;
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
        const chosen = this.runtime?.iotDefaultDevice;
        const first = (items: MenuItem[]): string => {
            const values = items.map(item => (typeof item === 'string' ? item : item.value));
            if (chosen && this._known(chosen.id)) {
                const exact = encodeTarget(chosen.id, chosen.element);
                const match = values.find(value => value === exact) ??
                    values.find(value => decodeTarget(value).deviceId === chosen.id);
                if (match) return match;
            }
            return values[0] ?? '';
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

        const {features, locked} = this._provider();
        const hosted = this._hosted();
        const noDevice = (capability: Capability) =>
            hosted && !this._devices.some(d => d.capabilities.includes(capability));
        // Hidden, never removed: a project that has the block must still open.
        const hidden: Record<string, boolean> = {
            status: hosted,
            selectClass: !features.contexts,
            selectGroup: !features.contexts,
            isOnline: !features.online,
            setBrightness: noDevice('brightness'),
            setColor: !features.saturation || noDevice('color'),
            setHue: noDevice('color'),
            setColorTemp: !features.colorTemp,
            brightnessOf: hosted
        };
        const info: ExtensionInfo = {
            id: EXTENSION_ID,
            name: msg('name', 'Devices', 'Name of the block category for real devices'),
            blockIconURI,
            color1: '#0e9f8e',
            color2: '#0b8a7b',
            color3: '#08766a',
            blocks: [
                {
                    opcode: 'status',
                    blockType: BlockType.REPORTER,
                    text: msg('statusBlock', 'account status', 'Reporter: signed in, and to which class')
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
        info.blocks = info.blocks?.map(block => (block === '---' ? block :
            {...block, hideFromPalette: locked === true || hidden[block.opcode as string] === true}));
        return info;
    }
}

export default ThingIotExtension;
