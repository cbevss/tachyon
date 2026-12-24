// Registry values worth a look. Each rule names a value, says when it is wrong, and what to put there.
// A value one of Tachyon's own changes set is never reported here: judge.ts asks for its owner first.
import type { ScanArea } from '@shared/types'

export interface RegRule {
  path: string
  name: string
  area: ScanArea
  /** Gets the value as text (numbers in decimal). True means it is wrong. */
  bad: (v: string) => boolean
  title: string
  detail: string
  /** What the fix writes; null removes the value. Without `fix` the finding only explains. */
  fix?: { kind: string; value: string | number | null } | { tweaks: string[] }
  status?: 'warn' | 'info'
  restart?: boolean
  rare?: boolean
}

const CCS = 'HKLM\\SYSTEM\\CurrentControlSet'
const SM = `${CCS}\\Control\\Session Manager`
const MM = `${SM}\\Memory Management`
const PROFILE = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'
const TCP = `${CCS}\\Services\\Tcpip\\Parameters`
const AFD = `${CCS}\\Services\\AFD\\Parameters`
const GFX = `${CCS}\\Control\\GraphicsDrivers`
const DWORD = (value: number): { kind: string; value: number } => ({ kind: 'DWord', value })
const GONE = { kind: 'DWord', value: null }

const is = (...n: number[]) => (v: string): boolean => n.includes(Number(v))

