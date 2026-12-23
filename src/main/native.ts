// Direct Win32 / NT calls through koffi. Everything here is synchronous and cheap.
import koffi from 'koffi'

type Handle = bigint | null

const isWin = process.platform === 'win32'

const kernel32 = isWin ? koffi.load('kernel32.dll') : null
const ntdll = isWin ? koffi.load('ntdll.dll') : null
const user32 = isWin ? koffi.load('user32.dll') : null
const advapi32 = isWin ? koffi.load('advapi32.dll') : null
const psapi = isWin ? koffi.load('psapi.dll') : null
const shell32 = isWin ? koffi.load('shell32.dll') : null
const gdi32 = isWin ? koffi.load('gdi32.dll') : null

koffi.alias('HANDLE', 'void *')
koffi.alias('HWND', 'void *')
koffi.alias('DWORD', 'uint32_t')
koffi.alias('BOOL', 'int')

const PROCESSENTRY32W = koffi.struct('PROCESSENTRY32W', {
  dwSize: 'uint32_t',
  cntUsage: 'uint32_t',
  th32ProcessID: 'uint32_t',
  th32DefaultHeapID: 'uintptr_t',
  th32ModuleID: 'uint32_t',
  cntThreads: 'uint32_t',
  th32ParentProcessID: 'uint32_t',
  pcPriClassBase: 'int32_t',
  dwFlags: 'uint32_t',
  szExeFile: koffi.array('char16_t', 260, 'String')
})

const LUID = koffi.struct('LUID', { LowPart: 'uint32_t', HighPart: 'int32_t' })
const TOKEN_PRIVILEGES = koffi.struct('TOKEN_PRIVILEGES', {
  PrivilegeCount: 'uint32_t',
  Luid: LUID,
  Attributes: 'uint32_t'
})

const EnumWindowsProc = koffi.proto('int __stdcall EnumWindowsProc(HWND hwnd, intptr_t lParam)')

