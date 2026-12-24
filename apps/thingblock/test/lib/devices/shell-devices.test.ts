/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- the shell's commands reject with a string */
// The real VM and its device blocks on the fake shell.
import VM from '@thingblock/thingblock-vm'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { findForeignDevice } from '../../../src/lib/devices/project-devices'
import type { ShellSnapshot } from '../../../src/lib/devices/shell-bridge'
import { startShellDevices, WATCH_MS } from '../../../src/lib/devices/shell-devices'
import { FakeShell, snapshotOf } from '../../contract/shell-devices/fake-shell'

type Primitive = (args: object, util: object) => unknown

let vm: VM
let shell: FakeShell
let devices: ReturnType<typeof startShellDevices>
let seen: ShellSnapshot[]

const run = (opcode: string, args: object) =>
  (vm.runtime.getOpcodeFunction(`thingIot_${opcode}`) as Primitive)(args, { thread: { stackClick: true } })

// The palette's blocks start on the first device of the list: its id tells which list the blocks hold
const palette = () => vm.runtime.getBlocksXML().find((c) => c.id === 'thingIot')?.xml ?? ''

const connected = (first = 'at20') => vi.waitFor(() => expect(palette()).toContain(`>${first}<`), { timeout: 4000 })

const connect = async () => {
  devices = startShellDevices({ vm, bridge: shell, onSnapshot: (s) => seen.push(s) })
  await vm.extensionManager.loadExtensionURL('thingIot')
}

beforeEach(() => {
  vm = new VM()
  shell = new FakeShell()
  seen = []
})

afterEach(() => {
  devices.dispose()
  vm.quit()
})

describe('the device blocks in the shell', () => {
  test('list the account’s devices', async () => {
    await connect()
    await connected()
    expect(vm.runtime.iotProvider?.features.saturation).toBe(false)
  })

  test('command a device through the shell, and stop forgets what waits', async () => {
    await connect()
    await connected()
    await run('turn', { DEVICE: 'sw3#2', STATE: 'off' })
    expect(shell.sent).toEqual([
      { epoch: 1, id: 'sw3', command: { action: 'power', on: false, element: 2 }, retry: false },
    ])
    vm.runtime.stopAll()
    expect(shell.stops).toBeGreaterThan(0)
  })

  test('say which device did not answer, and retry with the flag', async () => {
    await connect()
    await connected()
    const silent = vi.fn()
    vm.events.on('THING_IOT_NO_ANSWER', silent)
    shell.answer = { reject: 'no_answer' }
    await run('toggle', { DEVICE: 'at20' })
    expect(silent).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'at20', name: 'Đèn âm trần AT20' }))
    shell.answer = 'sent'
    await (silent.mock.calls[0][0] as { retry(): Promise<void> }).retry()
    expect(shell.sent.map((r) => r.retry)).toEqual([false, true])
  })

  test('take another account’s list at once, and never command the old devices', async () => {
    await connect()
    await connected()
    shell.current = snapshotOf({
      epoch: 2,
      devices: [{ id: 'other', name: 'Đèn khác', kind: 'light', channels: [], capabilities: ['power'] }],
      states: {},
    })
    await vi.waitFor(() => expect(palette()).toContain('>other<'), { timeout: WATCH_MS * 3 })
    await run('toggle', { DEVICE: 'at20' })
    expect(shell.sent).toEqual([])
  }, 15000)

  test('a student sees the category locked, and nothing is sent', async () => {
    shell.current = snapshotOf({ status: 'student', devices: [], states: {} })
    await connect()
    await vi.waitFor(() => expect(seen.at(-1)?.status).toBe('student'))
    await run('toggle', { DEVICE: 'at20' })
    expect(shell.sent).toEqual([])
    expect(palette()).not.toContain('<block')
  })

  test('report a shell without the commands as unreachable', async () => {
    shell.snapshot = () => Promise.reject('unknown command')
    await connect()
    await vi.waitFor(() => expect(seen.at(-1)?.status).toBe('unavailable'))
  })
})

describe('findForeignDevice', () => {
  const vmWith = (value: string) =>
    ({
      runtime: {
        targets: [
          {
            id: 't',
            blocks: { _blocks: { b: { id: 'b', opcode: 'thingIot_turn', fields: { DEVICE: { value } } } } },
          },
        ],
      },
    }) as unknown as VM

  test('finds a block naming a device or channel the account does not have', () => {
    expect(findForeignDevice(vmWith('gone'), snapshotOf())).toEqual({ targetId: 't', blockId: 'b', field: 'DEVICE' })
    expect(findForeignDevice(vmWith('sw3#9'), snapshotOf())).not.toBeNull()
    expect(findForeignDevice(vmWith('sw3#2'), snapshotOf())).toBeNull()
    expect(findForeignDevice(vmWith(''), snapshotOf())).toBeNull()
  })

  test('says nothing while the list is not known', () => {
    expect(findForeignDevice(vmWith('gone'), snapshotOf({ status: 'loading', devices: [] }))).toBeNull()
  })
})
/* eslint-enable @typescript-eslint/prefer-promise-reject-errors */
