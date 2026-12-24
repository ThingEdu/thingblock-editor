/**
 * The device blocks' provider inside the ThingEdu shell (ADR-12 D3). One provider serves one account: it is bound to
 * the snapshot's `epoch` it was made from, so a list read for one person is never commanded as another. Pacing,
 * queueing and permissions are the shell's; see `shell-bridge.ts` for its commands.
 */
import type VM from '@thingblock/thingblock-vm'
import type { ControlResult, ShellCommand, ShellDeviceBridge, ShellSnapshot } from './shell-bridge'

export type IotProvider = NonNullable<Parameters<VM['setIotProvider']>[0]>

type Command = Parameters<IotProvider['control']>[1]

/**
 * What the blocks read from a refused request: see the rules in the VM's `iot-provider.ts`.
 * @param status - The HTTP-like status the blocks act on.
 * @param code - The reason.
 * @returns The error to reject with.
 */
export const providerError = (status: number, code: string) => Object.assign(new Error(code), { status, code })

// A rejected command carries its code as a string
const codeOf = (error: unknown) => {
  if (typeof error === 'string') return error
  return (error as { code?: unknown } | null)?.code
}

const controlError = (code: unknown) => {
  switch (code) {
    case 'refused':
      return providerError(422, 'REFUSED')
    case 'no_answer':
      return providerError(504, 'NO_ANSWER')
    case 'not_found':
      return providerError(404, 'NOT_FOUND')
    case 'stale':
      return providerError(409, 'STALE')
    case 'not_allowed':
      return providerError(403, 'NOT_ALLOWED')
    case 'unavailable':
      return providerError(0, 'UNAVAILABLE')
    default:
      // Such as a shell without the command: that command failed, the service is not lost
      return providerError(500, 'UNKNOWN')
  }
}

export interface SnapshotSource {
  /** Reads a new snapshot from the shell. */
  read(): Promise<ShellSnapshot>
  /** The last snapshot read, when it is younger than a second; otherwise a new one. */
  recent(): Promise<ShellSnapshot>
}

/** Names the `n`th button of a switch, counted from 1. */
export type ButtonLabel = (n: number) => string

// The device service's stand-in for a button nobody named: its internal channel number
const NUMBERED = /^(?:kênh|channel)\s*(\d+)$/i

type Device = ShellSnapshot['devices'][number]

const withButtonLabels = (device: Device, buttonLabel: ButtonLabel): Device => ({
  ...device,
  channels: [...device.channels]
    .sort((a, b) => a.element - b.element)
    .map(({ element, label }, index) => {
      const own = label.trim()
      const named = own !== '' && Number(NUMBERED.exec(own)?.[1] ?? NaN) !== element
      return { element, label: named ? label : buttonLabel(index + 1) }
    }),
})

/**
 * @param snapshot - The snapshot the provider is for.
 * @param bridge - The shell's commands.
 * @param source - Where later snapshots come from.
 * @param buttonLabel - Names the buttons that have no name of their own.
 * @returns The provider for `vm.setIotProvider`.
 */
export const createShellIotProvider = (
  snapshot: ShellSnapshot,
  bridge: ShellDeviceBridge,
  source: SnapshotSource,
  buttonLabel: ButtonLabel = (n) => `Button ${n}`,
): IotProvider => {
  const { epoch } = snapshot

  const usable = (read: ShellSnapshot) => {
    if (read.epoch !== epoch) throw providerError(0, 'STALE')
    if (read.status === 'signed_out') throw providerError(401, 'SIGNED_OUT')
    if (read.status !== 'ok') throw providerError(0, read.status.toUpperCase())
    return read
  }

  // The shell has no classes or groups yet
  const context = () => Promise.resolve({ classes: [], classId: null, groupId: null })

  return {
    features: { ...snapshot.features },
    locked: snapshot.status === 'student',
    me: async () => {
      usable(await source.recent())
      return { id: `shell-${epoch}`, name: '', role: 'adult' }
    },
    context,
    selectContext: context,
    // A kind or capability the VM has no name for is carried along and ignored
    devices: async () =>
      usable(await source.recent()).devices.map((device) => withButtonLabels(device, buttonLabel)) as Awaited<
        ReturnType<IotProvider['devices']>
      >,
    states: async () => usable(await source.read()).states,
    control: async (deviceId, command: Command, options) => {
      // Not one of the shell's commands
      if (command.action === 'color_temp') throw providerError(422, 'REFUSED')
      let result: ControlResult
      try {
        result = (await bridge.control({
          epoch,
          id: deviceId,
          command: command satisfies ShellCommand,
          retry: options?.retry === true,
        })) as ControlResult
      } catch (error) {
        const failure = controlError(codeOf(error))
        // The account, its rights or the service changed: the next snapshot says how
        if ([0, 403, 409].includes(failure.status)) void source.read().catch(() => {})
        throw failure
      }
      if (result === 'dropped') throw providerError(429, 'DROPPED')
      // The new state is not known yet; the next poll reads it
      return null
    },
    stop: () => {
      void bridge.stop().catch(() => {})
    },
  }
}
