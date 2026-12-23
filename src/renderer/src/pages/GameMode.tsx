import { useEffect, useMemo, useState } from 'react'
import { FolderOpen, Plus, Search, X } from 'lucide-react'
import { DEFAULT_EXCLUSIONS, DEFAULT_PAUSE_LIST, actionsFor } from '@shared/catalog-meta'
import type { BackgroundAction, GameModeActions, GameModeProfile, GameModeSettings, RunningProcess } from '@shared/types'
import { api } from '../bridge'
import { clock, useApp } from '../state'
import { Button, Modal, PageHead, Section, Segmented, Select, SettingRow, Toggle } from '../ui'

const PROFILE_TEXT: Record<GameModeProfile, string> = {
  balanced: 'Lowers the priority of background apps so the game always wins, and keeps everything running.',
  performance: 'Pauses the apps on your pause list outright and holds Windows Update, Search and SysMain until you stop playing.',
  custom: 'Your own mix of the actions below.'
}

const ACTIONS: { key: Exclude<keyof GameModeActions, 'background'>; title: string; help: string }[] = [
  { key: 'powerPlan', title: 'Switch to the Tachyon power plan', help: 'Keeps the processor at full clocks. Your own plan comes back afterwards.' },
  { key: 'gamePriority', title: 'Raise the game’s priority', help: 'The game gets processor time ahead of background apps. Tachyon stops at above normal: higher than that can freeze Windows.' },
  { key: 'timerResolution', title: 'Hold the 0.5 ms timer', help: 'Tighter frame pacing and input timing while the game runs.' },
  { key: 'purgeStandby', title: 'Free standby memory at start', help: 'Hands the game a clean pool of free memory.' },
  { key: 'pauseServices', title: 'Pause update and indexing services', help: 'Windows Update, BITS, Delivery Optimization, Search and SysMain. They resume when you stop.' },
  { key: 'flushDns', title: 'Flush DNS at start', help: 'Avoids stale server addresses on first connect.' },
  { key: 'keepAwake', title: 'Keep the PC and screen awake', help: 'No sleep or screen-off while the game runs, even if you only use a controller.' },
  {
    key: 'efficiency',
    title: 'Efficiency mode for lowered apps',
    help: 'Apps whose priority is lowered also go into Windows efficiency mode: lower clocks, and the efficiency cores on processors that have them. Only applies when background apps are set to “Lower their priority”.'
  },
  {
    key: 'preferPCores',
    title: 'Keep the game on the fast cores',
    help: 'On processors with performance and efficiency cores, the game’s threads prefer the performance cores. Does nothing on processors where every core is the same.'
  },
  { key: 'aggressive', title: 'Treat every other windowed app as background', help: 'Not only the pause list. Apps on the never-touch list are still left alone.' }
]

const BG_OPTIONS: { id: BackgroundAction; label: string }[] = [
  { id: 'none', label: 'Leave them alone' },
  { id: 'lower', label: 'Lower their priority' },
  { id: 'suspend', label: 'Pause them' },
  { id: 'close', label: 'Close them' }
]

