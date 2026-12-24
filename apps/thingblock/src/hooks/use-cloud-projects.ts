import { useEffect } from 'react'
import { useAppSelector, useAppStore } from '../app/store'
import log from '../lib/log'
import { INTENT_EVENT, takeCloudProject } from '../lib/project/cloud-bridge'
import { leaveProject, setCloudDoc, showFileInWindowTitle } from '../lib/project/project-file'
import { projectSaver } from '../lib/project/project-saver'
import { showAlertWithTimeout } from '../reducers/alerts'
import { closeLoadingProject, openLoadingProject } from '../reducers/modals'
import { LoadingState, onLoadedProject, requestProjectUpload } from '../reducers/project-state'
import { setProjectTitle } from '../reducers/project-title'
import { setSaveLocation } from '../reducers/save-state'
import { useVm } from './use-vm'

const BUSY_RETRY_MS = 500

/**
 * Opens the cloud project chosen on the ThingEdu home screen: asks to save a changed project first, loads it, and makes
 * later saves go back to it.
 */
export const useCloudProjects = () => {
  const vm = useVm()
  const store = useAppStore()
  const projectShown = useAppSelector((state) => state.scratchGui.projectState.loadingState === LoadingState.SHOWING)

  useEffect(() => {
    const saver = projectSaver(vm, store)
    if (!projectShown) return

    let later: ReturnType<typeof setTimeout>
    const open = async () => {
      // Left with the shell until the save or the question under way is over
      clearTimeout(later)
      if (saver.busy()) {
        later = setTimeout(() => void open(), BUSY_RETRY_MS)
        return
      }
      const project = await takeCloudProject()
      if (!project) return
      const { projectChanged, projectTitle, saveState } = store.getState().scratchGui
      if (projectChanged) {
        const reply = await saver.ask({ kind: 'unsaved', title: projectTitle, location: saveState.location })
        if (reply?.choice !== 'discard' && !(reply?.choice === 'save' && (await saver.save()) === 'saved')) return
      }
      store.dispatch(requestProjectUpload())
      if (store.getState().scratchGui.projectState.loadingState !== LoadingState.LOADING_VM_FILE_UPLOAD) return
      store.dispatch(openLoadingProject())
      // Before the load, which clears the open project even when it fails: nothing may be saved over it after that
      leaveProject()
      store.dispatch(setSaveLocation(null))
      let loaded = false
      try {
        await vm.project.load(project.data)
        loaded = true
        setCloudDoc(project.doc)
        showFileInWindowTitle(project.title)
        store.dispatch(setProjectTitle(project.title))
        store.dispatch(setSaveLocation('cloud'))
      } catch (error) {
        log.warn(error)
        showFileInWindowTitle(null)
        showAlertWithTimeout(store.dispatch, 'openProjectError')
      }
      store.dispatch(onLoadedProject(LoadingState.LOADING_VM_FILE_UPLOAD, loaded))
      store.dispatch(closeLoadingProject())
    }

    const listen = () => void open()
    listen()
    window.addEventListener(INTENT_EVENT, listen)
    window.addEventListener('focus', listen)
    return () => {
      clearTimeout(later)
      window.removeEventListener(INTENT_EVENT, listen)
      window.removeEventListener('focus', listen)
    }
  }, [vm, store, projectShown])
}
