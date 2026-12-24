/**
 * Keeps the VM's device provider in step with the shell: reads snapshots, gives the VM a new provider when the account,
 * its rights or the features change, and reports each snapshot to the editor around the blocks.
 */
import type VM from '@thingblock/thingblock-vm'
import log from '../log'
import { type ShellDeviceBridge, type ShellSnapshot, snapshotProblems } from './shell-bridge'
import { type ButtonLabel, createShellIotProvider } from './shell-iot-provider'

/** A snapshot is read at least this often, so that sign-outs and new accounts show without a running program. */
export const WATCH_MS = 2000
/** A snapshot read this recently answers `devices` and `me`. */
export const FRESH_MS = 1000
/** A command of the shell that never answers must not stop the watch. */
export const READ_TIMEOUT_MS = 8000

const NO_FEATURES = { saturation: false, colorTemp: false, online: false, contexts: false }

const NOT_READ: ShellSnapshot = { status: 'loading', epoch: -1, features: NO_FEATURES, devices: [], states: {} }

// What a provider is made from: another value of any of these needs another provider
const keyOf = ({ epoch, status, features }: ShellSnapshot) =>
  JSON.stringify([epoch, status === 'student', status === 'signed_out', features])

const withTimeout = <T>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The shell did not answer')), READ_TIMEOUT_MS)
  })
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}

/**
 * @param options - What to connect.
 * @param options.vm - The editor's VM.
 * @param options.bridge - The shell's commands.
 * @param options.onSnapshot - Told of every snapshot read, and of a read that failed as `unavailable`.
 * @param options.buttonLabel - Names the buttons of a switch that have no name of their own.
 * @returns The running watch; `dispose` stops it and removes the provider.
 */
export const startShellDevices = ({
  vm,
  bridge,
  onSnapshot,
  buttonLabel,
}: {
  vm: VM
  bridge: ShellDeviceBridge
  onSnapshot: (snapshot: ShellSnapshot) => void
  buttonLabel?: ButtonLabel
}) => {
  let disposed = false
  let key = ''
  let last: ShellSnapshot = NOT_READ
  let readAt = 0
  let pending: Promise<ShellSnapshot> | null = null

  const source = {
    read: (): Promise<ShellSnapshot> => {
      pending ??= withTimeout(bridge.snapshot())
        .then((value) => {
          const problems = snapshotProblems(value)
          if (problems.length > 0) throw new Error(`Not a device snapshot: ${problems.join(', ')}`)
          const snapshot = value as ShellSnapshot
          apply(snapshot)
          return snapshot
        })
        .catch((error: unknown) => {
          if (!disposed) onSnapshot({ ...last, status: 'unavailable' })
          log.warn(error)
          throw error
        })
        .finally(() => {
          pending = null
          readAt = Date.now()
        })
      return pending
    },
    recent: () => (Date.now() - readAt < FRESH_MS && last !== NOT_READ ? Promise.resolve(last) : source.read()),
  }

  // A rejected read reaches the blocks as a service that cannot be reached
  const provide = (snapshot: ShellSnapshot) =>
    vm.setIotProvider(createShellIotProvider(snapshot, bridge, source, buttonLabel))

  const apply = (snapshot: ShellSnapshot) => {
    if (disposed) return
    last = snapshot
    readAt = Date.now()
    if (keyOf(snapshot) !== key) {
      key = keyOf(snapshot)
      provide(snapshot)
    }
    onSnapshot(snapshot)
  }

  const watch = () => {
    if (Date.now() - readAt >= WATCH_MS) void source.read().catch(() => {})
  }

  // Before the first answer, so that the blocks never fall back to the web client
  provide(NOT_READ)
  onSnapshot(NOT_READ)
  watch()
  const timer = setInterval(watch, FRESH_MS)

  return {
    dispose: () => {
      disposed = true
      clearInterval(timer)
      vm.setIotProvider(null)
    },
  }
}
