import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createEditorStore } from '../../../src/app/store'
import DeviceNotices from '../../../src/components/device-notices/device-notices'
import LibraryExtension from '../../../src/components/library-extension/library-extension'
import { registerBlocksActions } from '../../../src/lib/devices/editor-actions'
import { applyPaletteNotice, getPaletteNotice } from '../../../src/lib/devices/palette-notice'
import { INTENT_EVENT } from '../../../src/lib/devices/shell-bridge'
import { loadPreference, savePreference } from '../../../src/lib/preferences/user-preferences'
import { setDevice } from '../../../src/reducers/board'
import { openExtensionLibrary } from '../../../src/reducers/modals'
import { setProjectChanged } from '../../../src/reducers/project-changed'
import { onFetchedProjectData, onLoadedProject, requestNewProject } from '../../../src/reducers/project-state'
import { setRunningState } from '../../../src/reducers/vm-status'
import { FakeShell, snapshotOf } from '../../contract/shell-devices/fake-shell'
import { renderInEditor, vmOf } from '../render-in-editor'

let shell: FakeShell

beforeEach(() => {
  shell = new FakeShell()
  window.__THINGEDU_SHELL__ = true
  window.__TAURI_INTERNALS__ = { invoke: (cmd, args) => shell.invoke(cmd, args) }
})

afterEach(() => {
  delete window.__THINGEDU_SHELL__
  delete window.__TAURI_INTERNALS__
  localStorage.clear()
})

const category = { id: 'thingIot', xml: '<category name="Devices" colour="#000"><block type="x"></block></category>' }

describe('the Devices category’s notice', () => {
  test.each([
    ['student', 'Controlling real devices', false],
    ['loading', 'Loading devices…', false],
    ['unavailable', 'Can’t reach your devices.', true],
    ['need_open', 'Can’t reach your devices.', true],
    ['ok', 'No devices yet.', true],
  ] as const)('%s', async (status, line, opens) => {
    shell.current = snapshotOf({ status, devices: [], states: {} })
    const { unmount } = renderInEditor(<DeviceNotices />)
    await waitFor(() => expect(getPaletteNotice()?.lines[0]).toBe(line))
    expect(getPaletteNotice()?.action).toBe(opens ? 'Open Smart devices' : null)
    const { xml } = applyPaletteNotice(category)
    expect(xml).not.toContain('<block')
    expect(xml).toContain(`<label text="${line}"/>`)
    unmount()
    expect(applyPaletteNotice(category)).toBe(category)
  })

  test('leaves the blocks when there are devices', async () => {
    renderInEditor(<DeviceNotices />)
    await waitFor(() => expect(getPaletteNotice()).toBeNull())
  })
})

const noAnswer = (vm: ReturnType<typeof vmOf>, retry: () => Promise<void>) =>
  void vm.events.emit('THING_IOT_NO_ANSWER', ...([{ deviceId: 'at20', name: 'AT20', retry }] as never[]))

