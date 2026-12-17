import { useEffect, useState } from 'react'
import { ClipboardPaste, Copy, Trash2 } from 'lucide-react'
import { PRESETS } from '@shared/catalog-meta'
import type { Profile, SharePayload } from '@shared/types'
import { api } from '../bridge'
import { ago, useApp } from '../state'
import { Button, Modal, PageHead, Section } from '../ui'

export function Profiles(): React.JSX.Element {
  const { tweaks, setTweaks, toast, confirm } = useApp()
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [saving, setSaving] = useState(false)
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState<SharePayload | null>(null)
  const [codeError, setCodeError] = useState<string | null>(null)
  const [applyingPreset, setApplyingPreset] = useState<string | null>(null)

  useEffect(() => {
    void api.profiles().then(setProfiles)
  }, [])

  const applied = tweaks.filter((t) => t.state === 'applied').length

  const copyCode = async (id: string | null, name: string): Promise<void> => {
    try {
      const c = await api.shareCode(id)
      await api.copy(c)
      toast(`Copied the share code for ${name}`)
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const readCode = async (text: string): Promise<void> => {
    setCode(text)
    setCodeError(null)
    if (!text.trim()) return
    try {
      setPreview(await api.readShareCode(text.trim()))
    } catch (e) {
      setCodeError((e as Error).message)
    }
  }

  // The Recommended preset is worked out for this PC; the others are fixed lists.
  const inPreset = (p: (typeof PRESETS)[number], t: (typeof tweaks)[number]): boolean => (p.id === 'recommended' ? t.advice.level === 'recommended' : p.tweaks.includes(t.id))

  const applyPreset = async (p: (typeof PRESETS)[number]): Promise<void> => {
    const ids = tweaks.filter((t) => inPreset(p, t) && t.state !== 'applied' && t.state !== 'unsupported').map((t) => t.id)
    if (!ids.length) return toast(`Everything in ${p.title} is already on`, 'info')
    // When some are not recommended here, the warning from setTweaks is the confirmation.
    const flagged = tweaks.some((t) => ids.includes(t.id) && t.advice.level === 'avoid')
    if (!flagged && !(await confirm({ title: `Apply ${p.title}?`, body: `Turns on ${ids.length} changes. Changes you already made stay as they are.`, confirm: 'Apply preset' }))) return
    setApplyingPreset(p.id)
    try {
      await setTweaks(ids, true)
    } finally {
      setApplyingPreset(null)
    }
  }

  return (
    <div className="profiles">
      <PageHead title="Profiles & sharing" lede="Save a setup, copy it as a code, and paste a friend’s code to get theirs. Codes carry settings only, never files or personal data." />

      <section className="share-hero">
        <div>
          <div className="sh-title">Your setup right now</div>
          <div className="muted">
            {applied} changes on, plus your Game Mode profile and app lists.
          </div>
        </div>
        <div className="sh-actions">
          <Button icon={<Copy size={15} />} onClick={() => void copyCode(null, 'your setup')}>
            Copy share code
          </Button>
          <Button variant="primary" onClick={() => setSaving(true)}>
            Save as profile
          </Button>
        </div>
      </section>

      <Section title="Paste a code">
        <div className="import">
          <textarea
            value={code}
            spellCheck={false}
            onChange={(e) => void readCode(e.target.value)}
            placeholder="TCHY1.…"
            aria-label="Share code"
            rows={3}
          />
          <Button icon={<ClipboardPaste size={15} />} onClick={async () => void readCode(await api.paste())}>
            Paste from clipboard
          </Button>
        </div>
        {codeError && <p className="tweak-error">{codeError}</p>}
        {preview && !codeError && <ImportPreview payload={preview} onDone={() => (setPreview(null), setCode(''))} />}
      </Section>

      <Section title="Presets">
        <ul className="rows">
          {PRESETS.map((p) => {
            const left = tweaks.filter((t) => inPreset(p, t) && t.state !== 'applied' && t.state !== 'unsupported').length
            const size = tweaks.filter((t) => inPreset(p, t) && t.state !== 'unsupported').length
            return (
              <li key={p.id} className="row">
                <div className="row-text">
                  <div className="row-title">
                    {p.id === 'recommended' ? 'Recommended for this PC' : p.title} <span className="muted small">{size} changes</span>
                  </div>
                  <div className="row-help">{p.description}</div>
                </div>
                {left ? (
                  <Button busy={applyingPreset === p.id} onClick={() => void applyPreset(p)}>
                    Apply {left} more
                  </Button>
                ) : (
                  <span className="muted small">All on</span>
                )}
              </li>
            )
          })}
        </ul>
      </Section>

      <Section title="Saved profiles">
        {profiles.length ? (
          <ul className="rows">
            {profiles.map((p) => (
              <li key={p.id} className="row">
                <div className="row-text">
                  <div className="row-title">{p.name}</div>
                  <div className="row-help">
                    {p.tweaks.length} changes{p.gameMode ? ', Game Mode settings' : ''}. Saved {ago(p.createdAt).toLowerCase()}.
                  </div>
                </div>
                <div className="row-control">
                  <button type="button" className="icon-btn" aria-label={`Copy share code for ${p.name}`} title="Copy share code" onClick={() => void copyCode(p.id, p.name)}>
                    <Copy size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Delete ${p.name}`}
                    title="Delete"
                    onClick={async () => {
                      if (await confirm({ title: `Delete ${p.name}?`, body: 'The profile is removed from this PC. Your current settings do not change.', confirm: 'Delete profile', danger: true }))
                        setProfiles(await api.deleteProfile(p.id))
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                  <Button onClick={() => setPreview({ v: 1, name: p.name, tweaks: p.tweaks, gameMode: p.gameMode })}>Apply</Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No saved profiles yet. Save your setup before you experiment, and you can always come back to it.</p>
        )}
      </Section>

      {saving && (
        <SaveProfile
          onClose={() => setSaving(false)}
          onSave={async (name, gm) => {
            setProfiles(await api.saveProfile(name, gm))
            setSaving(false)
            toast(`Saved ${name}`)
          }}
        />
      )}
    </div>
  )
}

function SaveProfile({ onClose, onSave }: { onClose(): void; onSave(name: string, gm: boolean): void }): React.JSX.Element {
  const [name, setName] = useState('')
  const [gm, setGm] = useState(true)
  return (
    <Modal
      title="Save as profile"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => onSave(name.trim(), gm)}>
            Save profile
          </Button>
        </>
      }
    >
      <label className="field">
        <span>Name</span>
        <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && onSave(name.trim(), gm)} placeholder="Ranked setup" />
      </label>
      <label className="check">
        <input type="checkbox" checked={gm} onChange={(e) => setGm(e.target.checked)} />
        <span>Include Game Mode profile and app lists</span>
      </label>
    </Modal>
  )
}

function ImportPreview({ payload, onDone }: { payload: SharePayload; onDone(): void }): React.JSX.Element {
  const { tweaks, toast, checkAdvice } = useApp()
  const [withGm, setWithGm] = useState(!!payload.gameMode)
  const [revertOthers, setRevertOthers] = useState(false)
  const [busy, setBusy] = useState(false)
  const want = new Set(payload.tweaks)
  const turnOn = tweaks.filter((t) => want.has(t.id) && t.state !== 'applied' && t.state !== 'unsupported')
  const already = tweaks.filter((t) => want.has(t.id) && t.state === 'applied').length
  const na = tweaks.filter((t) => want.has(t.id) && t.state === 'unsupported').length
  const turnOff = revertOthers ? tweaks.filter((t) => !want.has(t.id) && (t.state === 'applied' || t.hasBackup)) : []

  return (
    <div className="preview">
      <div className="pv-title">{payload.name}</div>
      <ul className="pv-facts">
        <li>
          <strong>{turnOn.length}</strong> changes will be turned on
        </li>
        <li>{already} are already on</li>
        {na > 0 && <li>{na} are not available on this PC and will be skipped</li>}
        {turnOff.length > 0 && <li>{turnOff.length} of your changes will be turned off</li>}
        {payload.gameMode && (
          <li>
            Game Mode: {payload.gameMode.profile} profile, {payload.gameMode.pauseList.length} apps to pause, {payload.gameMode.exclusions.length} never touched
          </li>
        )}
      </ul>
      {turnOn.length > 0 && <p className="pv-list">{turnOn.map((t) => t.title).join(', ')}</p>}
      {payload.gameMode && (
        <label className="check">
          <input type="checkbox" checked={withGm} onChange={(e) => setWithGm(e.target.checked)} />
          <span>Also use its Game Mode settings and app lists</span>
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={revertOthers} onChange={(e) => setRevertOthers(e.target.checked)} />
        <span>Turn off my changes that are not part of this setup</span>
      </label>
      <div className="pv-actions">
        <Button onClick={onDone}>Cancel</Button>
        <Button
          variant="primary"
          busy={busy}
          onClick={async () => {
            setBusy(true)
            try {
              const keep = await checkAdvice(turnOn.map((t) => t.id))
              if (!keep) return
              const skipped = new Set(turnOn.map((t) => t.id).filter((id) => !keep.includes(id)))
              const res = await api.applyProfile({ ...payload, tweaks: payload.tweaks.filter((id) => !skipped.has(id)) }, { includeGameMode: withGm, revertOthers })
              const failed = res.filter((r) => !r.ok).length
              toast(failed ? `Applied ${payload.name} with ${failed} failures. Check Optimize for details.` : `Applied ${payload.name}`, failed ? 'error' : 'ok')
              onDone()
            } catch (e) {
              toast((e as Error).message, 'error')
            } finally {
              setBusy(false)
            }
          }}
        >
          Apply this setup
        </Button>
      </div>
    </div>
  )
}
