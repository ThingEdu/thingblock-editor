import VM from '@thingblock/thingblock-vm'
import { afterEach, expect, test, vi } from 'vitest'
import { startShellDevices } from '../../../src/lib/devices/shell-devices'
import { FakeShell, snapshotOf } from '../../contract/shell-devices/fake-shell'

let dispose = () => {}
afterEach(() => dispose())

test('buttons the service only numbered read by their order; named ones keep their name', async () => {
  const vm = new VM()
  const shell = new FakeShell()
  const channels = [
    { element: 26, label: '' },
    { element: 24, label: 'Kênh 24' },
    { element: 27, label: 'Quạt' },
    { element: 25, label: 'Channel 25' },
  ]
  shell.current = snapshotOf({
    devices: [{ id: 's4', name: 'Athena', kind: 'switch', channels, capabilities: ['power'] }],
  })
  const devices = startShellDevices({ vm, bridge: shell, onSnapshot: () => {}, buttonLabel: (n) => `Nút ${n}` })
  dispose = () => {
    devices.dispose()
    vm.quit()
  }

  await vi.waitFor(async () => expect(await vm.runtime.iotProvider?.devices()).toHaveLength(1))
  const [athena] = (await vm.runtime.iotProvider?.devices()) ?? []
  expect(athena.channels).toEqual([
    { element: 24, label: 'Nút 1' },
    { element: 25, label: 'Nút 2' },
    { element: 26, label: 'Nút 3' },
    { element: 27, label: 'Quạt' },
  ])
})
