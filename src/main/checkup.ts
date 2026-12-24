// Checkup: reads the hardware and Windows setup, then points out what holds games back and how
// to fix it. Collecting is PowerShell; judging is a pure function so it can be tested anywhere.
import type { CheckItem, CheckupFacts, SystemInfo, TweakState } from '@shared/types'
import { ps, psq } from './ps'

/** C# for listing display modes and changing the refresh rate. Compiled once per PowerShell host. */
const DISPLAY_TYPE = String.raw`
if (-not ('TachyonDisplay' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class TachyonDisplay {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra; public int dmFields;
    public int dmPositionX; public int dmPositionY; public int dmDisplayOrientation; public int dmDisplayFixedOutput;
    public short dmColor; public short dmDuplex; public short dmYResolution; public short dmTTOption; public short dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight;
    public int dmDisplayFlags; public int dmDisplayFrequency;
    public int dmICMMethod; public int dmICMIntent; public int dmMediaType; public int dmDitherType;
    public int dmReserved1; public int dmReserved2; public int dmPanningWidth; public int dmPanningHeight;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DISPLAY_DEVICE {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
    public int StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
  }

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern bool EnumDisplayDevices(string lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern bool EnumDisplaySettings(string deviceName, int modeNum, ref DEVMODE devMode);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern int ChangeDisplaySettingsEx(string lpszDeviceName, ref DEVMODE lpDevMode, IntPtr hwnd, uint dwflags, IntPtr lParam);

  const int ENUM_CURRENT_SETTINGS = -1;
  const int ATTACHED_TO_DESKTOP = 0x1;
  const int DM_INTERLACED = 0x2;
  const int DM_DISPLAYFREQUENCY = 0x400000;
  const uint CDS_UPDATEREGISTRY = 0x1;

  static DEVMODE NewMode() {
    DEVMODE m = new DEVMODE();
    m.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
    return m;
  }

  // One line per active display: device|name|width|height|hz|maxHz
  public static string[] Modes() {
    List<string> outp = new List<string>();
    for (uint i = 0; ; i++) {
      DISPLAY_DEVICE d = new DISPLAY_DEVICE();
      d.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
      if (!EnumDisplayDevices(null, i, ref d, 0)) break;
      if ((d.StateFlags & ATTACHED_TO_DESKTOP) == 0) continue;
      DEVMODE cur = NewMode();
      if (!EnumDisplaySettings(d.DeviceName, ENUM_CURRENT_SETTINGS, ref cur)) continue;
      int max = cur.dmDisplayFrequency;
      DEVMODE m = NewMode();
      for (int k = 0; EnumDisplaySettings(d.DeviceName, k, ref m); k++) {
        if (m.dmPelsWidth == cur.dmPelsWidth && m.dmPelsHeight == cur.dmPelsHeight && m.dmBitsPerPel == cur.dmBitsPerPel
            && (m.dmDisplayFlags & DM_INTERLACED) == 0 && m.dmDisplayFrequency > max) max = m.dmDisplayFrequency;
        m = NewMode();
      }
      DISPLAY_DEVICE mon = new DISPLAY_DEVICE();
      mon.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
      string name = EnumDisplayDevices(d.DeviceName, 0, ref mon, 0) ? mon.DeviceString : d.DeviceString;
      outp.Add(d.DeviceName + "|" + name + "|" + cur.dmPelsWidth + "|" + cur.dmPelsHeight + "|" + cur.dmDisplayFrequency + "|" + max);
    }
    return outp.ToArray();
  }

  // Returns 0 on success, otherwise the DISP_CHANGE code.
  public static int SetRefresh(string device, int hz) {
    DEVMODE cur = NewMode();
    if (!EnumDisplaySettings(device, ENUM_CURRENT_SETTINGS, ref cur)) return -100;
    cur.dmDisplayFrequency = hz;
    cur.dmFields = DM_DISPLAYFREQUENCY;
    return ChangeDisplaySettingsEx(device, ref cur, IntPtr.Zero, CDS_UPDATEREGISTRY, IntPtr.Zero);
  }
}

public static class TachyonRes {
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Locate_DevNodeW(out uint dev, string id, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_First_Log_Conf(out IntPtr conf, uint dev, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_Next_Res_Des(out IntPtr next, IntPtr cur, uint forRes, out uint resType, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_Res_Des_Data_Size(out uint size, IntPtr res, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_Res_Des_Data(IntPtr res, byte[] buf, uint len, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Free_Res_Des_Handle(IntPtr res);
  [DllImport("cfgmgr32.dll")] static extern int CM_Free_Log_Conf_Handle(IntPtr conf);

  // Size in MB of the largest memory range Windows gave a device; 0 when it cannot be read.
  // WMI leaves out ranges above 4 GB, which is exactly where a resized BAR sits.
  public static long LargestRangeMb(string instanceId) {
    uint dev; IntPtr conf; ulong max = 0;
    if (CM_Locate_DevNodeW(out dev, instanceId, 0) != 0) return 0;
    if (CM_Get_First_Log_Conf(out conf, dev, 2) != 0) return 0; // ALLOC_LOG_CONF
    IntPtr cur = conf; bool first = true;
    while (true) {
      IntPtr next; uint type;
      if (CM_Get_Next_Res_Des(out next, cur, 0, out type, 0) != 0) break;
      if (!first) CM_Free_Res_Des_Handle(cur);
      first = false; cur = next;
      if (type != 1 && type != 7) continue; // ResType_Mem, ResType_MemLarge
      uint size;
      if (CM_Get_Res_Des_Data_Size(out size, cur, 0) != 0 || size < 24) continue;
      byte[] b = new byte[size];
      if (CM_Get_Res_Des_Data(cur, b, size, 0) != 0) continue;
      ulong s = BitConverter.ToUInt64(b, 8), e = BitConverter.ToUInt64(b, 16); // allocated base and end
      if (e >= s && e - s + 1 > max) max = e - s + 1;
    }
    if (!first) CM_Free_Res_Des_Handle(cur);
    CM_Free_Log_Conf_Handle(conf);
    return (long)(max / 1048576);
  }
}
'@
}
`

