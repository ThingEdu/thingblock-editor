import { afterEach, expect, test, vi } from 'vitest'
import { openNewWindowLinksThroughShell } from '../../src/lib/desktop-host'

let stop = () => {}

afterEach(() => {
  stop()
  delete window.__THINGEDU_SHELL__
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const link = (href: string, target = '_blank') => {
  document.body.innerHTML = `<a href="${href}" target="${target}"><span>Learn more</span></a>`
  return document.querySelector('span') as HTMLElement
}

const click = (element: HTMLElement) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true })
  element.dispatchEvent(event)
  return event
}

test('other links, and links outside the shell, are left alone', () => {
  const shellHandler = vi.fn()
  document.body.addEventListener('click', shellHandler)
  stop = openNewWindowLinksThroughShell()
  click(link('https://example.org/'))
  stop()

  window.__THINGEDU_SHELL__ = true
  stop = openNewWindowLinksThroughShell()
  document.body.innerHTML = '<a href="#top">top</a>'
  click(document.querySelector('a') as HTMLElement)
  document.body.removeEventListener('click', shellHandler)

  expect(shellHandler).toHaveBeenCalledTimes(2)
})

// The shell's own script (its shell plugin) listens on the body: it cancels the click and asks for a command the
// editor window may not use, so the link must never reach it
test('a new-window web link never reaches the shell’s handler on the body, and the webview opens it', () => {
  window.__THINGEDU_SHELL__ = true
  const shellHandler = vi.fn((e: Event) => e.preventDefault())
  document.body.addEventListener('click', shellHandler)
  stop = openNewWindowLinksThroughShell()

  const event = click(link('https://thingedges.com/collections/thing-edu'))
  document.body.removeEventListener('click', shellHandler)

  expect(shellHandler).not.toHaveBeenCalled()
  // Not cancelled: the webview asks for the new window, which the shell sends to the system browser
  expect(event.defaultPrevented).toBe(false)
})
