import { useEffect } from 'react'
import { useStore } from 'react-redux'
import { type RootState, useAppDispatch } from '../app/store'
import { SUPPORTED_LOCALES } from '../components/menu-language/menu-language'
import { isThingEduShell } from '../lib/desktop-host'
import { loadPreference } from '../lib/preferences/user-preferences'
import { selectLocale } from '../reducers/locales'

/**
 * In the ThingEdu shell, follows the language chosen on the home screen while the editor is open: that window shares this
 * one's storage, and writes the `locale` preference.
 */
export const useHostLocale = () => {
  const dispatch = useAppDispatch()
  const store = useStore<RootState>()

  useEffect(() => {
    if (!isThingEduShell()) return
    const follow = () => {
      const locale = loadPreference('locale')
      if (locale && SUPPORTED_LOCALES.includes(locale) && locale !== store.getState().locales.locale) {
        dispatch(selectLocale(locale))
      }
    }
    window.addEventListener('storage', follow)
    return () => window.removeEventListener('storage', follow)
  }, [dispatch, store])
}
