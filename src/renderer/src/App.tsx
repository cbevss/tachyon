import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Copy, Eraser, Gamepad2, Gauge, Stethoscope, Library, Minus, Rocket, Settings, Share2, SlidersHorizontal, Square, Wifi, X, Zap } from 'lucide-react'
import { api } from './bridge'
import { AppProvider, useApp, type PageId } from './state'
import { Button, ConfirmHost, Toasts } from './ui'
import iconUrl from './assets/icon.svg'
import { Ambient } from './components/Motion'
import { BoostDock } from './components/BoostDock'
import { Overview } from './pages/Overview'
import { Optimize } from './pages/Optimize'
import { NetworkPage } from './pages/Network'
import { Checkup } from './pages/Checkup'
import { Debloat } from './pages/Debloat'
import { GameModePage } from './pages/GameMode'
import { Games } from './pages/Games'
import { Boosts } from './pages/Boosts'
import { Startup } from './pages/Startup'
import { Profiles } from './pages/Profiles'
import { SettingsPage } from './pages/Settings'

const NAV: { id: PageId; title: string; icon: typeof Gauge }[] = [
  { id: 'overview', title: 'Overview', icon: Gauge },
  { id: 'checkup', title: 'Checkup', icon: Stethoscope },
  { id: 'optimize', title: 'Optimize', icon: SlidersHorizontal },
  { id: 'network', title: 'Network', icon: Wifi },
  { id: 'debloat', title: 'Debloat', icon: Eraser },
  { id: 'gamemode', title: 'Game Mode', icon: Gamepad2 },
  { id: 'games', title: 'Games', icon: Library },
  { id: 'boosts', title: 'Boost-Ups', icon: Zap },
  { id: 'startup', title: 'Startup apps', icon: Rocket },
  { id: 'profiles', title: 'Profiles & sharing', icon: Share2 },
  { id: 'settings', title: 'Settings', icon: Settings }
]

export function App(): React.JSX.Element {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}

function Shell(): React.JSX.Element {
  const { page, go, maximized, gm } = useApp()
  const main = useRef<HTMLElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [pill, setPill] = useState<{ y: number; h: number } | null>(null)
  useEffect(() => {
    main.current?.scrollTo({ top: 0 })
  }, [page])
  useLayoutEffect(() => {
    const place = (): void => {
      const el = list.current?.querySelector<HTMLElement>('button.cur')
      if (el) setPill({ y: el.offsetTop, h: el.offsetHeight })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [page])

  return (
    <div className="shell">
      <Ambient charged={!!gm?.status.active} />
      <header className="titlebar">
        <div className="brand">
          <img src={iconUrl} alt="" width={20} height={20} />
          <span>Tachyon</span>
        </div>
        <div className="winctl">
          <button type="button" aria-label="Minimize" onClick={() => void api.windowControl('minimize')}>
            <Minus size={15} />
          </button>
          <button type="button" aria-label={maximized ? 'Restore' : 'Maximize'} onClick={() => void api.windowControl('maximize')}>
            {maximized ? <Copy size={13} /> : <Square size={12} />}
          </button>
          <button type="button" aria-label="Close" className="close" onClick={() => void api.windowControl('close')}>
            <X size={16} />
          </button>
        </div>
      </header>

      <nav className="sidebar" aria-label="Sections">
        <ul ref={list}>
          {pill && <li className="nav-pill" aria-hidden style={{ transform: `translateY(${pill.y}px)`, height: pill.h }} />}
          {NAV.map(({ id, title, icon: Icon }) => (
            <li key={id}>
              <button type="button" className={page === id ? 'cur' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => go(id)}>
                <Icon size={17} strokeWidth={1.9} />
                <span>{title}</span>
              </button>
            </li>
          ))}
        </ul>
        <GameModeBeacon />
      </nav>

      <main className="main" ref={main}>
        <Banners />
        <div className="page" key={page}>
          {page === 'overview' && <Overview />}
          {page === 'checkup' && <Checkup />}
          {page === 'optimize' && <Optimize />}
          {page === 'network' && <NetworkPage />}
          {page === 'debloat' && <Debloat />}
          {page === 'gamemode' && <GameModePage />}
          {page === 'games' && <Games />}
          {page === 'boosts' && <Boosts />}
          {page === 'startup' && <Startup />}
          {page === 'profiles' && <Profiles />}
          {page === 'settings' && <SettingsPage />}
        </div>
      </main>
      <BoostDock />
      <ConfirmHost />
      <Toasts />
    </div>
  )
}

function GameModeBeacon(): React.JSX.Element | null {
  const { gm, go } = useApp()
  if (!gm) return null
  const { settings, status } = gm
  const text = status.active ? (status.game ? status.game.name : 'Running manually') : settings.enabled ? 'Waiting for a game' : 'Off'
  return (
    <button type="button" className={`beacon${status.active ? ' live' : settings.enabled ? ' armed' : ''}`} onClick={() => go('gamemode')}>
      <span className="beacon-dot" aria-hidden />
      <span className="beacon-text">
        <span className="beacon-label">Game Mode</span>
        <span className="beacon-state">{text}</span>
      </span>
    </button>
  )
}

function Banners(): React.JSX.Element {
  const { sys, update, rebootNeeded, confirm, toast, sharingNotice, answerSharing, go } = useApp()
  return (
    <div className="banners">
      {sys && !sys.isAdmin && (
        <div className="banner warn">
          <span>Tachyon is running without administrator rights, so most changes will fail. Close it and open it again with Run as administrator.</span>
        </div>
      )}
      {update?.status === 'ready' && (
        <div className="banner">
          <span>Tachyon {update.version} is downloaded and ready.</span>
          <Button variant="primary" onClick={() => void api.installUpdate()}>
            Restart and update
          </Button>
        </div>
      )}
      {rebootNeeded && (
        <div className="banner">
          <span>Some changes take effect after you restart your PC.</span>
          <Button
            onClick={async () => {
              if (
                await confirm({
                  title: 'Restart your PC?',
                  body: 'Windows restarts in 5 seconds. Save anything you have open first.',
                  confirm: 'Restart now'
                })
              )
                api.restartPc().then(
                  () => toast('Restarting in 5 seconds'),
                  (e: Error) => toast(e.message, 'error')
                )
            }}
          >
            Restart PC
          </Button>
        </div>
      )}
      {sharingNotice && (
        <div className="banner">
          <span>Tachyon shares anonymous timings and results, so its estimates and fixes get better for everyone. Never names, files or games.</span>
          <span className="banner-actions">
            <Button variant="ghost" onClick={() => go('settings', 'sharing')}>
              See what is shared
            </Button>
            <Button onClick={() => void answerSharing(false).then(() => toast('Sharing is off'))}>Turn it off</Button>
            <Button variant="primary" onClick={() => void answerSharing(true)}>
              OK
            </Button>
          </span>
        </div>
      )}
    </div>
  )
}
