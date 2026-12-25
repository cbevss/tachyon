import type { ApplyResult, TweakState } from '@shared/types'
import { ps, psq } from '../ps'
import type { SvcOp, TweakDef } from './types'

export interface Backup {
  at: number
  reg?: unknown[]
  svc?: (number | null)[]
  script?: unknown
  native?: unknown
}

export interface BackupStore {
  get(id: string): Backup | undefined
  set(id: string, b: Backup): void
  delete(id: string): void
}

const ITEM_KEYS = ['adapter', 'key', 'path', 'index', 'name'] as const

function itemId(i: unknown): string {
  if (!i || typeof i !== 'object') return JSON.stringify(i)
  const o = i as Record<string, unknown>
  return JSON.stringify(ITEM_KEYS.map((k) => o[k] ?? null))
}

function asList(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v == null ? [] : [v]
}

/**
 * Combines a stored backup with the one from a later apply. The stored values win: they are from
 * before Tachyon changed anything. Script tweaks that save per-device items (adapters, DNS,
 * USB devices) also gain the items the stored backup has never seen, such as a second adapter
 * after switching from Wi-Fi to a cable, so turning the tweak off restores both.
 */
export function mergeBackup(stored: Backup, next: Backup): Backup {
  const a = stored.script as { items?: unknown } | null | undefined
  const b = next.script as { items?: unknown } | null | undefined
  if (!a || typeof a !== 'object' || !b || typeof b !== 'object' || !('items' in a) || !('items' in b)) return stored
  const old = asList(a.items)
  const seen = new Set(old.map(itemId))
  const added = asList(b.items).filter((i) => !seen.has(itemId(i)))
  if (added.length === 0) return stored
  return { ...stored, script: { ...a, items: [...old, ...added] } }
}

const spared = (s: SvcOp): string => (s.unless ? ` -and $null -eq (Get-SvcStart ${psq(s.unless)})` : '')

/** PowerShell that evaluates to one of applied/off/partial/unsupported for a tweak. */
export function compileCheck(t: TweakDef): string {
  const parts: string[] = []
  for (const op of t.reg ?? []) {
    parts.push(`$m++; if (Test-RegEq ${psq(op.path)} ${psq(op.name)} ${psq(String(op.value))}) { $n++ }`)
  }
  for (const s of t.services ?? []) {
    parts.push(`$sv = Get-SvcStart ${psq(s.name)}; if ($null -ne $sv${spared(s)}) { $m++; if ($sv -eq ${s.start}) { $n++ } }`)
  }
  if (t.script) {
    parts.push(`$m++; $c = & { ${t.script.check} }; if ($c -is [array]) { $c = $c[-1] }; if ($c -eq $true) { $n++ }`)
  }
  const body = `$m = 0; $n = 0
${parts.join('\n')}
if ($m -eq 0) { 'unsupported' } elseif ($n -eq $m) { 'applied' } elseif ($n -eq 0) { 'off' } else { 'partial' }`
  if (!t.applicable) return body
  return `$ok = & { ${t.applicable} }; if ($ok -is [array]) { $ok = $ok[-1] }
if ($ok -ne $true) { 'unsupported' } else {
${body}
}`
}

/** Values with their place in the backup, last one first: the first one written knows which keys had to be created. */
const lastFirst = <T>(l: T[] | undefined): [T, number][] => (l ?? []).map((v, i): [T, number] => [v, i]).reverse()