const f = isWin
  ? {
      CreateToolhelp32Snapshot: kernel32!.func('HANDLE __stdcall CreateToolhelp32Snapshot(DWORD dwFlags, DWORD pid)'),
      Process32FirstW: kernel32!.func('BOOL __stdcall Process32FirstW(HANDLE h, _Inout_ PROCESSENTRY32W *pe)'),
      Process32NextW: kernel32!.func('BOOL __stdcall Process32NextW(HANDLE h, _Inout_ PROCESSENTRY32W *pe)'),
      OpenProcess: kernel32!.func('HANDLE __stdcall OpenProcess(DWORD access, BOOL inherit, DWORD pid)'),
      CloseHandle: kernel32!.func('BOOL __stdcall CloseHandle(HANDLE h)'),
      QueryFullProcessImageNameW: kernel32!.func(
        'BOOL __stdcall QueryFullProcessImageNameW(HANDLE h, DWORD flags, _Out_ char16_t *buf, _Inout_ DWORD *size)'
      ),
      SetPriorityClass: kernel32!.func('BOOL __stdcall SetPriorityClass(HANDLE h, DWORD cls)'),
      GetPriorityClass: kernel32!.func('DWORD __stdcall GetPriorityClass(HANDLE h)'),
      TerminateProcess: kernel32!.func('BOOL __stdcall TerminateProcess(HANDLE h, uint32_t code)'),
      ProcessIdToSessionId: kernel32!.func('BOOL __stdcall ProcessIdToSessionId(DWORD pid, _Out_ DWORD *session)'),
      GetCurrentProcess: kernel32!.func('HANDLE __stdcall GetCurrentProcess()'),
      NtSuspendProcess: ntdll!.func('long __stdcall NtSuspendProcess(HANDLE h)'),
      NtResumeProcess: ntdll!.func('long __stdcall NtResumeProcess(HANDLE h)'),
      NtSetTimerResolution: ntdll!.func('long __stdcall NtSetTimerResolution(uint32_t desired, uint8_t set, _Out_ uint32_t *current)'),
      NtQueryTimerResolution: ntdll!.func(
        'long __stdcall NtQueryTimerResolution(_Out_ uint32_t *coarsest, _Out_ uint32_t *finest, _Out_ uint32_t *current)'
      ),
      NtSetSystemInformation: ntdll!.func('long __stdcall NtSetSystemInformation(int cls, uint32_t *info, uint32_t len)'),
      NtQuerySystemInformation: ntdll!.func(
        'long __stdcall NtQuerySystemInformation(int cls, _Out_ uint8_t *info, uint32_t len, _Out_ uint32_t *retLen)'
      ),
      SystemParametersInfoW: user32!.func('BOOL __stdcall SystemParametersInfoW(uint32_t action, uint32_t uiParam, _Inout_ int32_t *pv, uint32_t winIni)'),
      EnumWindows: user32!.func('BOOL __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)'),
      IsWindowVisible: user32!.func('BOOL __stdcall IsWindowVisible(HWND h)'),
      GetWindowThreadProcessId: user32!.func('DWORD __stdcall GetWindowThreadProcessId(HWND h, _Out_ DWORD *pid)'),
      GetWindowTextLengthW: user32!.func('int __stdcall GetWindowTextLengthW(HWND h)'),
      GetForegroundWindow: user32!.func('HWND __stdcall GetForegroundWindow()'),
      OpenProcessToken: advapi32!.func('BOOL __stdcall OpenProcessToken(HANDLE h, DWORD access, _Out_ HANDLE *token)'),
      LookupPrivilegeValueW: advapi32!.func('BOOL __stdcall LookupPrivilegeValueW(const char16_t *system, const char16_t *name, _Out_ LUID *luid)'),
      AdjustTokenPrivileges: advapi32!.func(
        'BOOL __stdcall AdjustTokenPrivileges(HANDLE token, BOOL disableAll, TOKEN_PRIVILEGES *state, DWORD len, void *prev, void *retLen)'
      ),
      EmptyWorkingSet: psapi!.func('BOOL __stdcall EmptyWorkingSet(HANDLE h)'),
      SetProcessInformation: kernel32!.func('BOOL __stdcall SetProcessInformation(HANDLE h, int cls, uint32_t *info, DWORD size)'),
      GetSystemCpuSetInformation: kernel32!.func('BOOL __stdcall GetSystemCpuSetInformation(uint8_t *info, uint32_t len, _Out_ uint32_t *returned, HANDLE process, uint32_t flags)'),
      SetProcessDefaultCpuSets: kernel32!.func('BOOL __stdcall SetProcessDefaultCpuSets(HANDLE h, uint32_t *ids, uint32_t count)'),
      SetThreadExecutionState: kernel32!.func('uint32_t __stdcall SetThreadExecutionState(uint32_t flags)')
    }
  : null

const TH32CS_SNAPPROCESS = 0x2
const PROCESS_TERMINATE = 0x0001
const PROCESS_SET_QUOTA = 0x0100
const PROCESS_SET_INFORMATION = 0x0200
const PROCESS_QUERY_INFORMATION = 0x0400
const PROCESS_SUSPEND_RESUME = 0x0800
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
const PROCESS_SET_LIMITED_INFORMATION = 0x2000
const INVALID_HANDLE = 0xffffffffffffffffn

export const PRIORITY = {
  idle: 0x40,
  belowNormal: 0x4000,
  normal: 0x20,
  aboveNormal: 0x8000,
  high: 0x80
} as const

export interface ProcEntry {
  pid: number
  ppid: number
  exe: string
}

function valid(h: Handle): h is bigint {
  return h !== null && h !== 0n && h !== INVALID_HANDLE
}

function withProcess<T>(pid: number, access: number, fn: (h: bigint) => T): T | undefined {
  if (!f) return undefined
  const h = f.OpenProcess(access, 0, pid) as Handle
  if (!valid(h)) return undefined
  try {
    return fn(h)
  } finally {
    f.CloseHandle(h)
  }
}

export function listProcesses(): ProcEntry[] {
  if (!f) return []
  const snap = f.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) as Handle
  if (!valid(snap)) return []
  const out: ProcEntry[] = []
  try {
    const pe: Record<string, unknown> = { dwSize: koffi.sizeof(PROCESSENTRY32W) }
    let ok = f.Process32FirstW(snap, pe)
    while (ok) {
      out.push({ pid: pe.th32ProcessID as number, ppid: pe.th32ParentProcessID as number, exe: String(pe.szExeFile) })
      ok = f.Process32NextW(snap, pe)
    }
  } finally {
    f.CloseHandle(snap)
  }
  return out
}