describe('the lines about devices', () => {
  test('a device that did not answer, with Retry; gone when the program stops', () => {
    const { store } = renderInEditor(<DeviceNotices />)
    const vm = vmOf(store)
    const retry = vi.fn(() => Promise.resolve())
    act(() => noAnswer(vm, retry))
    expect(screen.getByText('AT20 did not answer.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalled()
    expect(screen.queryByText('AT20 did not answer.')).toBeNull()

    act(() => noAnswer(vm, retry))
    act(() => void vm.runtime.stopAll())
    expect(screen.queryByText('AT20 did not answer.')).toBeNull()
  })

  test('says that a running program lost its devices when the location changes', async () => {
    const { store } = renderInEditor(<DeviceNotices />)
    await waitFor(() => expect(getPaletteNotice()).toBeNull())
    act(() => void store.dispatch(setRunningState(true)))
    shell.current = snapshotOf({ epoch: shell.current.epoch + 1 })

    const line = 'The location or account changed. Run the program again.'
    expect(await screen.findByText(line, {}, { timeout: 4000 })).toBeTruthy()
    act(() => void vmOf(store).runtime.stopAll())
    expect(screen.queryByText(line)).toBeNull()
  }, 8000)

  test('“Program” starts the blocks on the chosen device without changing the project', async () => {
    const store = createEditorStore()
    store.dispatch(requestNewProject())
    store.dispatch(onFetchedProjectData({}))
    const { loadingState } = store.getState().scratchGui.projectState
    store.dispatch(onLoadedProject(loadingState as 'LOADING_VM_NEW_DEFAULT', true))
    const showCategory = vi.fn()
    const unregister = registerBlocksActions({ showCategory, chooseDevice: vi.fn() })
    const vm = vmOf(store)
    const changed = vi.fn()
    vm.events.on('PROJECT_CHANGED', changed)
    renderInEditor(<DeviceNotices />, store)
    shell.intent = { kind: 'device', id: 'sw3', element: 2 }
    act(() => void window.dispatchEvent(new Event(INTENT_EVENT)))
    await waitFor(() => expect(showCategory).toHaveBeenCalledWith('thingIot'))
    expect(vm.runtime.iotDefaultDevice).toEqual({ id: 'sw3', element: 2 })
    expect(vm.extensionManager.isExtensionLoaded('thingIot')).toBe(true)
    expect(changed).not.toHaveBeenCalled()
    unregister()
  })
})

const showingStore = () => {
  const store = createEditorStore()
  store.dispatch(requestNewProject())
  finishNewProject(store)
  return store
}

const finishNewProject = (store: ReturnType<typeof createEditorStore>) => {
  store.dispatch(onFetchedProjectData({}))
  const { loadingState } = store.getState().scratchGui.projectState
  store.dispatch(onLoadedProject(loadingState as 'LOADING_VM_NEW_DEFAULT', true))
}

const boardOf = (store: ReturnType<typeof createEditorStore>) => store.getState().scratchGui.board.selectedDeviceId

// "Program" runs the blocks on the computer, which a project on a board cannot do
describe('“Program” while a board is selected', () => {
  const setUp = ({ changed, replace }: { changed: boolean; replace?: boolean }) => {
    const asked = vi.fn()
    window.__TAURI_INTERNALS__ = {
      invoke: (cmd, args) => {
        if (cmd !== 'confirm_dialog') return shell.invoke(cmd, args)
        asked()
        return Promise.resolve(replace)
      },
    }
    const store = showingStore()
    store.dispatch(setDevice('thingbot'))
    savePreference('device', 'thingbot')
    if (changed) store.dispatch(setProjectChanged())
    const showCategory = vi.fn()
    const unregister = registerBlocksActions({ showCategory, chooseDevice: vi.fn() })
    renderInEditor(<DeviceNotices />, store)
    shell.intent = { kind: 'device', id: 'sw3', element: 2 }
    act(() => void window.dispatchEvent(new Event(INTENT_EVENT)))
    return { store, showCategory, unregister, asked, vm: vmOf(store) }
  }

  const expectRunnableProject = async ({ store, showCategory, vm }: ReturnType<typeof setUp>) => {
    await waitFor(() => expect(boardOf(store)).toBeNull())
    expect(store.getState().scratchGui.projectState.loadingState).toBe('FETCHING_NEW_DEFAULT')
    // The new project opens without the board
    expect(loadPreference('device')).toBeNull()
    act(() => finishNewProject(store))
    await waitFor(() => expect(showCategory).toHaveBeenCalledWith('thingIot'))
    expect(vm.runtime.iotDefaultDevice).toEqual({ id: 'sw3', element: 2 })
  }

  test('opens a new project without the board', async () => {
    const page = setUp({ changed: false })
    await expectRunnableProject(page)
    expect(page.asked).not.toHaveBeenCalled()
    page.unregister()
  })

  test('asks first when the project has unsaved changes', async () => {
    const page = setUp({ changed: true, replace: true })
    await expectRunnableProject(page)
    expect(page.asked).toHaveBeenCalledTimes(1)
    page.unregister()
  })

  test('keeps the project and its board when the user says no', async () => {
    const page = setUp({ changed: true, replace: false })
    await waitFor(() => expect(page.showCategory).toHaveBeenCalledWith('thingIot'))
    expect(boardOf(page.store)).toBe('thingbot')
    expect(page.store.getState().scratchGui.projectState.loadingState).toBe('SHOWING')
    page.unregister()
  })
})

describe('the Devices blocks while a board is selected', () => {
  const line = 'Device blocks run on the computer,'

  test('give way to a line and a button that leaves the board', async () => {
    const store = showingStore()
    store.dispatch(setDevice('thingbot'))
    renderInEditor(<DeviceNotices />, store)
    await waitFor(() => expect(getPaletteNotice()?.lines[0]).toBe(line))
    const { xml } = applyPaletteNotice(category)
    expect(xml).not.toContain('<block')
    expect(xml).toContain('<button text="Run without a board" callbackKey="THINGEDU_NO_BOARD"/>')
    act(() => void store.dispatch(setDevice(null)))
    await waitFor(() => expect(getPaletteNotice()).toBeNull())
  })

  test('are called out when the project already has some', async () => {
    const store = showingStore()
    const vm = vmOf(store)
    vi.spyOn(vm.runtime, 'targets', 'get').mockReturnValue([
      { id: 't', blocks: { _blocks: { b: { id: 'b', opcode: 'thingIot_turn', fields: {} } } } },
    ] as never)
    store.dispatch(setDevice('thingbot'))
    renderInEditor(<DeviceNotices />, store)
    const button = await screen.findByRole('button', { name: 'Run without a board' })
    expect(screen.getByText('Device blocks run on the computer, they are not uploaded to the board.')).toBeTruthy()
    fireEvent.click(button)
    expect(boardOf(store)).toBeNull()
  })
})

describe('the extension library', () => {
  const open = () => {
    const store = createEditorStore()
    store.dispatch(openExtensionLibrary())
    renderInEditor(<LibraryExtension onCategorySelected={() => {}} />, store)
  }

  test('offers Devices in the ThingEdu shell', async () => {
    open()
    expect(await screen.findByRole('button', { name: /Devices/ })).toBeTruthy()
    expect(screen.queryByText('Thing IoT')).toBeNull()
  })

  test('does not offer it elsewhere, where nothing serves devices', async () => {
    delete window.__THINGEDU_SHELL__
    open()
    await screen.findByRole('button', { name: /Camera AI/ })
    expect(screen.queryByRole('button', { name: /Devices/ })).toBeNull()
  })
})