export const REG_RULES: RegRule[] = [
  /* Processor and scheduling */
  {
    path: PROFILE, name: 'SystemResponsiveness', area: 'processor', rare: true,
    bad: (v) => Number(v) < 10 || Number(v) >= 100,
    title: 'A popular gaming tweak on this PC does the opposite of what it promises',
    detail: 'SystemResponsiveness is set to a value outside 10 to 99. Guides say 0 gives games all of the processor, but Windows treats anything below 10 or above 100 as its default of 20, and 100 turns the multimedia scheduler off. The lowest value that works is 10.',
    fix: { tweaks: ['latency.sysresp'] }
  },
  {
    path: `${CCS}\\Control\\PriorityControl`, name: 'Win32PrioritySeparation', area: 'processor', rare: true,
    bad: (v) => ((Number(v) >> 4) & 3) === 1,
    title: 'Windows is scheduling this PC like a server',
    detail: 'The scheduler is set to long, server-style turns, so a background task can hold a core for longer before your game gets it back. This usually comes from typing a guide\'s hexadecimal number (26) as a decimal one.',
    fix: { tweaks: ['latency.priosep'] }
  },
  {
    path: `${SM}\\kernel`, name: 'DpcWatchdogPeriod', area: 'stability', rare: true, bad: () => true, restart: true,
    title: 'The freeze detector in Windows has been changed',
    detail: 'DpcWatchdogPeriod controls how long a stuck driver may hold a core before Windows steps in. Changed or switched off, a driver fault becomes a dead freeze that only the power button ends, with nothing written down about the cause.',
    fix: GONE
  },
  {
    path: `${SM}\\kernel`, name: 'ThreadDpcEnable', area: 'processor', status: 'info', rare: true, bad: is(0), restart: true,
    title: 'Threaded driver work is switched off',
    detail: 'With ThreadDpcEnable at 0, driver work that Windows could pause for your game and your mouse runs where nothing can interrupt it. That raises the worst input delay instead of lowering it.',
    fix: GONE
  },
  ...['MinimumDpcRate', 'AdjustDpcThreshold', 'IdealDpcRate'].map((name): RegRule => ({
    path: `${SM}\\kernel`, name, area: 'processor', status: 'info', rare: true, bad: () => true, restart: true,
    title: `Interrupt batching was changed by hand (${name})`,
    detail: 'This decides how Windows groups driver work. The right value depends on the load from moment to moment and Windows adjusts it by itself. A fixed value from a tweak pack helps one benchmark and costs elsewhere.',
    fix: GONE
  })),
  {
    path: `${SM}\\kernel`, name: 'DisableExceptionChainValidation', area: 'windows', status: 'info', bad: is(1), restart: true,
    title: 'Protection against a common kind of attack is switched off',
    detail: 'DisableExceptionChainValidation is set. It turns off a check that stops broken or hostile programs taking control through error handling. It costs nothing you could measure in a game.',
    fix: GONE
  },

  /* Memory */
  {
    path: MM, name: 'ClearPageFileAtShutdown', area: 'memory', status: 'info', bad: is(1),
    title: 'Windows wipes the page file at every shutdown',
    detail: 'The whole page file is overwritten each time you shut down or restart, which can add minutes. It is a security setting for shared computers.',
    fix: DWORD(0)
  },
  {
    path: `${CCS}\\Control\\FileSystem`, name: 'NtfsEncryptPagingFile', area: 'memory', status: 'info', rare: true, bad: is(1), restart: true,
    title: 'The page file is being encrypted',
    detail: 'Every time Windows moves memory to or from the page file, the processor encrypts or decrypts it first. That happens exactly when a game has run memory low, which is the worst moment for it.',
    fix: DWORD(0)
  },

  /* Storage */
  {
    path: `${CCS}\\Control\\FileSystem`, name: 'DisableDeleteNotification', area: 'storage', bad: is(1),
    title: 'TRIM is switched off',
    detail: 'Windows no longer tells the SSD which space is free. The drive fills up with data that no longer exists, writes get slower over the months and it wears faster.',
    fix: DWORD(0)
  },

  /* Graphics */
  {
    path: GFX, name: 'TdrLevel', area: 'graphics', bad: is(0), restart: true,
    title: 'Graphics driver recovery is switched off',
    detail: 'When a graphics driver hangs, Windows normally restarts it in about two seconds. With TdrLevel at 0 it never does, so any driver hang becomes a frozen PC.',
    fix: GONE
  },
  {
    path: GFX, name: 'TdrDelay', area: 'graphics', status: 'info', bad: (v) => Number(v) > 30, restart: true,
    title: 'Windows waits a very long time for a hung graphics driver',
    detail: 'TdrDelay is above 30 seconds. A driver hang that would have been a short black screen now looks like a frozen PC for that long.',
    fix: GONE
  },
  {
    path: `${GFX}\\Scheduler`, name: 'EnablePreemption', area: 'graphics', rare: true, bad: is(0), restart: true,
    title: 'The graphics card is not allowed to switch between programs',
    detail: 'GPU preemption is off. One heavy frame from any program, even a browser tab, then holds up everything else including the desktop, and a long one looks to Windows like a driver crash.',
    fix: GONE
  },

  /* Input */
  {
    path: `${CCS}\\Services\\mouclass\\Parameters`, name: 'MouseDataQueueSize', area: 'devices', rare: true, bad: (v) => Number(v) < 24, restart: true,
    title: 'The mouse buffer is small enough to lose movement',
    detail: 'MouseDataQueueSize sets how many mouse reports Windows can hold while it is busy. A high polling rate mouse fills a buffer this small in a few milliseconds, and the movement that does not fit is thrown away. It does not lower input delay.',
    fix: GONE
  },
  {
    path: `${CCS}\\Services\\kbdclass\\Parameters`, name: 'KeyboardDataQueueSize', area: 'devices', rare: true, bad: (v) => Number(v) < 16, restart: true,
    title: 'The keyboard buffer is small enough to lose key presses',
    detail: 'KeyboardDataQueueSize sets how many key events Windows can hold while it is busy. This small, quick key presses can go missing, or a key can stay held down.',
    fix: GONE
  },
  {
    path: 'HKCU\\Control Panel\\Accessibility\\Keyboard Response', name: 'Flags', area: 'devices', bad: (v) => (Number(v) & 1) === 1,
    title: 'Filter Keys is on, so quick key presses are ignored',
    detail: 'Windows waits before it accepts a key and drops short or repeated presses. It is an accessibility feature that people often switch on by holding right Shift for eight seconds in a game.',
    fix: { kind: 'String', value: '122' }
  },
  {
    path: 'HKCU\\Control Panel\\Accessibility\\StickyKeys', name: 'Flags', area: 'devices', status: 'info', bad: (v) => (Number(v) & 1) === 1,
    title: 'Sticky Keys is on',
    detail: 'Shift, Ctrl and Alt stay pressed after you let go. Most people switch this on by accident by tapping Shift five times.',
    fix: { kind: 'String', value: '506' }
  },
  {
    path: 'HKCU\\Control Panel\\Mouse', name: 'MouseTrails', area: 'devices', bad: (v) => Number(v) > 1,
    title: 'Pointer trails are on',
    detail: 'Pointer trails make Windows draw the pointer itself instead of leaving it to the graphics card, which adds delay to every mouse movement on the desktop and in games that use the Windows pointer.',
    fix: { kind: 'String', value: '0' }
  },
  {
    path: 'HKCU\\Control Panel\\Mouse', name: 'MouseSensitivity', area: 'devices', status: 'info', bad: (v) => Number(v) !== 10,
    title: 'Pointer speed is not at the neutral notch',
    detail: 'Only the sixth of the eleven notches passes mouse movement through untouched. On any other, Windows drops or repeats steps, which makes small aim corrections uneven in games that do not read the mouse directly. The fix sets the sixth notch; you may want to change your mouse\'s own DPI afterwards.',
    fix: { kind: 'String', value: '10' }
  },

  /* Network */
  {
    path: TCP, name: 'EnablePMTUDiscovery', area: 'network', rare: true, bad: is(0), restart: true,
    title: 'Windows sends the internet in tiny packets',
    detail: 'With EnablePMTUDiscovery off, Windows falls back to 576-byte packets for everything outside your home: about three times as many packets for the same download.',
    fix: GONE
  },
  {
    path: TCP, name: 'DisableTaskOffload', area: 'network', rare: true, bad: is(1), restart: true,
    title: 'The network card is not allowed to do its own work',
    detail: 'With DisableTaskOffload set, the processor works out the checksum of every packet that the network card would do for free, in the same place where your game\'s traffic is handled.',
    fix: GONE
  },
  {
    path: TCP, name: 'DefaultTTL', area: 'network', bad: (v) => Number(v) > 0 && Number(v) < 40,
    title: 'Packets are set to expire before they reach far servers',
    detail: 'DefaultTTL is so low that servers more than that many hops away cannot be reached at all.',
    fix: DWORD(64)
  },
  {
    path: AFD, name: 'DefaultReceiveWindow', area: 'network', rare: true, bad: (v) => Number(v) > 0 && Number(v) < 65536, restart: true,
    title: 'The buffer for incoming game traffic is smaller than normal',
    detail: 'DefaultReceiveWindow is below the 64 KB Windows uses by itself. If a game is busy for a moment, packets that do not fit are thrown away. It looks like packet loss, but it happens inside your PC, so no ping test shows it.',
    fix: GONE
  },
  {
    path: AFD, name: 'DefaultSendWindow', area: 'network', status: 'info', rare: true, bad: (v) => Number(v) > 0 && Number(v) < 65536, restart: true,
    title: 'The buffer for outgoing traffic is smaller than normal',
    detail: 'DefaultSendWindow is below the 64 KB Windows uses by itself, which slows uploads and streaming.',
    fix: GONE
  },
  {
    path: `${CCS}\\Services\\Tcpip6\\Parameters`, name: 'DisabledComponents', area: 'network', status: 'info', rare: true, bad: is(4294967295), restart: true,
    title: 'IPv6 was switched off in a way that delays every startup',
    detail: 'DisabledComponents is set to 0xFFFFFFFF, a value many guides copy. Microsoft documents that it makes Windows wait about five seconds at every startup. 0xFF switches IPv6 off without the wait.',
    fix: DWORD(255)
  },
  {
    path: `${CCS}\\Services\\Dnscache\\Parameters`, name: 'MaxCacheTtl', area: 'network', status: 'info', bad: (v) => Number(v) < 300,
    title: 'Windows forgets addresses almost at once',
    detail: 'MaxCacheTtl is very low, so launchers, voice chat and browsers ask the DNS server for the same names again and again.',
    fix: GONE
  },

  /* Windows */
  {
    path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', name: 'EnableLUA', area: 'windows', bad: is(0), restart: true,
    title: 'User Account Control is completely off',
    detail: 'Every program, including anything a browser downloads, runs with full control of the PC. It also stops Store and Xbox apps from working properly, and some anti-cheats complain.',
    fix: DWORD(1)
  },
  {
    path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU', name: 'UseWUServer', area: 'windows', bad: is(1),
    title: 'Windows Update is pointed at a private server',
    detail: 'A policy sends this PC to a company update server instead of Microsoft. On a home PC it is left over from a tool that blocks updates, and it also breaks the Store and optional Windows features.',
    fix: DWORD(0)
  },
  {
    path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate', name: 'DoNotConnectToWindowsUpdateInternetLocations', area: 'windows', bad: is(1),
    title: 'Windows is blocked from reaching Microsoft\'s update servers',
    detail: 'This policy also stops the Store, Xbox app downloads and Windows features from installing, usually with an error that says nothing useful.',
    fix: GONE
  },
  {
    path: `${CCS}\\Control\\SecurityProviders\\SCHANNEL\\Protocols\\TLS 1.2\\Client`, name: 'Enabled', area: 'network', rare: true, bad: is(0), restart: true,
    title: 'Secure connections with TLS 1.2 are switched off',
    detail: 'Many launchers, updaters and anti-cheats still sign in over TLS 1.2. Without it they fail with a vague network error while your browser works fine.',
    fix: DWORD(1)
  },
  {
    path: `${CCS}\\Control\\CrashControl`, name: 'CrashDumpEnabled', area: 'stability', status: 'info', bad: is(0),
    title: 'Crashes leave nothing behind to investigate',
    detail: 'Windows is set not to write anything when it crashes, so the cause of a blue screen can never be found.',
    fix: DWORD(3)
  },
  {
    path: `${CCS}\\Control\\Keyboard Layout`, name: 'Scancode Map', area: 'devices', status: 'info', bad: (v) => v.length > 40, restart: true,
    title: 'Some keys are remapped or switched off in Windows',
    detail: 'A key map set outside your keyboard\'s own software applies before any game sees the keyboard. That is fine if you did it on purpose; people forget about it when a key stops working.',
    fix: { kind: 'Binary', value: null }
  }
]

