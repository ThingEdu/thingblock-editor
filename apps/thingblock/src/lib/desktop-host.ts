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
