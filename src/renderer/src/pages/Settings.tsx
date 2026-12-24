import { useEffect, useRef, useState } from 'react'
import type { SharingState } from '@shared/sharing'
import { toAccelerator } from '@shared/hotkeys'
import { PANELS } from '@shared/panels'
import { api } from '../bridge'
import { ago, useApp } from '../state'
import { Button, PageHead, Section, Select, SettingRow, Toggle } from '../ui'

const MB_STEPS = ['512', '1024', '2048', '4096', '8192']
const mbLabel = (v: string): string => (Number(v) >= 1024 ? `${Number(v) / 1024} GB` : `${v} MB`)

export function SettingsPage(): React.JSX.Element {
  const { settings: s, patchSettings, answerSharing, focus, update, setUpdate, toast, confirm, setTweaks, tweaks } = useApp()
  const [checking, setChecking] = useState(false)
  const [rp, setRp] = useState(false)
  const [reverting, setReverting] = useState(false)
  const [sharing, setSharing] = useState<SharingState | null>(null)
  useEffect(() => {
    void api.sharing().then(setSharing)
  }, [s?.shareResults])
  if (!s) return <div />

  const updateText = (): string => {
    switch (update?.status) {
      case 'checking':
        return 'Checking for updates…'
      case 'available':
        return `${update.version ?? 'An update'} is available.`
      case 'downloading':
        return `Downloading ${update.version ?? 'the update'}${update.progress ? `, ${Math.round(update.progress)}%` : ''}`
      case 'ready':
        return `${update.version} is ready. It installs when you restart Tachyon.`
      case 'none':
        return 'You have the latest version.'
      case 'error':
        return `Could not check: ${update.error}`
      case 'dev':
        return 'Updates are off in development builds.'
      default:
        return 'Tachyon checks for updates when it starts and every few hours.'
    }
  }

  // Everything that is on and can be turned off, whether or not Tachyon holds a saved value for it.
  const backed = tweaks.filter((t) => t.hasBackup || (t.state === 'applied' && !t.locked))

  return (
    <div className="settings">
      <PageHead title="Settings" />

      <Section title="Updates" aside={<span className="muted small">Version {update?.current ?? '–'}</span>}>
        <SettingRow title="Download updates automatically" help={updateText()}>
          <Toggle label="Download updates automatically" on={s.autoUpdate} onChange={(v) => void patchSettings({ autoUpdate: v })} />
        </SettingRow>
        <div className="row-buttons">
          {update?.status === 'ready' ? (
            <Button variant="primary" onClick={() => void api.installUpdate()}>
              Restart and update
            </Button>
          ) : update?.status === 'available' ? (
            <Button variant="primary" onClick={async () => setUpdate(await api.downloadUpdate())}>
              Download {update.version ?? 'update'}
            </Button>
          ) : (
            <Button
              busy={checking}
              onClick={async () => {
                setChecking(true)
                try {
                  setUpdate(await api.checkForUpdates())
                } finally {
                  setChecking(false)
                }
              }}
            >
              Check now
            </Button>
          )}
        </div>
      </Section>

      <Section title="Starting and closing">
        <SettingRow title="Start Tachyon when I sign in" help="Needed for Game Mode, the standby cleaner and scheduled Boost-Ups to work without you opening Tachyon. Starts quietly in the tray.">
          <Toggle label="Start with Windows" on={s.launchAtStartup} onChange={(v) => void patchSettings({ launchAtStartup: v })} />
        </SettingRow>
        <SettingRow title="Keep running in the tray when I close the window">
          <Toggle label="Close to tray" on={s.closeToTray} onChange={(v) => void patchSettings({ closeToTray: v })} />
        </SettingRow>
      </Section>

      <Section title="Hotkeys">
        <SettingRow title="Turn Game Mode on or off" help="Works from inside a game, even in fullscreen.">
          <KeyCapture label="Game Mode hotkey" value={s.hotkeyGameMode} onChange={(v) => void patchSettings({ hotkeyGameMode: v })} />
        </SettingRow>
        <SettingRow title="Run Quick boost" help="Frees standby memory, refreshes network caches and cleans temp files, then tells you how much it freed.">
          <KeyCapture label="Quick boost hotkey" value={s.hotkeyBoost} onChange={(v) => void patchSettings({ hotkeyBoost: v })} />
        </SettingRow>
      </Section>

      <Section title="Always-on boosts">
        <SettingRow title="Hold the 0.5 ms timer all the time" help="Not only during Game Mode. Smoother frame pacing everywhere, at the cost of a little extra power use.">
          <Toggle label="Hold timer resolution" on={s.holdTimerResolution} onChange={(v) => void patchSettings({ holdTimerResolution: v })} />
        </SettingRow>
        <SettingRow title="Standby memory cleaner" help="Frees the standby cache when it gets large and free memory runs low, so games never wait for Windows to hand memory back.">
          <Toggle label="Standby memory cleaner" on={s.standbyCleaner} onChange={(v) => void patchSettings({ standbyCleaner: v })} />
        </SettingRow>
        {s.standbyCleaner && (
          <>
            <SettingRow title="When the standby cache is larger than">
              <Select label="Standby threshold" value={String(s.standbyThresholdMb)} options={MB_STEPS.map((v) => ({ id: v, label: mbLabel(v) }))} onChange={(v) => void patchSettings({ standbyThresholdMb: Number(v) })} />
            </SettingRow>
            <SettingRow title="and free memory is below">
              <Select label="Free memory threshold" value={String(s.freeMemoryThresholdMb)} options={MB_STEPS.map((v) => ({ id: v, label: mbLabel(v) }))} onChange={(v) => void patchSettings({ freeMemoryThresholdMb: Number(v) })} />
            </SettingRow>
          </>
        )}
      </Section>

      <Section title="Safety">
        <SettingRow title="Create a restore point before the first change" help="Once per session, before Tachyon changes anything. Windows allows one restore point a day by default; Tachyon lifts that limit for its own.">
          <Toggle label="Restore point before changes" on={s.restorePointBeforeApply} onChange={(v) => void patchSettings({ restorePointBeforeApply: v })} />
        </SettingRow>
        <div className="row-buttons">
          <Button
            busy={rp}
            onClick={async () => {
              setRp(true)
              const r = await api.restorePoint()
              setRp(false)
              toast(r.ok ? 'Restore point created' : `Restore point failed: ${r.error}`, r.ok ? 'ok' : 'error')
            }}
          >
            Create a restore point now
          </Button>
          <Button
            variant="danger"
            busy={reverting}
            disabled={!backed.length}
            onClick={async () => {
              if (
                !(await confirm({
                  title: `Turn off all ${backed.length} changes?`,
                  body: 'Tachyon puts back every value it saved. Anything on its list that it has no saved value for goes back to the Windows default. Game Mode, Boost-Ups and your profiles are not affected.',
                  confirm: 'Undo everything',
                  danger: true
                }))
              )
                return
              setReverting(true)
              try {
                await setTweaks(backed.map((t) => t.id), false)
              } finally {
                setReverting(false)
              }
            }}
          >
            Undo every change
          </Button>
        </div>
      </Section>

      <Section title="Windows tools">
        <p className="muted small">Windows’ own settings windows, including the older ones that are hard to find.</p>
        <div className="row-buttons">
          {PANELS.map((p) => (
            <Button key={p.id} variant="ghost" onClick={() => void api.openPanel(p.id).catch((e) => toast(`${p.title}: ${(e as Error).message}`, 'error'))}>
              {p.title}
            </Button>
          ))}
        </div>
      </Section>

      {sharing?.available && (
        <SharingSection
          state={sharing}
          on={s.shareResults}
          open={focus === 'sharing'}
          onChange={async (v) => {
            await patchSettings({ shareResults: v })
            await answerSharing(v)
          }}
        />
      )}

      <Section title="About">
        <div className="about">
          <p>
            Tachyon is free and open source under the MIT license. There is no paid tier, no account and no ads, and it never sends anything that says who you are. In the background it
            checks GitHub for its own updates{sharing?.available ? ', and shares the anonymous results above if you leave that on' : ''}. The network tools contact the servers they test (cloud regions, DNS providers and Cloudflare’s speed test) when you run them, or
            during games if you turn on the match ping log.
          </p>
          <div className="row-buttons">
            <Button onClick={() => void api.openExternal('https://github.com/cbevss/tachyon')}>Source code on GitHub</Button>
            <Button onClick={() => void api.openExternal('https://github.com/cbevss/tachyon/issues')}>Report a problem</Button>
          </div>
        </div>
      </Section>
    </div>
  )
}

