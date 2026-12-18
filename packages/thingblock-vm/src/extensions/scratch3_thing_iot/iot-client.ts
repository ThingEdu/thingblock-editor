/**
 * Client of the Thing IoT API at id.thing.ai.vn (`/v1/me`, `/v1/iot/*`).
 *
 * The learner signs in with a ThingEdu account. id.thing.ai.vn holds the Rogo session of the account
 * that owns the devices (the mentor's, for a class) and checks every command; ThingBlock never sees a
 * Rogo token. A student sees only the devices of the group the mentor paired with the class.
 *
 * The /v1/iot/* contract here is a proposal: id.thing.ai.vn does not serve it yet, and how ThingBlock
 * gets its sign-in token is not settled. `scripts/thing-iot-mock` serves this contract for trying the blocks.
 */

export const DEFAULT_SERVER = 'https://id.thing.ai.vn';
export const SERVER_KEY = 'thingIot.server';
export const TOKEN_KEY = 'thingIot.token';
/** A command waits at most this long for the server (and the mesh behind it) to answer. */
export const COMMAND_TIMEOUT_MS = 3000;
const READ_TIMEOUT_MS = 5000;

export type DeviceKind = 'light' | 'switch' | 'plug' | 'curtain' | 'presence';
export type Capability = 'power' | 'brightness' | 'color' | 'color_temp';

export interface IotDevice {
    id: string
    name: string
    kind: DeviceKind
    /** How the device reaches its gateway, e.g. `ble_mesh`. */
    transport?: string
    room?: string | null
    channels: {element: number, label: string}[]
    capabilities: Capability[]
}

export interface DeviceState {
    online?: boolean
    /** Power per channel, keyed by element number. */
    on?: Record<string, boolean>
    brightness?: number
    mode?: 'color' | 'white'
    hue?: number
    saturation?: number
    kelvin?: number
}

export interface IotClass {
    id: string
    name: string
    location?: string
    groups: {id: string, name: string}[]
}

export interface IotContext {
    classes: IotClass[]
    classId: string | null
    groupId: string | null
}

export interface Me {
    id: string
    name: string
    role: 'student' | 'mentor' | 'parent' | string
    /** Whether the account (or, for a student, the class's mentor) has a Rogo account linked. */
    rogoLinked?: boolean
}

export type Command =
    | {action: 'power', element?: number, on: boolean} |
    {action: 'toggle', element?: number} |
    {action: 'brightness', value: number} |
    {action: 'color', hue: number, saturation: number} |
    {action: 'color_temp', kelvin: number};

export interface KeyValueStore {
    getItem(key: string): string | null
    setItem(key: string, value: string): void
    removeItem(key: string): void
}

export interface FetchInit {
    method?: string
    headers?: Record<string, string>
    body?: string
    signal?: AbortSignal
}

export type FetchLike = (url: string, init?: FetchInit) => Promise<{status: number, json(): Promise<any>}>;

/** A refused request; `status` is the HTTP status (0 when the server could not be reached). */
export class IotError extends Error {
    status: number;
    code: string;
    retryable: boolean;

    constructor (status: number, code: string, message: string, retryable = false) {
        super(message);
        this.status = status;
        this.code = code;
        this.retryable = retryable;
    }
}

export class IotClient {
    private readonly _fetch: FetchLike;
    private readonly _store: KeyValueStore | null;
    private _server: string;

    constructor (fetchImpl: FetchLike, store: KeyValueStore | null, server?: string) {
        this._fetch = fetchImpl;
        this._store = store;
        this._server = (server ?? this._read(SERVER_KEY) ?? DEFAULT_SERVER).replace(/\/+$/, '');
    }

    get server (): string {
        return this._server;
    }

    /** Points the client at another server (a test server), remembered for the next visits. */
    setServer (server: string) {
        this._server = server.replace(/\/+$/, '');
        this._write(SERVER_KEY, this._server);
    }

    get token (): string | null {
        return this._read(TOKEN_KEY);
    }

    set token (value: string | null) {
        this._write(TOKEN_KEY, value);
    }

    private _read (key: string): string | null {
        try {
            return this._store?.getItem(key) ?? null;
        } catch {
            return null;
        }
    }

    private _write (key: string, value: string | null) {
        try {
            if (value) this._store?.setItem(key, value);
            else this._store?.removeItem(key);
        } catch {
            // Storage can be unavailable (private window); the learner then signs in again next time.
        }
    }

    me (): Promise<Me> {
        return this._request('GET', '/v1/me');
    }

    context (): Promise<IotContext> {
        return this._request('GET', '/v1/iot/context');
    }

    selectContext (classId: string, groupId?: string): Promise<IotContext> {
        return this._request('POST', '/v1/iot/context', groupId ? {classId, groupId} : {classId});
    }

    async devices (): Promise<IotDevice[]> {
        const data = await this._request('GET', '/v1/iot/devices');
        return Array.isArray(data?.devices) ? data.devices : [];
    }

    async states (): Promise<Record<string, DeviceState>> {
        const data = await this._request('GET', '/v1/iot/states');
        return data?.states && typeof data.states === 'object' ? data.states : {};
    }

    /** Resolves to the device's state after the command. */
    async control (deviceId: string, command: Command): Promise<DeviceState | null> {
        const data = await this._request('POST', `/v1/iot/devices/${encodeURIComponent(deviceId)}/control`,
            command, COMMAND_TIMEOUT_MS);
        return data?.state ?? null;
    }


    private async _request (method: string, path: string, body?: unknown, timeoutMs = READ_TIMEOUT_MS): Promise<any> {
        const token = this.token;
        if (!token) throw new IotError(401, 'AUTH_REQUIRED', 'Not signed in');
        const headers: Record<string, string> = {Authorization: `Bearer ${token}`};
        const init: FetchInit = {method, headers};
        if (typeof body !== 'undefined') {
            headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(body);
        }
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        if (controller) init.signal = controller.signal;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
                controller?.abort();
                reject(new IotError(0, 'TIMEOUT', `No answer within ${timeoutMs} ms`, true));
            }, timeoutMs);
        });
        let response;
        try {
            response = await Promise.race([this._fetch(`${this._server}${path}`, init), timeout]);
        } catch (error) {
            if (error instanceof IotError) throw error;
            throw new IotError(0, 'UNREACHABLE', `Cannot reach ${this._server}`, true);
        } finally {
            if (timer) clearTimeout(timer);
        }
        const reply = await response.json().catch(() => null);
        if (response.status === 401) this.token = null;
        if (response.status !== 200 || reply?.ok !== true) {
            const error = reply?.error ?? {};
            throw new IotError(response.status, error.code ?? 'HTTP_ERROR', error.message ?? `HTTP ${response.status}`,
                error.retryable === true);
        }
        return reply.data;
    }
}
