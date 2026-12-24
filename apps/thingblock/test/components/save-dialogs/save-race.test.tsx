// A save must never attach to a project other than the one it wrote (ADR-11 D6; review F74, F75, F77).
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createEditorStore } from '../../../src/app/store'
import MenuFile from '../../../src/components/menu-file/menu-file'
import SaveDialogs from '../../../src/components/save-dialogs/save-dialogs'
import SaveStatus from '../../../src/components/save-status/save-status'
import { MenuRefProvider } from '../../../src/contexts/menu-ref-context'
import { INTENT_EVENT } from '../../../src/lib/project/cloud-bridge'
import { forgetCurrentFile, getCloudDoc, getCurrentFile, setCloudDoc } from '../../../src/lib/project/project-file'
import { setProjectChanged } from '../../../src/reducers/project-changed'
import { onFetchedProjectData, onLoadedProject, requestNewProject } from '../../../src/reducers/project-state'
import { setProjectTitle } from '../../../src/reducers/project-title'
import { renderInEditor, vmOf } from '../render-in-editor'

const shell = {
  state: { canSave: true, reason: null as string | null, accountLabel: 'mentor@example.com' },
  saves: [] as Record<string, string>[],
  open: null as unknown,
  /** Set: the next `cloud_save` or `write_project_file` waits until this is called. */
  hold: false,
  release: (() => {}) as (result?: { reject: unknown }) => void,
}

const held = <T,>(result: T) => {
  if (!shell.hold) return Promise.resolve(result)
  shell.hold = false
  return new Promise<T>((resolve, reject) => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- commands reject with objects
    shell.release = (failure) => (failure ? reject(failure.reject) : resolve(result))
  })
}

const invoke = (cmd: string, _args?: unknown, options?: { headers: Record<string, string> }): Promise<unknown> => {
  switch (cmd) {
    case 'cloud_state':
      return Promise.resolve(shell.state)
    case 'cloud_save':
      shell.saves.push(options?.headers ?? {})
      return held({ doc: 'doc-X', rev: 1, updatedAt: '2026-12-24T03:02:00Z' })
    case 'cloud_take_open': {
      const { open } = shell
      shell.open = null
      return Promise.resolve(open)
    }
    case 'pick_save_path':
      return Promise.resolve('/x/X.tb')
    case 'write_project_file':
      return held(undefined)
    default:
      return Promise.resolve()
  }
}

beforeEach(() => {
  Object.assign(shell, {
    state: { canSave: true, reason: null, accountLabel: 'mentor@example.com' },
    saves: [],
    open: null,
    hold: false,
  })
  window.__THINGEDU_SHELL__ = true
  window.__TAURI_INTERNALS__ = { invoke }
})

afterEach(() => {
  delete window.__THINGEDU_SHELL__
  delete window.__TAURI_INTERNALS__
  forgetCurrentFile()
  setCloudDoc(null)
})

const setUp = () => {
  const store = createEditorStore()
  store.dispatch(requestNewProject())
  store.dispatch(onFetchedProjectData({}))
  store.dispatch(onLoadedProject('LOADING_VM_NEW_DEFAULT', true))
  store.dispatch(setProjectTitle('Bài X'))
  const vm = vmOf(store)
  const saveSb3 = vi.spyOn(vm.project, 'saveSb3').mockResolvedValue(new Blob([new Uint8Array(3)]))
  // As the VM does, a load reports itself before it resolves
  const load = vi.spyOn(vm.project, 'load').mockImplementation(() => {
    void vm.events.emit('PROJECT_LOADED')
    return Promise.resolve()
  })
  renderInEditor(
    <MenuRefProvider>
      <MenuFile />
      <SaveStatus />
      <SaveDialogs />
    </MenuRefProvider>,
    store,
  )
  return { store, vm, load, saveSb3 }
}

const ctrlS = () => act(() => void fireEvent.keyDown(document, { key: 's', ctrlKey: true }))
const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name, hidden: true }))
const status = () => screen.getByRole('status').textContent
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 20)))

// Another project takes the editor: File > New, or a file
const loadAnother = async (store: ReturnType<typeof setUp>['store'], vm: ReturnType<typeof setUp>['vm']) => {
  await act(async () => {
    await vm.project.load({})
    store.dispatch(setProjectTitle('Bài Y'))
    store.dispatch(setProjectChanged())
  })
}

const startHeldSave = async () => {
  shell.hold = true
  ctrlS()
  await click('Save')
  await waitFor(() => expect(shell.saves).toHaveLength(1))
}

