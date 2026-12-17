import { app } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateState } from '@shared/types'

const { autoUpdater } = electronUpdater

let state: UpdateState = { status: 'idle', current: app.getVersion() }
let notify: (s: UpdateState) => void = () => {}
let timer: NodeJS.Timeout | null = null

function set(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch, current: app.getVersion() }
  notify(state)
}

export function initUpdater(onChange: (s: UpdateState) => void, autoDownload: boolean): void {
  notify = onChange
  if (!app.isPackaged) {
    set({ status: 'dev' })
    return
  }
  autoUpdater.autoDownload = autoDownload
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: undefined }))
  autoUpdater.on('update-available', (i) => set({ status: autoUpdater.autoDownload ? 'downloading' : 'available', version: i.version, progress: 0 }))
  autoUpdater.on('update-not-available', () => set({ status: 'none' }))
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', progress: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (i) => set({ status: 'ready', version: i.version, progress: 100 }))
  autoUpdater.on('error', (e) => set({ status: 'error', error: e?.message ?? String(e) }))
  setTimeout(() => void check(), 8_000)
  timer = setInterval(() => void check(), 4 * 3_600_000)
}

export function setAutoDownload(on: boolean): void {
  if (app.isPackaged) autoUpdater.autoDownload = on
}

export async function check(): Promise<UpdateState> {
  if (!app.isPackaged) return state
  try {
    await autoUpdater.checkForUpdates()
  } catch (e) {
    set({ status: 'error', error: (e as Error).message })
  }
  return state
}

export async function download(): Promise<void> {
  if (!app.isPackaged || state.status !== 'available') return
  set({ status: 'downloading', progress: 0 })
  try {
    await autoUpdater.downloadUpdate()
  } catch (e) {
    set({ status: 'error', error: (e as Error).message })
  }
}

export function install(): void {
  if (state.status === 'ready') autoUpdater.quitAndInstall(true, true)
}

export function getState(): UpdateState {
  return state
}

export function stopUpdater(): void {
  if (timer) clearInterval(timer)
}
