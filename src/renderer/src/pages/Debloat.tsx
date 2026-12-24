import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { DEBLOAT_TWEAKS } from '@shared/catalog-meta'
import type { BloatView } from '@shared/types'
import { api } from '../bridge'
import { ago, useApp } from '../state'
import { Button, Empty, PageHead, Section } from '../ui'
import { TweakList, useBulkToggle } from '../components/TweakList'

export function Debloat(): React.JSX.Element {
  const { toast, confirm, tweaks } = useApp()
  const bulk = useBulkToggle()
  const [apps, setApps] = useState<BloatView[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [removing, setRemoving] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)
  const [everyone, setEveryone] = useState(false)

  const load = async (refresh: boolean): Promise<void> => {
    setLoading(true)
    try {
      const list = await api.bloatApps(refresh)
      setApps(list)
      setPicked(new Set(list.filter((a) => a.installed && a.recommended).map((a) => a.id)))
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const installed = useMemo(() => apps?.filter((a) => a.installed) ?? [], [apps])
  const removed = useMemo(() => apps?.filter((a) => !a.installed && a.removedAt) ?? [], [apps])
  const absent = (apps?.length ?? 0) - installed.length - removed.length

  const flip = (id: string): void =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const remove = async (): Promise<void> => {
    const list = installed.filter((a) => picked.has(a.id))
    if (!list.length) return
    const cautions = list.filter((a) => a.caution)
    const ok = await confirm({
      title: `Remove ${list.length} app${list.length === 1 ? '' : 's'}?`,
      body: (
        <>
          <p>{list.map((a) => a.title).join(', ')}.</p>
          {cautions.map((a) => (
            <p key={a.id}>
              <b>{a.title}:</b> {a.caution}
            </p>
          ))}
          <p>{list.length === 1 ? 'It' : 'Each one'} can be reinstalled from this page.</p>
        </>
      ),
      confirm: 'Remove',
      danger: true
    })
    if (!ok) return
    setRemoving(true)
    try {
      const res = await api.removeBloat(
        list.map((a) => a.id),
        everyone
      )
      const failed = res.filter((r) => !r.ok)
      if (failed.length) toast(`${res.length - failed.length} removed. ${failed.map((f) => `${apps?.find((a) => a.id === f.id)?.title}: ${f.error}`).join(' ')}`, 'error')
      else toast(`Removed ${res.length} app${res.length === 1 ? '' : 's'}`)
      await load(true)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setRemoving(false)
    }
  }

  const restore = async (a: BloatView): Promise<void> => {
    setRestoring(a.id)
    try {
      const r = await api.restoreBloat(a.id)
      if (!r.ok) toast(`${a.title}: ${r.error}`, 'error')
      else if (r.via === 'web') toast(`Windows no longer has ${a.title}, so Microsoft’s download page is open.`, 'info')
      else if (r.via === 'store') toast(`Windows no longer has ${a.title}, so the Microsoft Store is open to reinstall it.`, 'info')
      else toast(`${a.title} is back`)
      await load(true)
    } finally {
      setRestoring(null)
    }
  }

  const bgItems = tweaks.filter((t) => DEBLOAT_TWEAKS.includes(t.id))
  const bgOn = bgItems.filter((t) => t.state === 'applied').length
  const bgAvail = bgItems.filter((t) => t.state !== 'unsupported').length

  return (
    <div className="debloat">
      <PageHead
        title="Debloat"
        lede="Remove the apps Windows installs for you, and stop the background scans, feeds and assistants it runs on its own. Everything here can be undone."
        actions={
          <Button icon={<RefreshCw size={15} />} busy={loading} onClick={() => void load(true)}>
            Check again
          </Button>
        }
      />

      <Section
        title="Apps Windows installed for you"
        aside={
          installed.length > 0 && (
            <Button variant="danger" icon={<Trash2 size={15} />} busy={removing} disabled={!installed.some((a) => picked.has(a.id))} onClick={() => void remove()}>
              Remove {installed.filter((a) => picked.has(a.id)).length} selected
            </Button>
          )
        }
      >
        {apps === null ? (
          <p className="muted">Reading installed apps…</p>
        ) : !installed.length ? (
          <Empty title="Nothing left to remove">None of the apps Tachyon knows about are installed for your account.</Empty>
        ) : (
          <>
            <ul className="rows bloat">
              {installed.map((a) => (
                <li key={a.id} className="row">
                  <label className="bloat-pick">
                    <input type="checkbox" checked={picked.has(a.id)} onChange={() => flip(a.id)} />
                    <span className="row-text">
                      <span className="row-title">
                        {a.title} {a.recommended ? <span className="tag accent">Safe to remove</span> : a.caution ? <span className="tag warn">Check first</span> : null}
                      </span>
                      <span className="row-help">{a.description}</span>
                      {a.caution && <span className="row-help warn-text">{a.caution}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <label className="check">
              <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
              <span>Also remove the copy Windows keeps for new accounts, so feature updates and new users do not bring these apps back</span>
            </label>
          </>
        )}
        {absent > 0 && <p className="muted small">{absent} more apps Tachyon looks for are not installed.</p>}
      </Section>

      {removed.length > 0 && (
        <Section title="Removed by Tachyon">
          <ul className="rows">
            {removed.map((a) => (
              <li key={a.id} className="row">
                <div className="row-text">
                  <div className="row-title">{a.title}</div>
                  <div className="row-help">Removed {ago(a.removedAt).toLowerCase()}</div>
                </div>
                <Button variant="ghost" icon={<RotateCcw size={14} />} busy={restoring === a.id} onClick={() => void restore(a)}>
                  Reinstall
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section
        title="Stop background bloat"
        aside={
          <>
            <span className="muted">
              {bgOn} of {bgAvail} on
            </span>
            <Button variant="ghost" onClick={() => void bulk(bgItems, true, 'debloat')}>
              Turn all on
            </Button>
          </>
        }
      >
        <TweakList ids={DEBLOAT_TWEAKS} />
      </Section>

      <p className="footnote">
        Tachyon never removes the Microsoft Store, Gaming Services, Windows Security or the runtimes apps are built on, and nothing on this page touches Windows Update or Microsoft
        Defender. Games and launchers depend on them.
      </p>
    </div>
  )
}