function SharingSection({ state, on, open, onChange }: { state: SharingState; on: boolean; open: boolean; onChange(v: boolean): void }): React.JSX.Element {
  const [show, setShow] = useState(open)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) box.current?.scrollIntoView({ block: 'center' })
  }, [open])
  const report = state.next ?? state.last?.report
  return (
    <Section title="Sharing" id="sharing">
      <div ref={box}>
        <SettingRow
          title="Share anonymous results"
          help="How long Boost-Ups take, and which changes and repairs work or fail. In return your first time estimates come from PCs like yours. Goes out once a day at most, and never while Game Mode is on."
        >
          <Toggle label="Share anonymous results" on={on} onChange={onChange} />
        </SettingRow>
        <div className="row-buttons">
          <Button aria-expanded={show} onClick={() => setShow((v) => !v)}>
            {show ? 'Hide what is shared' : 'See what is shared'}
          </Button>
        </div>
        {show && (
          <div className="shared">
            <p>
              Your PC is only described in broad groups: SSD or hard drive, a range of processor cores and memory, the make of the graphics card, laptop or desktop, and Windows 10 or 11.
              Names, files, games, programs, settings and exact hardware are never included, and a report has no ID, so it cannot be traced back to you. The server sees your internet
              address while it receives a report, like every website does, and does not save it with the report.
            </p>
            {on && report ? (
              <>
                <p>{state.next ? 'This is the next report, exactly as it will be sent:' : `This is the last report, sent ${ago(state.last?.at).toLowerCase()}:`}</p>
                <pre tabIndex={0}>{JSON.stringify(report, null, 2)}</pre>
              </>
            ) : (
              <p>{on ? 'Nothing is waiting to be sent.' : 'Sharing is off. Nothing is collected or sent.'}</p>
            )}
          </div>
        )}
      </div>
    </Section>
  )
}

function KeyCapture({ value, onChange, label }: { value: string; onChange(v: string): void; label: string }): React.JSX.Element {
  const [listening, setListening] = useState(false)
  useEffect(() => {
    if (!listening) return
    const down = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setListening(false)
      if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        onChange('')
        return setListening(false)
      }
      const acc = toAccelerator(e)
      if (acc) {
        onChange(acc)
        setListening(false)
      }
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [listening, onChange])
  return (
    <div className="keycap-row">
      <button type="button" className={`keycap${listening ? ' listening' : ''}`} aria-label={label} onClick={() => setListening((l) => !l)} onBlur={() => setListening(false)}>
        {listening ? 'Press keys… (Esc cancels)' : value ? value.split('+').map((k) => <kbd key={k}>{k}</kbd>) : 'Not set'}
      </button>
      {value && !listening && (
        <Button variant="ghost" onClick={() => onChange('')}>
          Clear
        </Button>
      )}
    </div>
  )
}
