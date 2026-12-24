/**
 * Saving the open project, the one way for the File menu, Ctrl+S, the dialogs and the shell's "Save changes?" box
 * (`window.__thingblockHost.save()`). A project is marked saved only when the service or the disk has taken it, and only
 * if it did not change while being written.
 *
 * In the ThingEdu shell a project can live in the cloud (ADR-11): the first save asks where, later ones go to the same
 * place. Elsewhere, and in a shell without cloud save, projects go to files as before.
 */
import type VM from '@thingblock/thingblock-vm'
import type { EditorStore } from '../../app/store'
import { setProjectUnchanged } from '../../reducers/project-changed'
import { setProjectTitle } from '../../reducers/project-title'
import { type SaveDialog, setSaveDialog, setSaveLocation, setSavePhase } from '../../reducers/save-state'
import { isThingEduShell } from '../desktop-host'
import log from '../log'
import {
  type CloudSaveOptions,
  cloudFailure,
  type CloudState,
  MAX_CLOUD_BYTES,
  readCloudState,
  saveToCloudCommand,
  showHomeWindow,
} from './cloud-bridge'
import { getCloudDoc, getCurrentFile, getProjectGeneration, setCloudDoc, showFileInWindowTitle } from './project-file'
import saveProject from './save-project'

export type SaveOutcome = 'saved' | 'cancelled' | 'failed'

/** The user's answer to a dialog; null when dismissed. */
export type DialogAnswer = { choice: string; title?: string } | null

const DEFAULT_MAX_PROJECTS = 100

