// Share codes: a whole optimization setup in one copy-pasteable string.
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import type { SharePayload } from '@shared/types'

const PREFIX = 'TCHY1.'

export function encodeShare(p: SharePayload): string {
  return PREFIX + deflateRawSync(Buffer.from(JSON.stringify(p), 'utf8'), { level: 9 }).toString('base64url')
}

export function decodeShare(code: string, knownTweaks: Set<string>): SharePayload {
  const trimmed = code.trim().replace(/\s+/g, '')
  if (!trimmed.startsWith(PREFIX)) throw new Error('This is not a Tachyon share code. Codes start with TCHY1.')
  let raw: unknown
  try {
    raw = JSON.parse(inflateRawSync(Buffer.from(trimmed.slice(PREFIX.length), 'base64url')).toString('utf8'))
  } catch {
    throw new Error('The share code is damaged. Copy the whole code and try again.')
  }
  const o = raw as Partial<SharePayload>
  if (o?.v !== 1 || !Array.isArray(o.tweaks)) throw new Error('The share code is from a newer version of Tachyon. Update and try again.')
  const str = (v: unknown): v is string => typeof v === 'string'
  const out: SharePayload = {
    v: 1,
    name: str(o.name) ? o.name.slice(0, 60) : 'Shared setup',
    tweaks: o.tweaks.filter(str).filter((t) => knownTweaks.has(t))
  }
  const gm = o.gameMode
  if (gm && typeof gm === 'object') {
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter(str).map((s) => s.toLowerCase()).slice(0, 200) : [])
    const profile = gm.profile === 'balanced' || gm.profile === 'performance' || gm.profile === 'custom' ? gm.profile : 'balanced'
    const c = (gm.custom ?? {}) as unknown as Record<string, unknown>
    const bool = (k: string): boolean => c[k] === true
    const bg = ['none', 'lower', 'suspend', 'close'].includes(c.background as string) ? (c.background as 'none') : 'lower'
    out.gameMode = {
      profile,
      custom: {
        powerPlan: bool('powerPlan'),
        gamePriority: bool('gamePriority'),
        timerResolution: bool('timerResolution'),
        purgeStandby: bool('purgeStandby'),
        background: bg,
        aggressive: bool('aggressive'),
        pauseServices: bool('pauseServices'),
        flushDns: bool('flushDns'),
        keepAwake: bool('keepAwake'),
        efficiency: bool('efficiency'),
        preferPCores: bool('preferPCores')
      },
      pauseList: list(gm.pauseList),
      exclusions: list(gm.exclusions)
    }
  }
  return out
}
