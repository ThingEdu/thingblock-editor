import { useCallback, useEffect, useRef, useState } from 'react'
import { defineMessages, useIntl } from 'react-intl'
import { useAppSelector } from '../app/store'
import { getBlocksActions } from '../lib/devices/editor-actions'
import { DEVICES_CATEGORY_ID, type NoticeKind, noticeKindOf, setPaletteNotice } from '../lib/devices/palette-notice'
import { type DeviceUse, findForeignDevice } from '../lib/devices/project-devices'
import { type DeviceIntent, INTENT_EVENT, shellDeviceBridge, type ShellSnapshot } from '../lib/devices/shell-bridge'
import { startShellDevices } from '../lib/devices/shell-devices'
import log from '../lib/log'
import { LoadingState } from '../reducers/project-state'
import { useVm } from './use-vm'

const messages = defineMessages({
  button: {
    id: 'gui.devices.button',
    defaultMessage: 'Button {number}',
    description: 'A button of a switch that has no name, numbered from 1',
  },
  locked: {
    id: 'gui.devices.locked',
    defaultMessage: 'Controlling real devices\nneeds a mentor\nor adult account.',
    description: 'In the Devices category for a student. Each line is short: they do not wrap',
  },
  loading: {
    id: 'gui.devices.loading',
    defaultMessage: 'Loading devices…',
    description: 'In the Devices category while the device list is read',
  },
  empty: {
    id: 'gui.devices.empty',
    defaultMessage: 'No devices yet.',
    description: 'In the Devices category when the account has no device',
  },
  disconnected: {
    id: 'gui.devices.disconnected',
    defaultMessage: 'Can’t reach your devices.',
    description: 'In the Devices category when the devices cannot be read',
  },
  open: {
    id: 'gui.devices.open',
    defaultMessage: 'Open Smart devices',
    description: 'Button that opens the Devices screen of the app',
  },
})

/** A device that did not answer a block, and how to try again. */
export interface SilentDevice {
  deviceId: string
  name: string
  retry: () => Promise<void>
}

const tauriBridge = () => {
  const ipc = window.__TAURI_INTERNALS__
  return ipc ? shellDeviceBridge((cmd, args) => ipc.invoke(cmd, args)) : null
}

const isDeviceIntent = (value: unknown): value is DeviceIntent => {
  const intent = value as Partial<DeviceIntent> | null | undefined
  return intent?.kind === 'device' && typeof intent.id === 'string'
}

/**
 * Connects the device blocks to the ThingEdu shell: the provider, the palette's notice, the devices that did not answer,
 * the warning about another account's devices, and the "Program" link of the shell's Devices screen.
 * @returns What the notices show and do.
 */
export const useShellDevices = () => {
  const vm = useVm()
  const intl = useIntl()
  const projectShown = useAppSelector((state) => state.scratchGui.projectState.loadingState === LoadingState.SHOWING)
  const [kind, setKind] = useState<NoticeKind | null>(null)
  const [silent, setSilent] = useState<SilentDevice[]>([])
  const [foreign, setForeign] = useState<DeviceUse | null>(null)
  const snapshotRef = useRef<ShellSnapshot | null>(null)
  // Read through a ref, so that a new language does not restart the connection
  const intlRef = useRef(intl)
  intlRef.current = intl

  const lookForForeign = useCallback(() => {
    const snapshot = snapshotRef.current
    const found = snapshot ? findForeignDevice(vm, snapshot) : null
    setForeign((current) => (current?.blockId === found?.blockId ? current : found))
  }, [vm])

  useEffect(() => {
    const bridge = tauriBridge()
    if (!bridge) return
    let epoch: number | null = null
    const devices = startShellDevices({
      vm,
      bridge,
      buttonLabel: (number) => intlRef.current.formatMessage(messages.button, { number }),
      onSnapshot: (snapshot) => {
        if (epoch !== null && epoch !== snapshot.epoch) setSilent([])
        epoch = snapshot.epoch
        snapshotRef.current = snapshot
        setKind(noticeKindOf(snapshot))
        lookForForeign()
      },
    })
    return () => devices.dispose()
  }, [vm, lookForForeign])

  useEffect(() => {
    const onNoAnswer = (device: SilentDevice) =>
      setSilent((list) => [...list.filter((d) => d.deviceId !== device.deviceId), device])
    const onAnswered = ({ deviceId }: { deviceId: string }) =>
      setSilent((list) => list.filter((d) => d.deviceId !== deviceId))
    // A stopped or replaced program has nothing left to try again
    const clear = () => setSilent([])
    const handlers = {
      THING_IOT_NO_ANSWER: onNoAnswer,
      THING_IOT_ANSWERED: onAnswered,
      PROJECT_START: clear,
      PROJECT_STOP_ALL: clear,
      PROJECT_CHANGED: lookForForeign,
      workspaceUpdate: lookForForeign,
    } as Record<string, Parameters<typeof vm.events.on>[1]>
    for (const [name, handler] of Object.entries(handlers)) vm.events.on(name, handler)
    return () => {
      for (const [name, handler] of Object.entries(handlers)) vm.events.off(name, handler)
    }
  }, [vm, lookForForeign])

  useEffect(() => {
    const text = kind && intl.formatMessage(messages[kind])
    const changed = setPaletteNotice(
      text
        ? {
            lines: text.split('\n'),
            action: kind === 'empty' || kind === 'disconnected' ? intl.formatMessage(messages.open) : null,
          }
        : null,
    )
    // The VM then sends the categories again, and the palette is rebuilt with the notice
    if (changed) vm.runtime.requestToolboxExtensionsUpdate()
  }, [vm, intl, kind])

  useEffect(() => () => void setPaletteNotice(null), [])

  // "Program" on a device card: show the Devices blocks, starting on that device. The project is not changed.
  useEffect(() => {
    const bridge = tauriBridge()
    if (!bridge || !projectShown) return
    const take = async () => {
      try {
        const intent = await bridge.takeIntent()
        if (!isDeviceIntent(intent)) return
        vm.setIotDefaultDevice({ id: intent.id, element: intent.element })
        if (!vm.extensionManager.isExtensionLoaded(DEVICES_CATEGORY_ID)) {
          await vm.extensionManager.loadExtensionURL(DEVICES_CATEGORY_ID)
        }
        getBlocksActions()?.showCategory(DEVICES_CATEGORY_ID)
      } catch (error) {
        // A shell without the command has no such link
        log.warn(error)
      }
    }
    const listen = () => void take()
    listen()
    window.addEventListener(INTENT_EVENT, listen)
    window.addEventListener('focus', listen)
    return () => {
      window.removeEventListener(INTENT_EVENT, listen)
      window.removeEventListener('focus', listen)
    }
  }, [vm, projectShown])

  const retry = useCallback(
    (deviceId: string) => {
      const device = silent.find((d) => d.deviceId === deviceId)
      if (!device) return
      setSilent((list) => list.filter((d) => d.deviceId !== deviceId))
      void device.retry()
    },
    [silent],
  )

  const chooseForeign = useCallback(() => {
    if (foreign) getBlocksActions()?.chooseDevice(foreign)
  }, [foreign])

  return { silent, foreign, retry, chooseForeign }
}