describe('another project loaded while a save is under way (F74)', () => {
  test('the save’s card, name and state do not attach to it', async () => {
    const { store, vm } = setUp()
    await startHeldSave()
    await loadAnother(store, vm)
    shell.release()
    await settle()

    expect(getCloudDoc()).toBeNull()
    expect(store.getState().scratchGui.projectTitle).toBe('Bài Y')
    expect(store.getState().scratchGui.projectChanged).toBe(true)
    expect(status()).toBe('Not saved')

    ctrlS()
    await click('Save')
    await waitFor(() => expect(shell.saves).toHaveLength(2))
    expect(shell.saves[1]?.['x-project-doc']).toBeUndefined()
  })

  test('Ctrl+S on it saves it, although the older save has not answered', async () => {
    const { store, vm } = setUp()
    await startHeldSave()
    await loadAnother(store, vm)
    ctrlS()
    await click('Save')
    await waitFor(() => expect(shell.saves).toHaveLength(2))
    expect(shell.saves[1]?.['x-project-title']).toBe(encodeURIComponent('Bài Y'))
  })

  test('the older save’s failure asks nothing about it', async () => {
    const { store, vm } = setUp()
    await startHeldSave()
    await loadAnother(store, vm)
    shell.release({ reject: { code: 'PROJECT_CONFLICT', rev: 7, doc: 'doc-X' } })
    await settle()

    expect(screen.queryByText('Changed on another computer')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(getCloudDoc()).toBeNull()
  })

  test('a project read while another loads is not sent', async () => {
    const { store, vm, saveSb3 } = setUp()
    let finish = (_: Blob) => {}
    saveSb3.mockImplementationOnce(() => new Promise<Blob>((done) => (finish = done)))
    ctrlS()
    await click('Save')
    await settle()
    await loadAnother(store, vm)
    act(() => finish(new Blob([new Uint8Array(3)])))
    await settle()
    expect(shell.saves).toEqual([])
  })

  test('a save to a file does not make that file the new project’s', async () => {
    const { store, vm } = setUp()
    shell.hold = true
    ctrlS()
    fireEvent.click(await screen.findByRole('radio', { name: /^This computer/ }))
    await click('Save')
    await settle()
    await loadAnother(store, vm)
    shell.release()
    await settle()

    expect(getCurrentFile()).toBeNull()
    expect(store.getState().scratchGui.projectTitle).toBe('Bài Y')
    expect(store.getState().scratchGui.projectChanged).toBe(true)
  })

  test('the shell’s box is not told the new project is saved', async () => {
    const { store, vm } = setUp()
    shell.hold = true
    let outcome: Promise<string> | undefined
    act(() => void (outcome = window.__thingblockHost?.save()))
    await click('Save')
    await waitFor(() => expect(shell.saves).toHaveLength(1))
    await loadAnother(store, vm)
    shell.release()
    await expect(outcome).resolves.toBe('cancelled')
  })
})

describe('a project that fails to open (F75)', () => {
  test('leaves no card behind, says so, and a later save overwrites nothing', async () => {
    const { store, load } = setUp()
    ctrlS()
    await click('Save')
    await waitFor(() => expect(getCloudDoc()).toBe('doc-X'))
    load.mockRejectedValueOnce(new Error('broken'))
    shell.open = { doc: 'doc-Y', title: 'Bài Y', content: 'UEsDBA==' }
    act(() => void window.dispatchEvent(new Event(INTENT_EVENT)))
    await waitFor(() => expect(load).toHaveBeenCalled())
    await settle()

    expect(getCloudDoc()).toBeNull()
    expect(status()).toBe('Not saved')
    expect(store.getState().scratchGui.alerts.alertsList.map((alert) => alert.alertId)).toContain('openProjectError')

    ctrlS()
    await click('Save')
    await waitFor(() => expect(shell.saves).toHaveLength(2))
    expect(shell.saves[1]?.['x-project-doc']).toBeUndefined()
  })
})

describe('a window of another account (F77)', () => {
  const afterSaving = async () => {
    const context = setUp()
    ctrlS()
    await click('Save')
    await waitFor(() => expect(getCloudDoc()).toBe('doc-X'))
    return context
  }

  test('offers only the computer', async () => {
    await afterSaving()
    shell.state = { canSave: false, reason: 'other_account', accountLabel: null as unknown as string }
    ctrlS()
    expect(await screen.findByText('This project belongs to another account.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save as new project', hidden: true })).toBeNull()
    expect(screen.queryByText('Session expired')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save to computer', hidden: true })).toBeTruthy()
  })

  test('is the same when the save is refused', async () => {
    await afterSaving()
    shell.hold = true
    ctrlS()
    await waitFor(() => expect(shell.saves).toHaveLength(2))
    shell.release({ reject: 'other_account' })
    expect(await screen.findByText('This project belongs to another account.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save as new project', hidden: true })).toBeNull()
  })

  test('locks the cloud of a first save, and an unknown reason reads as unavailable', async () => {
    shell.state = { canSave: false, reason: 'other_account', accountLabel: null as unknown as string }
    setUp()
    ctrlS()
    expect(await screen.findByText('Signed in as another account')).toBeTruthy()
    await click('Cancel')
    await settle()
    shell.state = { canSave: false, reason: 'brand_new', accountLabel: null as unknown as string }
    ctrlS()
    expect(await screen.findByText('Not available yet')).toBeTruthy()
  })
})

describe('a project chosen while a save is under way (F76)', () => {
  test('opens when the save ends, without the window being focused again', async () => {
    const { load } = setUp()
    await startHeldSave()
    shell.open = { doc: 'doc-Y', title: 'Bài Y', content: 'AAAA' }
    act(() => void window.dispatchEvent(new Event(INTENT_EVENT)))
    await settle()
    expect(load).not.toHaveBeenCalled()

    act(() => shell.release())
    await waitFor(() => expect(load).toHaveBeenCalled(), { timeout: 2000 })
    expect(getCloudDoc()).toBe('doc-Y')
  })
})
