// What the system check reads. Every probe is a read-only PowerShell script that returns plain facts; judging them
// happens in judge.ts, which is pure so it can be tested without Windows. A probe that fails is reported as
// "could not check", never as fine.
import { ENGINE } from './engine-cs'
import { psq } from '../ps'

const DAYS = 30

/** Devices, USB ports, screens and firmware. */
export const HARDWARE = String.raw`
${ENGINE}
$cpu0 = 'HKLM\HARDWARE\DESCRIPTION\System\CentralProcessor\0'
$bios = Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue
$board = Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue
$cs = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$cpu = @(Get-CimInstance Win32_Processor)[0]
$tpm = $null
try { $t = Get-CimInstance -Namespace 'root\cimv2\Security\MicrosoftTpm' -ClassName Win32_Tpm -ErrorAction Stop; if ($t) { $tpm = @{ maker = "$($t.ManufacturerIdTxt)"; version = "$($t.ManufacturerVersion)"; on = [bool]$t.IsEnabled_InitialValue } } } catch {}
$sb = $null
$r = Read-Reg 'HKLM\SYSTEM\CurrentControlSet\Control\SecureBoot\State' 'UEFISecureBootEnabled'
if ($r.exists) { $sb = ([int]$r.value -eq 1) }
$mem = @(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue | ForEach-Object { @{ slot = "$($_.DeviceLocator)"; bank = "$($_.BankLabel)"; maker = "$($_.Manufacturer)".Trim(); part = "$($_.PartNumber)".Trim(); speed = [int]$_.ConfiguredClockSpeed; gb = [math]::Round([int64]$_.Capacity / 1GB); type = [int]$_.SMBIOSMemoryType } })
$slots = [int](@(Get-CimInstance Win32_PhysicalMemoryArray -ErrorAction SilentlyContinue)[0].MemoryDevices)
return @{
  devices = [TachyonScan]::Devices(); usb = [TachyonScan]::Usb(); screens = [TachyonScan]::Screens()
  bios = @{ date = $(if ($bios.ReleaseDate) { ([datetime]$bios.ReleaseDate).ToString('yyyy-MM-dd') } else { '' }); version = "$($bios.SMBIOSBIOSVersion)" }
  board = "$($board.Manufacturer) $($board.Product)".Trim(); tpm = $tpm; secureBoot = $sb; memory = $mem; memorySlots = $slots
  cpu = @{ name = "$($cpu.Name)".Trim(); cores = [int]$cpu.NumberOfCores; threads = [int]$cpu.NumberOfLogicalProcessors; seen = [Environment]::ProcessorCount; microcode = "$((Read-Reg $cpu0 'Update Revision').value)" }
  visibleGb = [math]::Round([int64]$cs.TotalPhysicalMemory / 1GB, 1); laptop = ([int]$cs.PCSystemType -eq 2)
  clockHz = [Diagnostics.Stopwatch]::Frequency; clockNs = [math]::Round([TachyonScan]::ClockCost())
}`

/** Kernel memory by owner, and which driver file carries the biggest tag. */
export const POOL = String.raw`
${ENGINE}
$total = [int64](Get-CimInstance Win32_PerfRawData_PerfOS_Memory -ErrorAction Stop).PoolNonpagedBytes
$tags = @([TachyonScan]::PoolTags(4))
$owner = @()
if ($tags.Count -gt 0) {
  $f = $tags[0] -split [char]9
  if ([int64]$f[1] -gt 300MB -and $f[0] -notmatch '\.') {
    $enc = [Text.Encoding]::GetEncoding(28591)
    foreach ($d in @(Get-CimInstance Win32_SystemDriver -Filter "State='Running'" -ErrorAction SilentlyContinue)) {
      $p = "$($d.PathName)" -replace '^\\\?\?\\', '' -replace '^\\SystemRoot', $env:SystemRoot
      try { if ($enc.GetString([IO.File]::ReadAllBytes($p)).Contains($f[0])) { $v = (Get-Item -LiteralPath $p).VersionInfo; $owner += "$([IO.Path]::GetFileName($p))|$($v.CompanyName)|$($v.FileDescription)" } } catch {}
    }
  }
}
return @{ total = $total; tags = $tags; owner = $owner }`

