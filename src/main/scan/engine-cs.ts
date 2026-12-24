// The compiled half of the system check. Reading devices, USB ports, display links and pool tags
// straight from Windows takes milliseconds here and tens of seconds through PowerShell cmdlets, and
// the measurements (interrupt trace, stalls, per-core maths, memory, drive latency) need real threads
// and raw timers. C# 5, because Windows PowerShell compiles it with the .NET Framework compiler.

const SOURCE = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static unsafe class TachyonScan {
  const char T = '\t';

  /* ---------------- Devices ---------------- */

  [StructLayout(LayoutKind.Sequential)] struct PROPKEY { public Guid g; public uint pid; public PROPKEY(string s, uint p) { g = new Guid(s); pid = p; } }
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_ID_List_SizeW(out uint len, string filter, uint flags);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_ID_ListW(string filter, char[] buf, uint len, uint flags);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Locate_DevNodeW(out uint dev, string id, uint flags);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_DevNode_PropertyW(uint dev, ref PROPKEY key, out uint type, byte[] buf, ref uint size, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_Parent(out uint parent, uint dev, uint flags);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_IDW(uint dev, StringBuilder buf, uint len, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_First_Log_Conf(out IntPtr conf, uint dev, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_Next_Res_Des(out IntPtr next, IntPtr cur, uint forRes, out uint resType, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_Res_Des_Data_Size(out uint size, IntPtr res, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_Res_Des_Data(IntPtr res, byte[] buf, uint len, uint flags);
  [DllImport("cfgmgr32.dll")] static extern int CM_Free_Res_Des_Handle(IntPtr res);
  [DllImport("cfgmgr32.dll")] static extern int CM_Free_Log_Conf_Handle(IntPtr conf);

  const string DEV = "a45c254e-df1c-4efd-8020-67d146a850e0";
  const string DRV = "a8b865dd-2e3d-4094-ad97-e593a70c75d6";
  const string PCI = "3ab22e31-8264-4b4e-9af5-a8d2d8e33e62";
  static PROPKEY kName = new PROPKEY(DEV, 14), kDesc = new PROPKEY(DEV, 2), kService = new PROPKEY(DEV, 6), kClass = new PROPKEY(DEV, 9);
  static PROPKEY kProblem = new PROPKEY("4340a6c5-93fa-4706-972c-7b648008a5a7", 3), kBusDesc = new PROPKEY("540b947e-8b40-45bc-a8a2-6a0b894cbda2", 4);
  static PROPKEY kDrvDate = new PROPKEY(DRV, 2), kDrvVer = new PROPKEY(DRV, 3), kDrvProv = new PROPKEY(DRV, 9);
  static PROPKEY kCurSpeed = new PROPKEY(PCI, 9), kCurWidth = new PROPKEY(PCI, 10), kMaxSpeed = new PROPKEY(PCI, 11), kMaxWidth = new PROPKEY(PCI, 12), kIntSupport = new PROPKEY(PCI, 14);

  static byte[] Prop(uint dev, PROPKEY key) {
    byte[] b = new byte[2048]; uint size = 2048, type;
    if (CM_Get_DevNode_PropertyW(dev, ref key, out type, b, ref size, 0) != 0) return null;
    byte[] r = new byte[size]; Array.Copy(b, r, (int)size); return r;
  }
  static string PropS(uint dev, PROPKEY key) { byte[] b = Prop(dev, key); return b == null ? "" : Clean(Encoding.Unicode.GetString(b)); }
  static uint PropU(uint dev, PROPKEY key) { byte[] b = Prop(dev, key); return b == null || b.Length < 4 ? 0 : BitConverter.ToUInt32(b, 0); }
  static string Clean(string s) { int z = s.IndexOf('\0'); if (z >= 0) s = s.Substring(0, z); return s.Replace(T, ' ').Trim(); }

  // Interrupt lines Windows gave a device. Message-signaled ones are negative.
  static string Irqs(uint dev) {
    IntPtr conf; List<string> o = new List<string>();
    if (CM_Get_First_Log_Conf(out conf, dev, 2) != 0) return "";
    IntPtr cur = conf; bool first = true;
    while (true) {
      IntPtr next; uint type, size;
      if (CM_Get_Next_Res_Des(out next, cur, 0, out type, 0) != 0) break;
      if (!first) CM_Free_Res_Des_Handle(cur);
      first = false; cur = next;
      if (type != 4 || CM_Get_Res_Des_Data_Size(out size, cur, 0) != 0 || size < 16) continue;
      byte[] b = new byte[size];
      if (CM_Get_Res_Des_Data(cur, b, size, 0) == 0) o.Add(BitConverter.ToInt32(b, 12).ToString());
    }
    if (!first) CM_Free_Res_Des_Handle(cur);
    CM_Free_Log_Conf_Handle(conf);
    return string.Join(",", o.ToArray());
  }

  // One line per device that is present: id, name, class, service, problem code, parent id, driver date, driver version,
  // driver provider, PCIe speed and width now, PCIe speed and width at most, interrupt support, interrupt lines.
  public static string[] Devices() {
    uint len; List<string> o = new List<string>();
    if (CM_Get_Device_ID_List_SizeW(out len, null, 0x100) != 0) return new string[0];
    char[] buf = new char[len];
    if (CM_Get_Device_ID_ListW(null, buf, len, 0x100) != 0) return new string[0];
    foreach (string id in new string(buf).Split(new char[] { '\0' }, StringSplitOptions.RemoveEmptyEntries)) {
      uint dev, par;
      if (CM_Locate_DevNodeW(out dev, id, 0) != 0) continue;
      string name = PropS(dev, kName); if (name == "") name = PropS(dev, kDesc);
      string bus = id.StartsWith("USB") ? PropS(dev, kBusDesc) : "";
      string parent = "";
      if (CM_Get_Parent(out par, dev, 0) == 0) { StringBuilder sb = new StringBuilder(400); if (CM_Get_Device_IDW(par, sb, 400, 0) == 0) parent = sb.ToString(); }
      string date = ""; byte[] d = Prop(dev, kDrvDate);
      if (d != null && d.Length == 8) { try { date = DateTime.FromFileTimeUtc(BitConverter.ToInt64(d, 0)).ToString("yyyy-MM-dd"); } catch {} }
      bool pci = id.StartsWith("PCI");
      o.Add(string.Join("\t", new string[] {
        id, name, PropS(dev, kClass), PropS(dev, kService), PropU(dev, kProblem).ToString(), parent, date, PropS(dev, kDrvVer), PropS(dev, kDrvProv),
        pci ? PropU(dev, kCurSpeed).ToString() : "0", pci ? PropU(dev, kCurWidth).ToString() : "0",
        pci ? PropU(dev, kMaxSpeed).ToString() : "0", pci ? PropU(dev, kMaxWidth).ToString() : "0",
        pci ? PropU(dev, kIntSupport).ToString() : "0", pci ? Irqs(dev) : "", bus }));
    }
    return o.ToArray();
  }

  /* ---------------- USB ports ---------------- */

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool DeviceIoControl(IntPtr h, uint code, byte[] inb, int inl, byte[] outb, int outl, out int ret, IntPtr ov);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_Interface_List_SizeW(out uint len, ref Guid cls, string id, uint flags);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_Interface_ListW(ref Guid cls, string id, char[] buf, uint len, uint flags);

  // One line per plugged-in USB device: hub, port, vendor id, product id, speed (0 low .. 3 super), is a hub,
  // capable of USB 3, running at USB 3, shortest interrupt interval in microseconds, open pipes.
  public static string[] Usb() {
    List<string> o = new List<string>();
    Guid hub = new Guid("f18a0e88-c30c-11d0-8815-00a0c906bed8"); uint len;
    if (CM_Get_Device_Interface_List_SizeW(out len, ref hub, null, 0) != 0) return new string[0];
    char[] buf = new char[len];
    if (CM_Get_Device_Interface_ListW(ref hub, null, buf, len, 0) != 0) return new string[0];
    int hubNo = 0;
    foreach (string path in new string(buf).Split(new char[] { '\0' }, StringSplitOptions.RemoveEmptyEntries)) {
      hubNo++;
      IntPtr h = CreateFileW(path, 0x40000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
      if (h == new IntPtr(-1)) continue;
      try {
        int ret; byte[] node = new byte[76];
        if (!DeviceIoControl(h, 0x220408, node, node.Length, node, node.Length, out ret, IntPtr.Zero)) continue;
        int ports = node[6];
        for (int p = 1; p <= ports; p++) {
          byte[] c = new byte[35 + 11 * 32]; BitConverter.GetBytes(p).CopyTo(c, 0);
          if (!DeviceIoControl(h, 0x220448, c, c.Length, c, c.Length, out ret, IntPtr.Zero)) continue;
          if (BitConverter.ToUInt32(c, 31) != 1) continue; // DeviceConnected
          int speed = c[23]; bool isHub = c[24] != 0; int pipes = Math.Min(32, (int)BitConverter.ToUInt32(c, 27));
          int best = 0;
          for (int i = 0; i < pipes; i++) {
            int e = 35 + 11 * i;
            if ((c[e + 3] & 3) != 3 || (c[e + 2] & 0x80) == 0) continue; // interrupt, device to PC
            int iv = c[e + 6]; int us = speed >= 2 ? (iv >= 1 && iv <= 16 ? 125 << (iv - 1) : 0) : iv * 1000;
            if (us > 0 && (best == 0 || us < best)) best = us;
          }
          byte[] v = new byte[16]; BitConverter.GetBytes(p).CopyTo(v, 0); BitConverter.GetBytes(16).CopyTo(v, 4); BitConverter.GetBytes(7).CopyTo(v, 8);
          uint fl = DeviceIoControl(h, 0x22045C, v, 16, v, 16, out ret, IntPtr.Zero) ? BitConverter.ToUInt32(v, 12) : 0;
          o.Add(string.Join("\t", new string[] { hubNo.ToString(), p.ToString(), BitConverter.ToUInt16(c, 12).ToString("X4"), BitConverter.ToUInt16(c, 14).ToString("X4"),
            speed.ToString(), isHub ? "1" : "0", (fl & 2) != 0 ? "1" : "0", (fl & 1) != 0 ? "1" : "0", best.ToString(), pipes.ToString() }));
        }
      } finally { CloseHandle(h); }
    }
    return o.ToArray();
  }

  /* ---------------- Displays ---------------- */

  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint np, byte[] paths, ref uint nm, byte[] modes, IntPtr topo);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(byte[] packet);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct DISPLAY_DEVICE {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
    public int StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplayDevicesW(string dev, uint i, ref DISPLAY_DEVICE d, uint flags);

  static byte[] Info(uint type, int size, byte[] src, int luid, uint id) {
    byte[] b = new byte[size]; BitConverter.GetBytes(type).CopyTo(b, 0); BitConverter.GetBytes(size).CopyTo(b, 4);
    Array.Copy(src, luid, b, 8, 8); BitConverter.GetBytes(id).CopyTo(b, 16);
    return DisplayConfigGetDeviceInfo(b) == 0 ? b : null;
  }

  // One line per active screen: GDI name, monitor name, graphics card, primary, width, height, native width, native height,
  // refresh rate, connector type, colour encoding, bits per colour, HDR on, scaling mode.
  public static string[] Screens() {
    List<string> o = new List<string>(); uint np, nm;
    Dictionary<string, string> cards = new Dictionary<string, string>(); string primary = "";
    for (uint i = 0; ; i++) {
      DISPLAY_DEVICE d = new DISPLAY_DEVICE(); d.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
      if (!EnumDisplayDevicesW(null, i, ref d, 0)) break;
      cards[d.DeviceName] = d.DeviceString; if ((d.StateFlags & 4) != 0) primary = d.DeviceName;
    }
    if (GetDisplayConfigBufferSizes(2, out np, out nm) != 0) return new string[0];
    byte[] p = new byte[72 * np], m = new byte[64 * nm];
    if (QueryDisplayConfig(2, ref np, p, ref nm, m, IntPtr.Zero) != 0) return new string[0];
    for (int i = 0; i < np; i++) {
      int s = i * 72;
      uint srcId = BitConverter.ToUInt32(p, s + 8), tgtId = BitConverter.ToUInt32(p, s + 28), srcMode = BitConverter.ToUInt32(p, s + 12);
      byte[] sn = Info(1, 84, p, s, srcId), tn = Info(2, 420, p, s + 20, tgtId), pm = Info(3, 80, p, s + 20, tgtId), ac = Info(9, 32, p, s + 20, tgtId);
      string gdi = sn == null ? "" : Clean(Encoding.Unicode.GetString(sn, 20, 64));
      string card; if (!cards.TryGetValue(gdi, out card)) card = "";
      uint w = 0, h = 0; if (srcMode < nm) { w = BitConverter.ToUInt32(m, (int)srcMode * 64 + 16); h = BitConverter.ToUInt32(m, (int)srcMode * 64 + 20); }
      uint num = BitConverter.ToUInt32(p, s + 48), den = BitConverter.ToUInt32(p, s + 52);
      o.Add(string.Join("\t", new string[] { gdi, tn == null ? "" : Clean(Encoding.Unicode.GetString(tn, 36, 128)), card, gdi == primary ? "1" : "0", w.ToString(), h.ToString(),
        pm == null ? "0" : BitConverter.ToUInt32(pm, 20).ToString(), pm == null ? "0" : BitConverter.ToUInt32(pm, 24).ToString(),
        den == 0 ? "0" : ((double)num / den).ToString("0.###", System.Globalization.CultureInfo.InvariantCulture), BitConverter.ToUInt32(p, s + 36).ToString(),
        ac == null ? "-1" : BitConverter.ToUInt32(ac, 24).ToString(), ac == null ? "0" : BitConverter.ToUInt32(ac, 28).ToString(),
        ac != null && (BitConverter.ToUInt32(ac, 20) & 2) != 0 ? "1" : "0", BitConverter.ToUInt32(p, s + 44).ToString() }));
    }
    return o.ToArray();
  }

  /* ---------------- Kernel memory by owner ---------------- */

  [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int cls, IntPtr buf, int len, out int ret);
  // The biggest owners of nonpaged kernel memory: four-letter tag, bytes, allocations not given back.
  public static string[] PoolTags(int top) {
    int len = 1 << 20, ret = 0; IntPtr b = IntPtr.Zero; int st;
    while (true) {
      b = Marshal.AllocHGlobal(len); st = NtQuerySystemInformation(22, b, len, out ret);
      if ((uint)st != 0xC0000004) break;
      Marshal.FreeHGlobal(b); len *= 2; if (len > 1 << 26) return new string[0];
    }
    try {
      if (st != 0) return new string[0];
      int n = Marshal.ReadInt32(b); List<KeyValuePair<long, string>> l = new List<KeyValuePair<long, string>>();
      for (int i = 0; i < n; i++) {
        byte* e = (byte*)b + 8 + 40L * i; long used = *(long*)(e + 32); if (used < 1 << 20) continue;
        string tag = ""; for (int k = 0; k < 4; k++) { byte c = (byte)(e[k] & 0x7f); tag += c >= 32 && c < 127 ? (char)c : '.'; }
        l.Add(new KeyValuePair<long, string>(used, tag + "\t" + used + "\t" + (*(uint*)(e + 24) - *(uint*)(e + 28))));
      }
      l.Sort(delegate(KeyValuePair<long, string> x, KeyValuePair<long, string> y) { return y.Key.CompareTo(x.Key); });
      List<string> o = new List<string>(); for (int i = 0; i < l.Count && i < top; i++) o.Add(l[i].Value);
      return o.ToArray();
    } finally { Marshal.FreeHGlobal(b); }
  }

  /* ---------------- Interrupt trace ---------------- */

  [StructLayout(LayoutKind.Sequential)] struct LUIDATTR { public uint count; public long luid; public uint attr; }
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern bool LookupPrivilegeValueW(string s, string n, out long l);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern uint StartTraceW(out ulong h, string name, byte[] props);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern uint ControlTraceW(ulong h, string name, byte[] props, uint code);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern ulong OpenTraceW(IntPtr logfile);
  [DllImport("advapi32.dll")] static extern uint ProcessTrace(ulong[] h, uint n, IntPtr s, IntPtr e);
  [DllImport("advapi32.dll")] static extern uint CloseTrace(ulong h);
  [DllImport("psapi.dll")] static extern bool EnumDeviceDrivers(IntPtr[] b, int cb, out int needed);
  [DllImport("psapi.dll", CharSet = CharSet.Unicode)] static extern uint GetDeviceDriverFileNameW(IntPtr b, StringBuilder s, uint n);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void RecordCb(byte* rec);

  // A struct with pack 4 for TOKEN_PRIVILEGES (count, luid, attributes).
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct TOKPRIV { public uint count; public long luid; public uint attr; }
  [DllImport("advapi32.dll", EntryPoint = "AdjustTokenPrivileges", SetLastError = true)] static extern bool AdjustPriv(IntPtr t, bool dis, ref TOKPRIV n, uint l, IntPtr p, IntPtr r);
  static bool Enable(string name) {
    IntPtr tok; if (!OpenProcessToken(GetCurrentProcess(), 0x28, out tok)) return false;
    try { TOKPRIV t = new TOKPRIV(); t.count = 1; t.attr = 2; if (!LookupPrivilegeValueW(null, name, out t.luid)) return false; return AdjustPriv(tok, false, ref t, 0, IntPtr.Zero, IntPtr.Zero) && Marshal.GetLastWin32Error() == 0; }
    finally { CloseHandle(tok); }
  }

  class Mod { public ulong at; public string path; public long dpcN, isrN, over500, over1000; public double dpcMax, dpcSum, isrMax, isrSum; }
  static Mod[] mods; static double[] cpuDpc, cpuIsr; static long traceN; static readonly Guid PERF = new Guid("ce1dbfb4-137e-4da6-87b0-3f59aa102cbc");

  static Mod Find(ulong a) {
    int lo = 0, hi = mods.Length - 1, r = -1;
    while (lo <= hi) { int mid = (lo + hi) / 2; if (mods[mid].at <= a) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r < 0 ? null : mods[r];
  }
  static void OnRecord(byte* r) {
    if (*(Guid*)(r + 24) != PERF) return;
    int op = r[45]; if (op < 66 || op > 69) return;
    if (*(ushort*)(r + 86) < 16) return;
    byte* u = *(byte**)(r + 96);
    double us = (*(long*)(r + 16) - *(long*)u) * 1e6 / Stopwatch.Frequency; if (us < 0 || us > 1e7) return;
    traceN++;
    int cpu = r[80]; Mod m = Find(*(ulong*)(u + 8));
    if (op == 67) { if (cpu < cpuIsr.Length) cpuIsr[cpu] += us; if (m != null) { m.isrN++; m.isrSum += us; if (us > m.isrMax) m.isrMax = us; } }
    else { if (cpu < cpuDpc.Length) cpuDpc[cpu] += us; if (m != null) { m.dpcN++; m.dpcSum += us; if (us > m.dpcMax) m.dpcMax = us; } }
    if (m != null) { if (us > 500) m.over500++; if (us > 1000) m.over1000++; }
  }

  static byte[] Props(string file, string name) {
    byte[] b = new byte[120 + 2048];
    BitConverter.GetBytes(b.Length).CopyTo(b, 0); Guid.NewGuid().ToByteArray().CopyTo(b, 24);
    BitConverter.GetBytes(1).CopyTo(b, 40); BitConverter.GetBytes(0x00020000).CopyTo(b, 44); // performance counter clock, traced GUID
    BitConverter.GetBytes(256).CopyTo(b, 48); BitConverter.GetBytes(64).CopyTo(b, 52); BitConverter.GetBytes(256).CopyTo(b, 56);
    BitConverter.GetBytes(0x02000001).CopyTo(b, 64); // a private system logger writing to a file
    BitConverter.GetBytes(0x60).CopyTo(b, 72); // deferred procedure calls and interrupts
    BitConverter.GetBytes(120).CopyTo(b, 112); BitConverter.GetBytes(1144).CopyTo(b, 116);
    Encoding.Unicode.GetBytes(file).CopyTo(b, 120); Encoding.Unicode.GetBytes(name).CopyTo(b, 1144);
    return b;
  }

  // Records every interrupt and deferred call for a few seconds and adds them up per driver, the way latency monitors do.
  public static string[] LatencyTrace(int ms, string file) {
    const string NAME = "TachyonLatency"; List<string> o = new List<string>();
    if (!Enable("SeSystemProfilePrivilege") || !Enable("SeDebugPrivilege")) return new string[] { "err\tadmin" };
    int need; IntPtr[] bases = new IntPtr[4096];
    if (!EnumDeviceDrivers(bases, bases.Length * IntPtr.Size, out need)) return new string[] { "err\tmodules" };
    int cnt = Math.Min(bases.Length, need / IntPtr.Size); List<Mod> ml = new List<Mod>();
    for (int i = 0; i < cnt; i++) {
      if (bases[i] == IntPtr.Zero) continue;
      StringBuilder sb = new StringBuilder(520); GetDeviceDriverFileNameW(bases[i], sb, 520);
      Mod m = new Mod(); m.at = (ulong)bases[i].ToInt64(); m.path = sb.ToString(); ml.Add(m);
    }
    if (ml.Count == 0) return new string[] { "err\tmodules" };
    ml.Sort(delegate(Mod x, Mod y) { return x.at.CompareTo(y.at); }); mods = ml.ToArray();
    cpuDpc = new double[Environment.ProcessorCount]; cpuIsr = new double[Environment.ProcessorCount]; traceN = 0;
    ulong h; ControlTraceW(0, NAME, Props(file, NAME), 1);
    try { File.Delete(file); } catch {}
    uint rc = StartTraceW(out h, NAME, Props(file, NAME));
    if (rc != 0) return new string[] { "err\tstart " + rc };
    Stopwatch sw = Stopwatch.StartNew(); Thread.Sleep(ms);
    byte[] end = Props(file, NAME); ControlTraceW(h, null, end, 1); double secs = sw.Elapsed.TotalSeconds;
    uint lost = BitConverter.ToUInt32(end, 88);
    IntPtr lf = Marshal.AllocHGlobal(512), fn = Marshal.StringToHGlobalUni(file); RecordCb cb = OnRecord;
    try {
      for (int i = 0; i < 512; i += 8) Marshal.WriteInt64(lf, i, 0);
      Marshal.WriteIntPtr(lf, 0, fn); Marshal.WriteInt32(lf, 28, 0x10001000); // event records with raw timestamps
      Marshal.WriteIntPtr(lf, 424, Marshal.GetFunctionPointerForDelegate(cb));
      ulong t = OpenTraceW(lf);
      if (t == ulong.MaxValue) return new string[] { "err\topen " + Marshal.GetLastWin32Error() };
      ProcessTrace(new ulong[] { t }, 1, IntPtr.Zero, IntPtr.Zero); CloseTrace(t); GC.KeepAlive(cb);
    } finally { Marshal.FreeHGlobal(lf); Marshal.FreeHGlobal(fn); try { File.Delete(file); } catch {} }
    System.Globalization.CultureInfo c = System.Globalization.CultureInfo.InvariantCulture;
    o.Add("sum\t" + secs.ToString("0.00", c) + "\t" + traceN + "\t" + lost);
    foreach (Mod m in mods) if (m.dpcN + m.isrN > 0)
      o.Add("mod\t" + m.path + "\t" + m.dpcN + "\t" + m.dpcMax.ToString("0.0", c) + "\t" + m.dpcSum.ToString("0", c) + "\t" + m.isrN + "\t" + m.isrMax.ToString("0.0", c) + "\t" + m.isrSum.ToString("0", c) + "\t" + m.over500 + "\t" + m.over1000);
    for (int i = 0; i < cpuDpc.Length; i++) o.Add("cpu\t" + i + "\t" + cpuDpc[i].ToString("0", c) + "\t" + cpuIsr[i].ToString("0", c));
    return o.ToArray();
  }

  /* ---------------- Cores ---------------- */

  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentThread();
  [DllImport("kernel32.dll")] static extern UIntPtr SetThreadAffinityMask(IntPtr t, UIntPtr m);

  // A fixed piece of whole-number and floating-point maths. Every healthy core gives the same answer.
  static ulong Work(int rounds) {
    ulong x = 0x9E3779B97F4A7C15UL, acc = 0; double d = 1.000001, e = 0.5;
    for (int i = 0; i < rounds; i++) {
      x ^= x << 13; x ^= x >> 7; x ^= x << 17; acc += x * 0xD6E8FEB86659FD93UL;
      d = Math.Sqrt(d * 1.7320508 + (x & 1023)); e = e * 0.999983 + d / (1.0 + e * e);
      if ((i & 63) == 0) acc ^= (ulong)BitConverter.DoubleToInt64Bits(e) ^ acc >> 29;
    }
    return acc ^ (ulong)BitConverter.DoubleToInt64Bits(d);
  }

  // For every logical processor: work done per second, whether the maths came out right, and how often and how long something
  // took the core away while a high-priority thread wanted it.
  public static string[] Cores(int msPerCore) {
    int n = Math.Min(64, Environment.ProcessorCount); List<string> o = new List<string>(); string[] res = new string[n];
    Work(20000); Stopwatch cal = Stopwatch.StartNew(); Work(400000); double per = cal.Elapsed.TotalMilliseconds / 400000;
    int rounds = Math.Max(100000, (int)(msPerCore * 0.18 / per)); ulong want = Work(rounds);
    for (int i = 0; i < n; i++) {
      int cpu = i;
      Thread th = new Thread(delegate() {
        SetThreadAffinityMask(GetCurrentThread(), (UIntPtr)(1UL << cpu)); Thread.Sleep(1);
        int bad = 0; double best = 1e9;
        for (int k = 0; k < 3; k++) { long a = Stopwatch.GetTimestamp(); if (Work(rounds) != want) bad++; double t = (Stopwatch.GetTimestamp() - a) * 1000.0 / Stopwatch.Frequency; if (t < best) best = t; }
        long stop = Stopwatch.GetTimestamp() + (long)(msPerCore * 0.45 / 1000 * Stopwatch.Frequency), prev = Stopwatch.GetTimestamp(), max = 0, sum = 0; int gaps = 0; long g = Stopwatch.Frequency / 10000;
        while (prev < stop) { long now = Stopwatch.GetTimestamp(), d = now - prev; if (d > g) { gaps++; sum += d; } if (d > max) max = d; prev = now; }
        double f = 1e6 / Stopwatch.Frequency; System.Globalization.CultureInfo c = System.Globalization.CultureInfo.InvariantCulture;
        res[cpu] = cpu + "\t" + (rounds / best / 1000).ToString("0.00", c) + "\t" + bad + "\t" + gaps + "\t" + (max * f).ToString("0", c) + "\t" + (sum * f).ToString("0", c);
      });
      th.Priority = ThreadPriority.Highest; th.Start(); th.Join();
    }
    foreach (string s in res) if (s != null) o.Add(s);
    return o.ToArray();
  }

  /* ---------------- Memory ---------------- */

  [DllImport("kernel32.dll")] static extern IntPtr VirtualAlloc(IntPtr a, UIntPtr s, uint t, uint p);
  [DllImport("kernel32.dll")] static extern bool VirtualFree(IntPtr a, UIntPtr s, uint t);
  static ulong Mix(ulong v) { v *= 0xFF51AFD7ED558CCDUL; return v ^ v >> 33; }

  // Writes patterns that depend on the address, reads them back, and measures speed: bad words, GB checked, GB/s, ns per random read.
  public static string Memory(int mb, int ms) {
    long bytes = (long)mb << 20; IntPtr p = VirtualAlloc(IntPtr.Zero, (UIntPtr)(ulong)bytes, 0x3000, 4);
    if (p == IntPtr.Zero) return "err";
    long bad = 0, done = 0; double gbs = 0; double ns = 0;
    try {
      ulong* a = (ulong*)p; long words = bytes / 8; int th = Math.Max(1, Math.Min(8, Environment.ProcessorCount / 2)); Stopwatch sw = Stopwatch.StartNew(); ulong seed = 1;
      do {
        ulong s = Mix(seed++ * 0x9E3779B97F4A7C15UL); Thread[] ts = new Thread[th]; long badNow = 0;
        for (int pass = 0; pass < 2; pass++) {
          for (int t = 0; t < th; t++) {
            long from = words / th * t, to = t == th - 1 ? words : words / th * (t + 1); int ps = pass;
            ts[t] = new Thread(delegate() {
              if (ps == 0) for (long i = from; i < to; i++) a[i] = Mix((ulong)i ^ s);
              else { long b = 0; for (long i = from; i < to; i++) if (a[i] != Mix((ulong)i ^ s)) b++; Interlocked.Add(ref badNow, b); }
            }); ts[t].Priority = ThreadPriority.BelowNormal; ts[t].Start();
          }
          foreach (Thread t in ts) t.Join();
        }
        bad += badNow; done += bytes;
      } while (sw.ElapsedMilliseconds < ms);
      // Read speed: plain sums over the whole block, best of three.
      for (int k = 0; k < 3; k++) {
        Thread[] ts = new Thread[th]; long sink = 0; Stopwatch r = Stopwatch.StartNew();
        for (int t = 0; t < th; t++) {
          long from = words / th * t, to = from + words / th - 8;
          ts[t] = new Thread(delegate() { ulong x = 0; for (long i = from; i < to; i += 8) x ^= a[i]; Interlocked.Add(ref sink, (long)x); }); ts[t].Start();
        }
        foreach (Thread t in ts) t.Join();
        gbs = Math.Max(gbs, bytes / r.Elapsed.TotalSeconds / 1e9);
      }
      // Random reads that each depend on the last one, over 128 MB, so caches cannot help.
      int slots = 128 << 14; ulong mask = (ulong)slots - 1; // 64-byte steps
      for (long i = 0; i < slots; i++) a[i * 8] = ((ulong)i * 1664525UL + 1013904223UL) & mask;
      ulong at = 0; int hops = 1500000; long q = Stopwatch.GetTimestamp(); for (int i = 0; i < hops; i++) at = a[at * 8]; ns = (Stopwatch.GetTimestamp() - q) * 1e9 / Stopwatch.Frequency / hops; if (at == 1UL << 63) ns = 0;
    } finally { VirtualFree(p, UIntPtr.Zero, 0x8000); }
    System.Globalization.CultureInfo c = System.Globalization.CultureInfo.InvariantCulture;
    return bad + "\t" + (done / 1e9).ToString("0.0", c) + "\t" + gbs.ToString("0.0", c) + "\t" + ns.ToString("0", c);
  }

  /* ---------------- Drives ---------------- */

  [DllImport("kernel32.dll", SetLastError = true)] static extern bool ReadFile(IntPtr h, IntPtr b, int n, out int r, IntPtr ov);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetFilePointerEx(IntPtr h, long d, IntPtr n, uint m);
  // Small random reads from an existing file, past the Windows cache: average, 99th percentile and worst, in microseconds.
  public static string DriveLatency(string file, int ms) {
    long size = new FileInfo(file).Length; if (size < 64L << 20) return "err\tsmall";
    IntPtr h = CreateFileW(file, 0x80000000, 7, IntPtr.Zero, 3, 0x20000000, IntPtr.Zero); if (h == new IntPtr(-1)) return "err\topen";
    IntPtr b = VirtualAlloc(IntPtr.Zero, (UIntPtr)65536UL, 0x3000, 4); List<double> l = new List<double>(); Random rnd = new Random(7);
    try {
      long pages = size / 4096; Stopwatch sw = Stopwatch.StartNew(); double f = 1e6 / Stopwatch.Frequency;
      while (sw.ElapsedMilliseconds < ms && l.Count < 20000) {
        long at = (long)(rnd.NextDouble() * (pages - 1)) * 4096; int got; if (!SetFilePointerEx(h, at, IntPtr.Zero, 0)) break;
        long t = Stopwatch.GetTimestamp(); if (!ReadFile(h, b, 4096, out got, IntPtr.Zero)) break; l.Add((Stopwatch.GetTimestamp() - t) * f);
      }
    } finally { CloseHandle(h); VirtualFree(b, UIntPtr.Zero, 0x8000); }
    if (l.Count < 20) return "err\treads";
    double sum = 0; foreach (double d in l) sum += d; l.Sort(); System.Globalization.CultureInfo c = System.Globalization.CultureInfo.InvariantCulture;
    return l.Count + "\t" + (sum / l.Count).ToString("0", c) + "\t" + l[(int)(l.Count * 0.99)].ToString("0", c) + "\t" + l[l.Count - 1].ToString("0", c);
  }

  // Cost of asking Windows for the time, in nanoseconds. Slow clocks give hundreds.
  public static double ClockCost() { long a = Stopwatch.GetTimestamp(), x = 0; for (int i = 0; i < 200000; i++) x ^= Stopwatch.GetTimestamp(); long b = Stopwatch.GetTimestamp(); return x == 1 ? 0 : (b - a) * 1e9 / Stopwatch.Frequency / 200000; }

  [DllImport("user32.dll")] static extern uint GetGuiResources(IntPtr p, uint f);
  public static uint GuiObjects(IntPtr process, uint kind) { return GetGuiResources(process, kind); }
}
`

/** Compiles the engine into the PowerShell host once. Every measuring probe starts with this. */
export const ENGINE = `
if (-not ('TachyonScan' -as [type])) {
$cp = New-Object System.CodeDom.Compiler.CompilerParameters
$cp.CompilerOptions = '/unsafe /optimize+ /platform:x64'
$cp.GenerateInMemory = $true
[void]$cp.ReferencedAssemblies.Add('System.dll'); [void]$cp.ReferencedAssemblies.Add('System.Core.dll')
Add-Type -CompilerParameters $cp -TypeDefinition @'
${SOURCE}
'@
}
`