export const FACTS_SCRIPT = String.raw`
${DISPLAY_TYPE}
$displays = @()
try {
  foreach ($line in [TachyonDisplay]::Modes()) {
    $f = $line -split '\|'
    $displays += ,@{ device = $f[0]; name = $f[1]; width = [int]$f[2]; height = [int]$f[3]; hz = [int]$f[4]; maxHz = [int]$f[5] }
  }
} catch {}

$memory = @()
foreach ($m in @(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue)) {
  $memory += ,@{ configured = [int]$m.ConfiguredClockSpeed; rated = [int]$m.Speed; type = [int]$m.SMBIOSMemoryType; capacityGb = [math]::Round([int64]$m.Capacity / 1GB) }
}

$gpus = @()
foreach ($g in @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'Basic Display|Remote|Virtual|Parsec|Meta' })) {
  $date = $null
  if ($g.DriverDate) { $date = ([datetime]$g.DriverDate).ToString('yyyy-MM-dd') }
  $bar = 0
  try { $bar = [int][TachyonRes]::LargestRangeMb([string]$g.PNPDeviceID) } catch {}
  $gpus += ,@{ name = [string]$g.Name; driverVersion = [string]$g.DriverVersion; driverDate = $date; barMb = $bar }
}

$hvci = $false
try {
  $dg = Get-CimInstance -Namespace 'root\Microsoft\Windows\DeviceGuard' -ClassName Win32_DeviceGuard -ErrorAction Stop
  $hvci = (@($dg.SecurityServicesRunning) -contains 2)
} catch {}

$diskType = 'Unknown'
try {
  $num = (Get-Partition -DriveLetter ($env:SystemDrive.TrimEnd(':')) -ErrorAction Stop).DiskNumber
  $pd = Get-PhysicalDisk -ErrorAction Stop | Where-Object { [string]$_.DeviceId -eq [string]$num } | Select-Object -First 1
  if ($pd -and ("$($pd.MediaType)" -eq 'SSD' -or "$($pd.MediaType)" -eq 'HDD')) { $diskType = "$($pd.MediaType)" }
  elseif ($pd -and "$($pd.BusType)" -eq 'NVMe') { $diskType = 'SSD' }
} catch {}
$vol = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'" -ErrorAction SilentlyContinue

$reboot = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') -or
  (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')

$conn = Get-ConnectionInfo

# Game controllers. One controller often shows up as several devices (a Bluetooth link plus a HID
# game controller), which is fine: the findings only need names and whether Bluetooth is in use.
$controllers = @()
foreach ($d in @(Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object {
  "$($_.FriendlyName)" -match 'game controller|gamepad|Xbox.*Controller|Wireless Controller|DualSense|DualShock|Pro Controller|Joy-?Con|XINPUT|8BitDo' -and
  "$($_.FriendlyName)" -notmatch 'Host Controller|xHCI|Radio|Enumerator|Adapter|Receiver'
})) {
  $id = "$($d.InstanceId)"
  $controllers += ,@{ name = [string]$d.FriendlyName; bluetooth = ($id -match '^BTH|00001124|00001812') }
}

# Priority overrides another tool left on Windows' own processes, or realtime on anything.
$forced = @()
try {
  $ifeo = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options', $false)
  $core = @('csrss.exe','dwm.exe','lsass.exe','winlogon.exe','wininit.exe','services.exe','svchost.exe','smss.exe','explorer.exe','audiodg.exe','system','ntoskrnl.exe')
  foreach ($n in $ifeo.GetSubKeyNames()) {
    try {
      $k = $ifeo.OpenSubKey("$n\PerfOptions", $false)
      if ($null -eq $k) { continue }
      $c = $k.GetValue('CpuPriorityClass'); $k.Close()
      if ($null -eq $c) { continue }
      if ([int]$c -eq 4 -or ([int]$c -eq 3 -and $core -contains $n.ToLowerInvariant())) { $forced += @{ exe = $n; cls = [int]$c } }
    } catch {}
  }
  $ifeo.Close()
} catch {}

$os = Get-CimInstance Win32_OperatingSystem
return @{
  displays = $displays; memory = $memory; gpus = $gpus; hvci = $hvci
  systemDiskType = $diskType
  systemFreeGb = $(if ($vol) { [math]::Round([int64]$vol.FreeSpace / 1GB, 1) } else { 0 })
  systemSizeGb = $(if ($vol) { [math]::Round([int64]$vol.Size / 1GB, 1) } else { 0 })
  rebootPending = [bool]$reboot; connection = $conn; controllers = $controllers; startupEnabled = 0
  uptimeDays = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalDays, 1)
  forcedPriority = $forced
  # Windows has Game Mode on and background recording off until someone changes them.
  gameModeOff = [bool](Test-RegEq 'HKCU\Software\Microsoft\GameBar' 'AutoGameModeEnabled' 0)
  recording = [bool]((Test-RegEq 'HKCU\Software\Microsoft\Windows\CurrentVersion\GameDVR' 'HistoricalCaptureEnabled' 1) -and -not (Test-RegEq 'HKCU\Software\Microsoft\Windows\CurrentVersion\GameDVR' 'AppCaptureEnabled' 0))
}`

