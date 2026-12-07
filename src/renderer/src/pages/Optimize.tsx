import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { CATEGORIES } from '@shared/catalog-meta'
import type { CategoryId, TweakView } from '@shared/types'
import { useApp } from '../state'
import { Button, Empty, Impact, PageHead, Segmented, Toggle } from '../ui'

type Show = 'all' | 'on' | 'off'

export function Optimize(): React.JSX.Element {
  const { tweaks, focus, refreshTweaks, tweaksLoading, setTweaks, busy, confirm } = useApp()
  const [cat, setCat] = useState<CategoryId | 'all'>((focus as CategoryId) ?? 'all')
  const [q, setQ] = useState('')
  const [show, setShow] = useState<Show>('all')

  useEffect(() => {
    if (focus && CATEGORIES.some((c) => c.id === focus)) setCat(focus as CategoryId)
  }, [focus])

  const match = (t: TweakView): boolean => {
    if (show === 'on' && t.state !== 'applied' && t.state !== 'partial') return false
    if (show === 'off' && (t.state === 'applied' || t.state === 'unsupported')) return false
    if (!q) return true
    const s = q.toLowerCase()
    return t.title.toLowerCase().includes(s) || t.description.toLowerCase().includes(s)
  }

  const groups = useMemo(
    () =>
      CATEGORIES.filter((c) => cat === 'all' || c.id === cat)
        .map((c) => ({ ...c, items: tweaks.filter((t) => t.category === c.id && match(t)) }))
        .filter((g) => g.items.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tweaks, cat, q, show]
  )

  const toggle = async (t: TweakView, on: boolean): Promise<void> => {
    if (on && (t.warning || t.risk === 'advanced')) {
      const ok = await confirm({
        title: `Turn on ${t.title.toLowerCase()}?`,
        body: (
          <>
            <p>{t.warning ?? 'This is an advanced change. It helps on most PCs, but on some hardware it can cause problems. You can turn it off again here.'}</p>
          </>
        ),
        confirm: 'Turn it on'
      })
      if (!ok) return
    }
    await setTweaks([t.id], on)
  }

  const bulk = async (items: TweakView[], on: boolean, title: string): Promise<void> => {
    const ids = items.filter((t) => t.state !== 'unsupported' && (on ? t.state !== 'applied' : t.state === 'applied' || t.state === 'partial')).map((t) => t.id)
    if (!ids.length) return
    const risky = on ? items.filter((t) => ids.includes(t.id) && (t.warning || t.risk === 'advanced')) : []
    const ok = await confirm({
      title: `${on ? 'Turn on' : 'Turn off'} ${ids.length} ${title} changes?`,
      body: (
        <>
          <p>{on ? 'Tachyon backs up each value before changing it.' : 'Tachyon puts back the values it saved before each change.'}</p>
          {risky.length > 0 && <p>This includes advanced changes: {risky.map((r) => r.title).join(', ')}.</p>}
        </>
      ),
      confirm: on ? 'Turn them on' : 'Turn them off'
    })
    if (ok) await setTweaks(ids, on)
  }

  const counts = (id: CategoryId | 'all'): string => {
    const list = tweaks.filter((t) => (id === 'all' || t.category === id) && t.state !== 'unsupported')
    return `${list.filter((t) => t.state === 'applied').length}/${list.length}`
  }

  return (
    <div className="optimize">
      <PageHead
        title="Optimize"
        lede="Every change is reversible. Tachyon saves the original value first, and turning a change off puts it back."
        actions={
          <Button icon={<RefreshCw size={15} />} busy={tweaksLoading} onClick={() => void refreshTweaks()}>
            Check again
          </Button>
        }
      />
      <div className="opt-layout">
        <nav className="rail" aria-label="Categories">
          {[{ id: 'all' as const, title: 'Everything' }, ...CATEGORIES].map((c) => (
            <button type="button" key={c.id} className={cat === c.id ? 'cur' : ''} onClick={() => setCat(c.id)}>
              <span>{c.title}</span>
              <span className="rail-count">{counts(c.id)}</span>
            </button>
          ))}
        </nav>
        <div className="opt-main">
          <div className="toolbar">
            <label className="search">
              <Search size={15} aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search changes" aria-label="Search changes" />
            </label>
            <Segmented<Show>
              label="Show"
              value={show}
              onChange={setShow}
              options={[
                { id: 'all', label: 'All' },
                { id: 'on', label: 'On' },
                { id: 'off', label: 'Off' }
              ]}
            />
          </div>
          {!groups.length && <Empty title="No changes match">Try another word, or show all changes.</Empty>}
          {groups.map((g) => (
            <section key={g.id} className="tweak-group">
              <div className="group-head">
                <div>
                  <h2>{g.title}</h2>
                  <p className="muted">{g.blurb}</p>
                </div>
                <div className="group-actions">
                  <Button variant="ghost" onClick={() => void bulk(g.items, true, g.title.toLowerCase())}>
                    All on
                  </Button>
                  <Button variant="ghost" onClick={() => void bulk(g.items, false, g.title.toLowerCase())}>
                    All off
                  </Button>
                </div>
              </div>
              <ul className="tweaks">
                {g.items.map((t) => (
                  <TweakRow key={t.id} t={t} busy={busy.has(t.id)} onToggle={(on) => void toggle(t, on)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}

function TweakRow({ t, busy, onToggle }: { t: TweakView; busy: boolean; onToggle(on: boolean): void }): React.JSX.Element {
  const unsupported = t.state === 'unsupported'
  return (
    <li className={`tweak${unsupported ? ' na' : ''}${t.state === 'applied' ? ' is-on' : ''}`}>
      <div className="tweak-text">
        <div className="tweak-title">
          <span>{t.title}</span>
          <Impact level={t.impact} />
          {t.risk === 'advanced' && <span className="tag warn">Advanced</span>}
          {t.risk === 'moderate' && <span className="tag">Situational</span>}
          {t.reboot && <span className="tag">Needs restart</span>}
          {t.state === 'partial' && <span className="tag accent">Partly on</span>}
          {unsupported && <span className="tag">Not available on this PC</span>}
        </div>
        <p className="tweak-desc">{t.description}</p>
        {t.error && <p className="tweak-error">{t.error}</p>}
      </div>
      <Toggle label={t.title} on={t.state === 'applied'} busy={busy} disabled={unsupported} onChange={onToggle} />
    </li>
  )
}
