// PowerShell helpers loaded once into every host. Tweak scripts build on these.
export const PRELUDE = String.raw`
function Get-RootKey([string]$hive) {
  switch ($hive.ToUpperInvariant()) {
    'HKLM' { return [Microsoft.Win32.Registry]::LocalMachine }
    'HKCU' { return [Microsoft.Win32.Registry]::CurrentUser }
    'HKU'  { return [Microsoft.Win32.Registry]::Users }
    'HKCR' { return [Microsoft.Win32.Registry]::ClassesRoot }
    default { throw "Unknown hive $hive" }
  }
}

# The highest part of a path that does not exist yet: writing there creates everything from it downwards.
function Get-MissingKey([string]$hive, [string]$sub) {
  $missing = $sub
  while (($i = $missing.LastIndexOf('\')) -gt 0) {
    $up = $missing.Substring(0, $i)
    try { $key = (Get-RootKey $hive).OpenSubKey($up, $false) } catch { break }
    if ($null -ne $key) { $key.Close(); break }
    $missing = $up
  }
  return "$hive\$missing"
}

# Returns @{ exists; kind; value } for a registry value. Binary values are hex strings. When the whole key is
# missing, made says from where on it would have to be created, so an undo can take it away again.
function Read-Reg([string]$path, [string]$name) {
  $hive, $sub = $path -split '\\', 2
  $key = (Get-RootKey $hive).OpenSubKey($sub, $false)
  if ($null -eq $key) { return @{ exists = $false; made = (Get-MissingKey $hive $sub) } }
  try {
    if ($key.GetValueNames() -notcontains $name) { return @{ exists = $false } }
    $kind = $key.GetValueKind($name).ToString()
    $v = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    switch ($kind) {
      'DWord'  { $v = [uint32]([int64]$v -band 0xFFFFFFFFL) }
      'QWord'  { $v = [uint64]$v }
      'Binary' { $v = ([BitConverter]::ToString([byte[]]$v)) -replace '-', '' }
      'MultiString' { $v = @($v) }
    }
    return @{ exists = $true; kind = $kind; value = $v }
  } finally { $key.Close() }
}

function Write-Reg([string]$path, [string]$name, [string]$kind, $value) {
  $hive, $sub = $path -split '\\', 2
  $key = (Get-RootKey $hive).CreateSubKey($sub, $true)
  if ($null -eq $key) { throw "Cannot open $path" }
  try {
    switch ($kind) {
      'DWord'  { $key.SetValue($name, [BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]$value), 0), [Microsoft.Win32.RegistryValueKind]::DWord) }
      'QWord'  { $key.SetValue($name, [BitConverter]::ToInt64([BitConverter]::GetBytes([uint64]$value), 0), [Microsoft.Win32.RegistryValueKind]::QWord) }
      'String' { $key.SetValue($name, [string]$value, [Microsoft.Win32.RegistryValueKind]::String) }
      'ExpandString' { $key.SetValue($name, [string]$value, [Microsoft.Win32.RegistryValueKind]::ExpandString) }
      'MultiString' { $key.SetValue($name, [string[]]@($value), [Microsoft.Win32.RegistryValueKind]::MultiString) }
      'Binary' {
        $hex = [string]$value
        $bytes = New-Object byte[] ($hex.Length / 2)
        for ($i = 0; $i -lt $bytes.Length; $i++) { $bytes[$i] = [Convert]::ToByte($hex.Substring($i * 2, 2), 16) }
        $key.SetValue($name, $bytes, [Microsoft.Win32.RegistryValueKind]::Binary)
      }
      default { throw "Unsupported kind $kind" }
    }
  } finally { $key.Close() }
}

function Remove-Reg([string]$path, [string]$name) {
  $hive, $sub = $path -split '\\', 2
  $key = (Get-RootKey $hive).OpenSubKey($sub, $true)
  if ($null -eq $key) { return }
  try { $key.DeleteValue($name, $false) } finally { $key.Close() }
}

# Takes away the keys a change created, from $path up to $top, as long as nothing is stored in them.
function Remove-EmptyKeys([string]$path, [string]$top) {
  $hive, $sub = $path -split '\\', 2
  $root = Get-RootKey $hive
  while ("$hive\$sub" -eq $top -or "$hive\$sub".StartsWith("$top\", [StringComparison]::OrdinalIgnoreCase)) {
    $key = $root.OpenSubKey($sub, $false)
    if ($null -ne $key) {
      $used = $key.ValueCount + $key.SubKeyCount
      $key.Close()
      if ($used) { return }
      $root.DeleteSubKey($sub, $false)
    }
    $i = $sub.LastIndexOf('\')
    if ($i -le 0) { return }
    $sub = $sub.Substring(0, $i)
  }
}

# Undoing several values goes from the last to the first: the first one knows which keys had to be created.
function Restore-Reg([string]$path, [string]$name, $saved) {
  if ($null -eq $saved -or -not $saved.exists) {
    Remove-Reg $path $name
    # An empty key does nothing, so failing to remove one is no reason to call the undo failed.
    if ($saved.made) { try { Remove-EmptyKeys $path $saved.made } catch {} }
  }
  else { Write-Reg $path $name $saved.kind $saved.value }
}

function Test-RegEq([string]$path, [string]$name, $want) {
  $r = Read-Reg $path $name
  if (-not $r.exists) { return $false }
  return ([string]$r.value) -eq ([string]$want)
}

function Get-SubKeyNames([string]$path) {
  $hive, $sub = $path -split '\\', 2
  $key = (Get-RootKey $hive).OpenSubKey($sub, $false)
  if ($null -eq $key) { return @() }
  try { return @($key.GetSubKeyNames()) } finally { $key.Close() }
}

# Runs a native command without letting stderr trip ErrorActionPreference=Stop.
function Invoke-Native([string]$file, [string[]]$argv) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = & $file @argv 2>&1 | ForEach-Object { "$_" }
    return [pscustomobject]@{ code = $LASTEXITCODE; out = ($out -join [string][char]10) }
  } finally { $ErrorActionPreference = $prev }
}

# Checks or repairs the file system of a drive: 'Scan', 'SpotFix' or 'OfflineScanAndFix'. Says ok, fixed, damaged or busy.
# Repair-Volume does the same but fails on result 14, which its own list of names leaves out.
function Invoke-DriveRepair([string]$letter, [string]$how) {
  $r = Get-Volume -DriveLetter $letter -ErrorAction Stop | Invoke-CimMethod -MethodName Repair -Arguments @{ $how = $true } -ErrorAction Stop
  if ($r.ReturnValue -ne 0) { throw "Windows could not check drive $($letter): (code $($r.ReturnValue))" }
  $code = [int]$r.Output
  if (@(0, 4, 15) -contains $code) { return 'ok' }
  if (@(1, 2, 5, 16) -contains $code) { return 'fixed' }
  if (@(8, 9, 10, 11, 12) -contains $code) { return 'busy' }
  return 'damaged'
}

function Assert-Native([string]$file, [string[]]$argv) {
  $r = Invoke-Native $file $argv
  if ($r.code -ne 0) { throw "$file $($argv -join ' ') failed ($($r.code)): $($r.out)" }
  return $r.out
}

# --- Lists of registry "wants": @{ path; name; kind; value }, where a $null value means "not there" ---
function Test-RegWants($wants) {
  foreach ($w in @($wants)) {
    $r = Read-Reg $w.path $w.name
    if ($null -eq $w.value) { if ($r.exists) { return $false } }
    elseif (-not $r.exists -or ([string]$r.value) -ne ([string]$w.value)) { return $false }
  }
  return $true
}
function Set-RegWants($wants) {
  $saved = @()
  foreach ($w in @($wants)) {
    $saved += @{ path = $w.path; name = $w.name; prev = (Read-Reg $w.path $w.name) }
    if ($null -eq $w.value) { Remove-Reg $w.path $w.name } else { Write-Reg $w.path $w.name $w.kind $w.value }
  }
  return @{ items = $saved }
}
function Restore-RegWants($state) {
  if ($null -eq $state) { return }
  $items = @($state.items)
  for ($n = $items.Count - 1; $n -ge 0; $n--) { Restore-Reg $items[$n].path $items[$n].name $items[$n].prev }
}
# The switch Task Manager's Startup tab flips, for an app that registered itself under Run. Nothing when it has not.
function Get-StartupWant([string]$name) {
  if (-not (Read-Reg 'HKCU\Software\Microsoft\Windows\CurrentVersion\Run' $name).exists) { return @() }
  $p = 'HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
  $cur = Read-Reg $p $name
  $v = '030000000000000000000000'
  # Already off (an odd first byte), whoever did it: keep the value as it is.
  if ($cur.exists -and "$($cur.kind)" -eq 'Binary' -and ([string]$cur.value).Length -ge 2 -and ([Convert]::ToInt32(([string]$cur.value).Substring(0, 2), 16) % 2) -eq 1) { $v = [string]$cur.value }
  return @(@{ path = $p; name = $name; kind = 'Binary'; value = $v })
}
# Which graphics chip Windows gives an app on PCs with two: 1 power saving, 2 high performance.
function Get-GpuWant([string]$exe, [int]$pref) {
  if (-not $exe -or -not (Test-Path -LiteralPath $exe)) { return @() }
  return @(@{ path = 'HKCU\Software\Microsoft\DirectX\UserGpuPreferences'; name = $exe; kind = 'String'; value = "GpuPreference=$pref;" })
}

# --- Services ---
function Get-SvcStart([string]$name) {
  $r = Read-Reg "HKLM\SYSTEM\CurrentControlSet\Services\$name" 'Start'
  if (-not $r.exists) { return $null }
  return [int]$r.value
}
function Set-SvcStart([string]$name, [int]$start, [bool]$stop) {
  if ($null -eq (Get-SvcStart $name)) { return }
  $mode = switch ($start) { 2 { 'Automatic' } 3 { 'Manual' } 4 { 'Disabled' } default { 'Manual' } }
  try { Set-Service -Name $name -StartupType $mode -ErrorAction Stop }
  catch { Write-Reg "HKLM\SYSTEM\CurrentControlSet\Services\$name" 'Start' 'DWord' $start }
  if ($stop) { Stop-Service -Name $name -Force -ErrorAction SilentlyContinue }
  elseif ($start -eq 2) { Start-Service -Name $name -ErrorAction SilentlyContinue }
}

# --- Power plans ---
function Get-ActiveSchemeGuid {
  $o = Assert-Native 'powercfg.exe' @('/getactivescheme')
  if ($o -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') { return $Matches[1].ToLowerInvariant() }
  throw 'Could not read the active power plan'
}
function Get-SchemeGuids {
  $o = Assert-Native 'powercfg.exe' @('/list')
  return @([regex]::Matches($o, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}') | ForEach-Object { $_.Value.ToLowerInvariant() })
}
# The power plan the user keeps. While Game Mode has switched to a faster plan, that is the plan
# from before the game, so changes are read from and written to the right one.
function Get-TweakScheme {
  $r = Read-Reg 'HKCU\Software\Tachyon' 'GameModePrevPlan'
  if ($r.exists -and $r.value) {
    # The marker only counts while the Tachyon that wrote it is still running. A copy that crashed
    # or was removed mid-game leaves it behind, and power changes would land on a plan nobody uses.
    $o = Read-Reg 'HKCU\Software\Tachyon' 'GameModeOwner'
    $alive = $false
    if ($o.exists -and $o.value) {
      $p = Get-Process -Id ([int]$o.value) -ErrorAction SilentlyContinue
      $alive = ($null -ne $p -and "$($p.ProcessName)" -match '^(Tachyon|electron)$')
    }
    if ($alive) {
      $g = ([string]$r.value).ToLowerInvariant()
      if ((Get-SchemeGuids) -contains $g) { return $g }
    } else {
      try { Remove-Reg 'HKCU\Software\Tachyon' 'GameModePrevPlan'; Remove-Reg 'HKCU\Software\Tachyon' 'GameModeOwner' } catch {}
    }
  }
  return (Get-ActiveSchemeGuid)
}
# Returns @(ac, dc) for a power setting in a scheme, or $null when the setting is missing.
function Get-PowerValue([string]$scheme, [string]$sub, [string]$setting) {
  # /qh also lists settings Windows hides (core parking, for one); /query is the fallback.
  foreach ($verb in @('/qh', '/query')) {
    $r = Invoke-Native 'powercfg.exe' @($verb, $scheme, $sub, $setting)
    if ($r.code -ne 0 -or $r.out -notmatch 'Current AC') { continue }
    $hex = @([regex]::Matches($r.out, '0x[0-9a-fA-F]{8}') | ForEach-Object { [Convert]::ToUInt32($_.Value.Substring(2), 16) })
    if ($hex.Count -ge 2) { return @($hex[$hex.Count - 2], $hex[$hex.Count - 1]) }
  }
  return $null
}
function Set-PowerValue([string]$scheme, [string]$sub, [string]$setting, [uint32]$ac, $dc) {
  Assert-Native 'powercfg.exe' @('/setacvalueindex', $scheme, $sub, $setting, "$ac") | Out-Null
  if ($null -ne $dc) { Assert-Native 'powercfg.exe' @('/setdcvalueindex', $scheme, $sub, $setting, "$dc") | Out-Null }
}

# --- Network adapters ---
# The physical adapter Windows sends internet traffic through: the one holding the default route
# with the lowest metric. When a VPN or virtual switch owns the route, the physical adapter behind
# it is picked instead, preferring a cable over Wi-Fi.
function Get-PrimaryAdapter {
  $phys = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up')
  if ($phys.Count -eq 0) { return $null }
  $routes = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | ForEach-Object {
    $ifm = (Get-NetIPInterface -InterfaceIndex $_.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).InterfaceMetric
    [pscustomobject]@{ index = $_.InterfaceIndex; metric = [int]$_.RouteMetric + [int]$ifm }
  } | Sort-Object metric)
  foreach ($r in $routes) {
    $m = $phys | Where-Object { $_.InterfaceIndex -eq $r.index } | Select-Object -First 1
    if ($m) { return $m }
  }
  $eth = $phys | Where-Object { "$($_.PhysicalMediaType)" -match '802\.3' } | Select-Object -First 1
  if ($eth) { return $eth }
  return $phys[0]
}

# 'ethernet', 'wifi', 'other' or 'none' for the primary adapter.
function Get-ConnectionType {
  $p = Get-PrimaryAdapter
  if (-not $p) { return 'none' }
  $m = "$($p.PhysicalMediaType)"
  if ($m -match '802\.11') { return 'wifi' }
  if ($m -match '802\.3') { return 'ethernet' }
  return 'other'
}

# Signal, channel and rates of the connected Wi-Fi network, read from netsh. Fields Windows
# words differently in other languages come back empty.
function Get-WifiInfo {
  $r = Invoke-Native 'netsh.exe' @('wlan', 'show', 'interfaces')
  if ($r.code -ne 0) { return $null }
  $o = @{}
  foreach ($line in ($r.out -split [string][char]10)) {
    if ($line -match '^\s*SSID\s*:\s*(.+?)\s*$') { $o.ssid = $Matches[1] }
    elseif ($line -match '^\s*Signal\s*:\s*(\d+)\s*%') { $o.signal = [int]$Matches[1] }
    elseif ($line -match '^\s*Channel\s*:\s*(\d+)') { $o.channel = [int]$Matches[1] }
    elseif ($line -match '^\s*Radio type\s*:\s*(.+?)\s*$') { $o.radio = $Matches[1] }
    elseif ($line -match '^\s*Band\s*:\s*(.+?)\s*$') { $o.band = $Matches[1] }
    elseif ($line -match '^\s*Receive rate \(Mbps\)\s*:\s*([\d.]+)') { $o.rx = [double]$Matches[1] }
    elseif ($line -match '^\s*Transmit rate \(Mbps\)\s*:\s*([\d.]+)') { $o.tx = [double]$Matches[1] }
  }
  return $o
}

# Restarts an adapter so its driver reloads changed settings, then waits (up to ~20 s) for it to
# reconnect, so status checks right after see the connection again.
function Restart-AdapterAndWait([string]$name) {
  Restart-NetAdapter -Name $name -ErrorAction SilentlyContinue
  for ($t = 0; $t -lt 40; $t++) {
    Start-Sleep -Milliseconds 500
    $n = Get-NetAdapter -Name $name -ErrorAction SilentlyContinue
    if (-not $n) { return }
    if ($n.Status -eq 'Up' -and (Get-NetRoute -DestinationPrefix '0.0.0.0/0' -InterfaceIndex $n.InterfaceIndex -ErrorAction SilentlyContinue)) { return }
  }
}

# What the connection page shows: the primary adapter and, on Wi-Fi, its signal and band.
function Get-ConnectionInfo {
  $a = Get-PrimaryAdapter
  if (-not $a) { return @{ type = 'none'; name = ''; description = ''; linkSpeed = '' } }
  $m = "$($a.PhysicalMediaType)"
  $t = 'other'
  if ($m -match '802\.11') { $t = 'wifi' } elseif ($m -match '802\.3') { $t = 'ethernet' }
  $o = @{ type = $t; name = [string]$a.Name; description = [string]$a.InterfaceDescription; linkSpeed = [string]$a.LinkSpeed }
  if ($t -eq 'wifi') {
    $w = Get-WifiInfo
    if ($w) {
      if ($w.ssid) { $o.ssid = $w.ssid }
      if ($null -ne $w.signal) { $o.signal = $w.signal }
      if ($null -ne $w.channel) { $o.channel = $w.channel }
      if ($w.band) { $o.band = $w.band }
      if ($w.radio) { $o.radio = $w.radio }
      if ($null -ne $w.rx) { $o.rxMbps = $w.rx }
      if ($null -ne $w.tx) { $o.txMbps = $w.tx }
    }
  }
  return $o
}

# Wi-Fi driver settings that trade latency for battery or roaming, matched by display name because
# every vendor uses its own keywords. Returns the properties found on the adapter, each with the
# value Tachyon wants (the first valid value matching one of the preferences, in order).
function Get-WifiTuning($adapter) {
  $rules = @(
    @{ name = 'Roaming Aggressiveness|Roaming Sensitivity|Roam Tendency'; want = @('Lowest', '^1\.', 'Low', 'Disable') },
    @{ name = 'MIMO Power Sav'; want = @('No SMPS', 'Disable', 'Off') },
    @{ name = 'Packet Coalescing'; want = @('Disable', 'Off') },
    @{ name = 'U-?APSD'; want = @('Disable', 'Off') },
    @{ name = '^(Wi-?Fi |WLAN |Wireless )?Power Sav(ing|e) Mode|^Power Saving$'; want = @('Disable', 'Off', 'Max.*Perf') },
    @{ name = 'Preferred Band|Band Preference'; want = @('Prefer 5', '5 ?GHz') }
  )
  $out = @()
  $props = @(Get-NetAdapterAdvancedProperty -Name $adapter.Name -ErrorAction SilentlyContinue)
  foreach ($rule in $rules) {
    $p = $props | Where-Object { $_.DisplayName -match $rule.name } | Select-Object -First 1
    if (-not $p) { continue }
    $dv = @($p.ValidDisplayValues); $rv = @($p.ValidRegistryValues)
    if ($dv.Count -eq 0 -or $dv.Count -ne $rv.Count) { continue }
    $pick = -1
    foreach ($w in $rule.want) {
      for ($i = 0; $i -lt $dv.Count; $i++) { if ($dv[$i] -match $w) { $pick = $i; break } }
      if ($pick -ge 0) { break }
    }
    if ($pick -lt 0) { continue }
    $out += ,@{ adapter = $adapter.Name; key = $p.RegistryKeyword; current = "$($p.RegistryValue)"; want = "$($rv[$pick])"; label = "$($p.DisplayName): $($dv[$pick])" }
  }
  # Callers wrap this in @(), so the items are returned one by one.
  return $out
}

# "Allow the computer to turn off this device" for a network adapter lives in PnPCapabilities on the
# adapter's driver key (0x10 = no power management, 0x08 = no wake). Takes effect after a restart.
function Get-AdapterDriverKey($adapter) {
  $id = "$($adapter.PnPDeviceID)"
  if (-not $id) { return $null }
  $drv = (Get-ItemProperty -LiteralPath "HKLM:\SYSTEM\CurrentControlSet\Enum\$id" -Name Driver -ErrorAction SilentlyContinue).Driver
  if (-not $drv) { return $null }
  return "HKLM:\SYSTEM\CurrentControlSet\Control\Class\$drv"
}
function Test-AdapterMaySleep($adapter) {
  $k = Get-AdapterDriverKey $adapter
  if (-not $k) { return $false }
  $v = (Get-ItemProperty -LiteralPath $k -Name PnPCapabilities -ErrorAction SilentlyContinue).PnPCapabilities
  return -not ($null -ne $v -and ([uint32]$v -band 0x10))
}

# "Allow the computer to turn off this device" switches for USB hubs and devices, input devices
# and Bluetooth radios.
function Get-UsbPowerDevices {
  return @(Get-CimInstance -Namespace 'root\wmi' -ClassName MSPower_DeviceEnable -ErrorAction SilentlyContinue | Where-Object { "$($_.InstanceName)" -match '^(USB|HID|BTH)' })
}

# Scheduled tasks behind background compatibility scans, CEIP uploads and other housekeeping
# that wakes up on its own and keeps a core or the disk busy. Missing tasks are skipped.
function Get-TachyonTasks {
  $list = @(
    @('\Microsoft\Windows\Application Experience\', 'Microsoft Compatibility Appraiser'),
    @('\Microsoft\Windows\Application Experience\', 'Microsoft Compatibility Appraiser Exp'),
    @('\Microsoft\Windows\Application Experience\', 'ProgramDataUpdater'),
    @('\Microsoft\Windows\Application Experience\', 'MareBackup'),
    @('\Microsoft\Windows\Customer Experience Improvement Program\', 'Consolidator'),
    @('\Microsoft\Windows\Customer Experience Improvement Program\', 'UsbCeip'),
    @('\Microsoft\Windows\Autochk\', 'Proxy'),
    @('\Microsoft\Windows\DiskDiagnostic\', 'Microsoft-Windows-DiskDiagnosticDataCollector'),
    @('\Microsoft\Windows\Feedback\Siuf\', 'DmClient'),
    @('\Microsoft\Windows\Feedback\Siuf\', 'DmClientOnScenarioDownload'),
    @('\Microsoft\Windows\Maps\', 'MapsUpdateTask'),
    @('\Microsoft\Windows\Maps\', 'MapsToastTask'),
    @('\Microsoft\Windows\Windows Error Reporting\', 'QueueReporting')
  )
  Get-TaskList $list
}

# The scheduled tasks in a list of @(folder, name) pairs that exist on this PC, as @{ TaskPath; TaskName; State }.
# Get-ScheduledTask goes through every task on the PC to find one; this opens just the ones asked for.
function Get-TaskList($list) {
  try { $svc = New-Object -ComObject Schedule.Service; $svc.Connect() } catch { return }
  foreach ($i in @($list)) {
    $dir = ([string]$i[0]).TrimEnd('\'); if (-not $dir) { $dir = '\' }
    try { $t = $svc.GetFolder($dir).GetTask([string]$i[1]) } catch { continue }
    $state = switch ([int]$t.State) { 1 { 'Disabled' } 2 { 'Queued' } 3 { 'Ready' } 4 { 'Running' } default { 'Unknown' } }
    [pscustomobject]@{ TaskPath = [string]$i[0]; TaskName = [string]$i[1]; State = $state }
  }
}

# Registry paths of the StorPort settings of every disk Windows drives through its storage stack.
function Get-StorPortKeys {
  $root = 'HKLM:\SYSTEM\CurrentControlSet\Enum\SCSI'
  if (-not (Test-Path $root)) { return }
  foreach ($dev in @(Get-ChildItem $root -ErrorAction SilentlyContinue)) {
    if ($dev.PSChildName -notlike 'Disk*') { continue }
    foreach ($inst in @(Get-ChildItem $dev.PSPath -ErrorAction SilentlyContinue)) {
      $p = Join-Path $inst.PSPath 'Device Parameters\StorPort'
      if (Test-Path $p) { "HKLM\SYSTEM\CurrentControlSet\Enum\SCSI\$($dev.PSChildName)\$($inst.PSChildName)\Device Parameters\StorPort" }
    }
  }
}

# Devices that may wake the PC now. Read against the list of devices that can, so the localized "NONE" line drops out.
function Get-WakeArmed {
  $can = @(& powercfg.exe /devicequery wake_programmable 2>$null | ForEach-Object { "$_".Trim() } | Where-Object { $_ })
  return @(& powercfg.exe /devicequery wake_armed 2>$null | ForEach-Object { "$_".Trim() } | Where-Object { $_ -and $can -contains $_ })
}

# Present PCI devices of the given kinds: 'gpu', 'usb' (host controllers) or 'net' (network adapters).
function Get-IrqDevices([string[]]$kinds) {
  $map = @{ gpu = 'Display'; usb = 'USB'; net = 'Net' }
  $out = @()
  foreach ($k in $kinds) { $out += @(Get-PnpDevice -Class $map[$k] -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like 'PCI\*' }) }
  return $out
}
function Get-IrqKey($d) { return "HKLM\SYSTEM\CurrentControlSet\Enum\$($d.InstanceId)\Device Parameters\Interrupt Management" }

# Power saving values carried by the USB devices plugged in now. Each is @{ path; name; kind; value }.
function Get-UsbIdleValues {
  $out = @()
  foreach ($d in @(Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like 'USB\*' })) {
    $p = "HKLM\SYSTEM\CurrentControlSet\Enum\$($d.InstanceId)\Device Parameters"
    foreach ($n in @('EnhancedPowerManagementEnabled', 'SelectiveSuspendEnabled', 'AllowIdleIrpInD3', 'DeviceSelectiveSuspended', 'SelectiveSuspendOn')) {
      $r = Read-Reg $p $n
      if ($r.exists -and ($r.kind -eq 'DWord' -or $r.kind -eq 'Binary')) { $out += @{ path = $p; name = $n; kind = $r.kind; value = $r.value } }
    }
  }
  return $out
}

# Idle power-down timers of the sound drivers. Zero means the device never powers down.
function Get-AudioIdleValues {
  $base = 'HKLM\SYSTEM\CurrentControlSet\Control\Class\{4d36e96c-e325-11ce-bfc1-08002be10318}'
  $out = @()
  foreach ($k in @(Get-SubKeyNames $base)) {
    if ($k -notmatch '^\d{4}$') { continue }
    $p = "$base\$k\PowerSettings"
    foreach ($n in @('ConservationIdleTime', 'PerformanceIdleTime')) {
      $r = Read-Reg $p $n
      if ($r.exists -and ($r.kind -eq 'DWord' -or $r.kind -eq 'Binary')) { $out += @{ path = $p; name = $n; kind = $r.kind; value = $r.value } }
    }
  }
  return $out
}

# Boot-time trace sessions Tachyon may stop, limited to the ones this PC has.
function Get-AutologgerKeys {
  $base = 'HKLM\SYSTEM\CurrentControlSet\Control\WMI\Autologger'
  $out = @()
  foreach ($n in @('SQMLogger', 'ReadyBoot', 'CloudExperienceHostOobe', 'Cellcore', 'LwtNetLog')) {
    if ((Read-Reg "$base\$n" 'Start').exists) { $out += "$base\$n" }
  }
  return $out
}

# Whether a part of Windows (a file under System32) still contains a setting's name. Tweak guides outlive the settings
# they describe: a value this build of Windows never looks for does nothing.
function Test-WindowsReads([string]$file, [string]$name) {
  if ($null -eq $script:WindowsText) { $script:WindowsText = @{} }
  if (-not $script:WindowsText.ContainsKey($file)) {
    try { $script:WindowsText[$file] = [Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes("$env:SystemRoot\System32\$file")) } catch { $script:WindowsText[$file] = $null }
  }
  $t = $script:WindowsText[$file]
  if ($null -eq $t) { return $true }
  $wide = [Text.Encoding]::GetEncoding(28591).GetString([Text.Encoding]::Unicode.GetBytes($name))
  return ($t.IndexOf($wide, [StringComparison]::Ordinal) -ge 0 -or $t.IndexOf($name, [StringComparison]::Ordinal) -ge 0)
}

function Test-Admin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Secure Boot locks some boot options (nx, for one); bcdedit refuses to change them while it is on.
function Test-SecureBootOn {
  try { return [bool](Confirm-SecureBootUEFI -ErrorAction Stop) } catch { return $false }
}
function Test-BitLockerOn {
  try {
    $v = Get-CimInstance -Namespace 'root\cimv2\Security\MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -Filter "DriveLetter='$($env:SystemDrive)'" -ErrorAction Stop
    return ($v.ProtectionStatus -eq 1)
  } catch { return $false }
}

function Get-BcdValue([string]$name) {
  $r = Invoke-Native 'bcdedit.exe' @('/enum', '{current}')
  if ($r.code -ne 0) { throw "bcdedit failed: $($r.out)" }
  foreach ($line in ($r.out -split [string][char]10)) {
    if ($line -match ('^\s*' + [regex]::Escape($name) + '\s+(\S+)')) { return $Matches[1] }
  }
  return $null
}

# --- Windows features (the parts Windows can switch on and off, such as .NET 3.5 or Hyper-V) ---
# Name -> on or off, read in one go and kept until the next status check asks for a fresh list. The first read after
# a start can take half a minute, later ones half a second. Get-WindowsOptionalFeature needs up to 90 s every time.
$global:TachyonFeatures = $null
function Get-FeatureList {
  if ($null -eq $global:TachyonFeatures) {
    $l = @{}
    foreach ($f in @(Get-CimInstance Win32_OptionalFeature -ErrorAction Stop)) { $l["$($f.Name)"] = ([int]$f.InstallState -eq 1) }
    if ($l.Count -eq 0) { throw 'Windows did not say which features it has.' }
    $global:TachyonFeatures = $l
  }
  return $global:TachyonFeatures
}
function Test-Features([string[]]$names, [bool]$on) {
  $l = Get-FeatureList
  $here = @($names | Where-Object { $l.ContainsKey($_) })
  return ($here.Count -gt 0 -and @($here | Where-Object { [bool]$l[$_] -ne $on }).Count -eq 0)
}
# Recall is not in that list. The package it belongs to notes 1 for on, 0 for off and 65536 for taken out.
# While a restart is pending that note is behind, so then Windows is asked itself, which needs administrator rights.
# Returns nothing when this Windows has no Recall.
function Get-RecallState {
  $cbs = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing')
  if ($null -eq $cbs) { return }
  $k = $cbs.OpenSubKey('Packages')
  if ($null -eq $k) { return }
  $found = @(foreach ($n in $k.GetSubKeyNames()) {
    if ($n -notlike 'UserExperience-Recall-Package~*') { continue }
    $u = $k.OpenSubKey("$n\Updates")
    if ($null -eq $u -or $null -eq $u.GetValue('Recall')) { continue }
    # 112: installed. Older ones stay listed next to it.
    if ([int]$k.OpenSubKey($n).GetValue('CurrentState') -eq 112) { @{ version = [version]($n -split '~')[-1]; value = [int]$u.GetValue('Recall') } }
  })
  if ($found.Count -eq 0) { return }
  $value = ($found | Sort-Object { $_.version } | Select-Object -Last 1).value
  $clear = $value -eq 1 -or $value -eq 0 -or $value -eq 65536
  if ($clear -and ($null -eq $cbs.OpenSubKey('RebootPending') -or -not (Test-Admin))) { return ($value -eq 1) }
  return ("$((Get-WindowsOptionalFeature -Online -FeatureName Recall -ErrorAction Stop).State)" -match '^Enable')
}
function Set-OneFeature([string]$name, [bool]$on, [bool]$forGood) {
  if ($on) { $r = Invoke-Native 'dism.exe' @('/Online', '/Enable-Feature', "/FeatureName:$name", '/All', '/NoRestart', '/Quiet') }
  else { $r = Invoke-Native 'dism.exe' (@('/Online', '/Disable-Feature', "/FeatureName:$name", '/NoRestart', '/Quiet') + @($(if ($forGood) { '/Remove' }))) }
  $global:TachyonFeatures = $null
  # 3010: done, and a restart finishes it.
  if ($r.code -eq 0 -or $r.code -eq 3010) { return }
  $code = '0x{0:X8}' -f $r.code
  if ($on) { throw "Windows could not add $name ($code). It downloads this from Windows Update, so check your internet connection and that Windows Update is not turned off." }
  throw "Windows could not remove $name ($code)."
}
# Switches features and returns how each one was. A failure halfway puts the finished ones back.
function Switch-Features([string[]]$names, [bool]$on) {
  $global:TachyonFeatures = $null
  $l = Get-FeatureList
  $was = @()
  try {
    foreach ($n in $names) {
      if (-not $l.ContainsKey($n)) { continue }
      if ([bool]$l[$n] -ne $on) { Set-OneFeature $n $on }
      $was += @{ name = $n; on = [bool]$l[$n] }
    }
  } catch {
    foreach ($w in $was) { if ($w.on -ne $on) { try { Set-OneFeature $w.name $w.on } catch {} } }
    throw
  }
  return @{ items = $was }
}
# Undoes Switch-Features. With nothing to go back to (they were all like this already), off still has to mean off.
function Undo-Features($state, [string[]]$names, [bool]$on) {
  $global:TachyonFeatures = $null
  $l = Get-FeatureList
  $had = @()
  if ($null -ne $state) { $had = @(@($state.items) | Where-Object { $_ -and [bool]$_.on -eq $on } | ForEach-Object { [string]$_.name }) }
  if (@($names | Where-Object { $had -notcontains $_ -and $l.ContainsKey($_) }).Count -eq 0) { $had = @() }
  # Taking a feature away takes the parts under it along, so the list is read again each time.
  foreach ($n in $names) {
    $l = Get-FeatureList
    if ($had -contains $n -or -not $l.ContainsKey($n) -or [bool]$l[$n] -ne $on) { continue }
    Set-OneFeature $n (-not $on)
  }
}

# --- Pages hidden in Settings: one value holds them all, as "hide:home;aicomponents" ---
$global:TachyonPages = 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\Explorer'
function Get-HiddenPages {
  $v = [string](Read-Reg $global:TachyonPages 'SettingsPageVisibility').value
  if ($v -notmatch '^\s*hide:') { return }
  return @(($v -replace '^\s*hide:', '') -split ';' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}
function Set-PageHidden([string]$page, [bool]$hide) {
  $v = [string](Read-Reg $global:TachyonPages 'SettingsPageVisibility').value
  if ($v -match '^\s*showonly:') { throw 'Another program or your organization already decides which Settings pages are shown.' }
  $pages = @(Get-HiddenPages | Where-Object { $_ -ne $page })
  if ($hide) { $pages += $page }
  if ($pages.Count -gt 0) { Write-Reg $global:TachyonPages 'SettingsPageVisibility' 'String' ('hide:' + ($pages -join ';')) }
  else { Remove-Reg $global:TachyonPages 'SettingsPageVisibility' }
}

# --- "Nobody may do this here": a deny entry for everyone on one file or folder ---
function Get-DenyRules($acl, [int]$rights) {
  return @($acl.GetAccessRules($true, $false, [System.Security.Principal.SecurityIdentifier]) | Where-Object { "$($_.AccessControlType)" -eq 'Deny' -and $_.IdentityReference.Value -eq 'S-1-1-0' -and [int]$_.FileSystemRights -eq $rights })
}
function Test-Denied([string]$path, [int]$rights) {
  try { return (@(Get-DenyRules (Get-Item -LiteralPath $path -Force -ErrorAction Stop).GetAccessControl('Access') $rights).Count -gt 0) } catch { return $false }
}
function Set-Denied([string]$path, [int]$rights, [bool]$on, [string]$inherit = 'None') {
  $item = Get-Item -LiteralPath $path -Force -ErrorAction Stop
  $acl = $item.GetAccessControl('Access')
  $old = @(Get-DenyRules $acl $rights)
  if ($on) {
    if ($old.Count -gt 0) { return }
    $everyone = New-Object System.Security.Principal.SecurityIdentifier 'S-1-1-0'
    if ($item.PSIsContainer) { $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($everyone, [System.Security.AccessControl.FileSystemRights]$rights, [System.Security.AccessControl.InheritanceFlags]$inherit, [System.Security.AccessControl.PropagationFlags]::None, [System.Security.AccessControl.AccessControlType]::Deny) }
    else { $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($everyone, [System.Security.AccessControl.FileSystemRights]$rights, [System.Security.AccessControl.AccessControlType]::Deny) }
    $acl.AddAccessRule($rule)
  } else {
    if ($old.Count -eq 0) { return }
    foreach ($r in $old) { $acl.RemoveAccessRuleSpecific($r) }
  }
  $item.SetAccessControl($acl)
}

# The scheduled tasks behind Windows Update, as task objects with their folder.
function Get-UpdateTasks {
  try { $svc = New-Object -ComObject Schedule.Service; $svc.Connect() } catch { return }
  foreach ($dir in @('\Microsoft\Windows\InstallService', '\Microsoft\Windows\UpdateOrchestrator', '\Microsoft\Windows\UpdateAssistant', '\Microsoft\Windows\WaaSMedic', '\Microsoft\Windows\WindowsUpdate', '\Microsoft\WindowsUpdate')) {
    try { $list = $svc.GetFolder($dir).GetTasks(1) } catch { continue }
    foreach ($t in @($list)) { [pscustomobject]@{ path = $dir; name = [string]$t.Name; task = $t } }
  }
}

# Deletes files (and then empty folders) under $dir. Returns bytes freed. Locked files are skipped.
function Clear-Folder([string]$dir, [double]$minAgeHours = 0) {
  if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { return [int64]0 }
  $freed = [int64]0
  $cut = (Get-Date).AddHours(-$minAgeHours)
  Get-ChildItem -LiteralPath $dir -Force -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.FullName -like '*\tachyon\*') { return }
    if ($minAgeHours -gt 0 -and $_.LastWriteTime -gt $cut) { return }
    $len = $_.Length
    try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop; $freed += $len } catch {}
  }
  Get-ChildItem -LiteralPath $dir -Force -Recurse -Directory -ErrorAction SilentlyContinue |
    Sort-Object { $_.FullName.Length } -Descending |
    ForEach-Object { try { if (-not (Get-ChildItem -LiteralPath $_.FullName -Force -ErrorAction Stop | Select-Object -First 1)) { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop } } catch {} }
  return $freed
}

function Get-FolderSize([string]$dir) {
  if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { return [int64]0 }
  $s = (Get-ChildItem -LiteralPath $dir -Force -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
  if ($null -eq $s) { return [int64]0 }
  return [int64]$s
}
`
