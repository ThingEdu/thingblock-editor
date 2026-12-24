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

// The shell's opener script takes new-window links that are not already handled, and the editor window may not call it
test('in the ThingEdu shell a new-window web link is opened as a new window, which the shell sends to the browser', () => {
  window.__THINGEDU_SHELL__ = true
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  stop = openNewWindowLinksThroughShell()

  const event = click(link('https://thingedges.com/collections/thing-edu'))

  expect(event.defaultPrevented).toBe(true)
  expect(open).toHaveBeenCalledWith('https://thingedges.com/collections/thing-edu', '_blank')
})

test('other links, and links outside the shell, are left alone', () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  stop = openNewWindowLinksThroughShell()
  document.addEventListener('click', (e) => e.preventDefault(), { once: true })
  click(link('https://example.org/'))
  stop()

  window.__THINGEDU_SHELL__ = true
  stop = openNewWindowLinksThroughShell()
  document.body.innerHTML = '<a href="#top">top</a>'
  click(document.querySelector('a') as HTMLElement)

  expect(open).not.toHaveBeenCalled()
})
