// The contract of the device commands between the shell and the editor (ADR-12 D2).
//
// The shell's developer can run it against what the shell really returns: write the results of the commands as
// `snapshot-*.json` (and `intent-*.json`) files into a directory, then from apps/thingblock:
//
//   SHELL_CONTRACT_DIR=/path/to/dir npx vitest run test/contract
//
// `control-requests.json` holds what the editor sends; the shell's tests can deserialize that file as it is.
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { CONTROL_ERRORS, SNAPSHOT_STATUSES, snapshotProblems } from '../../../src/lib/devices/shell-bridge'

const directory = process.env.SHELL_CONTRACT_DIR ?? import.meta.dirname
const files = (prefix: string) => readdirSync(directory).filter((n) => n.startsWith(prefix) && n.endsWith('.json'))
const read = (name: string) => JSON.parse(readFileSync(join(directory, name), 'utf8')) as unknown

test.each(files('snapshot-'))('%s is a snapshot the editor accepts', (name) => {
  expect(snapshotProblems(read(name))).toEqual([])
})

test.each(files('intent-'))('%s is a device intent', (name) => {
  const intent = read(name) as { kind: string; id: string; element?: number }
  expect(intent.kind).toBe('device')
  expect(typeof intent.id).toBe('string')
  if (intent.element !== undefined) expect(Number.isInteger(intent.element)).toBe(true)
})

test('the statuses and errors are those of ADR-12', () => {
  expect([...SNAPSHOT_STATUSES].sort()).toEqual(
    ['ok', 'loading', 'student', 'signed_out', 'need_open', 'no_location', 'unsupported', 'unavailable'].sort(),
  )
  expect([...CONTROL_ERRORS].sort()).toEqual(
    ['refused', 'no_answer', 'not_found', 'stale', 'not_allowed', 'unavailable'].sort(),
  )
})

// The shell reports kinds the editor has no name for, such as a fan or a button, and may add more
test('a kind or capability the editor does not know refuses nothing', () => {
  const snapshot = {
    status: 'ok',
    epoch: 1,
    features: { saturation: false, colorTemp: false, online: false, contexts: false },
    devices: [{ id: 'f', name: 'Fan', kind: 'fan', channels: [], capabilities: ['power', 'speed'] }],
    states: {},
  }
  expect(snapshotProblems(snapshot)).toEqual([])
})

test('a result that is not a snapshot is refused', () => {
  expect(snapshotProblems(null)).not.toEqual([])
  expect(snapshotProblems({ status: 'ready' })).toEqual(['status', 'epoch', 'features', 'devices', 'states'])
  const withDevice = (device: object) => ({
    status: 'ok',
    epoch: 1,
    features: { saturation: false, colorTemp: false, online: false, contexts: false },
    devices: [device],
    states: {},
  })
  expect(
    snapshotProblems(withDevice({ id: 'a#1', name: 'A', kind: 'light', channels: [], capabilities: [] })),
  ).toEqual(['devices[0].id'])
})
