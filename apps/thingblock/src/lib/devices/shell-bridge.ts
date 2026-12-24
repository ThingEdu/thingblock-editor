/**
 * The device commands of the ThingEdu shell (ADR-12 D2), and the only place the editor calls them. The page never
 * holds a token or a server address: the shell reads and commands devices on its behalf, with the home screen's account.
 *
 * Commands (editor window only). A rejected command rejects with one of the strings in `CONTROL_ERRORS`.
 *
 *   editor_devices_snapshot()                                  -> ShellSnapshot
 *   editor_devices_control({ epoch, id, command, retry })      -> 'sent' | 'dropped'
 *   editor_devices_stop()                                      -> void
 *   editor_devices_take_intent()                               -> DeviceIntent | null   (taking it clears it)
 *   show_home_window({ target: 'devices' })                    -> void
 *
 * `retry` is true only when the user pressed "Retry" on a device that did not answer: the shell then sends although the
 * device is in its 10 second no-answer pause (ADR-12 D5); every other limit still applies. The shell announces a new intent by dispatching the DOM event
 * `thingedu:intent` on the editor's window; the editor also takes it when its window gets the focus.
 */

export const SNAPSHOT_STATUSES = [
  'ok',
  'loading',
  'student',
  'signed_out',
  'need_open',
  'no_location',
  'unsupported',
  'unavailable',
] as const

export type SnapshotStatus = (typeof SNAPSHOT_STATUSES)[number]

export interface ShellFeatures {
  saturation: boolean
  colorTemp: boolean
  online: boolean
  contexts: boolean
}

export interface ShellDevice {
  id: string
  name: string
  /** Open: the shell also reports `fan`, `button`, `sensor`, and may add more. */
  kind: string
  room?: string | null
  channels: { element: number; label: string }[]
  /** Open too; the blocks use `power`, `brightness` and `color`, and ignore the rest. */
  capabilities: string[]
}

export interface ShellDeviceState {
  /** Power per channel, keyed by element number. */
  on?: Record<string, boolean>
  brightness?: number
}

export interface ShellSnapshot {
  status: SnapshotStatus
  /** Changes with the account: a command of an earlier one is refused with `stale`. */
  epoch: number
  features: ShellFeatures
  devices: ShellDevice[]
  states: Record<string, ShellDeviceState>
}

export type ShellCommand =
  | { action: 'power'; element?: number; on: boolean }
  | { action: 'toggle'; element?: number }
  | { action: 'brightness'; value: number }
  | { action: 'color'; hue: number; saturation: number }

export interface ControlRequest {
  epoch: number
  id: string
  command: ShellCommand
  retry: boolean
}

export type ControlResult = 'sent' | 'dropped'

/** The only strings `editor_devices_control` rejects with; a rate limit is the result `dropped`, not an error. */
export const CONTROL_ERRORS = ['refused', 'no_answer', 'not_found', 'stale', 'not_allowed', 'unavailable'] as const

export interface DeviceIntent {
  kind: 'device'
  id: string
  element?: number
}

export const INTENT_EVENT = 'thingedu:intent'

export interface ShellDeviceBridge {
  snapshot(): Promise<unknown>
  control(request: ControlRequest): Promise<unknown>
  stop(): Promise<unknown>
  takeIntent(): Promise<unknown>
  openDevices(): Promise<unknown>
}

/**
 * @param invoke - Tauri's command call.
 * @returns The bridge to the shell's commands.
 */
export const shellDeviceBridge = (invoke: (cmd: string, args?: unknown) => Promise<unknown>): ShellDeviceBridge => ({
  snapshot: () => invoke('editor_devices_snapshot'),
  control: (request) => invoke('editor_devices_control', request),
  stop: () => invoke('editor_devices_stop'),
  takeIntent: () => invoke('editor_devices_take_intent'),
  openDevices: () => invoke('show_home_window', { target: 'devices' }),
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const oneOf = (values: readonly string[], value: unknown) => typeof value === 'string' && values.includes(value)

const deviceProblems = (device: unknown, at: string): string[] => {
  if (!isRecord(device)) return [`${at} is not an object`]
  const problems: string[] = []
  if (typeof device.id !== 'string' || !device.id || device.id.includes('#')) problems.push(`${at}.id`)
  if (typeof device.name !== 'string') problems.push(`${at}.name`)
  if (typeof device.kind !== 'string') problems.push(`${at}.kind`)
  if (device.room !== undefined && device.room !== null && typeof device.room !== 'string')
    problems.push(`${at}.room`)
  if (
    !Array.isArray(device.channels) ||
    !device.channels.every((c) => isRecord(c) && Number.isInteger(c.element) && typeof c.label === 'string')
  ) {
    problems.push(`${at}.channels`)
  }
  if (!Array.isArray(device.capabilities) || !device.capabilities.every((c) => typeof c === 'string')) {
    problems.push(`${at}.capabilities`)
  }
  return problems
}

/**
 * Checks what `editor_devices_snapshot` returned against the contract.
 * @param value - The command's result.
 * @returns The fields that break the contract; empty when it is a snapshot.
 */
export const snapshotProblems = (value: unknown): string[] => {
  if (!isRecord(value)) return ['the snapshot is not an object']
  const { status, epoch, features, devices, states } = value
  const problems: string[] = []
  if (!oneOf(SNAPSHOT_STATUSES, status)) problems.push('status')
  if (!Number.isInteger(epoch)) problems.push('epoch')
  if (
    !isRecord(features) ||
    !['saturation', 'colorTemp', 'online', 'contexts'].every((key) => typeof features[key] === 'boolean')
  ) {
    problems.push('features')
  }
  if (!Array.isArray(devices)) problems.push('devices')
  else problems.push(...devices.flatMap((device, index) => deviceProblems(device, `devices[${index}]`)))
  if (!isRecord(states)) {
    problems.push('states')
  } else {
    for (const [id, state] of Object.entries(states)) {
      const ok =
        isRecord(state) &&
        (state.on === undefined ||
          (isRecord(state.on) && Object.values(state.on).every((on) => typeof on === 'boolean'))) &&
        (state.brightness === undefined || typeof state.brightness === 'number')
      if (!ok) problems.push(`states.${id}`)
    }
  }
  return problems
}