export function processPath(pid: number): string | undefined {
  return withProcess(pid, PROCESS_QUERY_LIMITED_INFORMATION, (h) => {
    const buf = Buffer.alloc(32768 * 2)
    const size = [32768]
    if (!f!.QueryFullProcessImageNameW(h, 0, buf, size)) return undefined
    return buf.toString('utf16le', 0, size[0] * 2)
  })
}

export function sessionOf(pid: number): number | undefined {
  if (!f) return undefined
  const s = [0]
  return f.ProcessIdToSessionId(pid, s) ? s[0] : undefined
}

export function suspendProcess(pid: number): boolean {
  return withProcess(pid, PROCESS_SUSPEND_RESUME, (h) => f!.NtSuspendProcess(h) === 0) ?? false
}

export function resumeProcess(pid: number): boolean {
  return withProcess(pid, PROCESS_SUSPEND_RESUME, (h) => f!.NtResumeProcess(h) === 0) ?? false
}

export function terminateProcess(pid: number): boolean {
  return withProcess(pid, PROCESS_TERMINATE, (h) => !!f!.TerminateProcess(h, 0)) ?? false
}

export function getPriority(pid: number): number | undefined {
  return withProcess(pid, PROCESS_QUERY_LIMITED_INFORMATION, (h) => (f!.GetPriorityClass(h) as number) || undefined)
}

export function setPriority(pid: number, cls: number): boolean {
  return withProcess(pid, PROCESS_SET_INFORMATION, (h) => !!f!.SetPriorityClass(h, cls)) ?? false
}

/** Pids that own a visible, titled top-level window. */
/** Windows efficiency mode (EcoQoS): the process runs at lower clocks and, on hybrid processors, on the efficiency cores. Off hands the decision back to Windows. */
export function setEfficiencyMode(pid: number, on: boolean): boolean {
  // PROCESS_POWER_THROTTLING_STATE { Version = 1, ControlMask, StateMask }, where bit 1 is execution speed.
  return withProcess(pid, PROCESS_SET_INFORMATION, (h) => !!f!.SetProcessInformation(h, 4, on ? [1, 1, 1] : [1, 0, 0], 12)) ?? false
}

/** CPU set ids of the fastest cores on a processor with two kinds of cores. undefined when every core is the same kind. */
export function performanceCpuSets(): number[] | undefined {
  if (!f) return undefined
  const buf = Buffer.alloc(32 * 1024)
  const got = [0]
  if (!f.GetSystemCpuSetInformation(buf, buf.length, got, null, 0)) return undefined
  // SYSTEM_CPU_SET_INFORMATION: Size at 0, Type at 4, Id at 8, EfficiencyClass at 18.
  const sets: { id: number; eff: number }[] = []
  for (let o = 0; o + 20 <= got[0]; ) {
    const size = buf.readUInt32LE(o)
    if (size < 20) break
    if (buf.readUInt32LE(o + 4) === 0) sets.push({ id: buf.readUInt32LE(o + 8), eff: buf.readUInt8(o + 18) })
    o += size
  }
  if (!sets.length) return undefined
  const max = Math.max(...sets.map((s) => s.eff))
  if (sets.every((s) => s.eff === max)) return undefined
  return sets.filter((s) => s.eff === max).map((s) => s.id)
}

/** Sets the cores a process's threads prefer. null clears the preference. Windows can still use other cores when these are full. */
export function setCpuSets(pid: number, ids: number[] | null): boolean {
  return withProcess(pid, PROCESS_SET_LIMITED_INFORMATION, (h) => !!f!.SetProcessDefaultCpuSets(h, ids && ids.length ? ids : null, ids?.length ?? 0)) ?? false
}

/** Keeps the PC and the display from sleeping until called with false. Tied to this process: it ends if Tachyon does. */
export function keepAwake(on: boolean): void {
  // ES_CONTINUOUS, plus ES_SYSTEM_REQUIRED and ES_DISPLAY_REQUIRED.
  f?.SetThreadExecutionState(on ? 0x80000003 : 0x80000000)
}

export function windowedPids(): Set<number> {
  const pids = new Set<number>()
  if (!f) return pids
  const cb = koffi.register((hwnd: bigint) => {
    if (f.IsWindowVisible(hwnd) && f.GetWindowTextLengthW(hwnd) > 0) {
      const pid = [0]
      f.GetWindowThreadProcessId(hwnd, pid)
      if (pid[0]) pids.add(pid[0])
    }
    return 1
  }, koffi.pointer(EnumWindowsProc))
  try {
    f.EnumWindows(cb, 0)
  } finally {
    koffi.unregister(cb)
  }
  return pids
}