const createSaver = (vm: VM, store: EditorStore) => {
  // How many times the project changed, to tell whether it did while being written
  let changes = 0
  let answerDialog: ((answer: DialogAnswer) => void) | null = null
  let running: { saveAs: boolean; generation: number; promise: Promise<SaveOutcome> } | null = null

  vm.events.on('PROJECT_CHANGED', () => changes++)
  vm.events.on('PROJECT_LOADED', () => store.dispatch(setSaveLocation(null)))

  const title = () => store.getState().scratchGui.projectTitle.trim().slice(0, 100) || 'ThingBlock'

  const ask = (dialog: SaveDialog) =>
    new Promise<DialogAnswer>((resolve) => {
      answerDialog?.(null)
      answerDialog = resolve
      store.dispatch(setSaveDialog(dialog))
    })

  const answer = (value: DialogAnswer) => {
    const resolve = answerDialog
    answerDialog = null
    store.dispatch(setSaveDialog(null))
    resolve?.(value)
  }

  const markUnchanged = (before: number) => {
    if (changes === before) store.dispatch(setProjectUnchanged())
  }

  // Whether another project took the editor since. What a save answers then is about a project that is gone: nothing
  // of it may reach the new one, so the save ends as cancelled (ADR-11 D6)
  const left = (generation: number) => getProjectGeneration() !== generation

  // Calls `saveProject` at once: outside the shell nothing may come between Ctrl+S and the browser's save dialog
  const toFile = async (saveAs: boolean): Promise<SaveOutcome> => {
    const generation = getProjectGeneration()
    const before = changes
    const saved = await saveProject({
      saveProjectSb3: () => vm.project.saveSb3(),
      projectTitle: store.getState().scratchGui.projectTitle,
      dispatch: store.dispatch,
      saveAs,
    })
    if (left(generation)) return 'cancelled'
    if (typeof saved === 'string') return saved
    // A browser download may still be cancelled or thrown away, so the project stays unsaved
    if (!saved.downloaded) {
      store.dispatch(setSaveLocation('computer'))
      markUnchanged(before)
    }
    return 'saved'
  }

  const failed = (offline = false): SaveOutcome => {
    store.dispatch(setSavePhase(offline ? 'offline' : 'failed'))
    return 'failed'
  }

  const toCloud = async (options: Omit<CloudSaveOptions, 'title'>): Promise<SaveOutcome> => {
    const generation = getProjectGeneration()
    const name = title()
    const before = changes
    store.dispatch(setSavePhase('saving'))
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await (await vm.project.saveSb3()).arrayBuffer())
    } catch (error) {
      log.warn(error)
      return left(generation) ? 'cancelled' : failed()
    }
    // The bytes may already be the next project's
    if (left(generation)) return 'cancelled'
    if (bytes.byteLength > MAX_CLOUD_BYTES) return offerComputer({ kind: 'tooLarge' })
    try {
      const saved = await saveToCloudCommand(bytes, { ...options, title: name })
      if (left(generation)) return 'cancelled'
      setCloudDoc(saved.doc)
      showFileInWindowTitle(name)
      store.dispatch(setProjectTitle(name))
      store.dispatch(setSaveLocation('cloud'))
      markUnchanged(before)
      return 'saved'
    } catch (error) {
      log.warn(error)
      return left(generation) ? 'cancelled' : recover(cloudFailure(error), options)
    }
  }

  const stop = (outcome: SaveOutcome = 'cancelled') => {
    store.dispatch(setSavePhase('failed'))
    return outcome
  }

  // A question about the open project; dismissed when another one has taken the editor meanwhile
  const askAboutIt = async (dialog: SaveDialog) => {
    const generation = getProjectGeneration()
    const reply = await ask(dialog)
    return left(generation) ? null : reply
  }

  // A dialog whose ways out are: save to the computer instead, or give up
  const offerComputer = async (dialog: SaveDialog) => {
    const reply = await askAboutIt(dialog)
    return reply?.choice === 'computer' ? toFile(true) : stop()
  }

  const recover = async (
    failure: ReturnType<typeof cloudFailure>,
    options: Omit<CloudSaveOptions, 'title'>,
  ): Promise<SaveOutcome> => {
    // The next try of a new project uses the card the shell already made for it
    if (!options.doc && failure.doc) setCloudDoc(failure.doc)
    switch (failure.code) {
      case 'PROJECT_CONFLICT': {
        const reply = await askAboutIt({ kind: 'conflict', updatedAt: failure.updatedAt ?? null })
        if (reply?.choice === 'new') return toCloud({})
        if (reply?.choice === 'overwrite') {
          return toCloud({ doc: options.doc ?? failure.doc, overwriteRev: failure.rev })
        }
        return stop()
      }
      case 'PROJECT_LIMIT_REACHED': {
        const reply = await askAboutIt({ kind: 'full', maxProjects: failure.maxProjects ?? DEFAULT_MAX_PROJECTS })
        if (reply?.choice === 'computer') return toFile(true)
        if (reply?.choice === 'list') showHomeWindow('projects')
        return stop()
      }
      case 'SESSION_EXPIRED':
      case 'AUTH_REQUIRED':
        return expired()
      case 'PROJECT_TOO_LARGE':
        return offerComputer({ kind: 'tooLarge' })
      case 'PROJECTS_NOT_ALLOWED':
        return offerComputer({ kind: 'notAllowed' })
      case 'other_account':
        setCloudDoc(null)
        return offerComputer({ kind: 'otherAccount' })
      case 'PROJECT_NOT_FOUND': {
        setCloudDoc(null)
        const reply = await askAboutIt({ kind: 'deleted' })
        if (reply?.choice === 'new') return toCloud({})
        if (reply?.choice === 'computer') return toFile(true)
        return stop()
      }
      case 'offline':
        return failed(true)
      default:
        return failed()
    }
  }

  const expired = async () => {
    const reply = await askAboutIt({ kind: 'expired' })
    if (reply?.choice === 'computer') return toFile(true)
    if (reply?.choice === 'signIn') showHomeWindow('sign_in')
    return stop()
  }

  const chooseWhere = async (cloud: CloudState): Promise<SaveOutcome> => {
    const reply = await askAboutIt({ kind: 'save', title: title(), cloud })
    if (!reply) return 'cancelled'
    const name = reply.title?.trim()
    if (name) store.dispatch(setProjectTitle(name.slice(0, 100)))
    return reply.choice === 'cloud' ? toCloud({}) : toFile(true)
  }

  const inShell = async (saveAs: boolean): Promise<SaveOutcome> => {
    // A project in a file goes back to it, with or without a network
    if (!saveAs && getCurrentFile()) return toFile(false)
    const doc = saveAs ? null : getCloudDoc()
    const generation = getProjectGeneration()
    const cloud = await readCloudState()
    if (left(generation)) return 'cancelled'
    if (doc) {
      // The window holds another person's project: the only way to keep it is a file
      if (cloud?.reason === 'other_account') return offerComputer({ kind: 'otherAccount' })
      if (cloud?.reason === 'signed_out') return expired()
      // Offline and the like: ask again, with the cloud locked
      if (cloud && !cloud.canSave) return chooseWhere(cloud)
      return toCloud({ doc })
    }
    return cloud ? chooseWhere(cloud) : toFile(saveAs)
  }

  const save = (saveAs = false): Promise<SaveOutcome> => {
    // One save at a time: a repeated Ctrl+S, or one while a question is open, gets the same answer. A save of a
    // project that is gone says nothing about the open one
    const generation = getProjectGeneration()
    if (running?.generation === generation) {
      if (running.saveAs === saveAs || store.getState().scratchGui.saveState.dialog) return running.promise
    }
    const promise = (isThingEduShell() ? inShell(saveAs) : toFile(saveAs)).finally(() => {
      // An older save must leave a newer one's state alone
      if (running && running.promise !== promise) return
      running = null
      if (store.getState().scratchGui.saveState.phase === 'saving') store.dispatch(setSavePhase('idle'))
    })
    running = { saveAs, generation, promise }
    return promise
  }

  // For the shell's box, which closes the window on `saved`: that must mean the latest changes too
  const saveForShell = async (): Promise<SaveOutcome> => {
    const changed = () => store.getState().scratchGui.projectChanged
    let outcome = await save(false)
    // The save already under way may have read the project before its last change
    if (outcome === 'saved' && changed()) outcome = await save(false)
    return outcome === 'saved' && changed() ? 'failed' : outcome
  }

  return {
    save,
    saveForShell,
    saveToComputer: () => toFile(true),
    ask,
    answer,
    busy: () => running !== null || store.getState().scratchGui.saveState.dialog !== null,
  }
}

export type ProjectSaver = ReturnType<typeof createSaver>

const savers = new WeakMap<VM, ProjectSaver>()

/**
 * @param vm - The editor's VM.
 * @param store - The editor's store.
 * @returns The saver for this editor.
 */
export const projectSaver = (vm: VM, store: EditorStore) => {
  let saver = savers.get(vm)
  if (!saver) {
    saver = createSaver(vm, store)
    savers.set(vm, saver)
  }
  return saver
}