export function GameModePage(): React.JSX.Element {
  const { gm, patchGameMode, toast } = useApp()
  const [starting, setStarting] = useState(false)
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000)
    return () => clearInterval(t)
  }, [])

  if (!gm) return <div />
  const { settings: s, status } = gm
  const actions = actionsFor(s)

  const setAction = (patch: Partial<GameModeActions>): void => {
    void patchGameMode({ profile: 'custom', custom: { ...actions, ...patch } })
  }

  const setList = (key: 'pauseList' | 'exclusions' | 'customGames', list: string[]): void => {
    const patch: Partial<GameModeSettings> = { [key]: list }
    // An app can only be on one of the two background lists.
    if (key === 'pauseList') patch.exclusions = s.exclusions.filter((x) => !list.includes(x))
    if (key === 'exclusions') patch.pauseList = s.pauseList.filter((x) => !list.includes(x))
    void patchGameMode(patch)
  }

  const startStop = async (): Promise<void> => {
    setStarting(true)
    try {
      if (status.active) await api.stopGameMode()
      else await api.startGameMode()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="gamemode">
      <PageHead title="Game Mode" lede="Tunes Windows the moment a game opens and puts everything back when it closes." />

      <section className={`gm-status${status.active ? ' live' : ''}`}>
        <div className="gm-state">
          <span className="gm-dot" aria-hidden />
          <div>
            <div className="gm-headline">
              {status.active ? (status.game ? `Tuned for ${status.game.name}` : 'Running without a game') : s.enabled ? 'Waiting for a game' : 'Game Mode is off'}
            </div>
            <div className="muted">
              {status.active
                ? `${status.game ? `${clock(Date.now() - status.game.since)} so far. ` : ''}${status.touched.length} background apps handled, ${status.pausedServices.length} services paused.`
                : s.enabled
                  ? 'It starts by itself when a game from your library or the list below opens.'
                  : 'Turn on automatic start, or start it by hand for this session.'}
            </div>
          </div>
        </div>
        <Button variant={status.active ? 'quiet' : 'primary'} busy={starting} onClick={() => void startStop()}>
          {status.active ? 'Stop Game Mode' : 'Start now'}
        </Button>
      </section>

      {status.active && status.touched.length > 0 && (
        <div className="touched">
          {status.touched.map((t) => (
            <span key={`${t.exe}-${t.pid}`} className="chip static">
              {t.exe}
              <small>{t.action === 'suspend' ? 'paused' : t.action === 'lower' ? 'lowered' : t.action === 'close' ? 'closed' : ''}</small>
            </span>
          ))}
        </div>
      )}

      <Section title="When it starts">
        <SettingRow title="Start automatically when a game opens" help="Tachyon watches for games from your library, known game executables and the extra games below.">
          <Toggle label="Start automatically" on={s.enabled} onChange={(v) => void patchGameMode({ enabled: v })} />
        </SettingRow>
        <SettingRow title="Notify me when it starts and stops">
          <Toggle label="Notifications" on={s.notify} onChange={(v) => void patchGameMode({ notify: v })} />
        </SettingRow>
      </Section>

      <Section title="What it does">
        <div className="profile-pick">
          <Segmented<GameModeProfile>
            label="Profile"
            value={s.profile}
            onChange={(p) => void patchGameMode(p === 'custom' ? { profile: 'custom', custom: { ...actions } } : { profile: p })}
            options={[
              { id: 'balanced', label: 'Balanced' },
              { id: 'performance', label: 'Performance' },
              { id: 'custom', label: 'Custom' }
            ]}
          />
          <p className="muted">{PROFILE_TEXT[s.profile]}</p>
        </div>
        <SettingRow title="Background apps" help="What happens to apps on your pause list while you play. Paused apps wake up if you switch to them.">
          <Select<BackgroundAction> label="Background apps" value={actions.background} options={BG_OPTIONS} onChange={(v) => setAction({ background: v })} />
        </SettingRow>
        {ACTIONS.map((a) => (
          <SettingRow key={a.key} title={a.title} help={a.help}>
            <Toggle label={a.title} on={actions[a.key]} onChange={(v) => setAction({ [a.key]: v })} />
          </SettingRow>
        ))}
        {s.profile !== 'custom' && <p className="footnote">Changing any of these switches you to Custom. {s.profile === 'balanced' ? 'Balanced' : 'Performance'} stays available above.</p>}
      </Section>

      <div className="lists">
        <AppList
          title="Pause while gaming"
          help="Heavy apps that can wait. Tachyon only touches these unless you turn on the option above."
          items={s.pauseList}
          onChange={(l) => setList('pauseList', l)}
        />
        <AppList
          title="Never touch"
          help="Apps Game Mode always leaves alone, like voice chat, music, streaming and overlays."
          items={s.exclusions}
          onChange={(l) => setList('exclusions', l)}
        />
      </div>

      <AppList
        title="Extra games"
        help="Programs Tachyon should treat as games even though it did not find them in a launcher."
        items={s.customGames}
        onChange={(l) => setList('customGames', l)}
        emptyText="None yet. Most games are found automatically."
      />

      <p className="footnote">
        Tachyon never touches Windows itself, security software or anything it needs to stay stable, whatever the lists say.{' '}
        <button type="button" className="link" onClick={() => void patchGameMode({ pauseList: DEFAULT_PAUSE_LIST, exclusions: DEFAULT_EXCLUSIONS })}>
          Restore the default lists
        </button>
      </p>
    </div>
  )
}

