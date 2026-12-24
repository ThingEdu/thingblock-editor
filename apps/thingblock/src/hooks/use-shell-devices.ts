import { useCallback, useEffect, useRef, useState } from 'react'
import { defineMessages, useIntl } from 'react-intl'
import { useStore } from 'react-redux'
import { type RootState, useAppDispatch, useAppSelector } from '../app/store'
import { getBlocksActions } from '../lib/devices/editor-actions'
import {
  DEVICES_CATEGORY_ID,
  NO_BOARD_CALLBACK,
  type NoticeKind,
  noticeKindOf,
  setPaletteNotice,
} from '../lib/devices/palette-notice'
import { type DeviceUse, findForeignDevice, usesDeviceBlocks } from '../lib/devices/project-devices'
import { type DeviceIntent, INTENT_EVENT, shellDeviceBridge, type ShellSnapshot } from '../lib/devices/shell-bridge'
import { startShellDevices } from '../lib/devices/shell-devices'
import log from '../lib/log'
import { loadPreference, savePreference } from '../lib/preferences/user-preferences'
import { confirmReplaceProject } from '../lib/project/native-dialogs'
import { setDevice } from '../reducers/board'
import { LoadingState, requestNewProject } from '../reducers/project-state'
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
  board: {
    id: 'gui.devices.board',
    defaultMessage: 'Device blocks run on the computer,\nthey are not uploaded to the board.',
    description: 'In the Devices category while a board is selected. Each line is short: they do not wrap',
  },
  noBoard: {
    id: 'gui.devices.noBoard',
    defaultMessage: 'Run without a board',
    description: 'Button that leaves the selected board, so that the device blocks can run',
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
  const dispatch = useAppDispatch()
  const store = useStore<RootState>()
  const onBoard = useAppSelector((state) => state.scratchGui.board.selectedDeviceId !== null)
  const projectShown = useAppSelector((state) => state.scratchGui.projectState.loadingState === LoadingState.SHOWING)
  const [kind, setKind] = useState<NoticeKind | null>(null)
  const [silent, setSilent] = useState<SilentDevice[]>([])
  const [foreign, setForeign] = useState<DeviceUse | null>(null)
  const [used, setUsed] = useState(false)
  // The account or the location changed under a running program, whose commands are dropped from then on
  const [moved, setMoved] = useState(false)
  // A "Program" link that waits for the new project it asked for
  const waitingIntent = useRef<DeviceIntent | null>(null)
  const snapshotRef = useRef<ShellSnapshot | null>(null)
  // Read through a ref, so that a new language does not restart the connection
  const intlRef = useRef(intl)
  intlRef.current = intl

  const lookAtProject = useCallback(() => {
    setUsed(usesDeviceBlocks(vm))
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
        if (epoch !== null && epoch !== snapshot.epoch) {
          setSilent([])
          if (store.getState().scratchGui.vmStatus.running) setMoved(true)
        }
        epoch = snapshot.epoch
        snapshotRef.current = snapshot
        setKind(noticeKindOf(snapshot))
        lookAtProject()
      },
    })
    return () => devices.dispose()
  }, [vm, store, lookAtProject])

  useEffect(() => {
    const onNoAnswer = (device: SilentDevice) =>
      setSilent((list) => [...list.filter((d) => d.deviceId !== device.deviceId), device])
    const onAnswered = ({ deviceId }: { deviceId: string }) =>
      setSilent((list) => list.filter((d) => d.deviceId !== deviceId))
    // A stopped or replaced program has nothing left to try again
    const clear = () => {
      setSilent([])
      setMoved(false)
    }
    const handlers = {
      THING_IOT_NO_ANSWER: onNoAnswer,
      THING_IOT_ANSWERED: onAnswered,
      PROJECT_START: clear,
      PROJECT_STOP_ALL: clear,
      PROJECT_CHANGED: lookAtProject,
      workspaceUpdate: lookAtProject,
    } as Record<string, Parameters<typeof vm.events.on>[1]>
    for (const [name, handler] of Object.entries(handlers)) vm.events.on(name, handler)
    return () => {
      for (const [name, handler] of Object.entries(handlers)) vm.events.off(name, handler)
    }
  }, [vm, lookAtProject])

  useEffect(() => {
    // Only in the shell, where there is a kind. A student's lock stands on a board too
    const shown = kind !== 'locked' && onBoard && tauriBridge() ? 'board' : kind
    const text = shown && intl.formatMessage(messages[shown])
    const action =
      shown === 'board' ? messages.noBoard : shown === 'empty' || shown === 'disconnected' ? messages.open : null
    const changed = setPaletteNotice(
      text
        ? {
            lines: text.split('\n'),
            action: action && intl.formatMessage(action),
            ...(shown === 'board' ? { callbackKey: NO_BOARD_CALLBACK } : {}),
          }
        : null,
    )
    // The VM then sends the categories again, and the palette is rebuilt with the notice
    if (changed) vm.runtime.requestToolboxExtensionsUpdate()
  }, [vm, intl, kind, onBoard])

  useEffect(() => () => void setPaletteNotice(null), [])

  // "Program" on a device card: show the Devices blocks, starting on that device. The blocks run on the computer, so a
  // project on a board gives way to a new one; the user is asked first when it has unsaved changes.
  useEffect(() => {
    const bridge = tauriBridge()
    if (!bridge || !projectShown) return
    const show = async (intent: DeviceIntent) => {
      try {
        vm.setIotDefaultDevice({ id: intent.id, element: intent.element })
        if (!vm.extensionManager.isExtensionLoaded(DEVICES_CATEGORY_ID)) {
          await vm.extensionManager.loadExtensionURL(DEVICES_CATEGORY_ID)
        }
        getBlocksActions()?.showCategory(DEVICES_CATEGORY_ID)
      } catch (error) {
        log.warn(error)
      }
    }
    const take = async () => {
      try {
        const intent = await bridge.takeIntent()
        if (!isDeviceIntent(intent)) return
        const { board, projectChanged } = store.getState().scratchGui
        // The remembered board counts too: it is selected once its pack has loaded
        const onSomeBoard = board.selectedDeviceId ?? loadPreference('device')
        if (onSomeBoard && (!projectChanged || (await confirmReplaceProject(intlRef.current)))) {
          waitingIntent.current = intent
          // Forgotten first, so that the new project opens without it
          savePreference('device', null)
          dispatch(setDevice(null))
          dispatch(requestNewProject())
          return
        }
        await show(intent)
      } catch (error) {
        // A shell without the command has no such link
        log.warn(error)
      }
    }
    const waiting = waitingIntent.current
    waitingIntent.current = null
    if (waiting) void show(waiting)
    const listen = () => void take()
    listen()
    window.addEventListener(INTENT_EVENT, listen)
    window.addEventListener('focus', listen)
    return () => {
      window.removeEventListener(INTENT_EVENT, listen)
      window.removeEventListener('focus', listen)
    }
  }, [vm, store, dispatch, projectShown])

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

  const leaveBoard = useCallback(() => dispatch(setDevice(null)), [dispatch])

  return { silent, foreign, moved, unrunnable: onBoard && used, retry, chooseForeign, leaveBoard }
}