/**
 * Values from old guides that recent versions of Windows may not read at all. They are only reported when they are
 * set here and the part of Windows that used to read them no longer contains the name.
 */
export const DEAD_VALUES: { path: string; name: string; file: string }[] = [
  ...['LargeSystemCache', 'NonPagedPoolSize', 'PagedPoolSize', 'SystemPages', 'IoPageLockLimit', 'SecondLevelDataCache', 'PoolUsageMaximum'].map((name) => ({ path: MM, name, file: 'ntoskrnl.exe' })),
  ...['DpcTimeout', 'DistributeTimers', 'InterruptSteeringDisabled', 'MaximumDpcQueueDepth'].map((name) => ({ path: `${SM}\\kernel`, name, file: 'ntoskrnl.exe' })),
  ...['TcpWindowSize', 'GlobalMaxTcpWindowSize', 'SackOpts', 'TcpNumConnections', 'MaxFreeTcbs', 'MaxHashTableSize', 'TcpMaxDupAcks', 'TcpMaxConnectRetransmissions', 'EnableTCPA', 'EnableWsd', 'EnableRSS', 'TcpInitialRtt'].map((name) => ({ path: TCP, name, file: 'drivers\\tcpip.sys' })),
  ...['FastCopyReceiveThreshold', 'NonBlockingSendSpecialBuffering'].map((name) => ({ path: AFD, name, file: 'drivers\\afd.sys' })),
  { path: PROFILE, name: 'AlwaysOn', file: 'drivers\\mmcss.sys' }
]

