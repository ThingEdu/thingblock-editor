/**
 * Where the Thing IoT blocks get their devices from. `IotClient` (the web, `/v1/iot`) is the built-in provider; a
 * host that reaches devices its own way, such as a desktop shell, passes another one to `vm.setIotProvider`.
 *
 * Rules a provider follows:
 * - It rejects with an object carrying `status` and `code` (see `IotError`); the class itself is not required.
 *   `status: 0` means the whole service cannot be read for now (starting, offline, device list not ready) and is
 *   retried. `status: 401` means signed out. Any other status concerns that one request.
 * - `control` rejects with code `DROPPED` (or status 429) for a command left out by the rate limit, and with code
 *   `NO_ANSWER` and a non-zero status for a device that does not answer. It resolves to the device's new state,
 *   or null when it does not know it.
 * - `devices` resolves only with a list that is complete: a device missing from it is reported as unknown.
 * - Pacing and queueing of commands are the provider's (or its server's) job.
 * - To report another account, a changed `features` or `locked`, call `vm.setIotProvider` again.
 */
import type {Command, DeviceState, IotContext, IotDevice, Me} from './iot-client';

/** What the service behind a provider supports. Blocks needing a missing feature are hidden and do nothing. */
export interface Features {
    /** Any colour from the picker, not only a hue. */
    saturation: boolean
    colorTemp: boolean
    /** Devices report whether they are online. */
    online: boolean
    /** Classes and groups. */
    contexts: boolean
}

export interface ControlOptions {
    /** The user asked to try again a device that did not answer. */
    retry?: boolean
}

export interface IotProvider {
    readonly features: Features
    /** This user may see the blocks but not use them (a student); nothing is read or sent. */
    readonly locked?: boolean
    me(): Promise<Me>
    context(): Promise<IotContext>
    selectContext(classId: string, groupId?: string): Promise<IotContext>
    devices(): Promise<IotDevice[]>
    states(): Promise<Record<string, DeviceState>>
    control(deviceId: string, command: Command, options?: ControlOptions): Promise<DeviceState | null>
    /** The program was stopped: forget commands not yet sent. */
    stop?(): void
}

/** The device the palette's blocks start on, e.g. the one the user chose "program" on. */
export interface IotDefaultDevice {
    id: string
    element?: number
}
