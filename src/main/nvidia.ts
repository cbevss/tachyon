// NVIDIA driver profile (DRS) access through nvapi64.dll, the same API the NVIDIA
// Control Panel uses. Only DWORD settings on the global (base) profile are touched.
import koffi from 'koffi'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { NativeImpl } from './tweaks/types'

const IDS = {
  Initialize: 0x0150e828,
  DRS_CreateSession: 0x0694d52e,
  DRS_DestroySession: 0xdad9cff8,
  DRS_LoadSettings: 0x375dbd6b,
  DRS_SaveSettings: 0xfcbc7e14,
  DRS_GetBaseProfile: 0xda8466a0,
  DRS_GetSetting: 0x73bf8338,
  DRS_SetSetting: 0x577dd202,
  DRS_RestoreProfileDefaultSetting: 0x53f0381e
}

/** Global profile values Tachyon sets. */
export const NV_SETTINGS: { id: number; name: string; value: number }[] = [
  { id: 0x1057eb71, name: 'Power management: prefer maximum performance', value: 1 },
  { id: 0x007ba09e, name: 'Low Latency Mode: on (1 pre-rendered frame)', value: 1 },
  { id: 0x20c1221e, name: 'Threaded optimization: on', value: 1 },
  { id: 0x00ce2691, name: 'Texture filtering quality: high performance', value: 20 }
]

// NVDRS_SETTING v1: version, wchar name[2048], id, type, location, isCurrentPredefined,
// isPredefinedValid, predefined value union (4100), current value union (4100).
const SETTING_SIZE = 4 + 4096 + 4 * 5 + 4100 + 4100
const SETTING_VER = SETTING_SIZE | (1 << 16)
const OFF_ID = 4 + 4096
const OFF_TYPE = OFF_ID + 4
const OFF_CURRENT = OFF_ID + 4 * 5 + 4100

const NVAPI_OK = 0
const NVAPI_SETTING_NOT_FOUND = -160

interface Api {
  createSession(): bigint
  destroy(s: bigint): void
  load(s: bigint): void
  save(s: bigint): void
  base(s: bigint): bigint
  get(s: bigint, p: bigint, id: number): number | null
  /** Current value, or null when the driver default is in effect. */
  userValue(s: bigint, p: bigint, id: number): number | null
  set(s: bigint, p: bigint, id: number, v: number): void
  restore(s: bigint, p: bigint, id: number): void
}

let api: Api | null | undefined

function dllPath(): string | null {
  const p = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'nvapi64.dll')
  return existsSync(p) ? p : null
}

function loadApi(): Api | null {
  if (api !== undefined) return api
  api = null
  const path = dllPath()
  if (!path || process.platform !== 'win32') return null
  const lib = koffi.load(path)
  const query = lib.func('void * __cdecl nvapi_QueryInterface(uint32_t id)')
  const fn = (id: number, proto: string): ((...a: unknown[]) => number) => {
    const ptr = query(id) as bigint | null
    if (!ptr) throw new Error(`NVAPI function 0x${id.toString(16)} is not available`)
    const t = koffi.proto(proto)
    return (...a: unknown[]) => koffi.call(ptr, t, ...a) as number
  }
  const init = fn(IDS.Initialize, 'int __cdecl NvInit()')
  if (init() !== NVAPI_OK) return null
  const create = fn(IDS.DRS_CreateSession, 'int __cdecl NvCreate(_Out_ void **s)')
  const destroy = fn(IDS.DRS_DestroySession, 'int __cdecl NvDestroy(void *s)')
  const load = fn(IDS.DRS_LoadSettings, 'int __cdecl NvLoad(void *s)')
  const save = fn(IDS.DRS_SaveSettings, 'int __cdecl NvSave(void *s)')
  const base = fn(IDS.DRS_GetBaseProfile, 'int __cdecl NvBase(void *s, _Out_ void **p)')
  const get = fn(IDS.DRS_GetSetting, 'int __cdecl NvGet(void *s, void *p, uint32_t id, _Inout_ uint8_t *setting)')
  const set = fn(IDS.DRS_SetSetting, 'int __cdecl NvSet(void *s, void *p, uint8_t *setting)')
  const restore = fn(IDS.DRS_RestoreProfileDefaultSetting, 'int __cdecl NvRestore(void *s, void *p, uint32_t id)')
  const check = (code: number, what: string): void => {
    if (code !== NVAPI_OK) throw new Error(`NVIDIA driver refused ${what} (NVAPI ${code})`)
  }
  api = {
    createSession() {
      const out: (bigint | null)[] = [null]
      check(create(out), 'opening a settings session')
      return out[0] as bigint
    },
    destroy: (s) => void destroy(s),
    load: (s) => check(load(s), 'loading settings'),
    save: (s) => check(save(s), 'saving settings'),
    base(s) {
      const out: (bigint | null)[] = [null]
      check(base(s, out), 'reading the global profile')
      return out[0] as bigint
    },
    get(s, p, id) {
      const buf = Buffer.alloc(SETTING_SIZE)
      buf.writeUInt32LE(SETTING_VER, 0)
      const code = get(s, p, id, buf)
      if (code === NVAPI_SETTING_NOT_FOUND) return null
      check(code, 'reading a setting')
      return buf.readUInt32LE(OFF_CURRENT)
    },
    userValue(s, p, id) {
      const buf = Buffer.alloc(SETTING_SIZE)
      buf.writeUInt32LE(SETTING_VER, 0)
      const code = get(s, p, id, buf)
      if (code === NVAPI_SETTING_NOT_FOUND) return null
      check(code, 'reading a setting')
      if (buf.readUInt32LE(OFF_ID + 12) === 1) return null // isCurrentPredefined
      return buf.readUInt32LE(OFF_CURRENT)
    },
    set(s, p, id, v) {
      const buf = Buffer.alloc(SETTING_SIZE)
      buf.writeUInt32LE(SETTING_VER, 0)
      buf.writeUInt32LE(id, OFF_ID)
      buf.writeUInt32LE(0, OFF_TYPE) // NVDRS_DWORD_TYPE
      buf.writeUInt32LE(v >>> 0, OFF_CURRENT)
      check(set(s, p, buf), 'changing a setting')
    },
    restore: (s, p, id) => check(restore(s, p, id), 'restoring a default')
  }
  return api
}

function withSession<T>(fn: (a: Api, s: bigint, p: bigint) => T): T {
  const a = loadApi()
  if (!a) throw new Error('No NVIDIA driver found')
  const s = a.createSession()
  try {
    a.load(s)
    return fn(a, s, a.base(s))
  } finally {
    a.destroy(s)
  }
}

export const nvidiaDrs: NativeImpl = {
  async applicable() {
    try {
      return !!dllPath() && !!loadApi()
    } catch {
      return false
    }
  },
  async check() {
    return withSession((a, s, p) => NV_SETTINGS.every((x) => a.get(s, p, x.id) === x.value))
  },
  async apply() {
    return withSession((a, s, p) => {
      const prev: Record<string, number | null> = {}
      for (const x of NV_SETTINGS) prev[x.id] = a.userValue(s, p, x.id)
      for (const x of NV_SETTINGS) a.set(s, p, x.id, x.value)
      a.save(s)
      return prev
    })
  },
  async revert(state) {
    const prev = (state ?? {}) as Record<string, number | null>
    withSession((a, s, p) => {
      for (const x of NV_SETTINGS) {
        const v = prev[x.id]
        if (v === null || v === undefined) a.restore(s, p, x.id)
        else a.set(s, p, x.id, v)
      }
      a.save(s)
    })
  }
}
