// Saving in the ThingEdu shell, on a shell that follows the contract. No server.
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createEditorStore } from '../../../src/app/store'
import MenuFile from '../../../src/components/menu-file/menu-file'
import SaveDialogs from '../../../src/components/save-dialogs/save-dialogs'
import SaveStatus from '../../../src/components/save-status/save-status'
import { MenuRefProvider } from '../../../src/contexts/menu-ref-context'
import { INTENT_EVENT, MAX_CLOUD_BYTES } from '../../../src/lib/project/cloud-bridge'
import { forgetCurrentFile, getCloudDoc, setCloudDoc } from '../../../src/lib/project/project-file'
import { setProjectChanged } from '../../../src/reducers/project-changed'
import { onFetchedProjectData, onLoadedProject, requestNewProject } from '../../../src/reducers/project-state'
import { setProjectTitle } from '../../../src/reducers/project-title'
import { renderInEditor, vmOf } from '../render-in-editor'

/** What the fake shell does; tests change it. */
const shell = {
  state: { canSave: true, reason: null as string | null, accountLabel: 'mentor@example.com' as string | null },
  /** What the next `cloud_save` calls reject with, in turn; none left: they succeed. */
  failures: [] as unknown[],
  saves: [] as Record<string, string>[],
  files: 0,
  home: [] as unknown[],
  open: null as unknown,
}

const invoke = (cmd: string, args?: unknown, options?: { headers: Record<string, string> }): Promise<unknown> => {
  switch (cmd) {
    case 'cloud_state':
      return Promise.resolve(shell.state)
    case 'cloud_save': {
      shell.saves.push(options?.headers ?? {})
      const failure = shell.failures.shift()
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- commands reject with objects
      if (failure) return Promise.reject(failure)
      return Promise.resolve({ doc: 'doc-1', rev: shell.saves.length, updatedAt: '2026-12-24T03:02:00Z' })
    }
    case 'cloud_take_open': {
      const { open } = shell
      shell.open = null
      return Promise.resolve(open)
    }
    case 'show_home_window':
      shell.home.push(args)
      return Promise.resolve()
    case 'pick_save_path':
      return Promise.resolve('/x/a.tb')
    case 'write_project_file':
      shell.files++
      return Promise.resolve()
    default:
      return Promise.resolve()
  }
}

