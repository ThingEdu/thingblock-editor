import classNames from 'classnames'
import { defineMessage, defineMessages, FormattedMessage, useIntl } from 'react-intl'
import { useAppDispatch, useAppSelector } from '../../app/store'
import { useMenuNavigation } from '../../hooks/use-menu-navigation'
import dropdownCaret from '../../lib/assets/icon--dropdown-caret.svg'
import settingsIcon from '../../lib/assets/icon--settings.svg'
import { isThingEduShell } from '../../lib/desktop-host'
import { type ColorMode, offeredColorModes } from '../../lib/settings/color-mode'
import { persistColorMode } from '../../lib/settings/color-mode/persistence'
import { type Theme, themeMap } from '../../lib/settings/theme'
import { persistTheme } from '../../lib/settings/theme/persistence'
import { openAboutModal, openDebugModal, openSettingsModal } from '../../reducers/modals'
import { setColorMode, setTheme } from '../../reducers/settings'
import BarIcon from '../menu-bar/bar-icon'
import menuBarStyles from '../menu-bar/menu-bar.module.css'
import MenuLanguage from '../menu-language/menu-language'
import MenuPreference from '../menu-preference/menu-preference'
import Menu, { MenuItem, MenuSection } from '../menu/menu'
import themeIcon from './icon--theme.svg'
import styles from './menu-settings.module.css'

const settingsMenuAriaMessage = defineMessage({
  id: 'gui.aria.settingsMenu',
  defaultMessage: 'Settings menu',
  description: 'accessibility label for settings menu',
})

const submenuLabels = defineMessages({
  theme: {
    defaultMessage: 'Theme',
    description: 'Theme sub-menu',
    id: 'gui.menuBar.theme',
  },
  colorMode: {
    defaultMessage: 'Color Mode',
    description: 'Color mode sub-menu',
    id: 'gui.menuBar.colorMode',
  },
})

const shellItems = defineMessages({
  appearance: {
    defaultMessage: 'Appearance',
    description: 'Settings item of the ThingEdu shell that opens the block theme and color mode choices',
    id: 'gui.menuBar.appearance',
  },
  debug: {
    defaultMessage: 'Debug',
    description: 'accessibility text for the debug button',
    id: 'gui.menuBar.debug',
  },
  about: {
    defaultMessage: 'About',
    description: 'Sidebar label for the section about ThingBlock',
    id: 'gui.settingsModal.aboutTab',
  },
})

/**
 * The ThingEdu shell's Settings menu, an icon button: the appearance choices, the debugging tips, and about ThingBlock.
 * The language is the app's, chosen on its home screen.
 * @returns The menu's button, with the menu while it is open.
 */
const ShellMenuSettings = () => {
  const intl = useIntl()
  const dispatch = useAppDispatch()
  const isRtl = useAppSelector((state) => state.locales.isRtl)
  const { isExpanded, handleOnOpen, handleOnClose, handleKeyDown, handleKeyDownOpenMenu, menuRef } =
    useMenuNavigation<HTMLButtonElement>()
  const items = [
    { message: shellItems.appearance, open: openSettingsModal },
    { message: shellItems.debug, open: openDebugModal },
    { message: shellItems.about, open: openAboutModal },
  ]

  return (
    <button
      className={classNames(menuBarStyles.menuBarItem, menuBarStyles.hoverable, {
        [menuBarStyles.active]: isExpanded(),
      })}
      aria-expanded={isExpanded()}
      aria-label={intl.formatMessage(settingsMenuAriaMessage)}
      onClick={handleOnOpen}
      onKeyDown={handleKeyDown}
      ref={menuRef}
    >
      <BarIcon name="settings" />
      <div className={menuBarStyles.menuBarMenu}>
        <Menu open={isExpanded()} place={isRtl ? 'right' : 'left'} onRequestClose={handleOnClose}>
          {items.map(({ message, open }) => (
            <MenuItem
              key={message.id}
              onClick={() => {
                handleOnClose()
                dispatch(open())
              }}
              isDataMenuItem
              onParentKeyDown={handleKeyDownOpenMenu}
            >
              <FormattedMessage {...message} />
            </MenuItem>
          ))}
        </Menu>
      </div>
    </button>
  )
}

/**
 * The menu bar's Settings menu: the language, the block theme and the color mode, each remembered on this machine, and
 * the item that opens the settings modal.
 * @returns The menu's button, with the menu while it is open.
 */
const WebMenuSettings = () => {
  const intl = useIntl()
  const dispatch = useAppDispatch()
  const isRtl = useAppSelector((state) => state.locales.isRtl)
  const colorMode = useAppSelector((state) => state.scratchGui.settings.colorMode)
  const theme = useAppSelector((state) => state.scratchGui.settings.theme)
  const { isExpanded, handleOnOpen, handleOnClose, handleKeyDown, handleKeyDownOpenMenu, menuRef } =
    useMenuNavigation<HTMLButtonElement>()

  const handleChangeColorMode = (newColorMode: ColorMode) => {
    dispatch(setColorMode(newColorMode))
    persistColorMode(newColorMode)
  }
  const handleChangeTheme = (newTheme: Theme) => {
    dispatch(setTheme(newTheme))
    persistTheme(newTheme)
  }

  return (
    <button
      className={classNames(menuBarStyles.menuBarItem, menuBarStyles.hoverable, {
        [menuBarStyles.active]: isExpanded(),
      })}
      aria-expanded={isExpanded()}
      aria-label={intl.formatMessage(settingsMenuAriaMessage)}
      onClick={handleOnOpen}
      onKeyDown={handleKeyDown}
      ref={menuRef}
    >
      <img alt="" src={settingsIcon} />
      <span className={styles.dropdownLabel}>
        <FormattedMessage defaultMessage="Settings" description="Settings menu" id="gui.menuBar.settings" />
      </span>
      <img alt="" src={dropdownCaret} />
      <div className={menuBarStyles.menuBarMenu}>
        {/* At the bar's far end, so it and its submenus open inward */}
        <Menu open={isExpanded()} place={isRtl ? 'right' : 'left'} onRequestClose={handleOnClose}>
          <MenuSection>
            <MenuLanguage depth={2} />
            <MenuPreference
              itemsMap={themeMap}
              onChange={handleChangeTheme}
              defaultMenuIconSrc={themeIcon}
              submenuLabel={submenuLabels.theme}
              selectedItemKey={theme}
              depth={2}
            />
            <MenuPreference
              itemsMap={offeredColorModes}
              onChange={handleChangeColorMode}
              submenuLabel={submenuLabels.colorMode}
              selectedItemKey={colorMode}
              depth={2}
            />
          </MenuSection>
          <MenuSection>
            <MenuItem
              onClick={() => {
                handleOnClose()
                dispatch(openSettingsModal())
              }}
              isDataMenuItem
              onParentKeyDown={handleKeyDownOpenMenu}
            >
              <FormattedMessage
                defaultMessage="More settings…"
                description="Settings menu item that opens the settings modal"
                id="gui.menuBar.moreSettings"
              />
            </MenuItem>
          </MenuSection>
        </Menu>
      </div>
    </button>
  )
}

/**
 * The menu bar's Settings menu, shorter in the ThingEdu shell.
 * @returns The settings button for where the editor runs.
 */
const MenuSettings = () => (isThingEduShell() ? <ShellMenuSettings /> : <WebMenuSettings />)

export default MenuSettings
