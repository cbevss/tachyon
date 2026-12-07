import { useState } from 'react'
import { api } from '../bridge'
import { useApp } from '../state'
import { Button, PageHead, Section, Select, SettingRow, Toggle } from '../ui'

const MB_STEPS = ['512', '1024', '2048', '4096', '8192']
const mbLabel = (v: string): string => (Number(v) >= 1024 ? `${Number(v) / 1024} GB` : `${v} MB`)

export function SettingsPage(): React.JSX.Element {
  const { settings: s, patchSettings, update, setUpdate, toast, confirm, setTweaks, tweaks } = useApp()
  const [checking, setChecking] = useState(false)
  const [rp, setRp] = useState(false)
  const [reverting, setReverting] = useState(false)
  if (!s) return <div />

  const updateText = (): string => {
    switch (update?.status) {
      case 'checking':
        return 'Checking for updates…'
      case 'available':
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

  const backed = tweaks.filter((t) => t.hasBackup)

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
                  title: `Undo all ${backed.length} changes?`,
                  body: 'Tachyon puts back every value it saved before changing it. Game Mode, Boost-Ups and your profiles are not affected.',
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

      <Section title="About">
        <div className="about">
          <p>
            Tachyon is free and open source under the MIT license. There is no paid tier, no account and no ads, and it sends nothing about you anywhere. The only thing it fetches is its own updates from GitHub.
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