beforeEach(() => {
  Object.assign(shell, {
    state: { canSave: true, reason: null, accountLabel: 'mentor@example.com' },
    failures: [],
    saves: [],
    files: 0,
    home: [],
    open: null,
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

const setUp = (size = 3) => {
  const store = createEditorStore()
  store.dispatch(requestNewProject())
  store.dispatch(onFetchedProjectData({}))
  store.dispatch(onLoadedProject('LOADING_VM_NEW_DEFAULT', true))
  store.dispatch(setProjectTitle('Đèn báo hiệu'))
  const vm = vmOf(store)
  const saveSb3 = vi.spyOn(vm.project, 'saveSb3').mockResolvedValue(new Blob([new Uint8Array(size)]))
  const load = vi.spyOn(vm.project, 'load').mockResolvedValue()
  renderInEditor(
    <MenuRefProvider>
      <MenuFile />
      <SaveStatus />
      <SaveDialogs />
    </MenuRefProvider>,
    store,
  )
  return { store, vm, saveSb3, load }
}

const ctrlS = () => act(() => void fireEvent.keyDown(document, { key: 's', ctrlKey: true }))
const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name, hidden: true }))
const status = () => screen.getByRole('status').textContent
const saved = () => waitFor(() => expect(status()).toBe('Saved to the cloud'))

const saveToTheCloud = async () => {
  ctrlS()
  await click('Save')
  await saved()
}

describe('the first save', () => {
  test('asks for a name and a place, the cloud of the signed-in account chosen', async () => {
    const { store } = setUp()
    store.dispatch(setProjectChanged())
    expect(status()).toBe('Not saved')
    ctrlS()
    expect(await screen.findByText('mentor@example.com')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /^Cloud/ }).getAttribute('aria-checked')).toBe('true')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Đèn nháy' } })
    await click('Save')
    await saved()
    expect(shell.saves).toEqual([{ 'x-project-title': encodeURIComponent('Đèn nháy') }])
    expect(store.getState().scratchGui.projectTitle).toBe('Đèn nháy')
    expect(store.getState().scratchGui.projectChanged).toBe(false)
  })

  test('is followed by saves to the same project, without asking', async () => {
    const { store } = setUp()
    await saveToTheCloud()
    act(() => void store.dispatch(setProjectChanged()))
    expect(status()).toBe('Unsaved changes')
    ctrlS()
    await saved()
    expect(shell.saves[1]?.['x-project-doc']).toBe('doc-1')
    expect(screen.queryByText('Save project')).toBeNull()
  })

  test('can go to this computer instead, which later saves write again', async () => {
    setUp()
    ctrlS()
    fireEvent.click(await screen.findByRole('radio', { name: /^This computer/ }))
    await click('Save')
    await waitFor(() => expect(status()).toBe('Saved on this computer'))
    ctrlS()
    await waitFor(() => expect(shell.files).toBe(2))
    expect(shell.saves).toEqual([])
  })

  test.each([
    ['offline', 'No network'],
    ['student', 'Not yet for student accounts'],
    ['unavailable', 'Not available yet'],
  ])('locks the cloud when %s, and chooses the computer', async (reason, why) => {
    shell.state = { canSave: false, reason, accountLabel: null }
    setUp()
    ctrlS()
    expect(await screen.findByText(why)).toBeTruthy()
    expect(screen.getByRole('radio', { name: /^Cloud/, hidden: true }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('radio', { name: /^This computer/ }).getAttribute('aria-checked')).toBe('true')
  })

  test('goes straight to a file in a shell without cloud save', async () => {
    shell.state = undefined as never
    setUp()
    ctrlS()
    await waitFor(() => expect(shell.files).toBe(1))
    expect(screen.queryByText('Save project')).toBeNull()
  })
})

