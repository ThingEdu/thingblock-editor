import classNames from 'classnames'
import { useCallback, useEffect, useState } from 'react'
import { defineMessage, FormattedMessage, useIntl } from 'react-intl'
import { useAppDispatch, useAppSelector, useAppStore } from '../../app/store'
import { useFileUploader } from '../../hooks/use-file-uploader'
import { useMenuNavigation } from '../../hooks/use-menu-navigation'
import { useVm } from '../../hooks/use-vm'
import dropdownCaret from '../../lib/assets/icon--dropdown-caret.svg'
import { isThingEduShell } from '../../lib/desktop-host'
import { type CloudState, readCloudState, showHomeWindow } from '../../lib/project/cloud-bridge'
import { cloudReasonMessage } from '../../lib/project/cloud-reason'
import { confirmReplaceProject } from '../../lib/project/native-dialogs'
import { showFileInWindowTitle, trackProjectLoads } from '../../lib/project/project-file'
import { projectSaver } from '../../lib/project/project-saver'
import sharedMessages from '../../lib/shared-messages'
import { requestNewProject } from '../../reducers/project-state'
import BarIcon from '../menu-bar/bar-icon'
import menuBarStyles from '../menu-bar/menu-bar.module.css'
import Menu, { MenuItem, MenuSection } from '../menu/menu'
import fileIcon from './icon--file.svg'

const fileMenu = defineMessage({
  id: 'gui.aria.fileMenu',
  defaultMessage: 'File menu',
  description: 'accessibility label for file menu',
})

// Refusals that may pass, so the item stays to say why; with any other the account has no cloud list to go to
const PASSING = ['offline', 'signed_out', 'other_account']

const isMac = navigator.platform.includes('Mac')

/**
 * The menu bar's File menu: a new project, loading a file, and saving to one. It also handles Ctrl+S
 * (Cmd+S on a Mac), and forgets the project's file whenever another project loads.
 * @returns The menu's button, with the menu while it is open.
 */
