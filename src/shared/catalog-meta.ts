import type { CategoryInfo, PresetDef, GameModeActions, GameModeProfile, AppSettings, GameModeSettings } from './types'

export const CATEGORIES: CategoryInfo[] = [
  { id: 'power', title: 'Power', blurb: 'Clocks, core parking and device power saving.' },
  { id: 'latency', title: 'Latency', blurb: 'Scheduler, timers and multimedia priority.' },
  { id: 'graphics', title: 'Graphics', blurb: 'GPU scheduling, presentation and driver settings.' },
  { id: 'input', title: 'Input & audio', blurb: 'Mouse, keyboard and controller response, and game sound.' },
  { id: 'devices', title: 'Devices', blurb: 'Interrupts and power saving for the graphics card, USB, network and sound hardware.' },
  { id: 'network', title: 'Network', blurb: 'Packet timing, adapters and DNS.' },
  { id: 'memory', title: 'Memory & storage', blurb: 'Paging, compression and file system overhead.' },
  { id: 'services', title: 'Services', blurb: 'Background services most gaming PCs never use.' },
  { id: 'privacy', title: 'Privacy & background', blurb: 'Telemetry, ads and apps that run when you are not looking.' },
  { id: 'apps', title: 'Apps', blurb: 'Steam, Discord, Spotify, OBS, Adobe and your browsers: what they start at sign-in and leave running.' },
  { id: 'visuals', title: 'Visuals & desktop', blurb: 'Animations, delays and timeouts.' },
  { id: 'updates', title: 'Updates', blurb: 'Keep Windows Update from getting in the way.' },
  { id: 'security', title: 'Security trade-offs', blurb: 'Protections that get in the way of some games and tools. Each one has a real cost: read the warning.' },
  { id: 'debloat', title: 'Debloat', blurb: 'Background scans, promoted apps and OEM extras Windows adds on its own.' }
]

/**
 * The changes this release added. Someone who already turned on everything recommended sees new
 * recommendations after an update; these are labelled so it is clear where they came from.
 * Replace the list with each release (tests check every id exists).
 */
export const NEW_IN_THIS_VERSION: string[] = [
  'apps.steam',
  'apps.discord',
  'apps.spotify',
  'apps.obs',
  'apps.streamlabs',
  'apps.adobe',
  'graphics.amdpower',
  'graphics.amdaspm',
  'graphics.nvpstate',
  'graphics.nvdpc',
  'graphics.nvhdcp',
  'power.throttle',
  'power.eventproc'
]

/** Changes that help nearly every gaming PC. What is recommended on one PC also depends on its hardware: see advice.ts. */
export const RECOMMENDED = [
  'memory.appsarchive',
  'memory.explorerpreload',
  'privacy.promos',
  'privacy.resume',
  'debloat.storeopen',
  'power.maintwake',
  'net.hotspot',
  'privacy.appdiag',
  'privacy.onlinetips',
  'privacy.thirdparty',
  'input.accesskeys',
  'services.linktrack',
  'visuals.foldertype',
  'privacy.handwriting',
  'privacy.maps',
  'privacy.speechmodels',
  'privacy.activation',
  'privacy.devtools',
  'input.narrator',
  'input.printscreen',
  'net.negcache',
  'privacy.inventory',
  'privacy.experiments',
  'privacy.ai',
  'visuals.autoplay',
  'input.ducking',
  'memory.longpaths',
  'privacy.ads',
  'privacy.search',
  'privacy.tracking',
  'privacy.ceip',
  'privacy.remoteassist',
  'visuals.aeroshake',
  'latency.fth',
  'power.plan',
  'power.throttling',
  'power.usb',
  'latency.priosep',
  'latency.sysresp',
  'latency.mmcss',
  'latency.gamemode',
  'latency.timerglobal',
  'latency.hpet',
  'graphics.hags',
  'graphics.windowed',
  'graphics.gamedvr',
  'graphics.gamebar',
  'graphics.nvtelemetry',
  'input.mouseaccel',
  'input.stickykeys',
  'input.usbpower',
  'net.nagle',
  'net.throttle',
  'net.tcp',
  'net.qos',
  'net.do',
  'net.wifi',
  'net.wifipower',
  'memory.lastaccess',
  'privacy.telemetry',
  'privacy.adid',
  'privacy.activity',
  'privacy.bing',
  'privacy.tips',
  'privacy.copilot',
  'privacy.recall',
  'privacy.widgets',
  'privacy.edge',
  'privacy.feedback',
  'privacy.typing',
  'privacy.lockscreen',
  'visuals.menudelay',
  'visuals.startupdelay',
  'updates.drivers',
  'updates.reboot',
  'debloat.appraiser',
  'debloat.consumer'
]

