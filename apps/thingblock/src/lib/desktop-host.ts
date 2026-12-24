/**
 * Whether the editor runs in the ThingEdu app's shell, which sets `__THINGEDU_SHELL__` before the page's scripts. The
 * shell has a home screen that chooses the language, so the editor's top bar and menus are shorter there. Another
 * desktop shell is not this one: for saving and opening files, see `isDesktopApp`.
 * @returns True inside the ThingEdu shell.
 */
export const isThingEduShell = () => !!window.__THINGEDU_SHELL__

/**
 * Marks the page in the ThingEdu shell: the styles for it hang off this attribute, and the shell leaves out its own
 * back button, since the editor's top bar has one.
 */
export const markThingEduShell = () => {
  if (isThingEduShell()) document.documentElement.dataset.thingeduBack = 'editor'
}

const WEB_LINK = /^https?:/

/**
 * In the ThingEdu shell, opens new-window web links with `window.open`, which the shell sends to the system browser.
 * Otherwise the shell's opener script takes the click and calls a command the editor window may not use.
 * @returns Removes the handling.
 */
export const openNewWindowLinksThroughShell = () => {
  // On the document, so that it runs before the shell's handler on the window, which skips handled clicks
  const handle = (event: MouseEvent) => {
    if (!isThingEduShell() || event.defaultPrevented || event.button !== 0) return
    const link = event.target instanceof Element ? event.target.closest('a') : null
    if (link?.target !== '_blank' || !WEB_LINK.test(link.href)) return
    event.preventDefault()
    window.open(link.href, '_blank')
  }
  document.addEventListener('click', handle)
  return () => document.removeEventListener('click', handle)
}
