/**
 * The cloud-save commands of the ThingEdu shell (ADR-11 D6), and the only place the editor calls them. The page holds no
 * token and no server address: the shell talks to the account service with the home screen's session.
 *
 * Commands (editor window only):
 *
 *   cloud_state()        -> { canSave: boolean, reason: CloudReason | null, accountLabel: string | null }
 *   cloud_save(bytes)    -> { doc: string, rev: number, updatedAt: string }
 *       The body is the raw `.tb` bytes, as for `write_project_file`. Headers:
 *         x-project-title          the title, `encodeURIComponent`, 1-100 characters
 *         x-project-doc            the card of the project to save over; absent: a new project
 *         x-project-overwrite-rev  only after the user chose "Overwrite": the `rev` the conflict reported
 *   cloud_take_open()    -> null | { doc: string, title: string, content: string }   (content: base64 of the `.tb`)
 *   show_home_window({ target: 'projects' | 'sign_in' })
 *
 * `doc` is the shell's card for one project of one account. A rejected command rejects with a `CloudFailure` (or its
 * `code` alone, as a string): the account service's error codes, plus `offline` and `other_account`.
 *
 * The shell announces a project to open by dispatching the DOM event `thingedu:intent` on the editor's window. It must
 * not ask about unsaved changes first: the editor does.
 */

export const CLOUD_REASONS = [
  'student',
  'not_allowed',
  'offline',
  'signed_out',
  'unavailable',
  // The editor's window belongs to another account than the one now signed in
  'other_account',
] as const

export type CloudReason = (typeof CLOUD_REASONS)[number]

export interface CloudState {
  canSave: boolean
  reason: CloudReason | null
  /** The email or student ID the project would be saved for. */
  accountLabel: string | null
}

export interface CloudSaved {
  doc: string
  rev: number
  updatedAt: string
}

export interface CloudProject {
  doc: string
  title: string
  content: string
}

export interface CloudFailure {
  code: string
  /** With `PROJECT_CONFLICT`: the version the service holds. */
  rev?: number
  updatedAt?: string
  /** With `PROJECT_LIMIT_REACHED`. */
  maxProjects?: number
  /** A card the shell already made for this new project, to send again so that a retry does not make a second one. */
  doc?: string
}

export interface CloudSaveOptions {
  title: string
  doc?: string
  overwriteRev?: number
}

/** The limit the account service has per project (ADR-11 D4); a larger one is not sent. */
export const MAX_CLOUD_BYTES = 5 * 1024 * 1024

export const INTENT_EVENT = 'thingedu:intent'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const textOrNull = (value: unknown) => value === null || typeof value === 'string'

/**
 * Checks what a command returned (or rejected with) against the contract, for the shell's developer.
 * @param kind - Which result.
 * @param value - The result.
 * @returns The fields that break the contract.
 */
export const cloudProblems = (kind: 'state' | 'saved' | 'open' | 'failure', value: unknown): string[] => {
  if (!isRecord(value)) return ['not an object']
  const checks: Record<string, boolean> = {
    state: {
      canSave: typeof value.canSave === 'boolean',
      reason: value.reason === null || (CLOUD_REASONS as readonly unknown[]).includes(value.reason),
      accountLabel: textOrNull(value.accountLabel),
    },
    saved: {
      doc: typeof value.doc === 'string',
      rev: Number.isInteger(value.rev),
      updatedAt: typeof value.updatedAt === 'string',
    },
    open: {
      doc: typeof value.doc === 'string',
      title: typeof value.title === 'string',
      content: typeof value.content === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(value.content),
    },
    failure: {
      code: typeof value.code === 'string',
      rev: value.code !== 'PROJECT_CONFLICT' || Number.isInteger(value.rev),
    },
  }[kind]
  return Object.entries(checks)
    .filter(([, ok]) => !ok)
    .map(([field]) => field)
}

const tauri = () => window.__TAURI_INTERNALS__ ?? null

const invoke = (cmd: string, args?: unknown, options?: { headers: Record<string, string> }) => {
  const ipc = tauri()
  if (!ipc) return Promise.reject(new Error('cloud: only available in the ThingEdu app'))
  return ipc.invoke(cmd, args, options)
}

/**
 * @param error - What a command rejected with.
 * @returns It as a `CloudFailure`; an unreadable one is `UNAVAILABLE`.
 */
export const cloudFailure = (error: unknown): CloudFailure => {
  if (typeof error === 'string') return { code: error }
  const failure = error as Partial<CloudFailure> | null | undefined
  return typeof failure?.code === 'string' ? (failure as CloudFailure) : { code: 'UNAVAILABLE' }
}

/**
 * @returns Whether the account can save to the cloud now; null in a shell without cloud save.
 */
export const readCloudState = async (): Promise<CloudState | null> => {
  try {
    const state = (await invoke('cloud_state')) as Partial<CloudState> | null | undefined
    if (typeof state?.canSave !== 'boolean') return null
    const reason = state.reason ?? null
    return {
      canSave: state.canSave,
      reason: reason === null || CLOUD_REASONS.includes(reason) ? reason : 'unavailable',
      accountLabel: state.accountLabel ?? null,
    }
  } catch {
    return null
  }
}

/**
 * @param bytes - The `.tb` file.
 * @param options - What to call it, and what to save over.
 * @returns The project's card and new version.
 */
export const saveToCloudCommand = async (bytes: Uint8Array, options: CloudSaveOptions): Promise<CloudSaved> => {
  const headers: Record<string, string> = { 'x-project-title': encodeURIComponent(options.title) }
  if (options.doc) headers['x-project-doc'] = options.doc
  if (options.overwriteRev !== undefined) headers['x-project-overwrite-rev'] = String(options.overwriteRev)
  const saved = (await invoke('cloud_save', bytes, { headers })) as Partial<CloudSaved> | null | undefined
  // Only a version the service holds counts as saved
  if (typeof saved?.doc !== 'string' || typeof saved.rev !== 'number') throw new Error('cloud_save: no version')
  return saved as CloudSaved
}

/**
 * @returns The project chosen on the home screen, once; null when there is none, or in a shell without cloud save.
 */
export const takeCloudProject = async (): Promise<(CloudProject & { data: ArrayBuffer }) | null> => {
  let project: Partial<CloudProject> | null | undefined
  try {
    project = (await invoke('cloud_take_open')) as Partial<CloudProject> | null | undefined
  } catch {
    return null
  }
  if (typeof project?.doc !== 'string' || typeof project.content !== 'string') return null
  const data = Uint8Array.from(atob(project.content), (character) => character.charCodeAt(0)).buffer
  return { doc: project.doc, title: project.title ?? '', content: project.content, data }
}

export const showHomeWindow = (target: 'projects' | 'sign_in') => {
  void invoke('show_home_window', { target }).catch(() => {})
}
