// Shared by the files that judge the readings: what a finding is, who owns a setting, and small helpers.
import type { CheckItem, RepairConfirm, ScanArea, TweakState } from '@shared/types'
import type { TweakDef } from '../tweaks/types'

/** One thing a repair does. fixes.ts turns these into PowerShell and records what was there before. */
export type RepairStep =
  | { do: 'reg'; wants: { path: string; name: string; kind: string; value: string | number | null }[] }
  | { do: 'service'; name: string; start: 2 | 3 | 4 }
  | { do: 'bcd'; name: string }
  | { do: 'task'; path: string; name: string }
  | { do: 'hosts'; lines: string[] }
  | { do: 'power'; sub: string; setting: string; value: number }
  | { do: 'autotuning' }
  | { do: 'rss' }
  | { do: 'mtu'; adapter: string; value: number }
  | { do: 'pagefile' }
  | { do: 'time' }
  | { do: 'wmi' }
  | { do: 'counters' }
  | { do: 'device'; id: string }
  | { do: 'scandisk'; letter: string }
  /** Takes entries out of a Path variable or puts them in front, whatever else has changed in it since the scan. */
  | { do: 'path'; key: string; remove: string[]; add: string[] }

export const UNDOABLE: RepairStep['do'][] = ['reg', 'service', 'bcd', 'task', 'hosts', 'power', 'autotuning', 'rss', 'mtu', 'pagefile', 'path']

export interface Finding extends CheckItem {
  repair?: RepairStep[]
}

export interface JudgeContext {
  laptop: boolean
  cpu: string
  tweaks: Record<string, TweakState>
  /** Changes Tachyon made and can undo. */
  backups: Set<string>
  defs: TweakDef[]
  games: { name: string; dir: string; exe: string }[]
  now: Date
}

/** Collects findings and counts what was looked at. */
export class Judge {
  items: Finding[] = []
  checks = 0
  constructor(
    readonly ctx: JudgeContext,
    readonly area: ScanArea
  ) {}
  looked(n = 1): void {
    this.checks += n
  }
  add(f: Finding): void {
    this.items.push({ area: this.area, ...f })
  }
  warn(id: string, title: string, detail: string, more: Partial<Finding> = {}): void {
    this.add({ id, title, status: 'warn', detail, ...more })
  }
  info(id: string, title: string, detail: string, more: Partial<Finding> = {}): void {
    this.add({ id, title, status: 'info', detail, ...more })
  }
  ok(id: string, title: string, detail: string, more: Partial<Finding> = {}): void {
    this.add({ id, title, status: 'ok', detail, ...more })
  }
}

/** The parts of a finding that let Tachyon put it right. */
export function repair(label: string, steps: RepairStep[], more: { restart?: boolean; confirm?: RepairConfirm } = {}): Partial<Finding> {
  const undoable = steps.every((s) => UNDOABLE.includes(s.do))
  return { repair: steps, fix: { kind: 'repair', label, undoable, ...(more.restart ? { restart: true } : {}), ...(more.confirm ? { confirm: more.confirm } : {}) } }
}

const live = (s: TweakState | undefined): boolean => s === 'applied' || s === 'partial'

/** The Tachyon change that sets this registry value, when it is on. */
export function regOwner(ctx: JudgeContext, path: string, name: string): string | undefined {
  const p = path.toLowerCase()
  return ctx.defs.find(
    (t) => live(ctx.tweaks[t.id]) && (t.reg?.some((r) => r.name === name && r.path.toLowerCase() === p) || (t.script && new RegExp(`['"]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`).test(t.script.apply)))
  )?.id
}

/** The Tachyon change that switches this service off, when it is on. */
export function serviceOwner(ctx: JudgeContext, name: string): string | undefined {
  const n = name.toLowerCase()
  return ctx.defs.find((t) => live(ctx.tweaks[t.id]) && (t.services?.some((s) => s.name.toLowerCase() === n) || t.script?.apply.toLowerCase().includes(`'${n}'`)))?.id
}

/** PowerShell hands back a lone item without its list, and an empty list as null. */
export const arr = <T>(v: T[] | T | null | undefined): T[] => (Array.isArray(v) ? v : v === null || v === undefined || v === ('' as unknown) ? [] : [v])

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** "once", "twice", "5 times". */
export const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n.toLocaleString('en-US')} times`)

export function list(names: string[], max = 4): string {
  const u = [...new Set(names)]
  if (u.length > max) return `${u.slice(0, max).join(', ')} and ${u.length - max} more`
  return u.length > 1 ? `${u.slice(0, -1).join(', ')} and ${u[u.length - 1]}` : (u[0] ?? '')
}

export function day(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function median(v: number[]): number {
  if (!v.length) return 0
  const s = [...v].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

export const percentile = (v: number[], p: number): number => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] : 0)

/** Works in every language Windows ships in: these are the words bcdedit prints for a flag that is on. */
export const isYes = (v: string | undefined): boolean => /^(yes|true|on|1|ja|oui|s[ií]|sim|tak|да|是|はい|예|evet|kyllä|igen|ano)$/i.test(v ?? '')
