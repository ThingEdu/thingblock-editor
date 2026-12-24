import type { CloudState } from '../lib/project/cloud-bridge'

const SET_LOCATION = 'thingblock/save-state/SET_LOCATION'
const SET_PHASE = 'thingblock/save-state/SET_PHASE'
const SET_DIALOG = 'thingblock/save-state/SET_DIALOG'

/** Where the open project was last saved or opened from. */
export type SaveLocation = 'cloud' | 'computer'

/** `failed` and `offline` are the last save's outcome. */
export type SavePhase = 'idle' | 'saving' | 'failed' | 'offline'

/** A question about saving, waiting for the user. */
export type SaveDialog =
  | { kind: 'save'; title: string; cloud: CloudState }
  | { kind: 'unsaved'; title: string; location: SaveLocation | null }
  | { kind: 'conflict'; updatedAt: string | null }
  | { kind: 'full'; maxProjects: number }
  | { kind: 'expired' | 'tooLarge' | 'deleted' | 'otherAccount' | 'notAllowed' }

export interface SaveState {
  location: SaveLocation | null
  phase: SavePhase
  dialog: SaveDialog | null
}

export type SaveStateAction =
  | { type: typeof SET_LOCATION; location: SaveLocation | null }
  | { type: typeof SET_PHASE; phase: SavePhase }
  | { type: typeof SET_DIALOG; dialog: SaveDialog | null }

export const saveStateInitialState: SaveState = { location: null, phase: 'idle', dialog: null }

const reducer = (state = saveStateInitialState, action: SaveStateAction): SaveState => {
  switch (action.type) {
    case SET_LOCATION:
      return { ...state, location: action.location, phase: 'idle' }
    case SET_PHASE:
      return { ...state, phase: action.phase }
    case SET_DIALOG:
      return { ...state, dialog: action.dialog }
    default:
      return state
  }
}

export const setSaveLocation = (location: SaveLocation | null): SaveStateAction => ({ type: SET_LOCATION, location })

export const setSavePhase = (phase: SavePhase): SaveStateAction => ({ type: SET_PHASE, phase })

export const setSaveDialog = (dialog: SaveDialog | null): SaveStateAction => ({ type: SET_DIALOG, dialog })

export default reducer
