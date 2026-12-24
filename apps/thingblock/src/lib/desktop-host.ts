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
 * In the ThingEdu shell, keeps new-window web links from the shell's own script on the body: it cancels the click and
 * asks for a command the editor window may not use. Left alone, the webview asks for a new window, which the shell
 * sends to the system browser.
 * @returns Removes the handling.
 */
export const openNewWindowLinksThroughShell = () => {
  // While the click goes down, so that nothing on the way up sees it
  const handle = (event: MouseEvent) => {
    if (!isThingEduShell() || event.button !== 0) return
    const link = event.target instanceof Element ? event.target.closest('a') : null
    if (link?.target === '_blank' && WEB_LINK.test(link.href)) event.stopPropagation()
  }
  document.addEventListener('click', handle, true)
  return () => document.removeEventListener('click', handle, true)
}
