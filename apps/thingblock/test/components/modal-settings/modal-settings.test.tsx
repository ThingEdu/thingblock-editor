import { fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { createEditorStore } from '../../../src/app/store'
import ModalSettings from '../../../src/components/modal-settings/modal-settings'
import { setLinkMode } from '../../../src/reducers/settings'
import { renderInEditor, vmOf } from '../render-in-editor'

afterEach(() => {
  history.replaceState(null, '')
})

test('choosing the link client sets the link mode in the store, the cookie and the VM', () => {
  const store = createEditorStore()
  store.dispatch(setLinkMode('cloud'))
  const vm = vmOf(store)
  const setVmLinkMode = vi.spyOn(vm.link, 'setLinkMode').mockReturnValue()
  const loadResourcePacks = vi.spyOn(vm.devices, 'loadResourcePacks').mockResolvedValue()
  renderInEditor(<ModalSettings onRequestClose={vi.fn()} />, store)
  fireEvent.click(screen.getByRole('button', { name: 'Link' }))

  expect(screen.getByRole('radio', { name: /Cloud client/ })).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByRole('radio', { name: /Link client/ }))

  expect(store.getState().scratchGui.settings.linkMode).toBe('link')
  expect(document.cookie).toContain('scratchlinkmode=link')
  expect(setVmLinkMode).toHaveBeenCalledWith('link')
  expect(loadResourcePacks).toHaveBeenCalled()
})

test('in the ThingEdu shell About shows the app’s version', async () => {
  window.__THINGEDU_SHELL__ = true
  window.__TAURI_INTERNALS__ = {
    invoke: (cmd) => Promise.resolve(cmd === 'plugin:app|version' ? '0.9.0-preview-20261224.6' : null),
  }
  renderInEditor(<ModalSettings initialTab="about" onRequestClose={vi.fn()} />)

  expect(await screen.findByText('Version 0.9.0-preview-20261224.6')).toBeTruthy()
  delete window.__THINGEDU_SHELL__
  delete window.__TAURI_INTERNALS__
})