/** A month of Windows logs, boiled down to the events that explain crashes, freezes and hardware trouble. */
export const EVENTS = String.raw`
$since = (Get-Date).AddDays(-${DAYS})
$iso = { param($d) ([datetime]$d).ToUniversalTime().ToString('o') }
$sys = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Level = 1, 2, 3; StartTime = $since } -ErrorAction SilentlyContinue)
$o = @{ days = ${DAYS}; read = $sys.Count; power41 = @(); whea = @(); disk = @(); tdr = @(); net = @(); services = @(); fastStart = 0; cpuLimit = 0; lowMemory = @(); updates = @(); reports = @(); crashes = @(); boot = @(); defrag = $null; keys = @{} }
$groups = @{}
foreach ($e in $sys) {
  $k = "$($e.ProviderName)|$($e.Id)"
  if (-not $groups.ContainsKey($k)) { $groups[$k] = New-Object Collections.ArrayList }
  [void]$groups[$k].Add($e)
}
function Get-Data($e) { $h = @{}; try { foreach ($d in @(([xml]$e.ToXml()).Event.EventData.Data)) { if ($d.Name) { $h[$d.Name] = "$($d.'#text')" } } } catch {}; return $h }
foreach ($k in @($groups.Keys)) {
  $g = $groups[$k]; $prov, $id = $k -split '\|', 2; $id = [int]$id; $n = $g.Count; $last = & $iso $g[0].TimeCreated
  if ($prov -eq 'Microsoft-Windows-Kernel-Power' -and $id -eq 41) {
    foreach ($e in $g) { $d = Get-Data $e; $o.power41 += @{ at = (& $iso $e.TimeCreated); code = "$($d.BugcheckCode)"; sleep = "$($d.SleepInProgress)"; boot = "$($d.BootAppStatus)"; button = "$($d.PowerButtonTimestamp)"; long = "$($d.LongPowerButtonPressDetected)" } }
  }
  elseif ($prov -eq 'Microsoft-Windows-Kernel-Boot' -and $id -eq 29) { $o.fastStart = $n }
  elseif ($prov -eq 'Microsoft-Windows-WHEA-Logger') { $d = Get-Data $g[0]; $o.whea += @{ id = $id; count = $n; last = $last; device = "$($d.PrimaryDeviceName)"; source = "$($d.ErrorSource)"; apic = "$($d.ApicId)" } }
  elseif (($id -eq 129) -or ($prov -eq 'disk' -and @(7, 11, 51, 52, 153, 154) -contains $id) -or ($prov -match '^(Microsoft-Windows-)?Ntfs' -and @(55, 98, 130, 131, 137, 140) -contains $id)) {
    if ($id -ne 129 -or $prov -match 'stor|nvme|ahci|scsi|raid|uasp') { $o.disk += @{ provider = $prov; id = $id; count = $n; last = $last; target = "$($g[0].Properties[0].Value)" } }
  }
  elseif (($prov -eq 'Display' -and $id -eq 4101) -or ($prov -match 'nvlddmkm|amdkmdag|amdwddmg|igfx' )) { $o.tdr += @{ provider = $prov; id = $id; count = $n; last = $last } }
  elseif (($prov -eq 'Microsoft-Windows-NDIS' -and @(10317, 10400) -contains $id) -or ($prov -match '^Netwtw' -and @(5002, 5005, 5010) -contains $id) -or ($prov -match '^(e[12]\w*express|e2f\w*|rt\w*|rtc\w*|kfe\w*|b57\w*)$' -and $id -ne 1000)) {
    $m = ''; try { $m = "$($g[0].Message)" -replace '\s+', ' ' } catch {}
    $o.net += @{ provider = $prov; id = $id; count = $n; last = $last; text = $m.Substring(0, [math]::Min(200, $m.Length)) }
  }
  elseif ($prov -eq 'Microsoft-Windows-Kernel-Processor-Power' -and $id -eq 37) { $o.cpuLimit = $n }
  elseif ($prov -eq 'Microsoft-Windows-Resource-Exhaustion-Detector') { $m = ''; try { $m = "$($g[0].Message)" -replace '\s+', ' ' } catch {}; $o.lowMemory += @{ count = $n; last = $last; text = $m.Substring(0, [math]::Min(300, $m.Length)) } }
  elseif ($prov -eq 'Service Control Manager' -and @(7000, 7001, 7009, 7023, 7024, 7026, 7031, 7034) -contains $id) {
    foreach ($s in @($g | Group-Object { "$($_.Properties[$(if ($id -eq 7009) { 1 } else { 0 })].Value)".Trim() })) { $o.services += @{ id = $id; name = $s.Name; count = $s.Count; last = (& $iso $s.Group[0].TimeCreated) } }
  }
  elseif ($prov -eq 'Microsoft-Windows-WindowsUpdateClient' -and $id -eq 20) {
    foreach ($s in @($g | Group-Object { "$($_.Properties[1].Value)" })) { $o.updates += @{ title = $s.Name; count = $s.Count; code = ('0x{0:X8}' -f ([int64]$s.Group[0].Properties[0].Value -band 0xFFFFFFFFL)); last = (& $iso $s.Group[0].TimeCreated) } }
  }
}
# Reports Windows files when a driver stalls but the PC recovers. The same report is logged again on every retry, so count unique ones.
$seen = @{}
foreach ($e in @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = 'Windows Error Reporting'; Id = 1001; StartTime = (Get-Date).AddDays(-60) } -ErrorAction SilentlyContinue)) {
  $p = $e.Properties; if ($p.Count -lt 20 -or "$($p[2].Value)" -notmatch '^(LiveKernelEvent|BlueScreen)$') { continue }
  $rid = "$($p[19].Value)"; if ($seen.ContainsKey($rid)) { continue }; $seen[$rid] = $true
  $o.reports += @{ kind = "$($p[2].Value)"; code = "$($p[5].Value)"; last = (& $iso $e.TimeCreated) }
}
$app = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = 'Application Error', 'Application Hang'; Id = 1000, 1002; StartTime = $since } -ErrorAction SilentlyContinue)
foreach ($g in @($app | Group-Object { "$($_.Id)|$($_.Properties[0].Value)|$(if ($_.Id -eq 1000) { $_.Properties[3].Value })|$(if ($_.Id -eq 1000) { $_.Properties[6].Value })" } | Sort-Object Count -Descending | Select-Object -First 25)) {
  $f = $g.Name -split '\|'; $o.crashes += @{ hang = ($f[0] -eq '1002'); exe = $f[1]; module = $f[2]; code = $f[3]; count = $g.Count; last = (& $iso $g.Group[0].TimeCreated) }
}
try {
  $bt = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Diagnostics-Performance/Operational'; Id = 100, 101, 102, 103, 109; StartTime = $since } -ErrorAction Stop)
  $main = @($bt | Where-Object { $_.Id -eq 100 } | Select-Object -First 5 | ForEach-Object { [int](Get-Data $_).BootTime })
  if ($main.Count) { $o.bootMs = [int](($main | Measure-Object -Average).Average) }
  foreach ($g in @($bt | Where-Object { $_.Id -ne 100 } | Group-Object { $d = Get-Data $_; "$($d.FriendlyName)|$($d.Name)" })) {
    $ms = @($g.Group | ForEach-Object { [int](Get-Data $_).DegradationTime }) | Measure-Object -Average
    $f = $g.Name -split '\|'; $o.boot += @{ name = $(if ($f[0]) { $f[0] } else { $f[1] }); count = $g.Count; ms = [int]$ms.Average }
  }
} catch {}
foreach ($n in @($o.services | ForEach-Object { $_.name } | Select-Object -Unique)) { try { $o.keys[$n] = "$((Get-Service -DisplayName ([Management.Automation.WildcardPattern]::Escape($n)) -ErrorAction Stop | Select-Object -First 1).Name)" } catch {} }
$t = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = 'Microsoft-Windows-Defrag'; Id = 258 } -MaxEvents 1 -ErrorAction SilentlyContinue)
if ($t.Count) { $o.defrag = (& $iso $t[0].TimeCreated) }
return $o`

