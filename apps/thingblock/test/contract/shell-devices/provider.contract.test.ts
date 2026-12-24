/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- the shell's commands reject with a string */
// What the device blocks rely on, run against both providers: the web client on scripts/thing-iot-mock, and the
// shell's provider on the fake shell (ADR-12 D9). No device and no real server.
/// <reference types="node" />
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { IotClient } from '../../../../../packages/thingblock-vm/src/extensions/scratch3_thing_iot/iot-client'
import { createShellIotProvider, type IotProvider } from '../../../src/lib/devices/shell-iot-provider'
import { FakeShell, snapshotOf } from './fake-shell'

// What the test uses of the mock, a plain CommonJS script
interface MockServer {
  server: import('node:http').Server
  mock: { login(username: string, password: string): { body: { data: { token: string } } } }
}

const requireScript = createRequire(import.meta.url)
const { createMockServer } = requireScript(
  resolve(import.meta.dirname, '../../../../../scripts/thing-iot-mock/mock.cjs'),
) as { createMockServer: (options: { latencyMs: number }) => MockServer }

const contract = (make: () => IotProvider) => {
  test('reads who is signed in, the context, the devices and their states', async () => {
    const provider = make()
    expect(typeof (await provider.me()).id).toBe('string')
    expect(Array.isArray((await provider.context()).classes)).toBe(true)
    const devices = await provider.devices()
    expect(devices.length).toBeGreaterThan(0)
    for (const device of devices) {
      expect([typeof device.id, typeof device.name]).toEqual(['string', 'string'])
      expect(device.channels.length).toBeGreaterThan(0)
      expect(device.capabilities).toContain('power')
    }
    const states = await provider.states()
    expect(Object.keys(states).length).toBeGreaterThan(0)
  })

  test('commands a device of the list', async () => {
    const provider = make()
    const [device] = await provider.devices()
    await expect(
      provider.control(device.id, { action: 'power', on: true, element: device.channels[0].element }),
    ).resolves.not.toBeInstanceOf(Error)
  })

  test('refuses an unknown device with a status and a code', async () => {
    const provider = make()
    await provider.devices()
    const failure = await provider.control('no-such-device', { action: 'toggle' }).then(
      () => null,
      (error: unknown) => error as { status?: unknown; code?: unknown },
    )
    expect([typeof failure?.status, typeof failure?.code]).toEqual(['number', 'string'])
  })
}

describe('the web client', () => {
  const { server, mock } = createMockServer({ latencyMs: 0 })
  let url = ''
  let token = ''

  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    token = mock.login('mentor', '123').body.data.token
  })
  afterAll(() => server.close())

  contract(() => new IotClient(fetch, () => ({ server: url, token })))
})

describe('the shell’s provider', () => {
  const make = () => {
    const shell = new FakeShell()
    const control = shell.control
    shell.control = (request) =>
      shell.current.devices.some((d) => d.id === request.id) ? control(request) : Promise.reject('not_found')
    const read = () => shell.snapshot()
    return createShellIotProvider(snapshotOf(), shell, { read, recent: read })
  }

  contract(make)
})

describe('the shell’s provider, its own rules', () => {
  const setup = () => {
    const shell = new FakeShell()
    const read = () => shell.snapshot()
    return { shell, provider: createShellIotProvider(shell.current, shell, { read, recent: read }) }
  }

  test.each([
    ['refused', 422, 'REFUSED'],
    ['no_answer', 504, 'NO_ANSWER'],
    ['not_found', 404, 'NOT_FOUND'],
    ['stale', 409, 'STALE'],
    ['not_allowed', 403, 'NOT_ALLOWED'],
    ['unavailable', 0, 'UNAVAILABLE'],
  ])('a command rejected with %s', async (reject, status, code) => {
    const { shell, provider } = setup()
    shell.answer = { reject }
    await expect(provider.control('at20', { action: 'toggle' })).rejects.toMatchObject({ status, code })
  })

  // Such as the message of a shell without the command: that one command failed, the service is not lost
  test.each(['Command editor_devices_control not found', 'busy', 'student'])(
    'an unknown code, %s, concerns that command only',
    async (reject) => {
      const { shell, provider } = setup()
      shell.answer = { reject }
      await expect(provider.control('at20', { action: 'toggle' })).rejects.toMatchObject({
        status: 500,
        code: 'UNKNOWN',
      })
    },
  )

  test('a dropped command is left out quietly', async () => {
    const { shell, provider } = setup()
    shell.answer = 'dropped'
    await expect(provider.control('at20', { action: 'toggle' })).rejects.toMatchObject({ code: 'DROPPED' })
  })

  test('sends the epoch, and retry only for the user’s retry', async () => {
    const { shell, provider } = setup()
    await provider.control('at20', { action: 'toggle' })
    await provider.control('at20', { action: 'toggle' }, { retry: true })
    expect(shell.sent.map(({ epoch, retry }) => [epoch, retry])).toEqual([
      [1, false],
      [1, true],
    ])
  })

  test('never sends a command the shell does not have', async () => {
    const { shell, provider } = setup()
    await expect(provider.control('at20', { action: 'color_temp', kelvin: 4000 })).rejects.toMatchObject({
      code: 'REFUSED',
    })
    expect(shell.sent).toEqual([])
  })

  test('reads nothing of another account', async () => {
    const { shell, provider } = setup()
    shell.current = snapshotOf({ epoch: 2 })
    await expect(provider.devices()).rejects.toMatchObject({ status: 0, code: 'STALE' })
    await expect(provider.states()).rejects.toMatchObject({ status: 0, code: 'STALE' })
  })

  test('a list that is not ready is not a complete list', async () => {
    const { shell, provider } = setup()
    shell.current = snapshotOf({ status: 'loading', devices: [] })
    await expect(provider.devices()).rejects.toMatchObject({ status: 0, code: 'LOADING' })
    shell.current = snapshotOf({ status: 'signed_out', devices: [] })
    await expect(provider.devices()).rejects.toMatchObject({ status: 401 })
  })
})
/* eslint-enable @typescript-eslint/prefer-promise-reject-errors */
