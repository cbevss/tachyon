// Carries out the repairs the scan offers. Every step first notes what was there, so it can be put back; when one
// step of a repair fails, the ones before it are undone.
import { ps, psq } from '../ps'
import { UNDOABLE, type RepairStep } from './judge'

export interface StoredRepair {
  id: string
  /** The finding it fixed. */
  finding: string
  title: string
  at: number
  steps: RepairStep[]
  /** What each step found before it changed anything. */
  state: unknown[]
  restart?: boolean
}

/** Start-up options that are on or off; bcdedit prints them in Windows' language but takes them in English. */
const BCD_FLAGS = ['onecpu', 'useplatformclock', 'useplatformtick', 'testsigning', 'nointegritychecks', 'debug', 'uselegacyapicmode', 'usefirmwarepcisettings']

const FIND_HOSTS = String.raw`$f = "$env:SystemRoot\System32\drivers\etc\hosts"; $item = Get-Item -LiteralPath $f -Force; if ($item.IsReadOnly) { $item.IsReadOnly = $false }; $lines = @([IO.File]::ReadAllLines($f)); $want = @(LINES)`

/** Type 1, 2 and 8 are drivers: they stop at the next restart and only their registry entry can be changed. */
const SET_START = String.raw`
function Set-Start([string]$n, [int]$to) {
  $k = "HKLM\SYSTEM\CurrentControlSet\Services\$n"; $type = [int](Read-Reg $k 'Type').value
  if (($type -band 0x0B) -or $to -lt 2) { Write-Reg $k 'Start' 'DWord' $to } else { Set-SvcStart $n $to ($to -eq 4) }
}`