/** Registry values, one read per rule: the table of rules lives in rules.ts. */
export function registryScript(reads: { path: string; name: string }[], dead: { path: string; name: string; file: string }[]): string {
  return String.raw`
$out = @{}; $gone = @()
foreach ($r in ${psq(reads)}) { try { $v = Read-Reg $r.path $r.name; if ($v.exists) { $out["$($r.path)|$($r.name)"] = "$($v.value)" } } catch {} }
foreach ($r in ${psq(dead)}) { try { $v = Read-Reg $r.path $r.name; if ($v.exists -and -not (Test-WindowsReads $r.file $r.name)) { $gone += @{ path = $r.path; name = $r.name; kind = $v.kind; value = "$($v.value)" } } } catch {} }
$w = 'HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion'; $extra = @{ appinit = @(); appcert = @(); shell = "$((Read-Reg "$w\Winlogon" 'Shell').value)"; userinit = "$((Read-Reg "$w\Winlogon" 'Userinit').value)"; winhttp = '' }
foreach ($p in @("$w\Windows", 'HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows NT\CurrentVersion\Windows')) { $d = "$((Read-Reg $p 'AppInit_DLLs').value)".Trim(); if ($d -and [int](Read-Reg $p 'LoadAppInit_DLLs').value -eq 1) { $extra.appinit += @{ path = $p; dlls = $d } } }
$k = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\CurrentControlSet\Control\Session Manager\AppCertDlls'); if ($k) { foreach ($n in $k.GetValueNames()) { $extra.appcert += "$n = $($k.GetValue($n))" } }
$h = "$((Read-Reg 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Internet Settings\Connections' 'WinHttpSettings').value)"
if ($h.Length -ge 32 -and $h.Substring(16, 2) -eq '03') { $n = [Convert]::ToInt32($h.Substring(24, 2), 16); if ($h.Length -ge 32 + $n * 2) { $extra.winhttp = -join (0..($n - 1) | ForEach-Object { [char][Convert]::ToInt32($h.Substring(32 + $_ * 2, 2), 16) }) } }
return @{ values = $out; gone = $gone; extra = $extra }`
}

