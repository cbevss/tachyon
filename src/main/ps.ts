// A small pool of long-lived PowerShell processes. Spawning powershell.exe costs
// ~400 ms, so scripts are sent over stdin (base64, one per line) to hosts that stay
// alive, and results come back as base64 JSON frames on stdout.
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PRELUDE } from './prelude'

const MARK = '@@TCHY@@'

const HOST_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.Encoding]::UTF8
${PRELUDE}
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $sep = $line.IndexOf(':')
  $id = $line.Substring(0, $sep)
  $code = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring($sep + 1)))
  try {
    # The last thing a script outputs is its result; anything before it is stray output. Collecting
    # into @() first keeps a list returned with 'return ,$list' whole instead of taking its last item.
    $r = @(& ([scriptblock]::Create($code)))
    if ($r.Count -gt 0) { $r = $r[$r.Count - 1] } else { $r = $null }
    $o = @{ ok = $true; result = $r }
  } catch {
    $o = @{ ok = $false; error = ($_.Exception.Message -replace '\\s+', ' ').Trim() }
  }
  try { $j = ConvertTo-Json -InputObject $o -Depth 8 -Compress }
  catch { $j = '{"ok":false,"error":"Could not serialize result"}' }
  [Console]::Out.WriteLine('${MARK}' + $id + ':' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($j)))
  [Console]::Out.Flush()
}
`

export class PsError extends Error {}

interface Pending {
  id: number
  code: string
  timeout: number
  resolve: (v: unknown) => void
  reject: (e: Error) => void
}

let scriptPath: string | null = null
function hostScriptPath(): string {
  // Re-create the file if a temp cleaner (including our own) removed it.
  if (scriptPath && existsSync(scriptPath)) return scriptPath
  const dir = join(tmpdir(), 'tachyon')
  mkdirSync(dir, { recursive: true })
  scriptPath = join(dir, `host-${process.pid}.ps1`)
  // UTF-8 with BOM so Windows PowerShell 5.1 reads non-ASCII correctly.
  writeFileSync(scriptPath, '\ufeff' + HOST_SCRIPT, 'utf8')
  return scriptPath
}

class Host {
  private proc: ChildProcessWithoutNullStreams | null = null
  private buf = ''
  current: Pending | null = null
  private timer: NodeJS.Timeout | null = null
  constructor(private onIdle: () => void) {}

  private ensure(): ChildProcessWithoutNullStreams {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) return this.proc
    const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const p = spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', hostScriptPath()], {
      windowsHide: true
    })
    // A process that was stopped reports its end a moment later, when a new one may already have taken over.
    // Only the current one may touch the script that is running.
    this.buf = ''
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (d: string) => {
      if (this.proc === p) this.onData(d)
    })
    p.stderr.on('data', () => {})
    p.on('exit', () => {
      if (this.proc !== p) return
      this.proc = null
      if (this.current) this.finish(new PsError('PowerShell host exited unexpectedly'))
    })
    this.proc = p
    return p
  }

  private onData(d: string): void {
    this.buf += d
    let nl: number
    while ((nl = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, nl).trim()
      this.buf = this.buf.slice(nl + 1)
      if (!line.startsWith(MARK) || !this.current) continue
      const rest = line.slice(MARK.length)
      const sep = rest.indexOf(':')
      if (Number(rest.slice(0, sep)) !== this.current.id) continue
      try {
        const o = JSON.parse(Buffer.from(rest.slice(sep + 1), 'base64').toString('utf8'))
        if (o.ok) this.finish(null, o.result)
        else this.finish(new PsError(o.error || 'Script failed'))
      } catch (e) {
        this.finish(e as Error)
      }
    }
  }

  private finish(err: Error | null, value?: unknown): void {
    const job = this.current
    if (!job) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.current = null
    if (err) job.reject(err)
    else job.resolve(value)
    this.onIdle()
  }

  run(job: Pending): void {
    this.current = job
    const p = this.ensure()
    this.timer = setTimeout(() => {
      p.kill()
      this.proc = null
      this.finish(new PsError(`Timed out after ${Math.round(job.timeout / 1000)} s`))
    }, job.timeout)
    p.stdin.write(`${job.id}:${Buffer.from(job.code, 'utf8').toString('base64')}\n`)
  }

  kill(): void {
    this.proc?.kill()
  }
}

export class Pool {
  private hosts: Host[] = []
  private queue: Pending[] = []
  private seq = 0
  constructor(size: number) {
    for (let i = 0; i < size; i++) this.hosts.push(new Host(() => this.pump()))
  }
  private pump(): void {
    for (const h of this.hosts) {
      if (h.current) continue
      const job = this.queue.shift()
      if (!job) return
      h.run(job)
    }
  }
  run<T = unknown>(code: string, timeoutMs = 90_000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ id: ++this.seq, code, timeout: timeoutMs, resolve: resolve as (v: unknown) => void, reject })
      this.pump()
    })
  }
  dispose(): void {
    this.hosts.forEach((h) => h.kill())
  }
}

export const ps = new Pool(2)

/** Quote a JS value as a PowerShell literal. */
export function psq(v: unknown): string {
  if (v === null || v === undefined) return '$null'
  if (typeof v === 'boolean') return v ? '$true' : '$false'
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '$null'
  if (Array.isArray(v)) return `@(${v.map(psq).join(',')})`
  if (typeof v === 'object') return `(ConvertFrom-Json ${psq(JSON.stringify(v))})`
  return `'${String(v).replace(/'/g, "''")}'`
}