function AppList({ title, help, items, onChange, emptyText }: { title: string; help: string; items: string[]; onChange(l: string[]): void; emptyText?: string }): React.JSX.Element {
  const [picking, setPicking] = useState(false)
  return (
    <section className="applist">
      <div className="section-head">
        <div>
          <h2>{title}</h2>
          <p className="muted">{help}</p>
        </div>
        <Button icon={<Plus size={15} />} onClick={() => setPicking(true)}>
          Add apps
        </Button>
      </div>
      {items.length ? (
        <div className="chips">
          {items.map((x) => (
            <span key={x} className="chip">
              {x}
              <button type="button" aria-label={`Remove ${x}`} onClick={() => onChange(items.filter((i) => i !== x))}>
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="muted small">{emptyText ?? 'Empty.'}</p>
      )}
      {picking && <AppPicker title={`Add to ${title.toLowerCase()}`} existing={items} onClose={() => setPicking(false)} onAdd={(add) => onChange([...items, ...add.filter((a) => !items.includes(a))])} />}
    </section>
  )
}

function exeName(p: string): string {
  return (p.split(/[\\/]/).pop() ?? p).trim().toLowerCase()
}

function AppPicker({ title, existing, onClose, onAdd }: { title: string; existing: string[]; onClose(): void; onAdd(l: string[]): void }): React.JSX.Element {
  const [apps, setApps] = useState<RunningProcess[] | null>(null)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [typed, setTyped] = useState('')

  useEffect(() => {
    void api.runningApps().then(setApps)
  }, [])

  const list = useMemo(() => (apps ?? []).filter((a) => !existing.includes(a.exe) && a.exe.includes(q.toLowerCase())), [apps, q, existing])

  const commit = (): void => {
    const extra = typed
      .split(/[,\n]/)
      .map(exeName)
      .filter(Boolean)
      .map((x) => (x.endsWith('.exe') ? x : `${x}.exe`))
    onAdd([...sel, ...extra])
    onClose()
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          <Button
            icon={<FolderOpen size={15} />}
            onClick={async () => {
              const p = await api.pickExe()
              if (p) setSel((s) => new Set([...s, exeName(p)]))
            }}
          >
            Browse for a program
          </Button>
          <span className="spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={commit} disabled={!sel.size && !typed.trim()}>
            Add {sel.size + (typed.trim() ? typed.split(/[,\n]/).filter((x) => x.trim()).length : 0) || ''} {sel.size === 1 ? 'app' : 'apps'}
          </Button>
        </>
      }
    >
      <label className="search">
        <Search size={15} aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter running apps" aria-label="Filter running apps" />
      </label>
      <div className="picker">
        {apps === null && <p className="muted">Looking at what is running…</p>}
        {apps && !list.length && <p className="muted">No running apps match.</p>}
        {list.map((a) => (
          <label key={a.exe} className="pick-row">
            <input
              type="checkbox"
              checked={sel.has(a.exe)}
              onChange={(e) =>
                setSel((s) => {
                  const n = new Set(s)
                  if (e.target.checked) n.add(a.exe)
                  else n.delete(a.exe)
                  return n
                })
              }
            />
            <span className="pick-exe">{a.exe}</span>
            {a.windowed && <span className="tag">Has a window</span>}
            {a.path && <span className="pick-path">{a.path}</span>}
          </label>
        ))}
      </div>
      <label className="field">
        <span>Or type program names, separated by commas</span>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="faceit.exe, vgtray.exe" />
      </label>
      {sel.size > 0 && <p className="muted small">Selected: {[...sel].join(', ')}</p>}
    </Modal>
  )
}
