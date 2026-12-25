<p align="center"><img src="build/icon.png" width="96" alt="Tachyon icon"></p>

<h1 align="center">Tachyon</h1>

<p align="center">A free, open-source Windows optimizer for gaming. Every change is reversible, Game Mode respects the apps you tell it to leave alone, and your whole setup fits in one share code.</p>

<p align="center"><a href="https://github.com/cbevss/tachyon/releases/latest"><b>Download the latest installer</b></a></p>

---

## Free, with no catch

No subscription, no premium tier, no account, no ads. Every feature is in the download. The code is MIT licensed, so you can read exactly what each change does before you turn it on.

## What it does

### Optimize: 318 reversible changes in 15 categories

Tachyon reads the current value of everything it touches and backs it up before changing it. Turning a change off restores the exact value you had, not a guessed default. It can also create a System Restore point first.

A selection:

| Category | Changes |
| --- | --- |
| Power | Tachyon performance power plan, no power throttling, unparked CPU cores, USB selective suspend off, PCIe link power saving off, Fast Startup off, hibernation off |
| Latency | Foreground scheduler priority, less CPU reserved for background multimedia, top multimedia priority for games, Windows Game Mode, global timer resolution, dynamic tick off, HPET not forced, Memory Integrity off (advanced) |
| Graphics | Hardware-accelerated GPU scheduling, windowed game optimizations, background recording off, Game Bar overlay off, fullscreen optimizations off, MSI mode for the GPU, AMD ULPS off, NVIDIA performance profile, NVIDIA telemetry off |
| Input | Mouse acceleration off, fastest key repeat, no Sticky Keys pop-ups, controllers and USB devices kept awake, no Bluetooth pairing scans |
| Network | Nagle's algorithm off, network throttling off, TCP stack tuning, adapter power saving off, low-latency Ethernet settings (interrupt moderation, flow control and large send offload off), low-latency Wi-Fi settings (minimal roaming, 5 GHz preferred, no power saving or packet coalescing), Wi-Fi at maximum performance, Cloudflare DNS, reserved QoS bandwidth released, no peer-to-peer update sharing |
| Memory & storage | Kernel kept in RAM, memory compression off, no last-access timestamps, no 8.3 file names |
| Services | SysMain off, search indexing off, print spooler off, rarely used services off |
| Privacy & background | Minimal telemetry, advertising ID off, activity history off, local-only Start search, no tips or silent app installs, no background Store apps, Copilot off, Recall off, Widgets off, Edge not running in the background, error report uploads off, no feedback requests |
| Visuals & desktop | Performance visual effects, transparency off, instant menus, no startup delay for apps, faster shutdown, no "Get an app to open this ms-gamebar link" pop-ups |
| Updates | No driver replacement by Windows Update, no automatic restarts while signed in, no Store auto-updates, ask before installing, or Windows Update off completely (dangerous) |
| Devices | Interrupt mode and power saving for the graphics card, USB, network and sound hardware |
| Apps | What Steam, Discord, Spotify, OBS, Adobe, Chrome, Edge, Brave and Firefox start at sign-in, leave running and send home |
| Windows features | .NET 3.5, DirectPlay and Windows Media Player for older games, Hyper-V, Linux, Windows Sandbox, network drives over NFS, a daily copy of the registry, F8 recovery menu, SSH server (dangerous) |
| Security trade-offs | Protections that get in the way of some games and tools. Every one opens a warning that says what you give up |
| Debloat | Compatibility and telemetry scans (CompatTelRunner) stopped, no promoted app installs, no manufacturer bloatware from firmware or device downloads, OneDrive off, reserved storage released |

Changes that only fit some PCs are marked Situational or Advanced, and ones Windows needs a restart for are marked too. Anything dangerous explains the danger in a popup before it is turned on, is never recommended, and is never part of a preset. Hardware-specific changes (NVIDIA, AMD) only show as available on PCs that have that hardware.

