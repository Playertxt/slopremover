# Lookout

A task manager for **Windows 10/11** and **Linux** that does what the built-in one doesn't: it tells you *why* your PC is slow, remembers the last hour, finds lost windows and locked files, and handles things for you with rules.

![icon](build/icon.png)

## Download

Get the latest version from [**Releases**](https://github.com/Playertxt/dockyard/releases/latest).

### Windows

- `Lookout-Setup-<version>.exe` is the installer.
- `Lookout-<version>-portable.exe` runs without installing.

The Windows build isn't code-signed, so SmartScreen may warn you. Click **More info → Run anyway**.

### Linux

Pick the file that matches your distribution:

| File | For | How to install |
| --- | --- | --- |
| `Lookout-<version>.AppImage` | Any distribution | `chmod +x Lookout-*.AppImage`, then run it |
| `lookout_<version>_amd64.deb` | Ubuntu, Debian, Linux Mint, Pop!_OS | `sudo apt install ./lookout_*_amd64.deb` |
| `lookout-<version>.pacman` | Arch, Manjaro, EndeavourOS, CachyOS | `sudo pacman -U lookout-*.pacman` |
| `lookout-<version>.tar.gz` | Anything else | Unpack it and run `./lookout` |

The `.deb` and `.pacman` packages add Lookout to your app menu. With the AppImage or tarball, start it from wherever you saved it.

See [Linux](#linux) for what works on which desktop.

## What it does that Task Manager doesn't

| Feature | What you get |
| --- | --- |
| **Why is it slow?** | A plain-English check-up. For example: "Chrome is using 4.2 GB of memory", "Teams has used 30% CPU for 12 minutes", "Drive C: is almost full". Each finding has a fix button. |
| **History** | Scroll back through the last hour. See which app spiked CPU, memory, disk or network, and click any moment to see every app at that time. |
| **Rules** | "When an app uses over 2 GB, tell me." "Always run my game at High priority." "Lower Discord while OBS is open, then put it back." |
| **Pause and resume** | Freeze any app completely, so it uses no CPU, and carry on later exactly where it was. |
| **Undo end task** | Ended the wrong thing? Start it again with the same program and command line, from the toast or from *Recently ended*. |
| **Leak detector** | Flags apps whose memory keeps growing and never comes back down. |
| **Who's using this file or port?** | Find what's locking a file or a USB drive, or what's sitting on port 3000, and end it. |
| **Network per app** | Every app's connections, with host names, plus each app's download and upload speed. On Windows the speeds need administrator rights; on Linux they work without root. |
| **Focus mode** | One click gives a game or work app High priority and turns down background hogs. Optionally pause apps like OneDrive. Everything goes back when you stop. |
| **Lost windows** | Finds windows that are off-screen, fully transparent, tiny or hidden, and brings them back to the middle of your screen. You can also keep any window on top, make it see-through, or hide it. |
| **What is this process?** | Explanations for common system processes, a tree view, and grouping by app. |

Lookout won't end or pause core system processes, and it asks before ending services. If Lookout closes or crashes, anything it paused is resumed and any priorities it changed are put back.

## Run from source

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/Playertxt/dockyard.git lookout
cd lookout
npm install
npm start
```

Closing the window keeps Lookout in the tray so rules keep working. To quit, right-click the tray icon and choose **Quit**.

## Build an installer

```bash
npm run dist:win     # Windows installer + portable .exe in dist/
npm run dist:linux   # AppImage, .deb, .pacman and .tar.gz (run this on Linux)
```

Building the `.pacman` package needs `bsdtar` (`libarchive-tools` on Ubuntu and Debian).

Pushing a `v*` tag also builds both versions on GitHub Actions.

## Linux

Lookout runs natively on Linux. It reads processes, memory, disk activity, connections and open files straight from `/proc`, so nothing extra needs to run in the background.

It has been tested on Arch Linux with KDE Plasma 6 on Wayland. Other distributions and desktops should work too; please [open an issue](https://github.com/Playertxt/dockyard/issues) if something doesn't.

### What works where

| Feature | KDE Plasma (Wayland or X11) | Other desktops on X11 | GNOME, Sway, Hyprland and other Wayland desktops |
| --- | --- | --- | --- |
| Why is it slow?, History, Rules, Focus mode | ✅ | ✅ | ✅ |
| Pause, resume, end, priority, undo end task | ✅ | ✅ | ✅ |
| Network speed per app | ✅ | ✅ | ✅ |
| Who's using this file or port? | ✅ | ✅ | ✅ |
| App names and icons | ✅ | ✅ | ✅ |
| Windows page (lost windows, always on top, see-through, hide) | ✅ through KWin | ✅ with `wmctrl` and `xdotool` | ❌ these desktops don't let apps list or move other apps' windows |
| "Not responding" detection | ✅ | ❌ | ❌ |

**Settings → Window control** shows which of these Lookout is using on your desktop.

### How the Linux version works

- **Processes, memory and disk activity** come from `/proc`. Names cut short by the kernel (`xdg-desktop-por`) are shown in full, and helper processes are grouped under their app. For example, Firefox's `Isolated Web Co` and `Web Content` processes appear under Firefox.
- **App names and icons** come from the installed `.desktop` files, so you see "System Monitor" with its icon instead of `plasma-systemmonitor`.
- **Network speed per app** comes from the kernel's TCP byte counters (`ss`, from iproute2), so it works without root. UDP traffic, such as QUIC video streams, games and voice calls, is included in the totals but not in each app's numbers.
- **Windows on KDE Plasma** are controlled through KWin, Plasma's window manager. Lookout loads a small KWin script over D-Bus for each request, so it works on Wayland, where other apps can't normally see each other's windows. On other X11 desktops it uses `wmctrl`, `xdotool` and `xprop`.
- **Pause and resume** use `SIGSTOP` and `SIGCONT`. **Priority** sets the nice value.
- **Start when I log in** (in Settings) adds an entry to `~/.config/autostart`.

### Without root

Lookout works as a normal user. Without root it:

- sees only your own apps' open files and connections,
- can lower an app's priority but not raise it above normal,
- can't end, pause or change system processes or other users' apps.

To lift these limits, start it from a terminal with `sudo -E lookout --no-sandbox`. **Settings → Root → How?** copies the exact command for your install to the clipboard.

### For the Windows page on other X11 desktops

```bash
sudo apt install wmctrl xdotool x11-utils     # Ubuntu, Debian, Mint
sudo pacman -S wmctrl xdotool xorg-xprop      # Arch
sudo dnf install wmctrl xdotool xprop         # Fedora
```

### Troubleshooting

- **The AppImage doesn't start on Ubuntu 24.04 or later.** Ubuntu blocks the sandbox Electron apps use. Install the `.deb` instead (it includes the AppArmor profile Ubuntu needs), or run the AppImage with `--no-sandbox`.
- **The AppImage says it needs FUSE.** Install `libfuse2` (`sudo apt install libfuse2t64` on Ubuntu 24.04), or run it with `--appimage-extract-and-run`.
- **No tray icon on GNOME.** Install the *AppIndicator and KStatusNotifierItem Support* extension.
- **Network speeds show "–".** Install `iproute2`, which provides `ss`.

## Develop

```bash
npm test       # unit tests (monitor, rules, diagnosis, Linux parsing)
npm run dev    # run with DevTools
```

| Path | What's there |
| --- | --- |
| `src/main/main.js` | Window, tray, sampling loop, actions, focus mode, IPC |
| `src/main/monitor.js` | Live rates, one hour of history, events, leak detection |
| `src/main/diagnose.js` | The "Why is it slow?" findings |
| `src/main/rules.js` | The rules engine |
| `src/main/platform/win.js`, `helper.cs` | Windows backend and its native helper |
| `src/main/platform/linux.js` | Linux backend: `/proc`, `ss`, signals, nice values, wmctrl |
| `src/main/platform/kwin.js` | KDE Plasma window control through KWin scripts over D-Bus (Wayland and X11) |
| `src/main/platform/desktop.js` | App names and icons from `.desktop` files and the icon theme |
| `src/renderer/` | The interface |

Settings live in `%APPDATA%\Lookout\lookout.json` on Windows and `~/.config/Lookout/lookout.json` on Linux.

## License

MIT
