// A provider that reaches no device and no server: it keeps devices in memory and records what it is asked.
import type {Command, DeviceState, IotDevice} from '../../src/extensions/scratch3_thing_iot/iot-client.ts';
import type {ControlOptions, Features, IotProvider} from '../../src/extensions/scratch3_thing_iot/iot-provider.ts';

export const LAMP: IotDevice = {
    id: 'lamp', name: 'Lamp', kind: 'light', channels: [], capabilities: ['power', 'brightness', 'color']
};
export const PANEL: IotDevice = {
    id: 'panel',
    name: 'Panel',
    kind: 'switch',
    channels: [{element: 1, label: 'left'}, {element: 2, label: 'right'}],
    capabilities: ['power']
};

export class FakeIotProvider implements IotProvider {
    features: Features = {saturation: false, colorTemp: false, online: false, contexts: false};
    locked = false;
    list: IotDevice[] = [LAMP, PANEL];
    current: Record<string, DeviceState> = {};
    sent: {id: string, command: Command, options?: ControlOptions}[] = [];
    reads = 0;
    stops = 0;
    /** Makes `control` fail or hang. */
    answer: (() => Promise<DeviceState | null>) | null = null;
    /** Makes every read fail, as a service that is not ready does. */
    notReady = false;

    private _read<T> (value: T): Promise<T> {
        this.reads++;
        if (this.notReady) return Promise.reject({status: 0, code: 'UNAVAILABLE'});
        return Promise.resolve(value);
    }

    me () {
        return this._read({id: 'me', name: 'Mentor', role: 'mentor'});
    }

    context () {
        return this._read({classes: [], classId: null, groupId: null});
    }

    selectContext () {
        return this.context();
    }

    devices () {
        return this._read(this.list);
    }

    states () {
        return this._read(this.current);
    }

    control (id: string, command: Command, options?: ControlOptions) {
        this.sent.push({id, command, options});
        return this.answer ? this.answer() : Promise.resolve(null);
    }

    stop () {
        this.stops++;
    }
}