Network adapter changes follow the connection Windows actually sends your traffic through. On a cable, Tachyon tunes the Ethernet adapter and leaves the Wi-Fi card alone, and the Wi-Fi changes are hidden; on Wi-Fi it is the other way round. If you switch connections, Tachyon notices within 30 seconds. Turning a change on again then also tunes the new adapter, and turning it off puts back the original values of both.

### Checkup

One scan looks at thousands of details on your PC in about half a minute, explains each problem in plain words, and fixes the ones it can. The scan itself changes nothing.

- **Stability:** reads 30 days of Windows' own logs and tells apart a PC that lost power, one that crashed and one whose Fast Startup failed. Finds hardware errors, graphics driver stalls Windows hid from you, drives that stopped answering, and overlays that crash your games.
- **Timed tests:** measures how long each driver holds up the PC, times every processor core on its own and checks its arithmetic, tests memory for wrong bits, speed and delay, and times the drive your games are on.
- **Hardware:** a graphics card running on fewer lanes than it has, devices sharing an interrupt line, a fast mouse sharing its USB controller, a screen in the wrong port or below its best refresh rate, memory below the speed it was sold at, sticks on one channel, and Intel processors without the voltage fix.
- **Windows:** power plan limits that hide, start-up options left behind by old guides, registry tweaks this version of Windows no longer reads, services another tool switched off, drivers with known security holes, broken redirects, blocked game sign-in servers, and a damaged Path.
- **Network:** a packet size your line cannot carry, a DNS server that does not answer, two routers in a row, a dead proxy, and a clock that is off.
- **Fixes:** safe fixes can be made in one go. Anything with a downside explains it first and asks. Tachyon saves what was there, and lists every fix it can undo.
- **Testers:** a mouse polling rate tester, and a controller check that shows both sticks and triggers live, measures stick drift, and suggests an in-game dead zone.

### Network

Find out where your ping comes from and cut the delay this PC adds.

- **Your connection:** shows whether you are on a cable or Wi-Fi, the adapter and link speed, and on Wi-Fi the network, signal strength, band and channel.
- **Game region test:** times a connection to cloud data centers in 19 regions, where most online games host their servers, and grades each on ping, jitter and packet loss.
- **Live connection:** watch ping, jitter and loss once a second while you play, against a region, any server, or the servers your running game is connected to.
- **Route check:** traces the path hop by hop and tells you whether the delay comes from your Wi-Fi or router, your ISP, or the distance to the server.
- **Lag under load:** a bufferbloat test that measures ping at rest and while your connection is fully busy downloading and uploading, graded A+ to F, with what to change on your router.
- **Ping during your games:** records ping, jitter, loss and lag spikes once a second while Game Mode runs, and keeps a history per game session.
- **Fastest DNS:** times lookups of game and launcher addresses through your current DNS, Cloudflare, Google, Quad9 and OpenDNS, and switches to the fastest. It also offers DNS servers that block malware, ads or adult sites. Your previous DNS is saved and can be put back.
- **Network priority per game:** in Games, Windows tags the game's packets as Expedited Forwarding (DSCP 46), so your router and Wi-Fi send them ahead of downloads and streams on the same connection.

Paid game routing services lower ping by sending traffic through their own servers. That needs a server network, so no app can do it from your PC alone; Tachyon covers everything that can be done locally.

### Debloat

- Removes the Store apps Windows installs for you: News, Weather, Solitaire, Clipchamp, Teams (personal), promoted games like Candy Crush and more. Apps people may rely on, such as Phone Link or the Xbox app, are listed but never picked by default.
- Can take out Microsoft Edge, OneDrive and Widgets too, after telling you what stops working. It refuses when Edge is your only browser or your Desktop and Documents are stored in OneDrive.
- Optionally removes the copy Windows keeps for new accounts, so feature updates do not bring the apps back.
- Every removed app can be reinstalled from the same page.
- Stops background bloat: compatibility scans, promoted app installs, manufacturer bloatware, Copilot, Recall, Widgets, Edge in the background and more.
- Never removes the Microsoft Store, Gaming Services, Windows Security or the runtimes apps need.

