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

  const off = items?.filter((i) => !i.enabled).length ?? 0
  return (
    <div className="startup">
      <PageHead
        title="Startup apps"
        lede={
          items
            ? `${items.length - off} of ${items.length} apps start with Windows. Turning one off keeps it installed; it just waits until you open it.`
            : 'Apps that start with Windows.'
        }
      />
      {items === null ? (
        <p className="muted">Reading startup entries…</p>
      ) : !items.length ? (
        <Empty title="Nothing starts with Windows">Your startup is already clean.</Empty>
      ) : (
        <ul className="rows">
          {items.map((it) => (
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
      )}
      <p className="footnote">Tachyon uses the same switch as Task Manager’s Startup tab, so either place shows the same state.</p>
    </div>
  )
}