/** Services other tools switch off that games or Windows cannot do without. `start` is what Windows ships with: 2 automatic, 3 manual. */
export const CORE_SERVICES: { name: string; start: 2 | 3; title: string; breaks: string }[] = [
  { name: 'Audiosrv', start: 2, title: 'Windows Audio', breaks: 'There is no sound at all.' },
  { name: 'AudioEndpointBuilder', start: 2, title: 'Windows Audio Endpoint Builder', breaks: 'Windows cannot find any speakers or headset.' },
  { name: 'MMCSS', start: 2, title: 'Multimedia Class Scheduler', breaks: 'Games and audio lose the priority boost Windows gives them, so sound can crackle under load.' },
  { name: 'amdppm', start: 3, title: 'AMD processor driver', breaks: 'The processor cannot use its boost and idle states properly, which lowers the top speed of single cores.' },
  { name: 'intelppm', start: 3, title: 'Intel processor driver', breaks: 'The processor cannot use its boost and idle states properly, which lowers the top speed of single cores.' },
  { name: 'GameInputSvc', start: 3, title: 'GameInput', breaks: 'Newer games cannot read controllers and wheels.' },
  { name: 'hidserv', start: 3, title: 'Human Interface Device service', breaks: 'Media and volume keys on keyboards and headsets do nothing.' },
  { name: 'GamingServices', start: 2, title: 'Gaming Services', breaks: 'Xbox app and Game Pass games do not start.' },
  { name: 'BEService', start: 3, title: 'BattlEye', breaks: 'Games protected by BattlEye close at launch.' },
  { name: 'EasyAntiCheat', start: 3, title: 'Easy Anti-Cheat', breaks: 'Games protected by Easy Anti-Cheat close at launch.' },
  { name: 'EasyAntiCheat_EOS', start: 3, title: 'Easy Anti-Cheat', breaks: 'Games protected by Easy Anti-Cheat close at launch.' },
  { name: 'Dhcp', start: 2, title: 'DHCP Client', breaks: 'The PC cannot get an address from the router.' },
  { name: 'Dnscache', start: 2, title: 'DNS Client', breaks: 'Every program looks up the same names over and over, and some do not connect.' },
  { name: 'nsi', start: 2, title: 'Network Store Interface', breaks: 'Networking stops working.' },
  { name: 'NlaSvc', start: 3, title: 'Network Location Awareness', breaks: 'Windows says there is no internet, and launchers that ask it stay offline.' },
  { name: 'netprofm', start: 3, title: 'Network List Service', breaks: 'Windows says there is no internet, and launchers that ask it stay offline.' },
  { name: 'BFE', start: 2, title: 'Base Filtering Engine', breaks: 'The firewall, VPNs and several anti-cheats stop working.' },
  { name: 'mpssvc', start: 2, title: 'Windows Defender Firewall', breaks: 'Store and Xbox apps do not install or update, and the firewall is off.' },
  { name: 'CryptSvc', start: 2, title: 'Cryptographic Services', breaks: 'Windows cannot check signatures, so updates, drivers and anti-cheats fail.' },
  { name: 'EventLog', start: 2, title: 'Windows Event Log', breaks: 'Nothing that goes wrong is written down, and some services refuse to start.' },
  { name: 'Schedule', start: 2, title: 'Task Scheduler', breaks: 'Drive upkeep, updaters and Tachyon\'s own start-up stop running.' },
  { name: 'Power', start: 2, title: 'Power', breaks: 'Power plans stop applying.' },
  { name: 'PlugPlay', start: 3, title: 'Plug and Play', breaks: 'New devices are not recognised.' },
  { name: 'DeviceInstall', start: 3, title: 'Device Install Service', breaks: 'New devices do not get a driver.' },
  { name: 'ProfSvc', start: 2, title: 'User Profile Service', breaks: 'Signing in fails.' },
  { name: 'UserManager', start: 2, title: 'User Manager', breaks: 'Start, Settings and Store apps do not open.' },
  { name: 'StateRepository', start: 3, title: 'State Repository', breaks: 'Start and Store apps do not open.' },
  { name: 'AppXSvc', start: 3, title: 'AppX Deployment', breaks: 'Store and Xbox apps do not install or update.' },
  { name: 'ClipSVC', start: 3, title: 'Client License Service', breaks: 'Store and Game Pass games say you do not own them.' },
  { name: 'InstallService', start: 3, title: 'Microsoft Store Install Service', breaks: 'Store and Xbox apps do not install or update.' },
  { name: 'LicenseManager', start: 3, title: 'Windows License Manager', breaks: 'Store and Game Pass games say you do not own them.' },
  { name: 'TokenBroker', start: 3, title: 'Web Account Manager', breaks: 'Signing in to Xbox and Microsoft accounts fails.' },
  { name: 'camsvc', start: 3, title: 'Capability Access Manager', breaks: 'Apps cannot use the microphone or camera.' },
  { name: 'FontCache', start: 2, title: 'Font Cache', breaks: 'Programs start slower because each one loads fonts by itself.' },
  { name: 'Winmgmt', start: 2, title: 'Windows Management Instrumentation', breaks: 'Hardware monitors, launchers and many tools read nothing or crash.' },
  { name: 'LanmanWorkstation', start: 2, title: 'Workstation', breaks: 'Network folders do not open, and some launchers fail to start.' },
  { name: 'EventSystem', start: 2, title: 'COM+ Event System', breaks: 'Several Windows services depend on it and stop with it.' },
  { name: 'gpsvc', start: 2, title: 'Group Policy Client', breaks: 'Signing in takes minutes.' },
  { name: 'W32Time', start: 3, title: 'Windows Time', breaks: 'The clock drifts until sign-ins and secure connections fail.' },
  { name: 'msiserver', start: 3, title: 'Windows Installer', breaks: 'Many programs, and the runtimes games install, fail to set up.' },
  { name: 'TrustedInstaller', start: 3, title: 'Windows Modules Installer', breaks: 'Windows cannot update or repair itself.' },
  { name: 'VSS', start: 3, title: 'Volume Shadow Copy', breaks: 'Restore points cannot be made.' },
  { name: 'GraphicsPerfSvc', start: 3, title: 'Graphics performance monitor', breaks: 'Task Manager and overlays cannot read the graphics card.' }
]