/** Leftovers and damage: switched-off services, hijacks, dead entries, filters, overrides. */
export function windowsScript(services: string[]): string {
  return String.raw`
$o = @{ services = @{}; dead = @(); tasks = @(); debuggers = @(); heap = @(); filters = @(); vulkan = @(); compat = @(); env = @{}; bcd = $null; hosts = @(); hostsLines = 0; path = $null }
foreach ($n in ${psq(services)}) { $s = Get-SvcStart $n; $o.services[$n] = $(if ($null -eq $s) { -1 } else { $s }) }

function Get-ExePath([string]$raw) {
  $x = [Environment]::ExpandEnvironmentVariables($raw).Trim()
  if ($x -match '^"([^"]+)"') { $x = $Matches[1] } elseif ($x -match '^(.+?\.(exe|sys|dll|com|bat|cmd))(\s|,|$)') { $x = $Matches[1] }
  $x = $x -replace '^\\\?\?\\', '' -replace '^\\SystemRoot', $env:SystemRoot
  if ($x -match '^(system32|syswow64)\\') { $x = Join-Path $env:SystemRoot $x }
  return $x
}
foreach ($k in @(Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Services' -ErrorAction SilentlyContinue)) {
  $i = $k.GetValue('ImagePath'); $s = $k.GetValue('Start'); if (-not $i -or $null -eq $s -or [int]$s -gt 2) { continue }
  $x = Get-ExePath "$i"; if ($x -match '^[A-Za-z]:\\' -and -not [IO.File]::Exists($x)) { $o.dead += @{ name = $k.PSChildName; start = [int]$s; file = $x; title = "$($k.GetValue('DisplayName'))" } }
}
foreach ($t in @(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { "$($_.State)" -ne 'Disabled' })) {
  foreach ($a in @($t.Actions)) { if ($a.Execute) { $x = Get-ExePath "$($a.Execute)"; if ($x -match '^[A-Za-z]:\\' -and (Test-Path -LiteralPath ($x.Substring(0, 3))) -and -not (Test-Path -LiteralPath $x)) { $o.tasks += @{ path = "$($t.TaskPath)"; name = "$($t.TaskName)"; file = $x }; break } } }
}
foreach ($root in @('SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options', 'SOFTWARE\WOW6432Node\Microsoft\Windows NT\CurrentVersion\Image File Execution Options')) {
  $h = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($root); if ($null -eq $h) { continue }
  foreach ($n in $h.GetSubKeyNames()) {
    $k = $null; try { $k = $h.OpenSubKey($n) } catch {}; if ($null -eq $k) { continue }
    $d = $k.GetValue('Debugger'); if ($d) { $o.debuggers += @{ exe = $n; debugger = "$d"; path = "HKLM\$root\$n"; exists = $(try { $dx = Get-ExePath "$d"; ($dx -notmatch '^[A-Za-z]:\\') -or [IO.File]::Exists($dx) } catch { $true }) } }
    $g = $k.GetValue('GlobalFlag'); $gv = 0; if ($null -ne $g) { try { $gv = $(if ($g -is [string]) { [Convert]::ToInt64(($g -replace '^0x', ''), 16) } else { [int64]$g }) } catch {} }
    if (($gv -band 0x02000000) -or ($gv -band 0x70)) { $o.heap += @{ exe = $n; flag = $gv; path = "HKLM\$root\$n" } }
    $k.Close()
  }
  $h.Close()
}
# Third-party software that sits in the chain of a whole class of devices.
foreach ($c in @(@('{4d36e96f-e325-11ce-bfc1-08002be10318}', 'mouse', 'mouclass'), @('{4d36e96b-e325-11ce-bfc1-08002be10318}', 'keyboard', 'kbdclass'), @('{745a17a0-74d3-11d0-b6fe-00a0c90f57da}', 'input', ''), @('{4d36e967-e325-11ce-bfc1-08002be10318}', 'disk', 'partmgr EhStorClass'), @('{4d36e968-e325-11ce-bfc1-08002be10318}', 'graphics', ''), @('{4d36e96c-e325-11ce-bfc1-08002be10318}', 'sound', 'ksthunk'))) {
  foreach ($w in @('UpperFilters', 'LowerFilters')) {
    foreach ($f in @((Read-Reg "HKLM\SYSTEM\CurrentControlSet\Control\Class\$($c[0])" $w).value)) {
      if (-not $f -or ($c[2] -split ' ') -contains $f) { continue }
      $img = "$((Read-Reg "HKLM\SYSTEM\CurrentControlSet\Services\$f" 'ImagePath').value)"; if (-not $img) { $img = "system32\drivers\$f.sys" }
      $x = Get-ExePath $img; $co = ''; $ds = ''; $ok = [IO.File]::Exists($x)
      if ($ok) { $v = (Get-Item -LiteralPath $x).VersionInfo; $co = "$($v.CompanyName)".Trim(); $ds = "$($v.FileDescription)".Trim() }
      if ($co -match '^Microsoft') { continue }
      $o.filters += @{ on = $c[1]; name = "$f"; company = $co; what = $ds; exists = $ok }
    }
  }
}
foreach ($p in @('HKLM\SOFTWARE\Khronos\Vulkan\ImplicitLayers', 'HKLM\SOFTWARE\WOW6432Node\Khronos\Vulkan\ImplicitLayers', 'HKCU\SOFTWARE\Khronos\Vulkan\ImplicitLayers', 'HKLM\SOFTWARE\Khronos\Vulkan\Drivers', 'HKLM\SOFTWARE\WOW6432Node\Khronos\Vulkan\Drivers')) {
  $hive, $sub = $p -split '\\', 2; $k = (Get-RootKey $hive).OpenSubKey($sub); if ($null -eq $k) { continue }
  foreach ($n in $k.GetValueNames()) { if ($n -match '^[A-Za-z]:\\') { $o.vulkan += @{ key = $p; file = $n; on = ([int64]$k.GetValue($n) -eq 0); exists = (Test-Path -LiteralPath $n) } } }
  $k.Close()
}
foreach ($p in @('HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers', 'HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers')) {
  $hive, $sub = $p -split '\\', 2; $k = (Get-RootKey $hive).OpenSubKey($sub); if ($null -eq $k) { continue }
  foreach ($n in $k.GetValueNames()) { $v = "$($k.GetValue($n))"; if ($v -match 'WINXP|VISTA|WIN7|WIN8|WIN98|WIN95|640X480|256COLOR|16BITCOLOR') { $o.compat += @{ key = $p; exe = $n; value = $v } } }
  $k.Close()
}
foreach ($p in @('HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment', 'HKCU\Environment')) {
  $hive, $sub = $p -split '\\', 2; $k = (Get-RootKey $hive).OpenSubKey($sub); if ($null -eq $k) { continue }
  foreach ($n in $k.GetValueNames()) { if ($n -match '^(_NT_SYMBOL_PATH|_NT_ALT_SYMBOL_PATH|__COMPAT_LAYER|VK_INSTANCE_LAYERS|VK_LAYER_PATH|VK_LOADER_DEBUG|VK_ICD_FILENAMES|DXVK_HUD|MESA_\w+|OMP_NUM_THREADS|NUMBER_OF_PROCESSORS|COR_ENABLE_PROFILING|CORECLR_ENABLE_PROFILING|COMPLUS_\w+|DOTNET_gcServer|NODE_OPTIONS|ENABLE_\w*LAYER\w*)$') { $o.env["$p|$n"] = "$($k.GetValue($n))" } }
  $k.Close()
}
if (Test-Admin) {
  $b = Invoke-Native 'bcdedit.exe' @('/enum', '{current}'); if ($b.code -eq 0) {
    $o.bcd = @{}; foreach ($line in ($b.out -split [string][char]10)) { if ($line -match '^\s*([a-z][a-z0-9]+)\s+(\S.*?)\s*$') { $o.bcd[$Matches[1]] = $Matches[2] } }
  }
}
$hf = "$env:SystemRoot\System32\drivers\etc\hosts"
if (Test-Path -LiteralPath $hf) { $lines = @([IO.File]::ReadAllLines($hf) | Where-Object { $_ -match '^\s*[0-9a-fA-F:.]+\s+\S' }); $o.hostsLines = $lines.Count; $o.hosts = @($lines | Select-Object -First 3000) }
$raw = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\CurrentControlSet\Control\Session Manager\Environment').GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
$miss = @(); foreach ($p in ("$raw" -split ';')) { $x = [Environment]::ExpandEnvironmentVariables($p.Trim().Trim('"')); if ($x -match '^[A-Za-z]:\\' -and (Test-Path -LiteralPath ($x.Substring(0, 3))) -and -not (Test-Path -LiteralPath $x)) { $miss += $p } }
$o.path = @{ raw = "$raw"; missing = $miss; system32 = (@("$raw" -split ';' | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_).Trim().TrimEnd('\') }) -contains "$env:SystemRoot\System32") }
return $o`
}