### Game Mode

Game Mode starts when a game launches and puts everything back when it closes.

- Detects games from Steam, Epic, EA, Ubisoft, Battle.net, Riot and GOG, plus any program you add.
- Switches to a performance power plan, holds the finest timer resolution Windows allows, raises the game's priority, frees standby memory and pauses background services like Windows Update and search indexing.
- Lowers, suspends or closes the background apps on your pause list.
- **Never touch list:** apps you name are left completely alone, whatever else Game Mode does. Pick them from running apps, browse for a program, or type names.
- Balanced and Performance profiles, or set every action yourself.
- If your PC crashes mid-game, Tachyon restores everything on the next start.

System processes, anti-cheat services and peripheral software (mouse, keyboard and headset apps) are always protected.

### Boost-Ups

One-click and scheduled clean-ups: free standby memory, trim app memory, clean temp files, clear shader caches, clean Windows Update and Delivery Optimization downloads, delete crash dumps, empty the Recycle Bin, refresh network caches, reset Winsock, restart Explorer, TRIM SSDs, check drives for errors, remove the previous Windows and more. Group them (Quick boost, Before every game, Deep clean, Network refresh, or your own) and run them by hand, at startup, before every game, or on a timer.

A bar along the bottom shows what is running, how far it is and how long is left. Tachyon times every task on your PC, so the estimate fits your drive and connection better with each run.

An always-on standby memory cleaner and timer resolution keeper run in the background if you want them.

### Share your setup

Copy a share code (it starts with `TCHY1.`) and paste it anywhere. Whoever pastes it into Tachyon sees exactly which changes it turns on, and which Game Mode settings it brings, before anything is applied. Save setups as named profiles and switch between them.

### Also

- Per-game settings: high priority, fullscreen optimizations off, network priority and the fast GPU on laptops with two GPUs.
- Hotkeys that toggle Game Mode and run Quick boost from inside a game.
- Startup apps manager.
- Shortcuts to Windows' own settings windows, including the old ones that are hard to find.
- Live readings for processor load, memory, standby cache and timer resolution.
- Automatic updates from GitHub releases.
- Undo every change in one click.

## What Tachyon shares

Tachyon can send anonymous results that help everyone: how long Boost-Ups take, and which changes and repairs work or fail. In return, your first time estimates come from PCs like yours. It is on by default, Tachyon tells you about it before anything is sent, and one switch in Settings turns it off.

- **Sent, once a day at most:** the ids of changes, tasks and repairs with whether they worked, rounded times, the Tachyon version, and a rough group for the PC (Windows 10 or 11, SSD or hard drive, laptop or desktop, graphics brand, and a range for cores and memory). Settings shows the exact text of the next report and the last one.
- **Never sent:** your name, files, programs, games, network, serial numbers, error messages, or any id that could link two reports.
- **On the server:** results are stored by day, without your internet address and without a link between the parts of a report, and deleted after 180 days. The company hosting it keeps ordinary connection logs for a short time, as with any website. All of the server is in this repository: [the database script](server/schema.sql) and [the web function](server/functions/tachyon/index.ts) in front of it.

Builds without a server address in [src/shared/sharing.ts](src/shared/sharing.ts) send nothing and hide the setting.

## Installing

Download `Tachyon-Setup-x.y.z.exe` from [Releases](https://github.com/cbevss/tachyon/releases/latest) and run it. Tachyon asks for administrator rights when it starts, because most of these changes need them.

The installer is not code-signed yet, so Windows SmartScreen may say it is from an unknown publisher. Choose **More info**, then **Run anyway**. If you would rather check first, every release is built from this repository by GitHub Actions.

## License

MIT
