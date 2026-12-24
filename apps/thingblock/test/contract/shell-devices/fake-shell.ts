/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- the shell's commands reject with a string */
/** A shell that follows the contract of `shell-bridge.ts`, built from the fixtures. No device, no server. */
import type { ControlRequest, ShellDeviceBridge, ShellSnapshot } from '../../../src/lib/devices/shell-bridge'
import ok from './snapshot-ok.json'

export const snapshotOf = (change: Partial<ShellSnapshot> = {}): ShellSnapshot => ({
  ...(structuredClone(ok) as unknown as ShellSnapshot),
  ...change,
})

export class FakeShell implements ShellDeviceBridge {
  current = snapshotOf()
  sent: ControlRequest[] = []
  stops = 0
  opened = 0
  intent: unknown = null
  /** What the next commands answer: a result, or the code they are rejected with. */
  answer: 'sent' | 'dropped' | { reject: string } = 'sent'

  snapshot = () => Promise.resolve(structuredClone(this.current))

  control = (request: ControlRequest): Promise<unknown> => {
    this.sent.push(request)
    if (request.epoch !== this.current.epoch) return Promise.reject('stale')
    return typeof this.answer === 'string' ? Promise.resolve(this.answer) : Promise.reject(this.answer.reject)
  }

  stop = () => {
    this.stops++
    return Promise.resolve()
  }

  takeIntent = () => {
    const { intent } = this
    this.intent = null
    return Promise.resolve(intent)
  }

  openDevices = () => {
    this.opened++
    return Promise.resolve()
  }

  /**
   * The same shell as Tauri's `invoke`, for tests of the whole page.
   * @param cmd - The command.
   * @param args - Its arguments.
   * @returns What the command answers.
   */
  invoke = (cmd: string, args?: unknown): Promise<unknown> => {
    switch (cmd) {
      case 'editor_devices_snapshot':
        return this.snapshot()
      case 'editor_devices_control':
        return this.control(args as ControlRequest)
      case 'editor_devices_stop':
        return this.stop()
      case 'editor_devices_take_intent':
        return this.takeIntent()
      case 'show_home_window':
        return this.openDevices()
      default:
        return Promise.reject(`unknown command ${cmd}`)
    }
  }
}
/* eslint-enable @typescript-eslint/prefer-promise-reject-errors */