/** Windows itself: health, support, security software, runtimes, drivers anti-cheats refuse. */
export const SYSTEM = String.raw`
$cv = 'HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$o = @{ build = [int](Read-Reg $cv 'CurrentBuildNumber').value; edition = "$((Read-Reg $cv 'EditionID').value)"; health = ''; wmi = ''; antivirus = @(); drivers = @(); runtimes = @{}; counters = $true; firewallRules = 0; admin = (Test-Admin) }
if ($o.admin) {
  try { $o.health = "$((Repair-WindowsImage -Online -CheckHealth -ErrorAction Stop).ImageHealthState)" } catch { $o.health = 'unknown' }
  $w = Invoke-Native 'winmgmt.exe' @('/verifyrepository'); $o.wmi = $(if ($w.code -eq 0) { 'ok' } else { 'bad' })
}
try { $o.antivirus = @(Get-CimInstance -Namespace 'root\SecurityCenter2' -ClassName AntiVirusProduct -ErrorAction Stop | ForEach-Object { @{ name = "$($_.displayName)"; state = [int](([int64]$_.productState -shr 12) -band 0xF) } }) } catch {}
foreach ($d in @(Get-CimInstance Win32_SystemDriver -Filter "State='Running'" -ErrorAction SilentlyContinue)) {
  $f = [IO.Path]::GetFileNameWithoutExtension("$($d.PathName)")
  if ($f -match '^(WinRing0\w*|RTCore(32|64)|gdrv|AsrDrv\d*|inpout(32|x64)|iqvw64e?|NTIOLib\w*|MsIo(32|64)|GLCKIo2?|EneIo64|ene|phymem(64)?|dbutil_2_3|cpuz1(3|4)\d\w*|AsIO(2|3)?|WinIo(32|64)?)$') { $v = ''; try { $v = (Get-Item -LiteralPath ("$($d.PathName)" -replace '^\\\?\?\\', '')).VersionInfo.CompanyName } catch {}; $o.drivers += @{ service = "$($d.Name)"; name = "$f"; file = "$($d.PathName)"; company = "$v".Trim() } }
}
foreach ($f in @('System32\vcruntime140.dll', 'System32\vcruntime140_1.dll', 'System32\msvcp140.dll', 'SysWOW64\vcruntime140.dll', 'SysWOW64\msvcp140.dll', 'System32\d3dx9_43.dll', 'SysWOW64\d3dx9_43.dll', 'SysWOW64\xinput1_3.dll', 'System32\d3dcompiler_47.dll', 'System32\mfplat.dll')) {
  $p = Join-Path $env:SystemRoot $f; $o.runtimes[$f] = $(if (Test-Path -LiteralPath $p) { (Get-Item -LiteralPath $p).VersionInfo.FileVersionRaw.ToString() } else { '' })
}
$o.counters = (@(Get-CimInstance Win32_PerfRawData_PerfOS_Processor -ErrorAction SilentlyContinue).Count -gt 0)
try { $o.firewallRules = [int](Get-Item 'HKLM:\SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\FirewallRules' -ErrorAction Stop).ValueCount } catch {}
return $o`

