import { useEffect, useState } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { GameTweakState, GameView, Launcher } from '@shared/types'
import { api } from '../bridge'
import { useApp } from '../state'
import { Button, Empty, PageHead, Toggle } from '../ui'

const LAUNCHER: Record<Launcher, string> = {
  steam: 'Steam',
  epic: 'Epic Games',
  riot: 'Riot',
  battlenet: 'Battle.net',
  ea: 'EA app',
  ubisoft: 'Ubisoft Connect',
  gog: 'GOG',
  xbox: 'Xbox',
  rockstar: 'Rockstar',
  fivem: 'FiveM',
  roblox: 'Roblox',
  custom: 'Added by you',
  other: 'Other'
}

const COLS: { key: keyof GameTweakState; title: string; help: string }[] = [
  { key: 'gameModeTrigger', title: 'Starts Game Mode', help: 'Game Mode turns on when this game opens.' },
  { key: 'highPriority', title: 'Higher priority', help: 'Windows always starts this game above normal CPU priority, ahead of background apps without starving Windows itself.' },
  { key: 'disableFso', title: 'No fullscreen optimizations', help: 'Runs exclusive fullscreen the old way. Helps some older DirectX 9–11 games.' },
  { key: 'highPerfGpu', title: 'Fast GPU', help: 'Always uses the high-performance graphics card on PCs with two.' },
  {
    key: 'netPriority',
    title: 'Network priority',
    help: 'Tags the game’s packets as high priority (DSCP 46), so your router and Wi-Fi send them ahead of downloads and streams on the same connection.'
  },
  {
    key: 'classicHeap',
    title: 'Classic memory allocator',
    help: 'Experimental. Starts the game on the older Windows memory allocator instead of the segment heap, which some games run smoother on. Most desktop games already use it, so expect no change in those. Turn it off if the game uses more memory or misbehaves.'
  }
]

export function Games(): React.JSX.Element {
  const { toast } = useApp()
  const [games, setGames] = useState<GameView[] | null>(null)
  const [scanning, setScanning] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    void api.games().then(setGames)
  }, [])

  const rescan = async (): Promise<void> => {
    setScanning(true)
    try {
      setGames(await api.games(true))
    } finally {
      setScanning(false)
    }
  }

  const set = async (g: GameView, key: keyof GameTweakState, on: boolean): Promise<void> => {
    setBusy(`${g.id}:${key}`)
    try {
      setGames(await api.setGameTweak(g.id, key, on))
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="games">
      <PageHead
        title="Games"
        lede="Found in Steam, Epic, Riot, Battle.net, EA, Ubisoft, GOG, Rockstar, the Xbox app, Roblox and FiveM. Settings here apply to one game at a time."
        actions={
          <>
            <Button icon={<RefreshCw size={15} />} busy={scanning} onClick={() => void rescan()}>
              Scan again
            </Button>
            <Button variant="primary" icon={<Plus size={15} />} onClick={async () => setGames(await api.addGame())}>
              Add a game
            </Button>
          </>
        }
      />
      {games === null ? (
        <p className="muted">Looking for games…</p>
      ) : !games.length ? (
        <Empty title="No games found">Add a game by choosing its .exe file, and Tachyon will treat it like the rest.</Empty>
      ) : (
        <div className="game-table" role="table" aria-label="Games">
          <div className="gt-head" role="row">
            <span role="columnheader">Game</span>
            {COLS.map((c) => (
              <span key={c.key} role="columnheader" title={c.help}>
                {c.title}
              </span>
            ))}
            <span aria-hidden />
          </div>
          {games.map((g) => (
            <div className="gt-row" role="row" key={g.id}>
              <div className="gt-name" role="cell">
                <span className="g-title">{g.name}</span>
                <span className="g-sub">
                  {LAUNCHER[g.launcher]}
                  {!g.exe && <span className="tag warn">Game file not found</span>}
                </span>
                {g.exe && <span className="path">{g.exe}</span>}
              </div>
              {COLS.map((c) => (
                <div role="cell" key={c.key} className="gt-cell">
                  <Toggle
                    label={`${c.title} for ${g.name}`}
                    on={g.tweaks[c.key]}
                    busy={busy === `${g.id}:${c.key}`}
                    disabled={c.key !== 'gameModeTrigger' && !g.exe}
                    onChange={(v) => void set(g, c.key, v)}
                  />
                </div>
              ))}
              <div role="cell" className="gt-cell">
                {g.launcher === 'custom' && (
                  <button type="button" className="icon-btn" aria-label={`Remove ${g.name}`} onClick={async () => setGames(await api.removeGame(g.id))}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="footnote">Hover a column name to see what it does. These settings are stored by Windows for the game’s .exe, so they work even when Tachyon is closed.</p>
    </div>
  )
}