const COMPETITIVE = [
  ...RECOMMENDED,
  'devices.msi',
  'devices.usbidle',
  'devices.audioidle',
  'latency.lazymode',
  'graphics.gpuenergy',
  'power.energy',
  'debloat.autologgers',
  'power.pcores',
  'power.storport',
  'net.ndu',
  'debloat.tasks',
  'power.waketimers',
  'net.llmnr',
  'net.hotspot',
  'services.troubleshoot',
  'visuals.snapbar',
  'power.boost',
  'power.epp',
  'power.disk',
  'net.rsc',
  'latency.maintenance',
  'power.parking',
  'power.aspm',
  'power.faststartup',
  'latency.dyntick',
  'graphics.fso',
  'graphics.msi',
  'graphics.ulps',
  'graphics.nvidia',
  'input.keyboard',
  'input.swiftpair',
  'net.nicpower',
  'net.niclatency',
  'memory.pagingexec',
  'memory.8dot3',
  'services.sysmain',
  'services.unused',
  'privacy.bgapps',
  'privacy.wer',
  'visuals.effects',
  'visuals.transparency',
  'visuals.shutdown',
  'debloat.oem'
]

/** Changes that cut what Windows runs and installs behind your back. Shown on the Debloat page. */
export const DEBLOAT_TWEAKS = [
  'debloat.chat',
  'debloat.newoutlook',
  'debloat.storeopen',
  'debloat.pca',
  'debloat.autologgers',
  'privacy.promos',
  'privacy.edgeai',
  'privacy.spotlight',
  'debloat.appraiser',
  'debloat.consumer',
  'debloat.oem',
  'debloat.onedrive',
  'debloat.reserved',
  'privacy.telemetry',
  'privacy.copilot',
  'privacy.recall',
  'privacy.widgets',
  'privacy.edge',
  'privacy.bgapps',
  'privacy.tips',
  'privacy.wer',
  'privacy.lockscreen',
  'graphics.gamedvr',
  'services.sysmain',
  'services.unused',
  'services.xbox',
  'services.edgeupdate',
  'services.extras',
  'debloat.phonelink',
  'debloat.cortana',
  'debloat.tasks',
  'privacy.edgenag',
  'privacy.office',
  'privacy.ai',
  'privacy.edgedata',
  'privacy.inventory',
  'privacy.ads',
  'net.do',
  'updates.store'
]

/** The connection changes, in the order the Network page lists them. */
export const NETWORK_TWEAKS = ['net.nagle', 'net.throttle', 'net.tcp', 'net.qos', 'net.do', 'net.nicpower', 'net.niclatency', 'net.wifi', 'net.wifipower', 'net.dns']

/** Changes that only apply on one kind of connection. The other kind's are hidden on the Network page. */
export const CONNECTION_ONLY: Record<'ethernet' | 'wifi', string[]> = {
  ethernet: ['net.niclatency'],
  wifi: ['net.wifi', 'net.wifipower']
}

export const PRESETS: PresetDef[] = [
  {
    id: 'recommended',
    title: 'Recommended',
    description: 'Every change that suits this PC, picked from its hardware and Windows setup. Nothing here has a real downside for you.',
    tweaks: RECOMMENDED
  },
  {
    id: 'competitive',
    title: 'Competitive',
    description: 'Recommended plus the deeper latency and background cuts. For desktops dedicated to games.',
    tweaks: COMPETITIVE
  },
  {
    id: 'debloat',
    title: 'Debloat',
    description: 'Stops the background scans, promoted apps, Copilot, Widgets and other extras Windows runs on its own.',
    tweaks: [
      'debloat.appraiser',
      'debloat.consumer',
      'debloat.oem',
      'privacy.telemetry',
      'privacy.copilot',
      'privacy.recall',
      'privacy.widgets',
      'privacy.edge',
      'privacy.bgapps',
      'privacy.tips',
      'privacy.wer',
      'graphics.gamedvr',
      'services.unused',
      'net.do'
    ]
  },
  {
    id: 'privacy',
    title: 'Privacy only',
    description: 'Telemetry, ads, Copilot, Recall and background apps. No performance changes.',
    tweaks: [
      'privacy.telemetry',
      'privacy.adid',
      'privacy.activity',
      'privacy.bing',
      'privacy.tips',
      'privacy.copilot',
      'privacy.recall',
      'privacy.widgets',
      'privacy.edge',
      'privacy.wer',
      'privacy.feedback',
      'privacy.typing',
      'privacy.lockscreen',
      'graphics.nvtelemetry',
      'net.do'
    ]
  }
]

export const GAME_MODE_PROFILES: Record<Exclude<GameModeProfile, 'custom'>, GameModeActions> = {
  balanced: {
    powerPlan: true,
    gamePriority: true,
    timerResolution: true,
    purgeStandby: true,
    background: 'lower',
    aggressive: false,
    pauseServices: false,
    flushDns: true,
    keepAwake: true,
    efficiency: false,
    preferPCores: false
  },
  performance: {
    powerPlan: true,
    gamePriority: true,
    timerResolution: true,
    purgeStandby: true,
    background: 'suspend',
    aggressive: false,
    pauseServices: true,
    flushDns: true,
    keepAwake: true,
    efficiency: false,
    preferPCores: false
  }
}

