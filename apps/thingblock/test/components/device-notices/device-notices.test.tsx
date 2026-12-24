import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createEditorStore } from '../../../src/app/store'
import DeviceNotices from '../../../src/components/device-notices/device-notices'
import LibraryExtension from '../../../src/components/library-extension/library-extension'
import { registerBlocksActions } from '../../../src/lib/devices/editor-actions'
import { applyPaletteNotice, getPaletteNotice } from '../../../src/lib/devices/palette-notice'
import { INTENT_EVENT } from '../../../src/lib/devices/shell-bridge'
import { openExtensionLibrary } from '../../../src/reducers/modals'
import { onFetchedProjectData, onLoadedProject, requestNewProject } from '../../../src/reducers/project-state'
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
