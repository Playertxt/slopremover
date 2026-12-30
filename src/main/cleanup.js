'use strict';
// One-click cleanup plan: background bloat and idle hogs. Nothing runs until the user approves.

const { fmtBytes, looksLikeGame } = require('./diagnose');
const { prettyName } = require('./evidence');

const STARTUP_JUNK = /update|helper|crash|telemetry|compat|assistant|notifier|miner|tracker|onedrive|dropbox/i;
const LAUNCHERS = /^(steam|epicgameslauncher|origin|eadesktop|battle\.net|galaxyclient)(\.exe)?$/i;

function plan({ snap, monitor, displayName, protection, foreground, autostart = [] }) {
  const items = [];
  if (!snap) return { items, summary: 'No sample yet.' };
  const name = (k) => prettyName(displayName(k) || k);
  const fg = String(foreground || '').toLowerCase();
  const byApp = new Map();
  for (const p of snap.procs) {
    if (p.self) continue;
    const a = byApp.get(p.app) || { app: p.app, cpu: 0, mem: 0, windows: 0, user: false, procs: [] };
    a.cpu += p.cpu || 0;
    a.mem += Math.max(0, p.mem || 0);
    a.windows += p.windows || 0;
    a.user = a.user || p.user;
    a.procs.push(p);
    byApp.set(p.app, a);
  }

  for (const a of byApp.values()) {
    if (a.app === fg) continue;
    if (!a.user) continue;
    const prot = a.procs.some((p) => protection && protection(p));
    if (prot) continue;
    const idle = a.cpu < 3;
    const background = a.windows === 0;
    if (background && a.mem >= 400 * 2 ** 20) {
      items.push({
        id: 'pause-' + a.app, app: a.app, label: name(a.app), action: 'pause', reversible: true,
        reason: `${name(a.app)} has no window and is holding ${fmtBytes(a.mem)}. Pausing it is reversible.`
      });
    } else if (background && idle && a.mem >= 150 * 2 ** 20) {
      items.push({
        id: 'lower-' + a.app, app: a.app, label: name(a.app), action: 'lower', reversible: true,
        reason: `${name(a.app)} is idle in the background with ${fmtBytes(a.mem)}. Lowering its priority keeps it from jumping in front of the app you are using.`
      });
    } else if (fg && looksLikeGame(fg) && LAUNCHERS.test(a.app) && a.cpu < 8) {
      items.push({
        id: 'lower-launch-' + a.app, app: a.app, label: name(a.app), action: 'lower', reversible: true,
        reason: `${name(a.app)} is a launcher sitting behind the game. Lowering it is reversible and keeps a download or update from hitching the game.`
      });
    } else if (!background && idle && a.mem >= 1.5 * 2 ** 30 && monitor && monitor.appAboveFor(a.app, 'cpu', 8) === 0) {
      items.push({
        id: 'lower-idle-' + a.app, app: a.app, label: name(a.app), action: 'lower', reversible: true,
        reason: `${name(a.app)} is open but idle, using ${fmtBytes(a.mem)}. Lowering priority leaves it available.`
      });
    }
  }

  const startup = [];
  for (const entry of autostart) {
    const label = entry.name || entry;
    if (STARTUP_JUNK.test(label)) startup.push({ name: label, path: entry.path || '', junk: true });
  }

  items.sort((a, b) => a.label.localeCompare(b.label));
  const summary = items.length
    ? `${items.length} safe step${items.length === 1 ? '' : 's'}: pause or lower background apps. Nothing ends unless you choose that later.`
    : 'No background bloat stood out. The apps using the machine look like ones you have open.';
  return { items: items.slice(0, 8), startup, summary };
}

module.exports = { plan, STARTUP_JUNK };