const MenuFile = () => {
  const intl = useIntl()
  const dispatch = useAppDispatch()
  const store = useAppStore()
  const vm = useVm()
  const isRtl = useAppSelector((state) => state.locales.isRtl)
  // The ThingEdu shell's bar shows the word alone, at every width
  const isShell = isThingEduShell()
  const { loadFromComputer } = useFileUploader()
  const { menuRef, isExpanded, handleKeyDown, handleKeyDownOpenMenu, handleOnOpen, handleOnClose } =
    useMenuNavigation<HTMLButtonElement>()

  // Read at the start and each time the menu opens: the network and the account change meanwhile
  const [cloud, setCloud] = useState<CloudState | null>(null)
  const open = isExpanded()
  useEffect(() => {
    if (!isShell) return
    let current = true
    void readCloudState().then((state) => {
      if (current) setCloud(state)
    })
    return () => {
      current = false
    }
  }, [isShell, open])
  const listed = cloud !== null && (cloud.canSave || PASSING.includes(cloud.reason ?? ''))

  // Saves to the project's place, asking where the first time, or always with `saveAs`
  const save = useCallback((saveAs: boolean) => projectSaver(vm, store).save(saveAs), [vm, store])

  // The shell's "Save changes?" box saves through this
  useEffect(() => {
    if (!isShell) return
    window.__thingblockHost = { save: () => projectSaver(vm, store).saveForShell() }
    return () => {
      delete window.__thingblockHost
    }
  }, [vm, store, isShell])

  useEffect(() => {
    const handleKeyPress = (event: KeyboardEvent) => {
      const modifier = isMac ? event.metaKey : event.ctrlKey
      if (modifier && event.key.toLowerCase() === 's') {
        event.preventDefault()
        // Shift turns it into "Save as"
        void save(event.shiftKey)
      }
    }
    document.addEventListener('keydown', handleKeyPress)
    return () => document.removeEventListener('keydown', handleKeyPress)
  }, [save])

  useEffect(() => {
    // Every project load (New, a file) forgets which file the previous
    // project was saved in, so Ctrl+S never overwrites another project's file.
    const stopTrackingProjectLoads = trackProjectLoads(vm.events)
    const handleProjectLoaded = () => showFileInWindowTitle(null)
    vm.events.on('PROJECT_LOADED', handleProjectLoaded)
    return () => {
      stopTrackingProjectLoads()
      vm.events.off('PROJECT_LOADED', handleProjectLoaded)
    }
  }, [vm])

  // The menu is done once an item is chosen
  const choose = (action: () => void) => () => {
    handleOnClose()
    action()
  }

  const handleClickNew = async () => {
    if (store.getState().scratchGui.projectChanged && !(await confirmReplaceProject(intl))) return
    dispatch(requestNewProject())
  }

  return (
    <button
      className={classNames(menuBarStyles.menuBarItem, menuBarStyles.hoverable, {
        [menuBarStyles.active]: isExpanded(),
      })}
      onClick={handleOnOpen}
      aria-label={intl.formatMessage(fileMenu)}
      aria-expanded={isExpanded()}
      ref={menuRef}
      onKeyDown={handleKeyDown}
    >
      {!isShell && <img alt="" src={fileIcon} />}
      <span className={isShell ? undefined : menuBarStyles.collapsibleLabel}>
        <FormattedMessage defaultMessage="File" description="Text for file dropdown menu" id="gui.menuBar.file" />
      </span>
      {isShell ? <BarIcon name="down" size={18} /> : <img alt="" src={dropdownCaret} />}
      <div className={menuBarStyles.menuBarMenu}>
        <Menu open={isExpanded()} place={isRtl ? 'left' : 'right'} onRequestClose={handleOnClose}>
          <MenuSection>
            <MenuItem
              onClick={choose(() => void handleClickNew())}
              isDataMenuItem
              onParentKeyDown={handleKeyDownOpenMenu}
            >
              <FormattedMessage
                defaultMessage="New"
                description="Menu bar item for creating a new project"
                id="gui.menuBar.new"
              />
            </MenuItem>
          </MenuSection>
          <MenuSection>
            {listed ? (
              <MenuItem
                className={cloud.canSave ? undefined : menuBarStyles.disabled}
                isDisabled={!cloud.canSave}
                onClick={choose(() => {
                  if (cloud.canSave) showHomeWindow('projects')
                })}
                isDataMenuItem
                onParentKeyDown={handleKeyDownOpenMenu}
              >
                <FormattedMessage
                  defaultMessage="Open my projects…"
                  description="Menu item of the ThingEdu shell that goes to the list of cloud projects"
                  id="gui.menuBar.openMine"
                />
                {cloud.canSave ? null : (
                  <span className={menuBarStyles.menuReason}>
                    {intl.formatMessage(cloudReasonMessage(cloud.reason))}
                  </span>
                )}
              </MenuItem>
            ) : null}
            <MenuItem
              onClick={choose(() => void loadFromComputer())}
              isDataMenuItem
              onParentKeyDown={handleKeyDownOpenMenu}
            >
              {isShell ? (
                <FormattedMessage
                  defaultMessage="Open a file…"
                  description="Menu item of the ThingEdu shell that opens a project file on this computer"
                  id="gui.menuBar.open"
                />
              ) : (
                intl.formatMessage(sharedMessages.loadFromComputerTitle)
              )}
            </MenuItem>
            <MenuItem onClick={choose(() => void save(false))} isDataMenuItem onParentKeyDown={handleKeyDownOpenMenu}>
              <FormattedMessage
                defaultMessage="Save"
                description="Menu bar item for saving the project to its file on the computer (asks where the first time)"
                id="gui.menuBar.saveToFile"
              />
              <span className={menuBarStyles.menuShortcut}>{isMac ? '⌘S' : 'Ctrl+S'}</span>
            </MenuItem>
            <MenuItem onClick={choose(() => void save(true))} isDataMenuItem onParentKeyDown={handleKeyDownOpenMenu}>
              <FormattedMessage
                defaultMessage="Save as…"
                description="Menu bar item for saving the project to a new file chosen on the computer"
                id="gui.menuBar.saveToFileAs"
              />
            </MenuItem>
          </MenuSection>
        </Menu>
      </div>
    </button>
  )
}

export default MenuFile
