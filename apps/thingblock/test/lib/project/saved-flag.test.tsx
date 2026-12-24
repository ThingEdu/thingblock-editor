// A saved project is no longer "changed", or closing the window asks to save it again (T-429 AC5).
import { fireEvent, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { createEditorStore } from '../../../src/app/store'
import MenuFile from '../../../src/components/menu-file/menu-file'
import { MenuRefProvider } from '../../../src/contexts/menu-ref-context'
import { forgetCurrentFile } from '../../../src/lib/project/project-file'
import { setProjectChanged } from '../../../src/reducers/project-changed'
import { renderInEditor, vmOf } from '../../components/render-in-editor'

afterEach(() => {
  delete window.__TAURI_INTERNALS__
  forgetCurrentFile()
})

const setUp = (written: () => Promise<unknown> = () => Promise.resolve()) => {
  const write = vi.fn(written)
  window.__TAURI_INTERNALS__ = {
    invoke: (cmd) =>
      cmd === 'pick_save_path'
        ? Promise.resolve('/x/a.tb')
        : cmd === 'write_project_file'
          ? write()
          : Promise.resolve(),
  }
  const store = createEditorStore()
  const vm = vmOf(store)
  vi.spyOn(vm.project, 'saveSb3').mockResolvedValue(new Blob([new Uint8Array([1])]))
  renderInEditor(
    <MenuRefProvider>
      <MenuFile />
    </MenuRefProvider>,
    store,
  )
  store.dispatch(setProjectChanged())
  return { store, vm, write }
}

test('a save to a file marks the project saved', async () => {
  const { store } = setUp()
  fireEvent.keyDown(document, { key: 's', ctrlKey: true })
  await waitFor(() => expect(store.getState().scratchGui.projectChanged).toBe(false))
})

test('a change made while the file is written keeps the project changed', async () => {
  let finish = () => {}
  const { store, vm, write } = setUp(() => new Promise<void>((done) => (finish = done)))
  fireEvent.keyDown(document, { key: 's', ctrlKey: true })
  await waitFor(() => expect(write).toHaveBeenCalled())
  void vm.events.emit('PROJECT_CHANGED')
  finish()
  await new Promise((done) => setTimeout(done, 20))
  expect(store.getState().scratchGui.projectChanged).toBe(true)
})