export function foregroundPid(): number | undefined {
  if (!f) return undefined
  const hwnd = f.GetForegroundWindow() as Handle
  if (!valid(hwnd)) return undefined
  const pid = [0]
  f.GetWindowThreadProcessId(hwnd, pid)
  return pid[0] || undefined
}

/* ---------------- Timer resolution ---------------- */

export interface TimerRes {
  coarsestMs: number
  finestMs: number
  currentMs: number
}

export function queryTimerResolution(): TimerRes | undefined {
  if (!f) return undefined
  const a = [0]
  const b = [0]
  const c = [0]
  if (f.NtQueryTimerResolution(a, b, c) !== 0) return undefined
  return { coarsestMs: a[0] / 10_000, finestMs: b[0] / 10_000, currentMs: c[0] / 10_000 }
}

let timerHeld = false
/** Requests the finest timer resolution (usually 0.5 ms) for as long as Tachyon holds it. */
export function holdTimerResolution(on: boolean): number | undefined {
  if (!f) return undefined
  const q = queryTimerResolution()
  if (!q) return undefined
  if (on === timerHeld) return queryTimerResolution()?.currentMs
  const cur = [0]
  f.NtSetTimerResolution(Math.round(q.finestMs * 10_000), on ? 1 : 0, cur)
  timerHeld = on
  return cur[0] / 10_000
}

export function isTimerHeld(): boolean {
  return timerHeld
}

/* ---------------- Memory ---------------- */

const SystemMemoryListInformation = 80
const MemoryEmptyWorkingSets = 2
const MemoryPurgeStandbyList = 4
const MemoryPurgeLowPriorityStandbyList = 5

const enabledPrivs = new Set<string>()
export function enablePrivilege(name: string): boolean {
  if (!f) return false
  if (enabledPrivs.has(name)) return true
  const tok: Handle[] = [null]
  const TOKEN_ADJUST_PRIVILEGES = 0x20
  const TOKEN_QUERY = 0x8
  if (!f.OpenProcessToken(f.GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, tok)) return false
  const token = tok[0]
  if (!valid(token)) return false
  try {
    const luid: Record<string, number> = {}
    if (!f.LookupPrivilegeValueW(null, name, luid)) return false
    const tp = { PrivilegeCount: 1, Luid: luid, Attributes: 2 }
    const ok = !!f.AdjustTokenPrivileges(token, 0, tp, 0, null, null)
    // AdjustTokenPrivileges succeeds even when the privilege is missing; only count it as on when elevated.
    if (ok) enabledPrivs.add(name)
    return ok
  } finally {
    f.CloseHandle(token)
  }
}

function memoryCommand(cmd: number): boolean {
  if (!f) return false
  enablePrivilege('SeProfileSingleProcessPrivilege')
  enablePrivilege('SeIncreaseQuotaPrivilege')
  return f.NtSetSystemInformation(SystemMemoryListInformation, [cmd], 4) === 0
}

export function purgeStandbyList(lowPriorityOnly = false): boolean {
  return memoryCommand(lowPriorityOnly ? MemoryPurgeLowPriorityStandbyList : MemoryPurgeStandbyList)
}

export function emptyAllWorkingSets(): boolean {
  return memoryCommand(MemoryEmptyWorkingSets)
}

export function trimProcessWorkingSet(pid: number): boolean {
  return withProcess(pid, PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION, (h) => !!f!.EmptyWorkingSet(h)) ?? false
}

export interface MemoryLists {
  standbyBytes: number
  freeBytes: number
  modifiedBytes: number
}

/** Standby/free/modified list sizes. Needs elevation; returns undefined otherwise. */
export function memoryLists(): MemoryLists | undefined {
  if (!f) return undefined
  enablePrivilege('SeProfileSingleProcessPrivilege')
  // SYSTEM_MEMORY_LIST_INFORMATION: 5 ULONG_PTR, PageCountByPriority[8], RepurposedPagesByPriority[8], ModifiedPageCountPageFile
  const size = 8 * (5 + 8 + 8 + 1)
  const buf = Buffer.alloc(size)
  const ret = [0]
  if (f.NtQuerySystemInformation(SystemMemoryListInformation, buf, size, ret) !== 0) return undefined
  const page = 4096
  const q = (i: number): number => Number(buf.readBigUInt64LE(i * 8))
  let standby = 0
  for (let i = 0; i < 8; i++) standby += q(5 + i)
  return { freeBytes: (q(0) + q(1)) * page, modifiedBytes: q(2) * page, standbyBytes: standby * page }
}

