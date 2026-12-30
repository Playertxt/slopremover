'use strict';
// Realistic sample machine used by --demo. History includes a game stutter about 10 minutes ago.

const MB = 2 ** 20;
const GB = 2 ** 30;

let origin = 0;
let sessionNow = 0;

function proc(pid, name, extra = {}) {
  return {
    pid, ppid: extra.ppid || 1, name, exe: extra.exe || ('/usr/bin/' + name), start: 1000 + pid,
    threads: extra.threads || 8, handles: 20, cpu: extra.cpu || 0, mem: extra.mem || 80 * MB,
    priv: extra.priv || extra.mem || 60 * MB, io: extra.io || 0, user: extra.user !== false,
    windows: extra.windows || 0, hung: !!extra.hung, title: extra.title || '', appName: extra.appName
  };
}

function stuttering(ageSec) {
  return ageSec >= 570 && ageSec <= 630;
}

function ensureClock(now) {
  if (!sessionNow) {
    sessionNow = now;
    origin = now - 20 * 60000;
  }
}

function cumIo(t, basePerSec, stutterBoost) {
  const elapsed = Math.max(0, (t - origin) / 1000);
  let n = elapsed * basePerSec;
  const stutterStart = sessionNow - 630000;
  const stutterEnd = sessionNow - 570000;
  if (t > stutterStart) n += Math.min(t, stutterEnd) - stutterStart > 0 ? ((Math.min(t, stutterEnd) - stutterStart) / 1000) * stutterBoost : 0;
  return n;
}

function sampleAtTime(t) {
  const ageSec = Math.max(0, (sessionNow - t) / 1000);
  const stutter = stuttering(ageSec);
  const gameCpu = stutter ? 8 : 38 + Math.sin(ageSec / 9) * 4;
  const chromeCpu = stutter ? 22 : 6;
  const elapsed = Math.max(0, (t - origin) / 1000);
  return {
    t, cpus: 8, cpu: stutter ? 86 : 28, rx: 2 * MB + elapsed * 1200, tx: MB + elapsed * 400, admin: false,
    memTotal: 16 * GB, memUsed: stutter ? 13.2 * GB : 9.4 * GB,
    procs: [
      proc(1, 'systemd', { cpu: 0.1, mem: 12 * MB, user: false, exe: '/usr/lib/systemd/systemd' }),
      proc(410, 'game', { cpu: gameCpu, mem: 3.4 * GB, windows: 1, title: 'Demo Game', io: cumIo(t, 0.2 * MB, 2 * MB), exe: '/opt/demo-game/game' }),
      proc(220, 'steam', { cpu: stutter ? 18 : 2, mem: 420 * MB, windows: 1, io: cumIo(t, 0.05 * MB, 80 * MB), exe: '/usr/bin/steam' }),
      proc(330, 'chrome', { cpu: chromeCpu, mem: 2.1 * GB, windows: 3, title: 'Docs', io: cumIo(t, 0.02 * MB, 0), exe: '/usr/bin/chrome' }),
      proc(331, 'chrome', { cpu: chromeCpu / 3, mem: 380 * MB, appName: 'chrome', io: cumIo(t, 0.01 * MB, 0), exe: '/usr/bin/chrome' }),
      proc(540, 'discord', { cpu: 3, mem: 310 * MB, windows: 1, io: cumIo(t, 0.01 * MB, 0), exe: '/usr/bin/discord' }),
      proc(610, 'code', { cpu: 4, mem: 680 * MB, windows: 1, title: 'project', io: cumIo(t, 0.01 * MB, 0), exe: '/usr/bin/code' }),
      proc(70, 'pipewire', { cpu: 0.4, mem: 28 * MB, user: false, exe: '/usr/bin/pipewire' }),
      proc(880, 'updatedb', { cpu: stutter ? 24 : 0, mem: 40 * MB, io: cumIo(t, 0, 40 * MB), exe: '/usr/bin/updatedb' }),
      proc(910, 'tracker-miner', { cpu: 0.2, mem: 860 * MB, windows: 0, exe: '/usr/bin/tracker-miner' })
    ]
  };
}

function sampleAt(now, ageSec) {
  ensureClock(now);
  return sampleAtTime(now - ageSec * 1000);
}

function backfill(monitor, { minutes = 20, stepMs = 2000, now = Date.now() } = {}) {
  sessionNow = 0;
  ensureClock(now);
  const steps = Math.round(minutes * 60000 / stepMs);
  let snap = null;
  for (let i = steps; i >= 0; i--) snap = monitor.ingest(sampleAtTime(now - i * stepMs));
  return snap;
}

function liveSample(now = Date.now()) {
  ensureClock(now);
  // After the backfill, "now" for stutter ages stays at session start so the spike remains ~10 minutes ago
  // for a short demo session. Counters still advance with wall time.
  return sampleAtTime(now);
}

function disks() {
  return [{ mount: '/', free: 186 * GB, total: 512 * GB }];
}

function autostart() {
  return [
    { name: 'Steam', path: '~/.config/autostart/steam.desktop' },
    { name: 'tracker-miner', path: '~/.config/autostart/tracker-miner.desktop' },
    { name: 'update-notifier', path: '~/.config/autostart/update-notifier.desktop' }
  ];
}

module.exports = { sampleAt, backfill, liveSample, stuttering, disks, autostart };