/** Hidden limits in the power plan that is on now, and whether the chip is being held back by heat. */
export const POWER = String.raw`
$s = Get-ActiveSchemeGuid; $proc = '54533251-82be-4824-96c1-47b60b740d00'
$o = @{ scheme = $s; values = @{}; overlay = "$((Read-Reg 'HKLM\SYSTEM\CurrentControlSet\Control\Power\User\PowerSchemes' 'ActiveOverlayAcPowerScheme').value)"; thermal = @() }
foreach ($q in @(@('max', 'bc5038f7-23e0-4960-96da-33abaf5935ec'), @('max1', 'bc5038f7-23e0-4960-96da-33abaf5935ed'), @('freq', '75b0ae3f-bce0-45a7-8c89-c9611c25e100'), @('freq1', '75b0ae3f-bce0-45a7-8c89-c9611c25e101'), @('boost', 'be337238-0d82-4146-a960-4f3749d470c7'), @('cooling', '94d3a615-a899-4ac5-ae2b-e4d8f634367f'))) {
  $v = Get-PowerValue $s $proc $q[1]; if ($null -ne $v) { $o.values[$q[0]] = [int64]$v[0] }
}
$o.thermal = @(Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction SilentlyContinue | ForEach-Object { @{ zone = "$($_.Name)"; limit = [int]$_.PercentPassiveLimit; reasons = [int]$_.ThrottleReasons } })
return $o`

/** Drives, volumes, page file, and what the installed games sit on. */
export function storageScript(games: { name: string; dir: string }[]): string {
  return String.raw`
$o = @{ disks = @(); volumes = @(); games = @(); pagefile = @{}; admin = (Test-Admin); fsFilters = @(); encrypted = @() }
$pd = @(Get-PhysicalDisk -ErrorAction SilentlyContinue); $map = @{}
foreach ($d in $pd) {
  $x = @{ id = "$($d.DeviceId)"; name = "$($d.FriendlyName)".Trim(); media = "$($d.MediaType)"; bus = "$($d.BusType)"; health = "$($d.HealthStatus)"; gb = [math]::Round([int64]$d.Size / 1GB) }
  try { $c = $d | Get-StorageReliabilityCounter -ErrorAction Stop; if ($c) { $x.wear = $c.Wear; $x.temp = $c.Temperature; $x.tempMax = $c.TemperatureMax; $x.badReads = $c.ReadErrorsUncorrected; $x.badWrites = $c.WriteErrorsUncorrected; $x.hours = $c.PowerOnHours } } catch {}
  $o.disks += $x; $map["$($d.DeviceId)"] = $x
}
foreach ($p in @(Get-Partition -ErrorAction SilentlyContinue | Where-Object { $_.DriveLetter })) {
  $l = "$($p.DriveLetter)"; $v = Get-Volume -DriveLetter $l -ErrorAction SilentlyContinue; if (-not $v) { continue }
  $e = @{ letter = $l; disk = "$($p.DiskNumber)"; fs = "$($v.FileSystemType)"; health = "$($v.HealthStatus)"; aligned = ([int64]$p.Offset % 4096 -eq 0); freeGb = [math]::Round([int64]$v.SizeRemaining / 1GB, 1); sizeGb = [math]::Round([int64]$v.Size / 1GB, 1); dirty = $false; system = ("$($l):" -eq $env:SystemDrive); damaged = (@(1, 2, 3) -contains [int]$v.CimInstanceProperties['HealthStatus'].Value) }
  if ($o.admin -and $e.fs -eq 'NTFS') { try { $e.dirty = [bool](Get-CimInstance Win32_Volume -Filter "DriveLetter='$($l):'" -ErrorAction Stop).DirtyBitSet } catch {} }
  $o.volumes += $e
}
$cs = Get-CimInstance Win32_ComputerSystem; $os = Get-CimInstance Win32_OperatingSystem; $pf = @(Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue)
$o.pagefile = @{ auto = [bool]$cs.AutomaticManagedPagefile; files = @($pf | ForEach-Object { @{ file = "$($_.Name)"; mb = [int]$_.AllocatedBaseSize; peak = [int]$_.PeakUsage } }); limitGb = [math]::Round([int64]$os.TotalVirtualMemorySize / 1MB, 1); freeGb = [math]::Round([int64]$os.FreeVirtualMemory / 1MB, 1); ramGb = [math]::Round([int64]$cs.TotalPhysicalMemory / 1GB) }
foreach ($g in ${psq(games)}) {
  $i = Get-Item -LiteralPath $g.dir -Force -ErrorAction SilentlyContinue; if (-not $i) { continue }
  $o.games += @{ name = "$($g.name)"; dir = "$($g.dir)"; letter = "$($i.FullName)".Substring(0, 1).ToUpperInvariant(); compressed = [bool]([int]$i.Attributes -band 0x800); cloud = [bool]($env:OneDrive -and "$($i.FullName)".StartsWith("$env:OneDrive\", [StringComparison]::OrdinalIgnoreCase)) }
}
if ($o.admin) {
  $r = Invoke-Native 'fltmc.exe' @('filters')
  foreach ($line in ($r.out -split [string][char]10)) {
    if ($line -notmatch '^(\S+)\s+\d+\s+[\d.]+\s+\d+') { continue }
    $n = $Matches[1]; $co = ''; try { $img = "$((Read-Reg "HKLM\SYSTEM\CurrentControlSet\Services\$n" 'ImagePath').value)" -replace '^\\\?\?\\', '' -replace '^\\SystemRoot', $env:SystemRoot; if ($img -match '^system32') { $img = Join-Path $env:SystemRoot $img }; $co = "$((Get-Item -LiteralPath $img).VersionInfo.CompanyName)".Trim() } catch {}
    if ($co -and $co -notmatch '^Microsoft') { $o.fsFilters += "$n|$co" }
  }
  try { $o.encrypted = @(Get-CimInstance -Namespace 'root\cimv2\Security\MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -ErrorAction Stop | Where-Object { $_.ProtectionStatus -eq 1 } | ForEach-Object { @{ letter = "$($_.DriveLetter)".TrimEnd(':'); method = [int]$_.EncryptionMethod } }) } catch {}
}
$big = $null
foreach ($d in @("$env:SystemRoot\System32\DriverStore\FileRepository", "$env:SystemRoot\WinSxS")) { $big = [IO.Directory]::EnumerateFiles($d, '*', 'AllDirectories') | Where-Object { (New-Object IO.FileInfo $_).Length -gt 80MB } | Select-Object -First 1; if ($big) { break } }
$o.testFile = "$big"
return $o`
}

