// Tiny JSON persistence. Writes are atomic (temp file + rename) so a crash mid-write
// can never corrupt backups, which are the only way to restore original values.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export class JsonFile<T> {
  private data: T
  constructor(
    private file: string,
    fallback: T
  ) {
    mkdirSync(dirname(file), { recursive: true })
    let loaded: T | undefined
    if (existsSync(file)) {
      try {
        loaded = JSON.parse(readFileSync(file, 'utf8'))
      } catch {
        // Keep the unreadable file for inspection instead of overwriting it silently.
        try {
          renameSync(file, `${file}.corrupt-${Date.now()}`)
        } catch {
          /* ignore */
        }
      }
    }
    this.data = mergeDefaults(fallback, loaded)
  }
  get(): T {
    return this.data
  }
  set(next: T): void {
    this.data = next
    this.flush()
  }
  update(fn: (d: T) => void): T {
    fn(this.data)
    this.flush()
    return this.data
  }
  private flush(): void {
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
    renameSync(tmp, this.file)
  }
}

function mergeDefaults<T>(fallback: T, loaded: unknown): T {
  if (loaded === undefined || loaded === null) return structuredClone(fallback)
  if (typeof fallback !== 'object' || fallback === null || Array.isArray(fallback)) return loaded as T
  const out: Record<string, unknown> = { ...(structuredClone(fallback) as Record<string, unknown>) }
  for (const [k, v] of Object.entries(loaded as Record<string, unknown>)) {
    const f = (fallback as Record<string, unknown>)[k]
    out[k] = f && typeof f === 'object' && !Array.isArray(f) && v && typeof v === 'object' && !Array.isArray(v) ? mergeDefaults(f, v) : v
  }
  return out as T
}

export function dataPath(base: string, name: string): string {
  return join(base, name)
}
