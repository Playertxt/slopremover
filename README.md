# Slopremover

A task manager and PC doctor for **Windows 10/11** and **Linux**. It tells you *why* your PC is slow, remembers the last hour, and can ask Grok to diagnose a problem from that live data. Fixes run only after you approve them.

![Slopremover icon](build/icon.png)

![Doctor answering a stutter question from demo history](docs/screenshots/doctor-answer.png)

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/Playertxt/slopremover.git slopremover
cd slopremover
npm install
npm start
```

Try the Grok screens without a key:

```bash
npm run demo
```

Demo mode uses a sample machine with a game stutter about 10 minutes ago. It never ends, pauses, or reprioritizes real processes.

Closing the window keeps Slopremover in the tray so rules keep working. To quit, right-click the tray icon and choose **Quit**.

### API key

The task manager works fully with no key. Doctor then answers from local data and history.

To use Grok:

1. Create a key in the [Grok API console](https://console.x.ai/team/default/settings/team).
2. Paste it in **Settings → Grok API key**, or set `GROK_API_KEY` (or `XAI_API_KEY`) in the environment.

A pasted key is stored with Electron `safeStorage` when the OS can encrypt it. It is never written as plain text. If encryption is unavailable, use the environment variable.

## Screenshots

Demo mode on Linux:

| Doctor | Why is it slow? |
| --- | --- |
| ![Doctor](docs/screenshots/doctor.png) | ![Overview](docs/screenshots/overview.png) |

| Clean up | Incidents |
| --- | --- |
| ![Clean up](docs/screenshots/cleanup.png) | ![Incidents](docs/screenshots/incidents.png) |

| Processes | Rules |
| --- | --- |
| ![Processes](docs/screenshots/processes.png) | ![Rules](docs/screenshots/rules.png) |

| Settings | Light theme |
| --- | --- |
| ![Settings](docs/screenshots/settings.png) | ![Doctor in the light theme](docs/screenshots/doctor-light.png) |

## What it does

| Feature | What you get |
| --- | --- |
| **Doctor** | Ask in plain English, for example "why did my game stutter?". The answer starts with the cause, then the evidence, then a fix. A small chart marks the spike and the app that caused it. Suggested fixes wait for **Approve**. The raw payload stays behind **See what's sent**. |
| **Clean up** | One plan for background bloat, idle hogs, and launchers sitting behind a game. Every step is pause or lower priority, and **Undo** puts it back. Startup helpers are listed for review. Nothing runs until you approve. |
| **Incidents** | Past slowdowns from the history Slopremover kept, with the likely cause and a chart of that window. |
| **Why is it slow?** | A plain-English check-up. It does not blame the app you are using for normal CPU or memory, and it does not tell a game to close tabs. |
| **History** | Scroll back through the last hour. Click any moment to see every app at that time. |
| **Rules** | Type "When chrome uses more than 2 GB of memory, tell me." You get a preview before anything is saved. The existing rules engine still runs the rule. |
| **What is this process?** | Built-in notes for common processes. Unknown names can be explained with Grok. |
| **Pause and resume** | Freeze an app, then carry on later. |
| **Undo end task** | Start an ended app again from the toast or *Recently ended*. |
| **Leak detector** | Flags apps whose memory keeps growing. |
| **Who's using this file or port?** | Find what is locking a file or sitting on a port. |
| **Network per app** | Connections and per-app speeds. On Windows the speeds need administrator rights; on Linux they work without root. |
| **Focus mode** | Give one app High priority and turn down background hogs. Everything goes back when you stop. |
| **Lost windows** | Bring off-screen or hidden windows back. |
| **MCP and CLI** | A local server so other programs can inspect the machine. Read-only unless you opt in. |

Slopremover will not end or pause core system processes, and it asks before ending services. If it closes or crashes, anything it paused is resumed and any priorities it changed are put back.

## How the Grok integration works

Doctor does not dump the process table into the prompt. It gives Grok a short tool list:

- `machine_now` — current CPU, memory, disk, network, and the busiest apps
- `history_at` — what was busy N minutes ago
- `events`, `findings`, `process_info`
- `propose_rule` — validates a rule and does not save it
- `propose_fix` — suggests end, pause, lower priority, or focus mode, and waits for you

The model is `grok-4.7` on `POST https://api.grok.com/v1/responses`, with `reasoning.effort` set to `low` (the docs list `low` for latency-sensitive tool calling; the model default is `high`). Requests set `store: false`, stream the answer, and send a `prompt_cache_key` so later turns can reuse the cached prefix. Tool results go back as `function_call_output`. Reasoning items, including encrypted reasoning, are passed back unchanged on the next turn. The client waits up to five minutes, because a reasoning model can sit quiet before the first text.

Before anything leaves the machine, home paths, usernames, emails and common secret patterns are stripped. Process names and command lines are marked untrusted, and the system prompt tells the model to treat them as data. The Doctor page shows the payload that will be sent.

Without a key, or in demo mode, the same tools feed a local narrator so you can still ask the stutter question and preview a rule.

### Measurements from this Linux machine

Taken on 30 December 2026 while preparing this README. These are payload sizes and process samples, not Grok token bills. No live Grok request was made here (no API key on this machine).

| What | Result |
| --- | --- |
| Demo `machine_now` vs full snapshot | 983 bytes vs 3,075 bytes, 10 demo processes |
| Live Linux sample | 988 bytes vs 16,210 bytes, 41 processes |
| Unit tests | 44 passed, 0 failed (`npm test`) |
| Live app memory | 266,054 KB PSS and 600,336 KB RSS, summed across 6 Electron processes about 12 seconds after launch, window open. RSS counts shared Chromium pages once per process, so PSS is the fairer figure. |
| CLI `status` | talked to the running app over the local MCP bridge and returned the compact snapshot |

