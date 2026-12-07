import type { Bridge, TachyonApi, ApiEvent } from '@shared/api'

let bridge: Bridge

/** Uses the Electron preload bridge, or a mocked backend when the UI runs in a plain browser. */
export async function loadBridge(): Promise<void> {
  if (window.tachyon) bridge = window.tachyon
  else bridge = (await import('./mock')).createMockBridge()
}

export const api: TachyonApi = new Proxy({} as TachyonApi, {
  get: (_t, k: string) => (...args: unknown[]) => (bridge.api as unknown as Record<string, (...a: unknown[]) => unknown>)[k](...args)
})

export function on<T>(event: ApiEvent, cb: (payload: T) => void): () => void {
  return bridge.on(event, cb as (p: unknown) => void)
}

export const isMock = (): boolean => !window.tachyon