/** Three seconds of what is running: who uses the processor and graphics card, and who is leaking. */
export const PROCESSES = String.raw`
${ENGINE}
$a = @{}; foreach ($p in @(Get-Process)) { try { $a["$($p.Id)"] = $p.TotalProcessorTime.TotalMilliseconds } catch {} }
$sw = [Diagnostics.Stopwatch]::StartNew(); Start-Sleep -Milliseconds 3000
$gpu = @{}
foreach ($e in @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction SilentlyContinue | Where-Object { $_.UtilizationPercentage -gt 0 })) { if ("$($e.Name)" -match '^pid_(\d+)_') { $gpu[$Matches[1]] += [int]$e.UtilizationPercentage } }
$ms = $sw.Elapsed.TotalMilliseconds; $list = @(); $n = [Environment]::ProcessorCount
foreach ($p in @(Get-Process)) {
  if ($p.Id -le 4 -or $p.ProcessName -match '^(powershell|WmiPrvSE|conhost|Memory Compression)$') { continue }
  $c = 0.0; try { if ($a.ContainsKey("$($p.Id)")) { $c = ($p.TotalProcessorTime.TotalMilliseconds - $a["$($p.Id)"]) / $ms * 100 } } catch {}
  $gdi = 0; $usr = 0; try { $gdi = [TachyonScan]::GuiObjects($p.Handle, 0); $usr = [TachyonScan]::GuiObjects($p.Handle, 1) } catch {}
  $g = [int]$gpu["$($p.Id)"]
  if ($c -ge 15 -or $g -ge 8 -or $p.HandleCount -gt 40000 -or $gdi -gt 7000 -or $usr -gt 7000 -or $p.PrivateMemorySize64 -gt 3GB) { $list += @{ name = "$($p.ProcessName)"; pid = $p.Id; core = [math]::Round($c); gpu = $g; handles = $p.HandleCount; gdi = [int]$gdi; user = [int]$usr; gb = [math]::Round($p.PrivateMemorySize64 / 1GB, 1) } }
}
return @{ cpus = $n; count = @(Get-Process).Count; list = $list }`