export function compileApply(t: TweakDef): string {
  const lines: string[] = ['$st = @{ reg = @(); svc = @(); script = $null }', 'try {']
  for (const op of t.reg ?? []) {
    lines.push(`  $st.reg += ,(Read-Reg ${psq(op.path)} ${psq(op.name)})`)
    lines.push(`  Write-Reg ${psq(op.path)} ${psq(op.name)} ${psq(op.kind)} ${psq(op.value)}`)
  }
  for (const s of t.services ?? []) {
    lines.push(`  $cur = Get-SvcStart ${psq(s.name)}; $st.svc += ,$cur`)
    lines.push(`  if ($null -ne $cur${spared(s)}) { Set-SvcStart ${psq(s.name)} ${s.start} ${s.start === 4 ? '$true' : '$false'} }`)
  }
  if (t.script) {
    lines.push(`  $x = & { ${t.script.apply} }; if ($x -is [array]) { $x = $x[-1] }; $st.script = $x`)
  }
  lines.push('} catch {')
  // Roll back whatever already changed so a failed apply never leaves a half state without a backup.
  lastFirst(t.reg).forEach(([op, i]) => {
    lines.push(`  if ($st.reg.Count -gt ${i}) { try { Restore-Reg ${psq(op.path)} ${psq(op.name)} $st.reg[${i}] } catch {} }`)
  })
  ;(t.services ?? []).forEach((s, i) => {
    lines.push(`  if ($st.svc.Count -gt ${i} -and $null -ne $st.svc[${i}]) { try { Set-SvcStart ${psq(s.name)} ([int]$st.svc[${i}]) $false } catch {} }`)
  })
  lines.push('  throw', '}', 'return $st')
  return lines.join('\n')
}

export function compileRevert(t: TweakDef, backup: Backup | undefined): string {
  const lines: string[] = [`$S = ${backup ? psq({ reg: backup.reg ?? [], svc: backup.svc ?? [], script: backup.script ?? null }) : '$null'}`]
  lastFirst(t.reg).forEach(([op, i]) => {
    const fallback = op.def === undefined ? `Remove-Reg ${psq(op.path)} ${psq(op.name)}` : `Write-Reg ${psq(op.path)} ${psq(op.name)} ${psq(op.kind)} ${psq(op.def)}`
    lines.push(`if ($null -ne $S -and @($S.reg).Count -gt ${i}) { Restore-Reg ${psq(op.path)} ${psq(op.name)} @($S.reg)[${i}] } else { ${fallback} }`)
    // The saved value can be the tuned one (it was already set when the backup was taken). Off still has to mean off.
    lines.push(`if (Test-RegEq ${psq(op.path)} ${psq(op.name)} ${psq(op.value)}) { ${fallback} }`)
  })
  ;(t.services ?? []).forEach((s, i) => {
    lines.push(
      `$p = ${s.def}; if ($null -ne $S -and @($S.svc).Count -gt ${i} -and $null -ne @($S.svc)[${i}]) { $p = [int]@($S.svc)[${i}] }`,
      `if ($p -eq ${s.start}) { $p = ${s.def} }`,
      `if ($null -ne (Get-SvcStart ${psq(s.name)})) { Set-SvcStart ${psq(s.name)} $p ($p -eq 4) }`
    )
  })
  if (t.script) {
    lines.push(`$State = $null; if ($null -ne $S) { $State = $S.script }`, `& { ${t.script.revert} } | Out-Null`)
  }
  lines.push('return $true')
  return lines.join('\n')
}

/** Status checks share one list of Windows features (see the prelude); this makes the next check read it again. */
const FRESH = '$global:TachyonFeatures = $null'

export class TweakEngine {
  constructor(
    private tweaks: TweakDef[],
    private backups: BackupStore
  ) {}

  get defs(): TweakDef[] {
    return this.tweaks
  }

