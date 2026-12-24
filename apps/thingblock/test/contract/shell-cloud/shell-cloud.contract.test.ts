// The contract of the cloud-save commands between the shell and the editor (ADR-11 D6).
//
// The shell's developer can run it against what the shell really returns: write the results as `state-*.json`,
// `saved-*.json`, `open-*.json` and `failure-*.json` files into a directory, then from apps/thingblock:
//
//   SHELL_CLOUD_CONTRACT_DIR=/path/to/dir npx vitest run test/contract/shell-cloud
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { cloudProblems, saveToCloudCommand } from '../../../src/lib/project/cloud-bridge'

const directory = process.env.SHELL_CLOUD_CONTRACT_DIR ?? import.meta.dirname
const cases = (['state', 'saved', 'open', 'failure'] as const).flatMap((kind) =>
  readdirSync(directory)
    .filter((name) => name.startsWith(`${kind}-`) && name.endsWith('.json'))
    .map((name) => [name, kind] as const),
)

test.each(cases)('%s follows the contract', (name, kind) => {
  expect(cloudProblems(kind, JSON.parse(readFileSync(join(directory, name), 'utf8')))).toEqual([])
})

test('cloud_save sends the raw bytes, with the title and the card in headers', async () => {
  const invoke = vi.fn(() => Promise.resolve({ doc: 'd', rev: 2, updatedAt: 'now' }))
  window.__TAURI_INTERNALS__ = { invoke }
  const bytes = new Uint8Array([80, 75])

  await saveToCloudCommand(bytes, { title: 'Đèn & quạt', doc: 'd', overwriteRev: 4 })

  expect(invoke).toHaveBeenCalledWith('cloud_save', bytes, {
    headers: {
      'x-project-title': '%C4%90%C3%A8n%20%26%20qu%E1%BA%A1t',
      'x-project-doc': 'd',
      'x-project-overwrite-rev': '4',
    },
  })
  delete window.__TAURI_INTERNALS__
})
