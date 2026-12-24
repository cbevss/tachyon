// Runs Boost-Ups one step at a time, times every step and tells the window how far along they are.
import type { BoostProgress, BoostTaskResult } from '@shared/types'
import { estimate, learn, type Knowledge } from '@shared/eta'

interface Task {
  id: string
  title: string
  run(): Promise<BoostTaskResult>
}

export interface TimedStep {
  id: string
  ms: number
  /** What Tachyon expected before it started. */
  expected: number
  ok: boolean
}

export interface RunnerDeps {
  /** What is known about how long tasks take on this PC right now. */
  knowledge(): Knowledge
  /** Saves this PC's times after a step taught something. */
  save(runs: Record<string, number[]>): void
  emit(p: BoostProgress): void
  /** Told about every finished step. */
  finished?(s: TimedStep): void
  now?(): number
}

interface Active {
  progress: BoostProgress
  results: Promise<BoostTaskResult[]>
  /** The PC slept during this step, so its time says nothing. */
  slept: boolean
}

export class BoostRunner {
  private active = new Map<string, Active>()
  private now: () => number
  constructor(private deps: RunnerDeps) {
    this.now = deps.now ?? Date.now
  }

  /** What is running, for a window that was opened halfway. */
  list(): BoostProgress[] {
    return [...this.active.values()].map((a) => a.progress)
  }

  running(key: string): boolean {
    return this.active.has(key)
  }

  slept(): void {
    for (const a of this.active.values()) a.slept = true
  }

  /** Runs the tasks in order. Asking for something that is already running waits for that run instead of starting a second one. */
  run(key: string, title: string, tasks: Task[], background: boolean): Promise<BoostTaskResult[]> {
    const same = this.active.get(key)
    if (same) {
      if (!background && same.progress.background) {
        same.progress.background = false
        this.deps.emit(same.progress)
      }
      return same.results
    }
    const now = this.now()
    const progress: BoostProgress = {
      key,
      title,
      since: now,
      steps: tasks.map((t) => ({ id: t.id, title: t.title, expected: 0, spread: 0, past: [] })),
      at: 0,
      stepSince: now,
      background
    }
    const a: Active = { progress, slept: false, results: Promise.resolve([]) }
    this.active.set(key, a)
    a.results = this.work(a, tasks).finally(() => this.active.delete(key))
    return a.results
  }

  /** Works out the steps still to come again. What the finished ones took already counts. */
  private expect(p: BoostProgress): void {
    const k = this.deps.knowledge()
    for (const s of p.steps.slice(p.at)) {
      const e = estimate(s.id, k)
      Object.assign(s, { expected: e.ms, spread: e.spread, past: k.runs[s.id] ?? [] })
    }
  }

  private async work(a: Active, tasks: Task[]): Promise<BoostTaskResult[]> {
    const p = a.progress
    const results: BoostTaskResult[] = []
    for (const [i, task] of tasks.entries()) {
      p.at = i
      p.stepSince = this.now()
      a.slept = false
      this.expect(p)
      this.deps.emit(p)
      let r: BoostTaskResult
      try {
        r = await task.run()
      } catch (e) {
        r = { id: task.id, ok: false, message: (e as Error).message }
      }
      results.push(r)
      const ms = this.now() - p.stepSince
      p.steps[i].took = ms
      if (a.slept) continue
      // A step that failed stopped early (or ran into its time limit), so it says nothing about how long the work takes.
      if (r.ok) {
        const runs = this.deps.knowledge().runs
        learn(runs, task.id, ms)
        this.deps.save(runs)
      }
      this.deps.finished?.({ id: task.id, ms, expected: p.steps[i].expected, ok: r.ok })
    }
    p.ended = { at: this.now(), failed: results.filter((r) => !r.ok).length }
    this.deps.emit(p)
    return results
  }
}
