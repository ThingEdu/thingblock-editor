/** The devices the project's blocks name. */
import type VM from '@thingblock/thingblock-vm'
import type { ShellSnapshot } from './shell-bridge'

export interface DeviceUse {
  targetId: string
  blockId: string
  /** The block's device menu. */
  field: 'DEVICE' | 'LIGHT'
}

interface BlockRecord {
  id: string
  opcode: string
  // A field may be missing: blocks differ
  fields?: Partial<Record<string, { value?: unknown }>>
}

const blocksOf = (target: VM['runtime']['targets'][number]) =>
  Object.values((target.blocks as unknown as { _blocks: Record<string, BlockRecord> })._blocks)

/**
 * @param vm - The editor's VM.
 * @returns Whether the project has a device block.
 */
export const usesDeviceBlocks = (vm: VM): boolean =>
  vm.runtime.targets.some((target) => blocksOf(target).some((block) => block.opcode.startsWith('thingIot_')))

/**
 * @param vm - The editor's VM.
 * @param snapshot - The account's devices.
 * @returns The first block naming a device (or channel) the account does not have; null when there is none, or the list
 * is not known.
 */
export const findForeignDevice = (vm: VM, snapshot: ShellSnapshot): DeviceUse | null => {
  if (snapshot.status !== 'ok') return null
  for (const target of vm.runtime.targets) {
    for (const block of blocksOf(target)) {
      if (!block.opcode.startsWith('thingIot_')) continue
      for (const field of ['DEVICE', 'LIGHT'] as const) {
        const value = block.fields?.[field]?.value
        if (typeof value !== 'string' || !value) continue
        const [id, element] = value.split('#') as [string, string?]
        const device = snapshot.devices.find((d) => d.id === id)
        const known = device && (element === undefined || device.channels.some((c) => c.element === Number(element)))
        if (!known) return { targetId: target.id, blockId: block.id, field }
      }
    }
  }
  return null
}