export function setRefreshScript(device: string, hz: number): string {
  return `${DISPLAY_TYPE}\nreturn [TachyonDisplay]::SetRefresh(${psq(device)}, ${Math.trunc(hz)})`
}

const arr = <T>(v: T[] | T | null | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : [])

export async function collectFacts(): Promise<CheckupFacts> {
  const r = await ps.run<CheckupFacts>(FACTS_SCRIPT, 120_000)
  return { ...r, displays: arr(r.displays), memory: arr(r.memory), gpus: arr(r.gpus), controllers: arr(r.controllers), connection: r.connection ?? { type: 'none', name: '', description: '', linkSpeed: '' } }
}

export async function setRefreshRate(device: string, hz: number): Promise<void> {
  if (!/^\\\\\.\\DISPLAY\d+$/i.test(device)) throw new Error('Unknown display')
  const code = await ps.run<number>(setRefreshScript(device, hz))
  if (code !== 0) throw new Error(code === 1 ? 'Windows needs a restart to apply this refresh rate' : `Windows refused the change (code ${code})`)
}

const DRIVER_PAGES = {
  nvidia: 'https://www.nvidia.com/en-us/drivers/',
  amd: 'https://www.amd.com/en/support/download/drivers.html',
  intel: 'https://www.intel.com/content/www/us/en/support/detect.html'
}
export const EXTERNAL_PAGES = Object.values(DRIVER_PAGES)

