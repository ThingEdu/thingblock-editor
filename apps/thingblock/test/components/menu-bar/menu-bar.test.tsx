import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { createEditorStore } from '../../../src/app/store'
import Gui from '../../../src/components/gui/gui'
import { useHostLocale } from '../../../src/hooks/use-host-locale'
import { markThingEduShell } from '../../../src/lib/desktop-host'
import { selectLocale } from '../../../src/reducers/locales'
import { renderInEditor, vmOf } from '../render-in-editor'

// jsdom cannot inject a Blockly workspace
vi.mock('../../../src/components/blocks/blocks', () => ({ default: () => null }))

const invoke = vi.fn(() => Promise.resolve(null))

// Another desktop shell, such as ThingBlock's own app: Tauri, without the ThingEdu flag
const inOtherTauriApp = () => {
  window.__TAURI_INTERNALS__ = { invoke }
}

const inThingEduShell = () => {
  inOtherTauriApp()
  window.__THINGEDU_SHELL__ = true
}

afterEach(() => {
  delete window.__TAURI_INTERNALS__
  delete window.__THINGEDU_SHELL__
  delete document.documentElement.dataset.thingeduBack
  localStorage.clear()
  invoke.mockReset()
  invoke.mockImplementation(() => Promise.resolve(null))
})

const setUp = () => {
  const store = createEditorStore()
  store.dispatch(selectLocale('en'))
  vi.spyOn(vmOf(store).link, 'getPlatformStatus').mockResolvedValue(null)
  return renderInEditor(<Gui />, store)
}

const barButtons = () =>
  [...screen.getByRole('banner').querySelectorAll(':scope button, :scope input')].map(
    (element) => element.getAttribute('aria-label') ?? element.tagName,
  )

const openSettings = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Settings menu' }))
}

test('in the ThingEdu shell the bar has five things, and no tab strip', () => {
  inThingEduShell()
  setUp()

  expect(barButtons()).toEqual(['Home', 'File menu', 'INPUT', 'Select board', 'Settings menu'])
  expect(screen.queryByRole('img', { name: 'ThingBlock' })).toBeNull()
  expect(screen.queryByRole('tab')).toBeNull()
})

test.each([
  ['a browser', () => {}],
  ['a Tauri app that is not the ThingEdu shell', inOtherTauriApp],
])('in %s the bar, the menus and the tab strip stay as they were', (_, enter) => {
  enter()
  setUp()

  expect(barButtons()).toEqual(['Home', 'File menu', 'Edit menu', 'Select board', 'INPUT', 'Debug', 'Settings menu'])
  expect(screen.getByRole('img', { name: 'ThingBlock' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Code' })).toBeTruthy()
  openSettings()
  expect(screen.getByText('Language')).toBeTruthy()
  expect(screen.getByText('More settings…')).toBeTruthy()
})

test('back asks the shell for its home screen', () => {
  inThingEduShell()
  setUp()

  fireEvent.click(screen.getByRole('button', { name: 'Home' }))

  expect(invoke).toHaveBeenCalledWith('show_home_window')
})

test('the File menu of the shell offers New, both ways to open, Save and Save as', async () => {
  inThingEduShell()
  invoke.mockResolvedValue({ canSave: true, reason: null, accountLabel: null } as never)
  setUp()

  fireEvent.click(screen.getByRole('button', { name: 'File menu' }))
  await screen.findByText('Open my projects…')

  for (const name of ['New', 'Open my projects…', 'Open a file…', 'Save', 'Save as…'])
    expect(screen.getByText(name)).toBeTruthy()
})

test('the settings menu of the shell has Appearance, without the language or the link', () => {
  inThingEduShell()
  setUp()
  openSettings()
  expect(screen.queryByText('Language')).toBeNull()
  expect(screen.queryByText('More settings…')).toBeNull()

  fireEvent.click(screen.getByText('Appearance'))

  expect(screen.getByRole('combobox', { name: /^Block theme/ })).toBeTruthy()
  expect(screen.getByRole('combobox', { name: /^Color Mode/ })).toBeTruthy()
  expect(screen.queryByRole('combobox', { name: /^Language/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Link' })).toBeNull()
})

test('the settings menu of the shell opens the debugging tips', () => {
  inThingEduShell()
  const { store } = setUp()
  openSettings()

  fireEvent.click(screen.getByText('Debug'))

  expect(store.getState().scratchGui.modals.debugModal).toBe(true)
})

test('the settings menu of the shell opens About, with the source and the Scratch credit', () => {
  inThingEduShell()
  setUp()
  openSettings()

  fireEvent.click(screen.getByText('About'))

  expect(screen.getByRole('link', { name: 'Source code' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'scratch.mit.edu' })).toBeTruthy()
})

const HostLocale = () => {
  useHostLocale()
  return null
}

test.each([
  ['the ThingEdu shell', inThingEduShell, 'vi'],
  ['another Tauri app', inOtherTauriApp, 'en'],
  ['a browser', () => {}, 'en'],
])('a language chosen in another window of %s', (_, enter, expected) => {
  enter()
  const store = createEditorStore()
  store.dispatch(selectLocale('en'))
  renderInEditor(<HostLocale />, store)

  act(() => {
    localStorage.setItem('thingblock.locale', 'vi')
    window.dispatchEvent(new StorageEvent('storage', { key: 'thingblock.locale' }))
  })

  expect(store.getState().locales.locale).toBe(expected)
  expect(store.getState().scratchGui.projectChanged).toBe(false)
})

test.each([
  ['the ThingEdu shell', inThingEduShell, 'editor'],
  ['another Tauri app', inOtherTauriApp, undefined],
  ['a browser', () => {}, undefined],
])('the page is marked for the shell only in %s', (_, enter, mark) => {
  enter()

  markThingEduShell()

  expect(document.documentElement.dataset.thingeduBack).toBe(mark)
})

test('in the ThingEdu shell the Settings menu closes once an item is chosen', () => {
  inThingEduShell()
  setUp()
  openSettings()

  fireEvent.click(screen.getByText('Appearance'))

  expect(screen.getByRole('button', { name: 'Settings menu' }).getAttribute('aria-expanded')).toBe('false')
})
