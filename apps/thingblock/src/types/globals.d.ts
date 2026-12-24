/** The IPC bridge the Tauri desktop shell puts on the page. */
interface TauriInternals {
  invoke(cmd: string, args?: unknown, options?: { headers: Record<string, string> }): Promise<unknown>
}

interface SaveFilePickerOptions {
  suggestedName?: string
  types?: { description?: string; accept: Record<string, string[]> }[]
}

interface Window {
  __TAURI_INTERNALS__?: TauriInternals
  /** Set by the ThingEdu app's shell, before the page's scripts. */
  __THINGEDU_SHELL__?: unknown
  /** What the ThingEdu shell calls on the editor: it saves the open project, for the shell's "Save changes?" box. */
  __thingblockHost?: { save(): Promise<'saved' | 'cancelled' | 'failed'> }
  /** The editor's VM, in development, for the browser console. */
  thingblockVm?: import('@thingblock/thingblock-vm').default
  /** Hand frames Camera AI plays in place of the camera, set by development tools and tests; ignored in production. */
  thingblockCameraReplay?: { dt: number; hands: import('../lib/extensions/camera-ai/hand-tracker').Hand[] }[]
  /** The File System Access API's save dialog, missing from browsers that lack the API. */
  showSaveFilePicker?(options?: SaveFilePickerOptions): Promise<FileSystemFileHandle>
}
