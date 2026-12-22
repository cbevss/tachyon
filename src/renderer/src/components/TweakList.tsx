import type { TweakView } from '@shared/types'
import { CONNECTION_ONLY } from '@shared/catalog-meta'
import { useApp } from '../state'
import { Impact, Toggle } from '../ui'

/** Turns one change on or off, asking first when it is advanced or carries a warning. */
export function useTweakToggle(): (t: TweakView, on: boolean) => Promise<void> {
  const { setTweaks, confirm } = useApp()
  return async (t, on) => {
    // A dangerous change, or one that is not recommended here, gets the fuller warning from setTweaks instead.
    if (on && t.risk !== 'dangerous' && t.advice.level !== 'avoid' && (t.warning || t.risk === 'advanced')) {
      const ok = await confirm({
        title: `Turn on ${t.title.toLowerCase()}?`,
        body: <p>{t.warning ?? 'This is an advanced change. It helps on most PCs, but on some hardware it can cause problems. You can turn it off again here.'}</p>,
        confirm: 'Turn it on'
      })
      if (!ok) return
    }
    await setTweaks([t.id], on)
  }
}

/** Turns a set of changes on or off after one confirmation. */
export function useBulkToggle(): (items: TweakView[], on: boolean, title: string) => Promise<void> {
  const { setTweaks, confirm } = useApp()
  return async (items, on, title) => {
    const ids = items.filter((t) => t.state !== 'unsupported' && !t.locked && (on ? t.state !== 'applied' : t.state === 'applied' || (t.state === 'partial' && t.hasBackup))).map((t) => t.id)
    if (!ids.length) return
    const risky = on ? items.filter((t) => ids.includes(t.id) && t.risk !== 'dangerous' && (t.warning || t.risk === 'advanced')) : []
    // When some are not recommended here, the warning from setTweaks is the confirmation.
    const flagged = on && items.some((t) => ids.includes(t.id) && (t.advice.level === 'avoid' || t.risk === 'dangerous'))
    const ok = flagged || await confirm({
      title: `${on ? 'Turn on' : 'Turn off'} ${ids.length} ${title} changes?`,
      body: (
        <>
          <p>{on ? 'Tachyon backs up each value before changing it.' : 'Tachyon puts back the values it saved before each change.'}</p>
          {risky.length > 0 && <p>This includes changes to read first: {risky.map((r) => r.title).join(', ')}.</p>}
        </>
      ),
      confirm: on ? 'Turn them on' : 'Turn them off'
    })
    if (ok) await setTweaks(ids, on)
  }
}

export function TweakRow({ t, busy, onToggle }: { t: TweakView; busy: boolean; onToggle(on: boolean): void }): React.JSX.Element {
  const unsupported = t.state === 'unsupported'
  return (
    <li className={`tweak${unsupported ? ' na' : ''}${t.state === 'applied' ? ' is-on' : ''}`}>
      <div className="tweak-text">
        <div className="tweak-title">
          <span>{t.title}</span>
          <Impact level={t.impact} />
          {t.isNew && !unsupported && <span className="tag accent">New in this update</span>}
          {t.risk === 'dangerous' && <span className="tag danger">Dangerous</span>}
          {t.risk === 'advanced' && <span className="tag warn">Advanced</span>}
          {t.risk === 'moderate' && <span className="tag">Situational</span>}
          {t.reboot && <span className="tag">Needs restart</span>}
          {t.state === 'partial' && t.hasBackup && <span className="tag accent">Partly on</span>}
          {t.locked && <span className="tag">Already on in Windows</span>}
          {!unsupported && t.advice.level === 'avoid' && <span className="tag warn">Not recommended for this PC</span>}
          {!unsupported && t.advice.level === 'recommended' && t.state !== 'applied' && <span className="tag accent">Recommended</span>}
          {unsupported && (
            <span className="tag">
              {CONNECTION_ONLY.wifi.includes(t.id) ? 'Only while on Wi-Fi' : CONNECTION_ONLY.ethernet.includes(t.id) ? 'Only while on a cable' : 'Not available on this PC'}
            </span>
          )}
        </div>
        <p className="tweak-desc">{t.description}</p>
        {!unsupported && t.advice.reason && <p className={`tweak-advice${t.advice.level === 'avoid' ? ' avoid' : ''}`}>{t.advice.reason}</p>}
        {t.locked && <p className="tweak-advice">Windows or your driver has this on by itself. Tachyon did not change it, so there is nothing to turn off.</p>}
        {t.error && <p className="tweak-error">{t.error}</p>}
      </div>
      <Toggle label={t.title} on={t.state === 'applied'} busy={busy} disabled={unsupported || !!t.locked} onChange={onToggle} />
    </li>
  )
}

/** The listed changes, in the order given. Ids the catalog does not have are skipped. */
export function TweakList({ ids }: { ids: string[] }): React.JSX.Element {
  const { tweaks, busy } = useApp()
  const toggle = useTweakToggle()
  const items = ids.map((id) => tweaks.find((t) => t.id === id)).filter((t): t is TweakView => !!t)
  return (
    <ul className="tweaks">
      {items.map((t) => (
        <TweakRow key={t.id} t={t} busy={busy.has(t.id)} onToggle={(on) => void toggle(t, on)} />
      ))}
    </ul>
  )
}
