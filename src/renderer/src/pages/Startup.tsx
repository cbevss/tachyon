import { useEffect, useState } from 'react'
import type { StartupItem } from '@shared/types'
import { api } from '../bridge'
import { useApp } from '../state'
import { Empty, PageHead, Toggle } from '../ui'

export function Startup(): React.JSX.Element {
  const { toast } = useApp()
  const [items, setItems] = useState<StartupItem[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    void api.startupItems().then(setItems).catch((e) => toast((e as Error).message, 'error'))
  }, [toast])

  const set = async (it: StartupItem, on: boolean): Promise<void> => {
    setBusy(it.id)
    try {
      setItems(await api.setStartupItem(it.id, on))
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const apps = items?.filter((i) => i.kind === 'app') ?? []
  const off = apps.filter((i) => !i.enabled).length
  const groups: { kind: StartupItem['kind']; title: string; help: string }[] = [
    { kind: 'app', title: 'Apps', help: '' },
    { kind: 'task', title: 'Scheduled tasks', help: 'Tasks that apps registered to run at sign-in or when Windows starts. Task Manager does not list these. Updaters are the usual ones: with one off, update that app yourself.' },
    { kind: 'service', title: 'Background services', help: 'Services that came with apps and drivers, not with Windows, and start with the PC. Off means the service waits until something asks for it, from the next restart. If a device or app misbehaves afterwards, turn its service back on.' }
  ]
  return (
    <div className="startup">
      <PageHead
        title="Startup apps"
        lede={
          items
            ? `${apps.length - off} of ${apps.length} apps start with Windows, plus the tasks and services below them. Turning one off keeps it installed; it just waits until you open it.`
            : 'Apps that start with Windows.'
        }
      />
      {items === null ? (
        <p className="muted">Reading startup entries…</p>
      ) : !items.length ? (
        <Empty title="Nothing starts with Windows">Your startup is already clean.</Empty>
      ) : (
        groups.map((g) => {
          const list = items.filter((i) => i.kind === g.kind)
          if (!list.length) return null
          return (
            <section key={g.kind} className="startup-group">
              {g.kind !== 'app' && <h2 className="section-title">{g.title}</h2>}
              {g.help && <p className="muted startup-help">{g.help}</p>}
              <ul className="rows">
                {list.map((it) => (
                  <li key={it.id} className="row">
                    <div className="row-text">
                      <div className="row-title">{it.name}</div>
                      <div className="row-help">{it.location}</div>
                      <div className="path">{it.command}</div>
                    </div>
                    <Toggle label={`Start ${it.name} with Windows`} on={it.enabled} busy={busy === it.id} onChange={(v) => void set(it, v)} />
                  </li>
                ))}
              </ul>
            </section>
          )
        })
      )}
      <p className="footnote">For apps, Tachyon uses the same switch as Task Manager’s Startup tab, so either place shows the same state.</p>
    </div>
  )
}
