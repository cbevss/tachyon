import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, type ApiEvent, type Bridge, type TachyonApi } from '@shared/api'

const api = Object.fromEntries(
  API_METHODS.map((m) => [
    m,
    // Electron wraps errors as "Error invoking remote method 'api:x': Error: ..."; pages show only the message.
    (...args: unknown[]) =>
      ipcRenderer.invoke(`api:${m}`, ...args).catch((e: Error) => {
        throw new Error(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, ''))
      })
  ])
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