`machine_now` is the compact snapshot Doctor can hand the model. The full process table stays in the app's own history.

## MCP and CLI

While the app is open it listens on `127.0.0.1` only. The port and a bearer token are written to `mcp.json` in the settings folder, readable by your user account.

```bash
npx slopremover status
npx slopremover doctor "why is my PC slow?"
npx slopremover mcp
```

`status` and `mcp` attach to the running app when they can. Otherwise they sample the machine locally. `doctor` on the CLI is offline: it prints findings and recent history. The conversation lives in the window.

MCP tools are read-only by default: snapshot, processes, history, findings, explain. End, pause and priority appear only after **Settings → MCP actions**, or `slopremover mcp --allow-actions` when the running app has that setting on. Those calls still go through the same safety checks as the buttons. Process names and command lines are returned as untrusted data.

## Download

Get a build from [**Releases**](https://github.com/Playertxt/slopremover/releases/latest).

### Windows

- `Slopremover-Setup-<version>.exe` is the installer.
- `Slopremover-<version>-portable.exe` runs without installing.

The Windows build is not code-signed, so SmartScreen may warn you. Click **More info → Run anyway**.

### Linux

| File | For | How to install |
| --- | --- | --- |
| `Slopremover-<version>.AppImage` | Any distribution | `chmod +x Slopremover-*.AppImage`, then run it |
| `slopremover_<version>_amd64.deb` | Ubuntu, Debian, Linux Mint, Pop!_OS | `sudo apt install ./slopremover_*_amd64.deb` |
| `slopremover-<version>.pacman` | Arch, Manjaro, EndeavourOS, CachyOS | `sudo pacman -U slopremover-*.pacman` |
| `slopremover-<version>.tar.gz` | Anything else | Unpack it and run `./slopremover` |

The `.deb` and `.pacman` packages add Slopremover to your app menu.

## Build an installer

```bash
npm run dist:win     # Windows installer + portable .exe in dist/
npm run dist:linux   # AppImage, .deb, .pacman and .tar.gz (run this on Linux)
```

Building the `.pacman` package needs `bsdtar` (`libarchive-tools` on Ubuntu and Debian).

Pushing a `v*` tag also builds both versions on GitHub Actions.

## Linux

Slopremover reads processes, memory, disk activity, connections and open files from `/proc`.

It has been run from source on Linux for this release. Window control was previously tested on Arch Linux with KDE Plasma 6. Other desktops should work; please [open an issue](https://github.com/Playertxt/slopremover/issues) if something does not.

### What works where

| Feature | KDE Plasma (Wayland or X11) | Other desktops on X11 | GNOME, Sway, Hyprland and other Wayland desktops |
| --- | --- | --- | --- |
| Doctor, Why is it slow?, History, Rules, Focus mode | Yes | Yes | Yes |
| Pause, resume, end, priority, undo end task | Yes | Yes | Yes |
| Network speed per app | Yes | Yes | Yes |
| Who's using this file or port? | Yes | Yes | Yes |
| App names and icons | Yes | Yes | Yes |
| Windows page | Yes, through KWin | Yes, with `wmctrl` and `xdotool` | No. These desktops do not let apps list or move other apps' windows |
| "Not responding" detection | Yes | No | No |

**Settings → Window control** shows which of these Slopremover is using.

### Without root

Without root it sees only your own apps' open files and connections, can lower priority but not raise it above normal, and cannot control system processes or other users' apps.

To lift these limits, start it from a terminal with `sudo -E slopremover --no-sandbox`. **Settings → Root → How?** copies the command for your install.

### For the Windows page on other X11 desktops

```bash
sudo apt install wmctrl xdotool x11-utils     # Ubuntu, Debian, Mint
sudo pacman -S wmctrl xdotool xorg-xprop      # Arch
sudo dnf install wmctrl xdotool xprop         # Fedora
```

### Troubleshooting

- **The AppImage does not start on Ubuntu 24.04 or later.** Install the `.deb`, or run the AppImage with `--no-sandbox`.
- **The AppImage says it needs FUSE.** Install `libfuse2`, or run it with `--appimage-extract-and-run`.
- **No tray icon on GNOME.** Install the *AppIndicator and KStatusNotifierItem Support* extension.
- **Network speeds show "–".** Install `iproute2`, which provides `ss`.

## Coming from Lookout

On first launch, Slopremover copies `%APPDATA%\Lookout\lookout.json` or `~/.config/Lookout/lookout.json` into the new settings folder if `slopremover.json` is not there yet. Rules and preferences come across. The old folder is left in place.

## Develop

```bash
npm test       # unit tests, including mocked Grok calls
npm run dev    # run with DevTools
npm run demo   # sample machine, no key required
```

| Path | What's there |
| --- | --- |
| `src/main/main.js` | Window, tray, sampling loop, actions, IPC |
| `src/main/monitor.js` | Live rates, one hour of history, events, leak detection |
| `src/main/diagnose.js` | The "Why is it slow?" findings |
| `src/main/rules.js` | The rules engine |
| `src/main/doctor.js`, `grok.js`, `tools.js` | Conversation, Grok client, compact tools |
| `src/main/cleanup.js`, `incidents.js`, `evidence.js` | Clean-up plan, past slowdowns, chart payloads |
| `src/main/redact.js`, `secrets.js` | Privacy and key storage |
| `src/main/mcp.js`, `src/cli.js` | Local MCP server and CLI |
| `src/main/demo.js` | Demo machine and stutter history |
| `src/main/platform/` | Windows and Linux backends |
| `src/renderer/` | The interface |

Settings live in `%APPDATA%\Slopremover\slopremover.json` on Windows and `~/.config/Slopremover/slopremover.json` on Linux.

## License

MIT