/* ---------------- Input ---------------- */

const SPI_SETMOUSE = 0x0004
const SPIF_UPDATEINIFILE = 0x01
const SPIF_SENDCHANGE = 0x02

/** Applies mouse acceleration immediately (the registry change alone needs a sign-out). */
export function setMouseAcceleration(on: boolean): void {
  if (!f) return
  try {
    f.SystemParametersInfoW(SPI_SETMOUSE, 0, on ? [6, 10, 1] : [0, 0, 0], SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)
  } catch {
    /* best effort */
  }
}

/* ---------------- elevation ---------------- */

const elev = isWin
  ? {
      IsUserAnAdmin: shell32!.func('BOOL __stdcall IsUserAnAdmin()'),
      ShellExecuteW: shell32!.func(
        'intptr_t __stdcall ShellExecuteW(HWND hwnd, const char16_t *op, const char16_t *file, const char16_t *params, const char16_t *dir, int show)'
      )
    }
  : null

/** True when this process runs with an elevated administrator token. */
export function isElevated(): boolean {
  return elev ? elev.IsUserAnAdmin() !== 0 : true
}

/** Starts a copy of this program through the UAC prompt. False if the user declined or it failed. */
export function relaunchElevated(exe: string, args: string[]): boolean {
  if (!elev) return false
  const params = args.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ')
  return Number(elev.ShellExecuteW(null, 'runas', exe, params || null, null, 1)) > 32
}

/* ---------------- Graphics card sensors ---------------- */
// The same numbers Task Manager shows, read from the graphics kernel, so they work for every brand of card.

const D3DKMT_QUERYADAPTERINFO = koffi.struct('D3DKMT_QUERYADAPTERINFO', { hAdapter: 'uint32_t', Type: 'uint32_t', pData: 'void *', Size: 'uint32_t' })
const D3DKMTEnumAdapters = gdi32?.func('int32_t __stdcall D3DKMTEnumAdapters(void *p)')
const D3DKMTQueryAdapterInfo = gdi32?.func('int32_t __stdcall D3DKMTQueryAdapterInfo(D3DKMT_QUERYADAPTERINFO *p)')
const D3DKMTCloseAdapter = gdi32?.func('int32_t __stdcall D3DKMTCloseAdapter(void *p)')
void D3DKMT_QUERYADAPTERINFO

export interface GpuSensor {
  name: string
  tempC: number
  fanRpm: number
}

export function gpuSensors(): GpuSensor[] {
  if (!D3DKMTEnumAdapters || !D3DKMTQueryAdapterInfo || !D3DKMTCloseAdapter) return []
  const out: GpuSensor[] = []
  try {
    const list = Buffer.alloc(4 + 16 * 20)
    if (D3DKMTEnumAdapters(list) !== 0) return []
    const n = Math.min(16, list.readUInt32LE(0))
    for (let i = 0; i < n; i++) {
      const h = list.readUInt32LE(4 + i * 20)
      const name = Buffer.alloc(2080)
      const perf = Buffer.alloc(64)
      const okName = D3DKMTQueryAdapterInfo({ hAdapter: h, Type: 8, pData: name, Size: name.length }) === 0
      const okPerf = D3DKMTQueryAdapterInfo({ hAdapter: h, Type: 62, pData: perf, Size: perf.length }) === 0
      const close = Buffer.alloc(4)
      close.writeUInt32LE(h)
      D3DKMTCloseAdapter(close)
      const tempC = perf.readUInt32LE(56) / 10
      if (okName && okPerf && tempC > 0 && tempC < 150) out.push({ name: name.toString('utf16le').split('\0')[0].trim(), tempC, fanRpm: perf.readUInt32LE(48) })
    }
  } catch {
    return []
  }
  // A card with a spinning fan is the one doing the work; then the hotter one.
  return out.sort((a, b) => Number(b.fanRpm > 0) - Number(a.fanRpm > 0) || b.tempC - a.tempC)
}
