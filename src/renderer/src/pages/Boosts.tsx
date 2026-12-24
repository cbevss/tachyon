import { useEffect, useState } from 'react'
import { Pencil, Play, Plus, Trash2 } from 'lucide-react'
import type { BoostGroup, BoostProgress, BoostRun, BoostSchedule, BoostTaskMeta } from '@shared/types'
import { api, on } from '../bridge'
import { ago, fmtBytes, useApp } from '../state'
import { Button, Modal, PageHead, Section, Select } from '../ui'

const SCHEDULES: { id: BoostSchedule; label: string }[] = [
  { id: 'manual', label: 'Only when I run it' },
  { id: 'gameStart', label: 'When a game starts' },
  { id: 'startup', label: 'When Tachyon starts' },
  { id: 'hourly', label: 'Every hour' },
  { id: 'every6h', label: 'Every 6 hours' },
  { id: 'daily', label: 'Once a day' }
]

export function Boosts(): React.JSX.Element {
  const { toast, confirm, boosts } = useApp()
  const [tasks, setTasks] = useState<BoostTaskMeta[]>([])
  const [groups, setGroups] = useState<BoostGroup[]>([])
  const [history, setHistory] = useState<BoostRun[]>([])
  const [asked, setAsked] = useState<string | null>(null)
  const [editing, setEditing] = useState<BoostGroup | null>(null)

  useEffect(() => {
    void api.boostTasks().then(setTasks)
    void api.boostGroups().then(setGroups)
    void api.boostHistory().then(setHistory)
    return on<BoostProgress>('boostProgress', (p) => {
      if (!p.ended) return
      void api.boostGroups().then(setGroups)
      void api.boostHistory().then(setHistory)
    })
  }, [])

  // A run goes on when this page is closed, so what is running comes from the app and not from the last click.
  const live = boosts.filter((b) => !b.ended)
  const running = asked ?? live.find((b) => !b.background)?.key ?? null
  const busy = (key: string): boolean => running === key || live.some((b) => b.key === key)

  const title = (id: string): string => tasks.find((t) => t.id === id)?.title ?? id
  const summary = (r: BoostRun): string => {
    const freed = r.results.reduce((s, x) => s + (x.freedBytes ?? 0), 0)
    const failed = r.results.filter((x) => !x.ok)
    const parts = [freed > 1024 * 1024 ? `freed ${fmtBytes(freed)}` : `${r.results.length - failed.length} of ${r.results.length} done`]
    if (failed.length) parts.push(`${failed.map((f) => title(f.id)).join(', ')} failed`)
    return parts.join(', ')
  }

  const runGroup = async (g: BoostGroup): Promise<void> => {
    const lasting = destructive(g)
    if (lasting.length && !(await confirm({ title: `Run ${g.title}?`, body: <Lasting tasks={lasting} />, confirm: 'Run it', danger: true }))) return
    setAsked(g.id)
    try {
      const r = await api.runBoostGroup(g.id)
      toast(`${g.title}: ${summary(r)}`, r.results.every((x) => x.ok) ? 'ok' : 'error')
      setGroups(await api.boostGroups())
      setHistory(await api.boostHistory())
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setAsked(null)
    }
  }

  const runTask = async (t: BoostTaskMeta): Promise<void> => {
    if (t.destructive && !(await confirm({ title: `${t.title}?`, body: `${t.description} ${t.warning ?? 'This cannot be undone.'}`, confirm: t.warning ? 'Do it anyway' : t.title, danger: true }))) return
    setAsked(`task:${t.id}`)
    try {
      const r = await api.runBoostTask(t.id)
      const res = r.results[0]
      toast(res.ok ? `${t.title}: ${res.freedBytes ? `freed ${fmtBytes(res.freedBytes)}` : (res.message ?? 'done')}` : `${t.title}: ${res.message}`, res.ok ? 'ok' : 'error')
      setHistory(await api.boostHistory())
    } finally {
      setAsked(null)
    }
  }

  const destructive = (g: BoostGroup): BoostTaskMeta[] => tasks.filter((t) => t.destructive && g.tasks.includes(t.id))

  const save = async (g: BoostGroup): Promise<void> => {
    // On a schedule nobody is there to answer the question, so it is asked once, now.
    const before = groups.find((x) => x.id === g.id)
    const added = destructive(g).filter((t) => before?.schedule === 'manual' || !before?.tasks.includes(t.id))
    if (g.schedule !== 'manual' && added.length && !(await confirm({ title: `Run ${g.title || 'this Boost-Up'} on its own?`, body: <Lasting tasks={added} scheduled />, confirm: 'Yes, run it on its own', danger: true }))) return
    setGroups(await api.saveBoostGroup(g))
    setEditing(null)
  }

  return (
    <div className="boosts">
      <PageHead
        title="Boost-Ups"
        lede="One-click cleanups and refreshes. Bundle them, then run them by hand or on a schedule."
        actions={
          <Button variant="primary" icon={<Plus size={15} />} onClick={() => setEditing({ id: '', title: '', tasks: [], schedule: 'manual' })}>
            New Boost-Up
          </Button>
        }
      />

      <ul className="groups">
        {groups.map((g) => (
          <li key={g.id} className="group-row">
            <div className="g-main">
              <div className="g-title">{g.title}</div>
              <div className="g-tasks">{g.tasks.map(title).join(', ') || 'No tasks'}</div>
            </div>
            <Select<BoostSchedule> label={`When ${g.title} runs`} value={g.schedule} options={SCHEDULES} onChange={(v) => void save({ ...g, schedule: v })} />
            <span className="g-last">{ago(g.lastRun)}</span>
            <div className="g-actions">
              <button type="button" className="icon-btn" aria-label={`Edit ${g.title}`} onClick={() => setEditing(g)}>
                <Pencil size={15} />
              </button>
              <Button variant="primary" icon={<Play size={14} />} busy={busy(g.id)} disabled={!!running && running !== g.id} onClick={() => void runGroup(g)}>
                Run
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <div className="split wide-left">
        <Section title="Single tasks">
          <ul className="tasks">
            {tasks.map((t) => (
              <li key={t.id} className="task-row">
                <div>
                  <div className="row-title">
                    {t.title}
                    {t.destructive && <span className="tag warn">Can’t be undone</span>}
                    {t.slow && <span className="tag">Takes a while</span>}
                  </div>
                  <div className="row-help">{t.description}</div>
                </div>
                <Button busy={busy(`task:${t.id}`)} disabled={!!running && running !== `task:${t.id}`} onClick={() => void runTask(t)}>
                  Run
                </Button>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="History">
          {history.length ? (
            <ul className="activity">
              {history.slice(0, 14).map((r, i) => (
                <li key={`${r.at}-${i}`} className={r.results.every((x) => x.ok) ? '' : 'bad'}>
                  <span className="a-text">
                    <strong>{r.groupId.startsWith('task:') ? title(r.groupId.slice(5)) : (groups.find((g) => g.id === r.groupId)?.title ?? 'Boost-Up')}</strong>
                    <br />
                    {summary(r)}
                  </span>
                  <span className="a-time">{ago(r.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Runs show up here.</p>
          )}
        </Section>
      </div>

      {editing && (
        <GroupEditor
          group={editing}
          tasks={tasks}
          onClose={() => setEditing(null)}
          onSave={(g) => void save(g)}
          onDelete={
            editing.id && !editing.builtin
              ? async () => {
                  setGroups(await api.deleteBoostGroup(editing.id))
                  setEditing(null)
                }
              : undefined
          }
        />
      )}
    </div>
  )
}

function Lasting({ tasks, scheduled }: { tasks: BoostTaskMeta[]; scheduled?: boolean }): React.JSX.Element {
  return (
    <>
      <p>{scheduled ? 'It then does this without asking you again:' : 'It includes this, which cannot be undone:'}</p>
      {tasks.map((t) => (
        <p key={t.id}>
          <b>{t.title}.</b> {t.warning ?? t.description}
        </p>
      ))}
    </>
  )
}

function GroupEditor({ group, tasks, onClose, onSave, onDelete }: { group: BoostGroup; tasks: BoostTaskMeta[]; onClose(): void; onSave(g: BoostGroup): void; onDelete?: () => void }): React.JSX.Element {
  const [g, setG] = useState(group)
  return (
    <Modal
      title={group.id ? `Edit ${group.title}` : 'New Boost-Up'}
      onClose={onClose}
      wide
      footer={
        <>
          {onDelete && (
            <Button variant="ghost" icon={<Trash2 size={15} />} onClick={onDelete}>
              Delete
            </Button>
          )}
          <span className="spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!g.title.trim() || !g.tasks.length} onClick={() => onSave(g)}>
            Save Boost-Up
          </Button>
        </>
      }
    >
      <label className="field">
        <span>Name</span>
        <input value={g.title} maxLength={40} onChange={(e) => setG({ ...g, title: e.target.value })} placeholder="Before ranked" />
      </label>
      <label className="field">
        <span>Runs</span>
        <Select<BoostSchedule> label="Runs" value={g.schedule} options={SCHEDULES} onChange={(v) => setG({ ...g, schedule: v })} />
      </label>
      <div className="field">
        <span>Tasks, in order</span>
        <div className="picker short">
          {tasks.filter((t) => !t.solo).map((t) => (
            <label key={t.id} className="pick-row">
              <input
                type="checkbox"
                checked={g.tasks.includes(t.id)}
                onChange={(e) => setG({ ...g, tasks: e.target.checked ? [...g.tasks, t.id] : g.tasks.filter((x) => x !== t.id) })}
              />
              <span>{t.title}</span>
              {t.destructive && <span className="tag warn">Can’t be undone</span>}
            </label>
          ))}
        </div>
      </div>
    </Modal>
  )
}