/** "1 Gbps" or "100 Mbps" as megabits per second; 0 when unreadable. */
export function parseLinkSpeed(s: string): number {
  const m = /([\d.]+)\s*([kmg])bps/i.exec(s ?? '')
  if (!m) return 0
  const n = parseFloat(m[1])
  return m[2].toLowerCase() === 'g' ? n * 1000 : m[2].toLowerCase() === 'k' ? n / 1000 : n
}

/** The maker of a card that can use Resizable BAR: GeForce RTX 30 and later, Radeon RX 6000 and later, Intel Arc cards. */
export function rebarVendor(name: string): 'nvidia' | 'amd' | 'intel' | null {
  if (/\bRTX\s*[3-9]0\d0/i.test(name)) return 'nvidia'
  if (/\bRX\s*[6-9]\d{3}/i.test(name)) return 'amd'
  if (/\bArc(\(TM\))?\s+[AB]\d{3}/i.test(name)) return 'intel'
  return null
}

/** Days between two dates. */
const daysBetween = (a: Date, b: Date): number => Math.floor((b.getTime() - a.getTime()) / 86_400_000)

/** Turns readings into findings, most important first. */
export function evaluate(f: CheckupFacts, tweaks: Record<string, TweakState>, sys: Pick<SystemInfo, 'isLaptop'>, now = new Date()): CheckItem[] {
  const out: CheckItem[] = []
  const on = (id: string): boolean => tweaks[id] === 'applied' || tweaks[id] === 'unsupported' || tweaks[id] === undefined

  /* Priority overrides from other tweaking tools */
  // Tachyon's own change for the input process is not a leftover from another tool.
  const ownCsrss = tweaks['latency.csrss'] === 'applied' || tweaks['latency.csrss'] === 'partial'
  const forced = arr(f.forcedPriority).filter((x) => !(ownCsrss && x.exe.toLowerCase() === 'csrss.exe'))
  if (forced.length) {
    const names = forced.map((x) => x.exe).join(', ')
    const realtime = forced.some((x) => x.cls === 4)
    out.push({
      id: 'forced-priority',
      title: `${names} ${forced.length === 1 ? 'is' : 'are'} forced to ${realtime ? 'realtime' : 'high'} priority`,
      status: 'warn',
      detail: `Another tweaking tool or script set this, not Tachyon. A process pinned at ${realtime ? 'realtime' : 'high'} priority outranks drivers, audio and input, and under load it can freeze the whole PC until you hold the power button. Windows manages these priorities well on its own.`,
      fix: { kind: 'priority', label: 'Put Windows back in charge', exes: forced.map((x) => x.exe) }
    })
  }

  /* Displays */
  for (const d of f.displays) {
    const label = f.displays.length > 1 ? `${d.name || 'Display'} (${d.device.replace(/^\\\\\.\\/, '')})` : d.name || 'Your display'
    if (d.maxHz > d.hz && d.maxHz >= 75) {
      out.push({
        id: `display:${d.device}`,
        title: `${label} runs at ${d.hz} Hz but supports ${d.maxHz} Hz`,
        status: 'warn',
        detail: `Windows often leaves new monitors at 60 Hz. At ${d.maxHz} Hz every frame reaches your eyes up to ${Math.round(1000 / d.hz - 1000 / d.maxHz)} ms sooner and motion is far smoother. If ${d.maxHz} Hz is missing at your resolution, check the cable: many need DisplayPort or HDMI 2.0+.`,
        fix: { kind: 'refresh', label: `Switch to ${d.maxHz} Hz`, device: d.device, hz: d.maxHz }
      })
    } else {
      out.push({ id: `display:${d.device}`, title: `${label} runs at its top refresh rate`, status: 'ok', detail: `${d.width} × ${d.height} at ${d.hz} Hz.` })
    }
  }

  /* Memory */
  const mem = f.memory.filter((m) => m.capacityGb > 0)
  if (mem.length) {
    const speed = Math.min(...mem.map((m) => m.configured || m.rated))
    const ddr = mem[0].type === 34 ? 5 : mem[0].type === 26 ? 4 : 0
    const jedecCeiling = ddr === 5 ? 4800 : ddr === 4 ? 2666 : 0
    if (!sys.isLaptop && jedecCeiling && speed > 0 && speed <= jedecCeiling) {
      out.push({
        id: 'memory:xmp',
        title: `Memory runs at ${speed} MT/s, the safe default for DDR${ddr}`,
        status: 'warn',
        detail: `Most gaming DDR${ddr} kits are rated faster (often ${ddr === 5 ? '6000' : '3200 or 3600'}), but run at the default until you turn on ${ddr === 5 ? 'XMP or EXPO' : 'XMP (or DOCP on ASUS boards)'} in the BIOS. Check the speed on your RAM's box or label. In CPU-bound games this is often worth 10% or more.`
      })
    } else if (speed > 0) {
      out.push({ id: 'memory:xmp', title: `Memory runs at ${speed} MT/s`, status: 'ok', detail: ddr && sys.isLaptop ? `DDR${ddr}. On a laptop the maker sets this speed.` : ddr ? `DDR${ddr}, above the default speed, so its rated profile is on.` : 'Speed reported by Windows.' })
    }
    if (mem.length === 1 && !sys.isLaptop) {
      out.push({
        id: 'memory:channels',
        title: 'Only one memory stick is installed',
        status: 'warn',
        detail: `One stick runs in single channel, which halves memory bandwidth and costs frame rate in most modern games. Adding a matching ${mem[0].capacityGb} GB stick in the slot your motherboard manual marks for dual channel (usually A2 and B2) fixes it.`
      })
    }
  }

  /* Resizable BAR */
  for (const g of f.gpus) {
    const vendor = rebarVendor(g.name)
    if (!vendor || !g.barMb) continue
    if (g.barMb > 256) {
      out.push({ id: `rebar:${g.name}`, title: `Resizable BAR is on for ${g.name}`, status: 'ok', detail: `Games can reach the card's memory directly, through a window of ${g.barMb >= 1024 ? `${Math.round(g.barMb / 1024)} GB` : `${g.barMb} MB`}.` })
    } else if (!sys.isLaptop) {
      const why = {
        nvidia: 'GeForce cards use it in the games NVIDIA has tested, where it is worth a few percent.',
        amd: 'AMD calls it Smart Access Memory, and Radeon cards use it in every game: usually a few percent, over 10% in some.',
        intel: 'Arc cards are built around it and lose a large part of their frame rate without it.'
      }[vendor]
      out.push({
        id: `rebar:${g.name}`,
        title: `Resizable BAR is off for ${g.name}`,
        status: 'warn',
        detail: `The processor can only reach the card's memory 256 MB at a time. ${why} It is a motherboard setting, so no app can switch it: restart into the BIOS, turn on Above 4G Decoding and Resizable BAR (often under PCI settings), and make sure CSM or legacy boot is off. An older board may need a BIOS update first.`
      })
    }
  }

  /* GPU driver */
  for (const g of f.gpus) {
    if (!g.driverDate) continue
    const age = daysBetween(new Date(g.driverDate), now)
    const vendor = /nvidia|geforce|rtx|gtx/i.test(g.name) ? 'nvidia' : /amd|radeon/i.test(g.name) ? 'amd' : /intel|arc/i.test(g.name) ? 'intel' : null
    const months = Math.max(1, Math.round(age / 30))
    if (age > 180 && vendor) {
      out.push({
        id: `gpu:${g.name}`,
        title: `${g.name} driver is ${months} months old`,
        status: 'warn',
        detail: `New drivers carry fixes and performance work for recent games. Installed: ${g.driverVersion}, dated ${g.driverDate}.`,
        fix: { kind: 'link', label: 'Get the latest driver', url: DRIVER_PAGES[vendor] }
      })
    } else {
      out.push({ id: `gpu:${g.name}`, title: `${g.name} driver is recent`, status: 'ok', detail: `Version ${g.driverVersion}, dated ${g.driverDate}.` })
    }
  }

  /* Windows */
  if (f.hvci) {
    out.push({
      id: 'hvci',
      title: 'Memory Integrity is on',
      status: 'info',
      detail: 'Memory Integrity (HVCI) protects the kernel from bad drivers, but Microsoft itself notes it can lower game performance. It is a security trade-off: turning it off is your call.',
      fix: { kind: 'page', label: 'Review in Optimize', page: 'optimize', focus: 'latency' }
    })
  }
  if (f.systemDiskType === 'HDD') {
    out.push({
      id: 'disk:type',
      title: 'Windows is on a hard drive',
      status: 'warn',
      detail: 'Windows and your games load several times faster from an SSD, and stutter less when they stream assets. This is the single biggest upgrade for an older PC.'
    })
  }
  if (f.systemSizeGb > 0) {
    const pct = (f.systemFreeGb / f.systemSizeGb) * 100
    if (f.systemFreeGb < 20 || pct < 10) {
      out.push({
        id: 'disk:space',
        title: `Only ${Math.round(f.systemFreeGb)} GB free on the system drive`,
        status: 'warn',
        detail: 'Windows needs free space for the page file, updates and shader caches. Below about 10% free, loading and updates slow down.',
        fix: { kind: 'page', label: 'Run Deep clean', page: 'boosts' }
      })
    } else {
      out.push({ id: 'disk:space', title: `${Math.round(f.systemFreeGb)} GB free on the system drive`, status: 'ok', detail: 'Plenty of room for updates, the page file and shader caches.' })
    }
  }
  if (f.rebootPending) {
    out.push({
      id: 'reboot',
      title: 'Windows is waiting for a restart',
      status: 'warn',
      detail: 'An update is half-installed. Until you restart, Windows keeps working on it in the background, and it may restart at a bad moment.',
      fix: { kind: 'restart', label: 'Restart now' }
    })
  } else if (f.uptimeDays >= 7) {
    out.push({ id: 'reboot', title: `Your PC has been on for ${Math.floor(f.uptimeDays)} days`, status: 'info', detail: 'Fast Startup and sleep keep Windows running for weeks. A real restart now and then clears leaked memory and stuck drivers.', fix: { kind: 'restart', label: 'Restart now' } })
  }

  /* Network */
  const c = f.connection
  const tweakOff = (id: string): boolean => tweaks[id] === 'off' || tweaks[id] === 'partial'
  if (c.type === 'wifi') {
    const where = c.ssid ? ` (${c.ssid})` : ''
    out.push({
      id: 'net:wifi',
      title: `You are on Wi-Fi${where}`,
      status: 'info',
      detail: 'Wi-Fi adds a few milliseconds and, worse, random spikes when neighbours or other devices are busy. A cable, or a powerline adapter if the router is far away, gives steadier ping.',
      fix: { kind: 'page', label: 'Check my connection', page: 'network' }
    })
    if (c.signal !== undefined && c.signal < 60) {
      out.push({
        id: 'net:signal',
        title: `Wi-Fi signal is weak (${c.signal}%)`,
        status: 'warn',
        detail: 'A weak signal means retransmissions, and each one is a lag spike. Move closer to the router or clear what is between you (walls, floors, metal), or use a cable.'
      })
    }
    if (c.channel !== undefined && c.channel <= 14) {
      out.push({
        id: 'net:band',
        title: `Wi-Fi is on 2.4 GHz (channel ${c.channel})`,
        status: 'info',
        detail: '2.4 GHz is shared with neighbours, Bluetooth and microwaves, so it is slower and spikier. If your router has a 5 GHz (or 6 GHz) network, connect to that one; Tachyon also tells the driver to prefer 5 GHz.'
      })
    }
    const wifiOff = ['net.wifi', 'net.wifipower'].filter(tweakOff)
    if (wifiOff.length) {
      out.push({
        id: 'net:wifitweaks',
        title: 'Wi-Fi is set for battery life, not latency',
        status: 'warn',
        detail: 'Your Wi-Fi driver is allowed to roam, scan and doze between packets. Each of those can freeze traffic for a moment, which shows up as a ping spike.',
        fix: { kind: 'tweaks', label: 'Tune Wi-Fi for games', ids: wifiOff }
      })
    }
  } else if (c.type === 'ethernet') {
    const mbps = parseLinkSpeed(c.linkSpeed)
    if (mbps > 0 && mbps < 1000) {
      out.push({
        id: 'net:link',
        title: `Your cable connection runs at ${c.linkSpeed}`,
        status: 'info',
        detail: 'Most network ports and routers do 1 Gbps. A link stuck at 100 Mbps usually means a damaged cable or one with only four wires; a new Cat 5e or Cat 6 cable fixes it. Ping is barely affected, but downloads and streaming are.'
      })
    } else {
      out.push({ id: 'net:link', title: 'You are on a cable', status: 'ok', detail: `${c.name}${c.linkSpeed ? ` at ${c.linkSpeed}` : ''}. Wi-Fi-only changes stay off while you are wired.` })
    }
  }

  /* Controllers */
  if (f.controllers.length) {
    const names = [...new Set(f.controllers.map((x) => x.name).filter((n) => !/^HID-compliant game controller$/i.test(n)))]
    const label = names[0] ?? 'Your controller'
    const bt = f.controllers.some((x) => x.bluetooth)
    if (bt) {
      out.push({
        id: 'pad:bluetooth',
        title: `${label} is connected over Bluetooth`,
        status: 'info',
        detail: 'Bluetooth usually adds a few milliseconds of input delay, and on Wi-Fi + Bluetooth combo cards it shares the radio with your network. A USB cable, or the maker\'s own wireless adapter, is quicker and steadier for competitive play.'
      })
    }
    const padTweaks = [
      { id: 'input.usbpower', why: 'Windows may turn off USB and Bluetooth devices to save power, which drops or delays controllers.' },
      { id: 'power.usb', why: 'USB selective suspend puts idle ports to sleep.' },
      ...(bt ? [{ id: 'input.swiftpair', why: 'Swift Pair keeps the Bluetooth radio scanning for new devices.' }] : []),
      { id: 'graphics.gamebar', why: 'The Xbox button opens Game Bar over your game.' }
    ].filter((t) => tweakOff(t.id))
    if (padTweaks.length) {
      out.push({
        id: 'pad:tweaks',
        title: `${padTweaks.length} controller ${padTweaks.length === 1 ? 'setting gets' : 'settings get'} in the way`,
        status: 'warn',
        detail: padTweaks.map((t) => t.why).join(' '),
        fix: { kind: 'tweaks', label: 'Fix controller settings', ids: padTweaks.map((t) => t.id) }
      })
    } else {
      out.push({ id: 'pad:tweaks', title: `${label} is set up for games`, status: 'ok', detail: 'USB power saving is off and the Xbox button does not open Game Bar. Use the tester below to check for stick drift.' })
    }
  }

  /* Changes that matter most */
  const key: { id: string; title: string; detail: string }[] = [
    { id: 'power.plan', title: 'Performance power plan', detail: 'Keeps the CPU at full clocks instead of ramping up after the game asks for it.' },
    { id: 'graphics.hags', title: 'Hardware-accelerated GPU scheduling', detail: 'Lets the GPU manage its own memory and lowers latency. Needed for DLSS Frame Generation.' },
    { id: 'latency.gamemode', title: 'Windows Game Mode', detail: 'Stops Windows Update and driver installs from running during games.' },
    { id: 'graphics.gamedvr', title: 'Background recording', detail: 'Game Bar records the last minutes of gameplay in the background unless this is off.' }
  ]
  const fine = (id: string): boolean => (id === 'latency.gamemode' && f.gameModeOff === false) || (id === 'graphics.gamedvr' && f.recording === false)
  const missing = key.filter((k) => !on(k.id) && !fine(k.id))
  if (missing.length) {
    out.push({
      id: 'tweaks:key',
      title: `${missing.length} key gaming ${missing.length === 1 ? 'change is' : 'changes are'} off`,
      status: 'warn',
      detail: missing.map((m) => `${m.title}: ${m.detail}`).join(' '),
      fix: { kind: 'tweaks', label: `Turn ${missing.length === 1 ? 'it' : 'them'} on`, ids: missing.map((m) => m.id) }
    })
  } else {
    out.push({ id: 'tweaks:key', title: 'Key gaming changes are on', status: 'ok', detail: 'Power plan, GPU scheduling, Windows Game Mode and background recording are set for games.' })
  }

  if (f.startupEnabled > 12) {
    out.push({
      id: 'startup',
      title: `${f.startupEnabled} apps start with Windows`,
      status: 'info',
      detail: 'Every one of them takes memory and CPU time in the background. Keep the ones you use every session.',
      fix: { kind: 'page', label: 'Review startup apps', page: 'startup' }
    })
  }

  const rank = { warn: 0, info: 1, ok: 2 }
  return out.sort((a, b) => rank[a.status] - rank[b.status])
}
