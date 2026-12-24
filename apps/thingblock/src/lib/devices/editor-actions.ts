/** What the device notices ask of the blocks workspace, which registers itself here while it is mounted. */
import type { DeviceUse } from './project-devices'

export interface BlocksActions {
  showCategory(categoryId: string): void
  /** Brings a block into view and opens its device menu. */
  chooseDevice(use: DeviceUse): void
}

let actions: BlocksActions | null = null

export const registerBlocksActions = (next: BlocksActions) => {
  actions = next
  return () => {
    if (actions === next) actions = null
  }
}

export const getBlocksActions = () => actions