  /** Parts of Windows can take half a minute to answer after a start, so they are read on their own and `early` gets the rest. */
  async statusAll(early?: (done: Record<string, TweakState>) => void): Promise<Record<string, TweakState>> {
    const read = async (list: TweakDef[]): Promise<Record<string, TweakState>> => {
      const body = list.map((t) => `try { $res[${psq(t.id)}] = (& { ${compileCheck(t)} }) } catch { $res[${psq(t.id)}] = 'unknown' }`).join('\n')
      const raw = list.length ? await ps.run<Record<string, string>>(`${FRESH}\n$res = @{}\n${body}\nreturn $res`, 120_000) : {}
      return Object.fromEntries(list.map((t) => [t.id, normalizeState(raw?.[t.id])]))
    }
    const scripted = this.tweaks.filter((t) => !t.native)
    const partsOfWindows = scripted.filter((t) => t.timeout)
    const late = read(partsOfWindows).catch(() => Object.fromEntries(partsOfWindows.map((t): [string, TweakState] => [t.id, 'unknown'])))
    const out = await read(scripted.filter((t) => !t.timeout))
    await Promise.all(
      this.tweaks
        .filter((t) => t.native)
        .map(async (t) => {
          try {
            out[t.id] = !(await t.native!.applicable()) ? 'unsupported' : (await t.native!.check()) ? 'applied' : 'off'
          } catch {
            out[t.id] = 'unknown'
          }
        })
    )
    early?.({ ...out })
    return Object.assign(out, await late)
  }

  async status(id: string): Promise<TweakState> {
    const t = this.get(id)
    if (t.native) {
      if (!(await t.native.applicable())) return 'unsupported'
      return (await t.native.check()) ? 'applied' : 'off'
    }
    try {
      return normalizeState(await ps.run<string>(`${FRESH}\n${compileCheck(t)}`))
    } catch {
      return 'unknown'
    }
  }

  private get(id: string): TweakDef {
    const t = this.tweaks.find((x) => x.id === id)
    if (!t) throw new Error(`Unknown optimization ${id}`)
    return t
  }

  async apply(id: string): Promise<ApplyResult> {
    const t = this.get(id)
    try {
      let backup: Backup
      if (t.native) {
        backup = { at: Date.now(), native: await t.native.apply() }
      } else {
        const st = await ps.run<{ reg?: unknown[]; svc?: (number | null)[]; script?: unknown }>(compileApply(t), t.timeout ?? 120_000)
        backup = { at: Date.now(), reg: st?.reg ?? [], svc: st?.svc ?? [], script: st?.script ?? null }
      }
      // Keep the oldest backup: it holds the values from before Tachyon touched anything.
      const stored = this.backups.get(id)
      this.backups.set(id, stored ? mergeBackup(stored, backup) : backup)
      t.after?.apply?.()
      return { id, ok: true, state: await this.status(id) }
    } catch (e) {
      return { id, ok: false, state: await this.status(id).catch(() => 'unknown' as const), error: (e as Error).message }
    }
  }

  async revert(id: string): Promise<ApplyResult> {
    const t = this.get(id)
    const backup = this.backups.get(id)
    try {
      if (t.native) await t.native.revert(backup?.native)
      else await ps.run(compileRevert(t, backup), t.timeout ?? 120_000)
      this.backups.delete(id)
      t.after?.revert?.()
      const state = await this.status(id)
      // Still on after putting back the saved value and the Windows default: this PC has it on by
      // itself. Say so instead of reporting it as turned off.
      if (state === 'applied') return { id, ok: true, state, native: true }
      return { id, ok: true, state }
    } catch (e) {
      return { id, ok: false, state: await this.status(id).catch(() => 'unknown' as const), error: (e as Error).message }
    }
  }
}

function normalizeState(s: unknown): TweakState {
  return s === 'applied' || s === 'off' || s === 'partial' || s === 'unsupported' ? s : 'unknown'
}

export async function createRestorePoint(description: string): Promise<void> {
  await ps.run(
    String.raw`
    $k = 'HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore'
    $prev = Read-Reg $k 'SystemRestorePointCreationFrequency'
    Write-Reg $k 'SystemRestorePointCreationFrequency' 'DWord' 0
    try {
      Enable-ComputerRestore -Drive "$env:SystemDrive\" -ErrorAction SilentlyContinue
      Checkpoint-Computer -Description ${psq(description)} -RestorePointType MODIFY_SETTINGS -ErrorAction Stop
    } finally { Restore-Reg $k 'SystemRestorePointCreationFrequency' $prev }
    return $true`,
    300_000
  )
}