describe('when the cloud refuses', () => {
  const failNext = async (...failures: unknown[]) => {
    const context = setUp()
    await saveToTheCloud()
    shell.failures = failures
    act(() => void context.store.dispatch(setProjectChanged()))
    ctrlS()
    return context
  }

  test('a newer version: saved as a new project, without the card', async () => {
    await failNext({ code: 'PROJECT_CONFLICT', rev: 7, updatedAt: '2026-12-24T03:02:00Z' })
    await click('Save as new project')
    await saved()
    expect(shell.saves[2]?.['x-project-doc']).toBeUndefined()
  })

  test('a newer version: overwritten only when asked, over the version reported', async () => {
    await failNext({ code: 'PROJECT_CONFLICT', rev: 7 })
    await click('Overwrite')
    await saved()
    expect(shell.saves[2]).toMatchObject({ 'x-project-doc': 'doc-1', 'x-project-overwrite-rev': '7' })
  })

  test('a newer version, cancelled: nothing is overwritten and the project stays unsaved', async () => {
    const { store } = await failNext({ code: 'PROJECT_CONFLICT', rev: 7 })
    await click('Cancel')
    await waitFor(() => expect(status()).toBe('Couldn’t save'))
    expect(shell.saves).toHaveLength(2)
    expect(store.getState().scratchGui.projectChanged).toBe(true)
  })

  test('the account is full', async () => {
    await failNext({ code: 'PROJECT_LIMIT_REACHED' })
    expect(await screen.findByText('You have 100 projects. Delete some or save to this computer.')).toBeTruthy()
    await click('My projects')
    await waitFor(() => expect(shell.home).toEqual([{ target: 'projects' }]))
  })

  test('the session expired: sign in, or save to the computer', async () => {
    await failNext('SESSION_EXPIRED')
    await click('Sign in')
    await waitFor(() => expect(shell.home).toEqual([{ target: 'sign_in' }]))
    shell.state = { canSave: false, reason: 'signed_out', accountLabel: null }
    ctrlS()
    expect(await screen.findByText('Sign in again to save to the cloud.')).toBeTruthy()
    await click('Save to computer')
    await waitFor(() => expect(shell.files).toBe(1))
  })

  test('the project belongs to another account', async () => {
    await failNext({ code: 'other_account' })
    expect(await screen.findByText('This project belongs to another account.')).toBeTruthy()
    await click('Cancel')
    expect(getCloudDoc()).toBeNull()
  })

  test.each(['PROJECT_NOT_FOUND', 'PROJECT_TOO_LARGE', 'PROJECTS_NOT_ALLOWED'])(
    '%s offers a way to keep the work',
    async (code) => {
      await failNext({ code })
      expect(
        await screen.findAllByRole('button', { name: /Save to computer|Save as new/, hidden: true }),
      ).not.toEqual([])
    },
  )

  test('a project over the limit is not sent', async () => {
    setUp(MAX_CLOUD_BYTES + 1)
    ctrlS()
    await click('Save')
    expect(await screen.findByText('The cloud takes up to 5 MB.')).toBeTruthy()
    expect(shell.saves).toEqual([])
  })

  test.each([
    ['offline', 'Not in the cloud yet'],
    ['STORAGE_FULL', 'Couldn’t save'],
    ['RATE_LIMITED', 'Couldn’t save'],
    ['UNAVAILABLE', 'Couldn’t save'],
  ])('%s: a line with Retry and Save to computer', async (code, shown) => {
    await failNext({ code })
    await waitFor(() => expect(status()).toBe(shown))
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t save to the cloud.')
    await click('Retry')
    await saved()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('the shell’s “Save changes?” box', () => {
  test('gets saved only once the service has the project', async () => {
    const { store } = setUp()
    await saveToTheCloud()
    act(() => void store.dispatch(setProjectChanged()))
    await act(async () => expect(await window.__thingblockHost?.save()).toBe('saved'))
    shell.failures = [{ code: 'UNAVAILABLE' }]
    act(() => void store.dispatch(setProjectChanged()))
    await act(async () => expect(await window.__thingblockHost?.save()).toBe('failed'))
  })

  test('gets cancelled when the first save is dismissed', async () => {
    setUp()
    let outcome: Promise<string> | undefined
    act(() => void (outcome = window.__thingblockHost?.save()))
    await click('Cancel')
    await expect(outcome).resolves.toBe('cancelled')
  })

  test('saves once more when the project changed during the save', async () => {
    const { store, vm, saveSb3 } = setUp()
    await saveToTheCloud()
    saveSb3.mockImplementationOnce(() => {
      void vm.events.emit('PROJECT_CHANGED')
      return Promise.resolve(new Blob([new Uint8Array(1)]))
    })
    act(() => void store.dispatch(setProjectChanged()))
    await act(async () => expect(await window.__thingblockHost?.save()).toBe('saved'))
    expect(shell.saves).toHaveLength(3)
  })
})

describe('a project chosen on the home screen', () => {
  const announce = () => {
    shell.open = { doc: 'doc-9', title: 'Xe dò line', content: 'UEsDBA==' }
    act(() => void window.dispatchEvent(new Event(INTENT_EVENT)))
  }

  test('opens, and saves go back to it', async () => {
    const { store, load } = setUp()
    announce()
    await saved()
    expect([...new Uint8Array(load.mock.calls[0]?.[0] as ArrayBuffer)]).toEqual([80, 75, 3, 4])
    expect(store.getState().scratchGui.projectTitle).toBe('Xe dò line')
    ctrlS()
    await waitFor(() => expect(shell.saves[0]?.['x-project-doc']).toBe('doc-9'))
  })

  test.each([
    ['Cancel', 0],
    ['Don’t save', 1],
  ])('over unsaved changes asks first: %s', async (answer, loads) => {
    const { store, load } = setUp()
    act(() => void store.dispatch(setProjectChanged()))
    announce()
    await click(answer)
    await waitFor(() => expect(screen.queryByText('Save changes?')).toBeNull())
    await waitFor(() => expect(load).toHaveBeenCalledTimes(loads))
  })

  test('over unsaved changes, Save keeps them before opening', async () => {
    const { store, load } = setUp()
    await saveToTheCloud()
    act(() => void store.dispatch(setProjectChanged()))
    announce()
    await click('Save')
    await waitFor(() => expect(load).toHaveBeenCalled())
    expect(shell.saves).toHaveLength(2)
  })
})