/** Apps that are heavy in the background and safe to pause during a match. */
export const DEFAULT_PAUSE_LIST = [
  'chrome.exe',
  'msedge.exe',
  'firefox.exe',
  'opera.exe',
  'brave.exe',
  'vivaldi.exe',
  'onedrive.exe',
  'dropbox.exe',
  'googledrivefs.exe',
  'teams.exe',
  'ms-teams.exe',
  'slack.exe',
  'zoom.exe',
  'creative cloud.exe',
  'adobe desktop service.exe',
  'ccxprocess.exe',
  'icloudservices.exe',
  'phoneexperiencehost.exe',
  'outlook.exe',
  'olk.exe'
]

/** Apps users almost always want left alone while gaming. */
export const DEFAULT_EXCLUSIONS = [
  'discord.exe',
  'spotify.exe',
  'obs64.exe',
  'obs32.exe',
  'steam.exe',
  'steamwebhelper.exe',
  'epicgameslauncher.exe',
  'riotclientservices.exe',
  'battle.net.exe',
  'eadesktop.exe',
  'msiafterburner.exe',
  'rtss.exe',
  'nvidia overlay.exe',
  'nvidia app.exe',
  'radeonsoftware.exe',
  'amdrsserv.exe',
  'voicemeeter.exe',
  'voicemeeterpro.exe',
  'voicemeeter8.exe',
  'teamspeak.exe',
  'ts3client_win64.exe',
  'mumble.exe',
  'medal.exe',
  'overwolf.exe'
]

export const DEFAULT_GAME_MODE: GameModeSettings = {
  enabled: true,
  profile: 'balanced',
  custom: { ...GAME_MODE_PROFILES.balanced },
  pauseList: DEFAULT_PAUSE_LIST,
  exclusions: DEFAULT_EXCLUSIONS,
  customGames: [],
  notify: true
}

export const DEFAULT_SETTINGS: AppSettings = {
  launchAtStartup: false,
  startMinimized: false,
  closeToTray: true,
  autoUpdate: true,
  restorePointBeforeApply: true,
  holdTimerResolution: false,
  standbyCleaner: false,
  standbyThresholdMb: 1024,
  freeMemoryThresholdMb: 2048,
  hotkeyGameMode: '',
  hotkeyBoost: '',
  matchPing: false,
  matchPingTarget: ''
}

export function actionsFor(s: Pick<GameModeSettings, 'profile' | 'custom'>): GameModeActions {
  return s.profile === 'custom' ? s.custom : GAME_MODE_PROFILES[s.profile]
}

/** Free tools worth having next to Tachyon. Each opens its publisher's own page; Tachyon downloads nothing. */
export const USEFUL_TOOLS: { name: string; by: string; what: string; url: string }[] = [
  { name: 'HWiNFO', by: 'REALiX', what: 'Reads every sensor in the PC: temperatures, clocks, fan speeds, power draw. The first place to look when a game stutters or a part runs hot.', url: 'https://www.hwinfo.com/download/' },
  { name: 'CapFrameX', by: 'CXWorld', what: 'Records frame times and shows the average with the 1% and 0.1% lows, so you can measure whether a change helped instead of guessing.', url: 'https://www.capframex.com/' },
  { name: 'MSI Afterburner', by: 'MSI', what: 'Graphics card monitoring, an in-game overlay, fan curves, and clock and voltage tuning. Works with every brand of card.', url: 'https://www.msi.com/Landing/afterburner/graphics-cards' },
  { name: 'Display Driver Uninstaller (DDU)', by: 'Wagnardsoft', what: 'Removes every trace of a graphics driver before you install a new one. Worth running when switching between NVIDIA, AMD and Intel, or when a driver update goes wrong.', url: 'https://www.wagnardsoft.com/display-driver-uninstaller-DDU-' },
  { name: 'NVIDIA Profile Inspector', by: 'Orbmu2k', what: 'Shows and edits every setting in the NVIDIA driver’s game profiles, including the ones the NVIDIA app hides.', url: 'https://github.com/Orbmu2k/nvidiaProfileInspector' },
  { name: 'Radeon Software Slimmer', by: 'GSDragoon', what: 'Trims the parts of AMD’s Radeon software you do not use, before or after you install it.', url: 'https://github.com/GSDragoon/RadeonSoftwareSlimmer' },
  { name: 'Custom Resolution Utility (CRU)', by: 'ToastyX', what: 'Adds resolutions and refresh rates your monitor supports but does not advertise.', url: 'https://www.monitortests.com/forum/Thread-Custom-Resolution-Utility-CRU' },
  { name: 'Autoruns', by: 'Microsoft Sysinternals', what: 'Lists everything set to start with Windows, far beyond what Task Manager or the Startup apps page here shows.', url: 'https://learn.microsoft.com/sysinternals/downloads/autoruns' },
  { name: 'AdwCleaner', by: 'Malwarebytes', what: 'Finds and removes adware, browser hijackers and bundled junk that slow a PC down.', url: 'https://www.malwarebytes.com/adwcleaner' },
  { name: 'Device Cleanup Tool', by: 'Uwe Sieber', what: 'Removes the records Windows keeps of devices that are no longer plugged in.', url: 'https://www.uwe-sieber.de/misc_tools_e.html' }
]