/** Adapter, TCP settings, packet size, gateway quality and proxies. */
export const NETWORK = String.raw`
$o = @{ adapters = @(); routes = @(); tcp = @{}; proxy = @{}; filters = @(); gateway = $null; mtu = $null; second = ''; ipv6 = $false; dns = @() }
$pri = Get-PrimaryAdapter
foreach ($a in @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' })) {
  $st = Get-NetAdapterStatistics -Name $a.Name -ErrorAction SilentlyContinue; $ip = Get-NetIPInterface -InterfaceIndex $a.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
  $o.adapters += @{ name = "$($a.Name)"; what = "$($a.InterfaceDescription)"; id = "$($a.PnPDeviceID)"; primary = ($pri -and $a.InterfaceIndex -eq $pri.InterfaceIndex); physical = [bool]$a.HardwareInterface; speed = "$($a.LinkSpeed)"; full = $(if ($null -eq $a.FullDuplex) { $true } else { [bool]$a.FullDuplex }); mtu = [int]$ip.NlMtu; date = "$($a.DriverDate)"; provider = "$($a.DriverProvider)"; rx = [int64]$st.ReceivedUnicastPackets; rxBad = [int64]$st.ReceivedPacketErrors; rxDrop = [int64]$st.ReceivedDiscardedPackets; tx = [int64]$st.SentUnicastPackets; txBad = [int64]$st.OutboundPacketErrors; txDrop = [int64]$st.OutboundDiscardedPackets }
}
$o.routes = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | ForEach-Object { $m = (Get-NetIPInterface -InterfaceIndex $_.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).InterfaceMetric; @{ via = "$($_.NextHop)"; name = "$($_.InterfaceAlias)"; metric = [int]$_.RouteMetric + [int]$m } })
$t = Get-NetTCPSetting -SettingName Internet -ErrorAction SilentlyContinue; $g = Get-NetOffloadGlobalSetting -ErrorAction SilentlyContinue
$ps = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetTcpIPv4Statistics()
$o.tcp = @{ tuning = "$($t.AutoTuningLevelLocal)"; policy = "$($t.AutoTuningLevelGroupPolicy)"; rss = "$($g.ReceiveSideScaling)"; sent = [int64]$ps.SegmentsSent; resent = [int64]$ps.SegmentsResent }
$is = 'HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
$o.proxy = @{ on = ([int](Read-Reg $is 'ProxyEnable').value -eq 1); server = "$((Read-Reg $is 'ProxyServer').value)"; script = "$((Read-Reg $is 'AutoConfigURL').value)" }
if ($pri) {
  $o.filters = @(Get-NetAdapterBinding -Name $pri.Name -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -and "$($_.ComponentID)" -notlike 'ms_*' } | ForEach-Object { "$($_.DisplayName)" })
  $o.dns = @((Get-DnsClientServerAddress -InterfaceIndex $pri.InterfaceIndex -ErrorAction SilentlyContinue).ServerAddresses | Where-Object { $_ } | Select-Object -Unique)
  $o.ipv6 = (@(Get-NetIPAddress -InterfaceIndex $pri.InterfaceIndex -AddressFamily IPv6 -ErrorAction SilentlyContinue | Where-Object { "$($_.IPAddress)" -match '^[23]' }).Count -gt 0)
  $gw = @($o.routes | Where-Object { $_.name -eq $pri.Name -and $_.via -ne '0.0.0.0' } | Sort-Object { $_.metric })[0]
  $ping = New-Object Net.NetworkInformation.Ping
  if ($gw) {
    $times = @(); $lost = 0; [void]$ping.Send($gw.via, 1000)
    for ($i = 0; $i -lt 60; $i++) { $sw = [Diagnostics.Stopwatch]::StartNew(); try { $r = $ping.Send($gw.via, 1000) } catch { $r = $null }; $el = $sw.Elapsed.TotalMilliseconds; if ($r -and "$($r.Status)" -eq 'Success') { $times += [math]::Round($el, 2) } else { $lost++ }; Start-Sleep -Milliseconds 25 }
    $o.gateway = @{ address = $gw.via; times = $times; lost = $lost }
  }
  # Who answers one step past the router: another private address means two routers in a row.
  try { $r = $ping.Send('1.1.1.1', 1000, (New-Object byte[] 32), (New-Object Net.NetworkInformation.PingOptions 2, $true)); if ("$($r.Status)" -eq 'TtlExpired') { $o.second = "$($r.Address)" } } catch {}
  # The biggest packet that reaches the internet in one piece.
  $opt = New-Object Net.NetworkInformation.PingOptions 64, $true
  if ("$((& { try { $ping.Send('1.1.1.1', 1500, (New-Object byte[] 32), $opt).Status } catch { '' } }))" -eq 'Success') {
    $best = 0; foreach ($size in @(1472, 1464, 1452, 1432, 1412, 1392, 1352, 1272)) { $okay = $false; foreach ($try in 1, 2) { try { if ("$($ping.Send('1.1.1.1', 1200, (New-Object byte[] $size), $opt).Status)" -eq 'Success') { $okay = $true; break } } catch {} }; if ($okay) { $best = $size + 28; break } }
    $o.mtu = $best
  }
}
return $o`

export const CORES = String.raw`
${ENGINE}
return @{ lines = [TachyonScan]::Cores(260) }`

export const MEMORY = String.raw`
${ENGINE}
$free = [int64](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB
$mb = [int][math]::Min(2048, [math]::Floor($free * 0.3)); if ($mb -lt 256) { throw 'Not enough free memory to test' }
return @{ line = [TachyonScan]::Memory($mb, 4000); mb = $mb }`

export function driveScript(file: string): string {
  return String.raw`
${ENGINE}
return @{ line = [TachyonScan]::DriveLatency(${psq(file)}, 1500) }`
}

/** Ten seconds of every interrupt and deferred call in Windows, added up per driver. Needs administrator rights. */
export function traceScript(ms: number): string {
  return String.raw`
${ENGINE}
if (-not (Test-Admin)) { throw 'Needs administrator rights' }
$f = Join-Path $env:SystemRoot "Temp\tachyon-latency-$PID.etl"
$lines = [TachyonScan]::LatencyTrace(${Math.trunc(ms)}, $f)
if ("$($lines[0])".StartsWith('err')) { throw "Windows would not start the trace ($("$($lines[0])".Substring(4)))" }
$info = @{}
foreach ($l in $lines) {
  $p = $l -split [char]9; if ($p[0] -ne 'mod') { continue }
  $x = $p[1] -replace '^\\SystemRoot', $env:SystemRoot -replace '^\\\?\?\\', ''
  try { $v = (Get-Item -LiteralPath $x -ErrorAction Stop).VersionInfo; $info[$p[1]] = "$("$($v.CompanyName)".Trim())|$("$($v.FileDescription)".Trim())" } catch {}
}
return @{ lines = $lines; info = $info }`
}