/** PowerShell that makes one change and returns what was there before. */
export function stepScript(s: RepairStep): string {
  switch (s.do) {
    case 'reg':
      return `$saved = @(); try { foreach ($w in ${psq(s.wants)}) { $saved += @{ path = $w.path; name = $w.name; prev = (Read-Reg $w.path $w.name) }; if ($null -eq $w.value) { Remove-Reg $w.path $w.name } else { Write-Reg $w.path $w.name $w.kind $w.value } } }
        catch { $e = $_; try { Restore-RegWants @{ items = $saved } } catch {}; throw $e }; return @{ items = $saved }`
    case 'service':
      return `${SET_START}\n$cur = Get-SvcStart ${psq(s.name)}; if ($null -eq $cur) { throw 'This service no longer exists' }; Set-Start ${psq(s.name)} ${s.start}; if ((Get-SvcStart ${psq(s.name)}) -ne ${s.start}) { throw 'Windows would not change this service' }; return @{ start = $cur }`
    case 'bcd':
      return String.raw`$prev = Get-BcdValue ${psq(s.name)}; if ($null -eq $prev) { return @{ value = $null } }
        if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then try again.' }
        Assert-Native 'bcdedit.exe' @('/deletevalue', '{current}', ${psq(s.name)}) | Out-Null
        return @{ value = "$prev" }`
    case 'task':
      return `Disable-ScheduledTask -TaskPath ${psq(s.path)} -TaskName ${psq(s.name)} -ErrorAction Stop | Out-Null; return @{ done = $true }`
    case 'hosts':
      return `${FIND_HOSTS.replace('LINES', () => s.lines.map(psq).join(','))}
        $n = 0; $new = @($lines | ForEach-Object { if ($want -contains $_) { $n++; "# [Tachyon] $_" } else { $_ } }); [IO.File]::WriteAllLines($f, [string[]]$new); try { Clear-DnsClientCache -ErrorAction Stop } catch {}; return @{ count = $n }`
    case 'power':
      return `$sch = Get-TweakScheme; $prev = Get-PowerValue $sch ${psq(s.sub)} ${psq(s.setting)}; if ($null -eq $prev) { throw 'This power plan does not have that setting' }
        Set-PowerValue $sch ${psq(s.sub)} ${psq(s.setting)} ${s.value} $null; if ((Get-ActiveSchemeGuid) -eq $sch) { Invoke-Native 'powercfg.exe' @('/setactive', $sch) | Out-Null }
        return @{ scheme = $sch; ac = [int64]$prev[0] }`
    case 'autotuning':
      return `$prev = "$((Get-NetTCPSetting -SettingName Internet).AutoTuningLevelLocal)"; Assert-Native 'netsh.exe' @('int', 'tcp', 'set', 'global', 'autotuninglevel=normal') | Out-Null; return @{ level = $prev }`
    case 'rss':
      return `$prev = "$((Get-NetOffloadGlobalSetting).ReceiveSideScaling)"; Set-NetOffloadGlobalSetting -ReceiveSideScaling Enabled -ErrorAction Stop; return @{ was = $prev }`
    case 'mtu':
      return `$prev = [int](Get-NetIPInterface -InterfaceAlias ${psq(s.adapter)} -AddressFamily IPv4 -ErrorAction Stop).NlMtu; Assert-Native 'netsh.exe' @('interface', 'ipv4', 'set', 'subinterface', ${psq(s.adapter)}, 'mtu=${s.value}', 'store=persistent') | Out-Null; return @{ mtu = $prev }`
    case 'pagefile':
      return String.raw`$cs = Get-CimInstance Win32_ComputerSystem; $st = @{ auto = [bool]$cs.AutomaticManagedPagefile; files = (Read-Reg 'HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management' 'PagingFiles') }
        Set-CimInstance -InputObject $cs -Property @{ AutomaticManagedPagefile = $true } -ErrorAction Stop; return $st`
    case 'time':
      return String.raw`if ((Get-SvcStart 'W32Time') -eq 4) { Set-Service W32Time -StartupType Manual }
        Start-Service W32Time -ErrorAction Stop
        $r = Invoke-Native 'w32tm.exe' @('/resync', '/force'); if ($r.code -ne 0) { Start-Sleep -Seconds 3; $r = Invoke-Native 'w32tm.exe' @('/resync', '/force') }
        if ($r.code -ne 0) { throw 'Windows could not reach its time server. Check the date in Settings, Time & language.' }; return @{ done = $true }`
    case 'wmi':
      return String.raw`$r = Invoke-Native 'winmgmt.exe' @('/salvagerepository'); if ($r.code -ne 0) { throw "Windows could not repair the database (code $($r.code))" }; return @{ done = $true }`
    case 'counters':
      return String.raw`$ok = $false; foreach ($d in 'System32', 'SysWOW64') { $e = "$env:SystemRoot\$d\lodctr.exe"; if (Test-Path -LiteralPath $e) { for ($i = 0; $i -lt 2; $i++) { if ((Invoke-Native $e @('/R')).code -eq 0) { $ok = $true; break } } } }
        Invoke-Native 'winmgmt.exe' @('/resyncperf') | Out-Null; if (-not $ok) { throw 'Windows could not rebuild the counters' }; return @{ done = $true }`
    case 'device':
      return `$r = Invoke-Native 'pnputil.exe' @('/restart-device', ${psq(s.id)}); if ($r.code -ne 0 -and $r.code -ne 3010) { throw 'Windows could not restart this device' }
        Start-Sleep -Seconds 2; $p = (Get-PnpDevice -InstanceId ${psq(s.id)} -ErrorAction SilentlyContinue); if ($p -and "$($p.Status)" -ne 'OK') { throw 'The device was restarted but still reports the same problem' }; return @{ done = $true }`
    case 'scandisk':
      // The quick repair first, then the thorough one, and a last look whether it helped.
      return `$l = ${psq(s.letter)}; if ("$($l):" -eq $env:SystemDrive) { throw 'Windows repairs the drive it runs from during a restart. Restart your PC.' }
        $r = Invoke-DriveRepair $l 'Scan'; if ($r -eq 'busy') { throw 'Windows is already busy with this drive. Try again in a few minutes.' }; $did = @($r)
        # A repair needs the drive to itself for a moment, and a virus scanner alone can get in the way: so not one try, but three.
        $failed = $false
        foreach ($how in 'SpotFix', 'OfflineScanAndFix', 'OfflineScanAndFix') {
          if ($r -ne 'damaged' -and -not (Get-CimInstance Win32_Volume -Filter "DriveLetter='$($l):'").DirtyBitSet) { break }
          if ($failed) { Start-Sleep -Seconds 5 }
          try { $did += "$how $(Invoke-DriveRepair $l $how)"; $failed = $false } catch { $did += "$how failed"; $failed = $true }
          $r = Invoke-DriveRepair $l 'Scan'
        }
        if ($r -ne 'ok' -and $r -ne 'fixed') { throw $(if ($failed) { "Windows could not get drive $($l): to itself. Close everything that uses it, then try again." } else { 'Windows could not repair this drive. Copy the files you care about to another drive.' }) }; return @{ result = $did }`
    case 'path':
      return `$r = Read-Reg ${psq(s.key)} 'Path'; if (-not $r.exists) { throw 'Windows has no Path variable here' }
        $add = @(${psq(s.add)}); $drop = @(${psq(s.remove)} | Where-Object { -not (Test-Path -LiteralPath ([Environment]::ExpandEnvironmentVariables($_.Trim().Trim('"')))) })
        $parts = @("$($r.value)" -split ';'); $new = (@($add) + @($parts | Where-Object { $drop -notcontains $_ })) -join ';'
        Write-Reg ${psq(s.key)} 'Path' $(if ($add.Count) { 'ExpandString' } else { $r.kind }) $new
        return @{ kind = $r.kind; before = "$($r.value)"; after = $new; gone = @($parts | Where-Object { $drop -contains $_ }) }`
  }
}

