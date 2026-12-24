import { combineReducers } from 'redux'
import alertsReducer, { alertsInitialState } from './alerts'
import boardReducer, { boardInitialState } from './board'
import codeReducer, { codeInitialState } from './code'
import connectionModalReducer, { connectionModalInitialState } from './connection-modal'
import customProceduresReducer, { customProceduresInitialState } from './custom-procedures'
import editorTabReducer, { editorTabInitialState } from './editor-tab'
import loadedExtensionsReducer, { loadedExtensionsInitialState } from './loaded-extensions'
import modalReducer, { modalsInitialState } from './modals'
import platformReducer, { platformInitialState } from './platform'
import projectChangedReducer, { projectChangedInitialState } from './project-changed'
import projectStateReducer, { projectStateInitialState } from './project-state'
import projectTitleReducer, { projectTitleInitialState } from './project-title'
import saveStateReducer, { saveStateInitialState } from './save-state'
import settingsReducer, { settingsInitialState } from './settings'
import toolboxReducer, { toolboxInitialState } from './toolbox'
import vmReducer, { vmInitialState } from './vm'
import vmStatusReducer, { vmStatusInitialState } from './vm-status'
import workspaceMetricsReducer, { workspaceMetricsInitialState } from './workspace-metrics'

/**
 * Builds the editor's initial state.
 * @returns The initial state, with a new VM.
 */
export const buildInitialState = () => ({
  alerts: alertsInitialState,
  board: boardInitialState,
  code: codeInitialState,
  connectionModal: connectionModalInitialState,
  customProcedures: customProceduresInitialState,
  editorTab: editorTabInitialState,
  loadedExtensions: loadedExtensionsInitialState,
  modals: modalsInitialState,
  platform: platformInitialState,
  projectChanged: projectChangedInitialState,
  projectState: projectStateInitialState,
  projectTitle: projectTitleInitialState,
  saveState: saveStateInitialState,
  settings: settingsInitialState,
  toolbox: toolboxInitialState,
  vm: vmInitialState(),
  vmStatus: vmStatusInitialState,
  workspaceMetrics: workspaceMetricsInitialState,
})

const guiReducer = combineReducers({
  alerts: alertsReducer,
  board: boardReducer,
  code: codeReducer,
  connectionModal: connectionModalReducer,
  customProcedures: customProceduresReducer,
  editorTab: editorTabReducer,
  loadedExtensions: loadedExtensionsReducer,
  modals: modalReducer,
  platform: platformReducer,
  projectChanged: projectChangedReducer,
  projectState: projectStateReducer,
  projectTitle: projectTitleReducer,
  saveState: saveStateReducer,
  settings: settingsReducer,
  toolbox: toolboxReducer,
  vm: vmReducer,
  vmStatus: vmStatusReducer,
  workspaceMetrics: workspaceMetricsReducer,
})

export type GuiState = ReturnType<typeof guiReducer>

export default guiReducer
