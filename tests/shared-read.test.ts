import { describe, expect, it } from 'vitest'
import { shareRead } from '../src/main/shared-read'

/** A read that finishes when told to, and counts how often it was started. */
function slow(): { read: () => Promise<number>; started: () => number; finish: (n: number, error?: Error) => void } {
  const runs: { ok: (n: number) => void; no: (e: Error) => void }[] = []
  return {
    read: () => new Promise((ok, no) => void runs.push({ ok, no })),
    started: () => runs.length,
    finish: (n, error) => (error ? runs[n - 1].no(error) : runs[n - 1].ok(n))
  }
}

describe('shareRead', () => {
  it('lets everyone who asks at the same time wait for one read', async () => {
    const s = slow()
    const r = shareRead(s.read)
    const all = Promise.all([r.get(), r.get(), r.get()])
    expect(s.started()).toBe(1)
    s.finish(1)
    expect(await all).toEqual([1, 1, 1])
  })

  it('reads again once the last read is done, so an answer is never an old one', async () => {
    const s = slow()
    const r = shareRead(s.read)
    const first = r.get()
    s.finish(1)
    await first
    const second = r.get()
    expect(s.started()).toBe(2)
    s.finish(2)
    expect(await second).toBe(2)
  })

  it('does not hand out a read that began before something changed', async () => {
    const s = slow()
    const r = shareRead(s.read)
    const before = r.get()
    r.changed()
    const after = r.get()
    expect(s.started()).toBe(2)
    // The outdated read ending first must not make the next caller start a third one.
    s.finish(1)
    await before
    const joined = r.get()
    expect(s.started()).toBe(2)
    s.finish(2)
    expect(await Promise.all([after, joined])).toEqual([2, 2])
  })

  it('tries again after a read that failed', async () => {
    const s = slow()
    const r = shareRead(s.read)
    const first = r.get()
    s.finish(1, new Error('no answer'))
    await expect(first).rejects.toThrow('no answer')
    const second = r.get()
    s.finish(2)
    expect(await second).toBe(2)
  })
})
