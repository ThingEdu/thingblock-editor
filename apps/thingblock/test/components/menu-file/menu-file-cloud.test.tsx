// "Open my projects…" leads to the home screen's cloud list, so it is offered only when the cloud answers.
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import MenuFile from '../../../src/components/menu-file/menu-file'
import { MenuRefProvider } from '../../../src/contexts/menu-ref-context'
import { renderInEditor } from '../render-in-editor'

let state: unknown
let calls: string[]

beforeEach(() => {
  calls = []
  window.__THINGEDU_SHELL__ = true
  window.__TAURI_INTERNALS__ = {
    invoke: (cmd) => {
      calls.push(cmd)
      return Promise.resolve(cmd === 'cloud_state' ? state : null)
    },
  }
})

afterEach(() => {
  delete window.__THINGEDU_SHELL__
  delete window.__TAURI_INTERNALS__
})

const openMenu = async (reason: string | null) => {
  state = { canSave: reason === null, reason, accountLabel: null }
  renderInEditor(
    <MenuRefProvider>
      <MenuFile />
    </MenuRefProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'File menu' }))
  await waitFor(() => expect(calls).toContain('cloud_state'))
  await new Promise((done) => setTimeout(done, 20))
  return screen.queryByText('Open my projects…')?.closest('li') ?? null
}

test('offered when the account can use the cloud', async () => {
  const item = await openMenu(null)
  fireEvent.click(item as HTMLElement)
  expect(calls).toContain('show_home_window')
})

test.each(['unavailable', 'student', 'not_allowed'])('not listed when the cloud is %s', async (reason) => {
  expect(await openMenu(reason)).toBeNull()
  expect(screen.getByText('Open a file…')).toBeTruthy()
})

test.each([
  ['offline', 'No network'],
  ['signed_out', 'Session expired'],
  ['other_account', 'Signed in as another account'],
])('greyed out with the reason when %s', async (reason, text) => {
  const item = await openMenu(reason)
  expect(item?.getAttribute('aria-disabled')).toBe('true')
  expect(item?.textContent).toContain(text)
  fireEvent.click(item as HTMLElement)
  expect(calls).not.toContain('show_home_window')
})
