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
    case 'busy':
      return providerError(429, 'DROPPED')
    case 'student':
    case 'not_allowed':
      return providerError(403, 'NOT_ALLOWED')
    default:
      return providerError(0, 'UNAVAILABLE')
  }
}

export interface SnapshotSource {
  /** Reads a new snapshot from the shell. */
  read(): Promise<ShellSnapshot>
  /** The last snapshot read, when it is younger than a second; otherwise a new one. */
  recent(): Promise<ShellSnapshot>
}

/**
 * @param snapshot - The snapshot the provider is for.
 * @param bridge - The shell's commands.
 * @param source - Where later snapshots come from.
 * @returns The provider for `vm.setIotProvider`.
 */
export const createShellIotProvider = (
  snapshot: ShellSnapshot,
  bridge: ShellDeviceBridge,
  source: SnapshotSource,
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
    devices: async () => usable(await source.recent()).devices,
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
        // The account or its rights changed: the next snapshot says how
        if (failure.status === 403 || failure.status === 409) void source.read().catch(() => {})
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