/** PowerShell that puts back what a step changed, given its saved state in $State. */
export function undoScript(s: RepairStep): string | null {
  switch (s.do) {
    case 'reg':
      return 'Restore-RegWants $State'
    case 'service':
      return `${SET_START}\nSet-Start ${psq(s.name)} ([int]$State.start)`
    case 'bcd':
      return `if ($null -ne $State.value) { if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then try again.' }; Assert-Native 'bcdedit.exe' @('/set', '{current}', ${psq(s.name)}, ${BCD_FLAGS.includes(s.name) ? "'yes'" : '"$($State.value)"'}) | Out-Null }`
    case 'task':
      return `Enable-ScheduledTask -TaskPath ${psq(s.path)} -TaskName ${psq(s.name)} -ErrorAction Stop | Out-Null`
    case 'hosts':
      return `${FIND_HOSTS.replace('LINES', () => s.lines.map(psq).join(','))}
        $new = @($lines | ForEach-Object { $l = $_; if ($l.StartsWith('# [Tachyon] ') -and $want -contains $l.Substring(12)) { $l.Substring(12) } else { $l } }); [IO.File]::WriteAllLines($f, [string[]]$new); try { Clear-DnsClientCache -ErrorAction Stop } catch {}`
    case 'power':
      return `if ((Get-SchemeGuids) -contains "$($State.scheme)") { Set-PowerValue "$($State.scheme)" ${psq(s.sub)} ${psq(s.setting)} ([uint32]$State.ac) $null; if ((Get-ActiveSchemeGuid) -eq "$($State.scheme)") { Assert-Native 'powercfg.exe' @('/setactive', "$($State.scheme)") | Out-Null } }`
    case 'autotuning':
      return `Assert-Native 'netsh.exe' @('int', 'tcp', 'set', 'global', "autotuninglevel=$("$($State.level)".ToLowerInvariant())") | Out-Null`
    case 'rss':
      return `Set-NetOffloadGlobalSetting -ReceiveSideScaling "$($State.was)" -ErrorAction Stop`
    case 'mtu':
      return `Assert-Native 'netsh.exe' @('interface', 'ipv4', 'set', 'subinterface', ${psq(s.adapter)}, "mtu=$([int]$State.mtu)", 'store=persistent') | Out-Null`
    case 'pagefile':
      return String.raw`$cs = Get-CimInstance Win32_ComputerSystem; if ([bool]$cs.AutomaticManagedPagefile -ne [bool]$State.auto) { Set-CimInstance -InputObject $cs -Property @{ AutomaticManagedPagefile = [bool]$State.auto } -ErrorAction Stop }
        Restore-Reg 'HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management' 'PagingFiles' $State.files`
    case 'path':
      return `$r = Read-Reg ${psq(s.key)} 'Path'
        if ("$($r.value)" -ceq "$($State.after)") { Write-Reg ${psq(s.key)} 'Path' $State.kind $State.before; return }
        # Something else changed Path since, such as an installer: only take back what this repair did.
        $add = @(${psq(s.add)}); $parts = @("$($r.value)" -split ';' | Where-Object { $add -notcontains $_ }); foreach ($g in @($State.gone)) { if ($g -and $parts -notcontains $g) { $parts += $g } }
        Write-Reg ${psq(s.key)} 'Path' $(if ($r.exists) { $r.kind } else { $State.kind }) ($parts -join ';')`
    default:
      return null
  }
}

const undoOne = (step: RepairStep, state: unknown): Promise<unknown> => {
  const code = undoScript(step)
  return code ? ps.run(`$State = ${psq(state)}\n${code}`, 120_000) : Promise.resolve()
}

export async function runRepair(steps: RepairStep[]): Promise<unknown[]> {
  const state: unknown[] = []
  for (const step of steps) {
    try {
      state.push(await ps.run(stepScript(step), 600_000))
    } catch (e) {
      for (let i = state.length - 1; i >= 0; i--) await undoOne(steps[i], state[i]).catch(() => undefined)
      throw e
    }
  }
  return state
}

export async function undoRepair(r: Pick<StoredRepair, 'steps' | 'state'>): Promise<void> {
  if (!r.steps.every((s) => UNDOABLE.includes(s.do))) throw new Error('This fix cannot be undone')
  for (let i = r.steps.length - 1; i >= 0; i--) await undoOne(r.steps[i], r.state[i])
}
