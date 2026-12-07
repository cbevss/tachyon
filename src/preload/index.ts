import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, type ApiEvent, type Bridge, type TachyonApi } from '@shared/api'

const api = Object.fromEntries(
  API_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(`api:${m}`, ...args)])
) as unknown as TachyonApi

const bridge: Bridge = {
  api,
  on(event: ApiEvent, cb: (payload: unknown) => void) {
    const h = (_: unknown, payload: unknown): void => cb(payload)
    ipcRenderer.on(`evt:${event}`, h)
    return () => ipcRenderer.removeListener(`evt:${event}`, h)
  }
}

contextBridge.exposeInMainWorld('tachyon', bridge)
