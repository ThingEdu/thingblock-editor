/**
 * What the "Devices" category says instead of its blocks while they cannot be used (locked, loading, no device, no
 * connection, or a board is selected: the blocks are not uploaded). Only the palette changes: the blocks of a project stay and open as usual.
 */
import type { ShellSnapshot } from './shell-bridge'

export const DEVICES_CATEGORY_ID = 'thingIot'
export const OPEN_DEVICES_CALLBACK = 'THINGEDU_OPEN_DEVICES'
export const NO_BOARD_CALLBACK = 'THINGEDU_NO_BOARD'

export type NoticeKind = 'locked' | 'loading' | 'empty' | 'disconnected' | 'board'

export interface PaletteNotice {
  /** One flyout label each: labels do not wrap. */
  lines: string[]
  /** The notice's button; none when there is nothing to do. */
  action: string | null
  /** What the button does; opens the shell's Devices screen when left out. */
  callbackKey?: string
}

export const noticeKindOf = (snapshot: ShellSnapshot): NoticeKind | null => {
  switch (snapshot.status) {
    case 'student':
      return 'locked'
    case 'loading':
      return 'loading'
    case 'ok':
      return snapshot.devices.length === 0 ? 'empty' : null
    default:
      return 'disconnected'
  }
}

let notice: PaletteNotice | null = null

export const getPaletteNotice = () => notice

/**
 * @param next - The notice, or null to show the blocks.
 * @returns Whether it differs from the one in place.
 */
export const setPaletteNotice = (next: PaletteNotice | null) => {
  const changed = JSON.stringify(next) !== JSON.stringify(notice)
  notice = next
  return changed
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * @param category - A palette category as the VM built it.
 * @returns The category, with the notice in place of its blocks when it is the Devices one and a notice is set.
 */
export const applyPaletteNotice = <T extends { id: string; xml: string }>(category: T): T => {
  if (category.id !== DEVICES_CATEGORY_ID || !notice) return category
  // The category's own tag: its attributes are escaped, so the first ">" closes it
  const openTag = category.xml.slice(0, category.xml.indexOf('>') + 1)
  const labels = notice.lines.map((line) => `<label text="${escapeXml(line)}"/>`)
  const button = notice.action
    ? `<button text="${escapeXml(notice.action)}" callbackKey="${notice.callbackKey ?? OPEN_DEVICES_CALLBACK}"/>`
    : ''
  return { ...category, xml: `${openTag}${labels.join('')}${button}</category>` }
}
