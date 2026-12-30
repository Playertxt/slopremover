'use strict';
// KDE Plasma window backend (Wayland and X11). KWin only lets scripts see windows, so for each request Slopremover loads a
// tiny KWin script over D-Bus; the script does the work and calls back into Slopremover's own D-Bus object with the result.

const fs = require('fs');
const os = require('os');
const path = require('path');

let dbus = null;
try { dbus = require('dbus-next'); } catch (_) { /* optional */ }

const IFACE = 'app.slopremover.Bridge';

// Runs inside KWin. `REQ`, `ARGS` and `BUS` are filled in per request.
const PRELUDE = `
const ws = workspace;
const all = () => (typeof ws.windowList === 'function' ? ws.windowList() : ws.clientList());
const find = (id) => all().find((w) => String(w.internalId) === id);
const done = (v) => callDBus(BUS, '/', '${IFACE}', 'Report', REQ, JSON.stringify(v === undefined ? null : v));
const geo = (w) => { const g = w.frameGeometry; return { x: Math.round(g.x), y: Math.round(g.y), w: Math.round(g.width), h: Math.round(g.height) }; };
`;

const LIST = `
try {
  const active = ws.activeWindow || ws.activeClient;
  const out = [];
  for (const w of all()) {
    if (w.desktopWindow || w.dock || w.deleted) continue;
    let ca = null;
    try { const a = ws.clientArea(KWin.MaximizeArea, w); ca = { x: a.x, y: a.y, w: a.width, h: a.height }; } catch (e) { /* ignore */ }
    const g = geo(w);
    out.push({
      id: String(w.internalId), title: String(w.caption || ''), pid: w.pid || 0, cls: String(w.resourceClass || ''),
      normal: !!w.normalWindow, dialog: !!w.dialog, special: !!w.specialWindow, minimized: !!w.minimized,
      skipTaskbar: !!w.skipTaskbar, keepAbove: !!w.keepAbove, opacity: typeof w.opacity === 'number' ? w.opacity : 1,
      hung: !!w.unresponsive, active: w === active, full: !!w.fullScreen,
      max: !!ca && Math.abs(g.x - ca.x) < 2 && Math.abs(g.y - ca.y) < 2 && Math.abs(g.w - ca.w) < 2 && Math.abs(g.h - ca.h) < 2,
      x: g.x, y: g.y, w: g.w, h: g.h
    });
  }
  done(out);
} catch (e) { done({ error: String(e) }); }
`;

const ACT = `
try {
  const [id, action, arg, rect] = ARGS;
  const w = find(id);
  if (!w) { done({ ok: false, reason: 'That window has closed.' }); } else {
    const focus = () => { if ('activeWindow' in ws) ws.activeWindow = w; else ws.activeClient = w; };
    const unhide = () => { w.skipTaskbar = false; w.skipSwitcher = false; w.skipPager = false; w.minimized = false; };
    switch (action) {
      case 'focus': w.minimized = false; focus(); break;
      case 'minimize': w.minimized = true; break;
      case 'maximize': w.setMaximize(true, true); break;
      case 'restore': w.minimized = false; w.setMaximize(false, false); break;
      case 'close': w.closeWindow(); break;
      case 'topmost': w.keepAbove = arg === 1 ? true : arg === 0 ? false : !w.keepAbove; break;
      case 'opacity': w.opacity = Math.max(0.15, Math.min(1, arg / 100)); break;
      case 'hide': w.minimized = true; w.skipTaskbar = true; w.skipSwitcher = true; w.skipPager = true; break;
      case 'show': unhide(); focus(); break;
      case 'bringback': {
        unhide();
        w.opacity = 1;
        if (w.fullScreen) w.fullScreen = false;
        w.setMaximize(false, false);
        let a = rect;
        try { const c = ws.clientArea(KWin.MaximizeArea, w); if (!a) a = { x: c.x, y: c.y, w: c.width, h: c.height }; } catch (e) { /* use rect */ }
        if (!a) a = { x: 0, y: 0, w: 1280, h: 720 };
        const g = w.frameGeometry;
        let W = g.width, H = g.height;
        if (W < 200 || H < 120 || W > a.w || H > a.h) { W = Math.min(900, a.w); H = Math.min(600, a.h); }
        w.frameGeometry = { x: a.x + Math.round((a.w - W) / 2), y: a.y + Math.round((a.h - H) / 2), width: W, height: H };
        focus();
        break;
      }
      default: done({ ok: false, reason: 'Unknown action.' });
    }
    done({ ok: true });
  }
} catch (e) { done({ ok: false, reason: String(e) }); }
`;

class KWinWindows {
  constructor() {
    this.bus = null;
    this.busName = '';
    this.waiting = new Map();
    this.nextReq = 1;
    this.queue = Promise.resolve();
    this.ids = new Map(); // uuid -> small number (the UI uses numeric ids)
    this.uuids = new Map();
    this.nextId = 1;
    this.dir = path.join(os.tmpdir(), `slopremover-kwin-${process.getuid ? process.getuid() : 0}`);
  }

  // True when KWin is running on this session bus and we could register our callback object.
  async init() {
    if (!dbus) return false;
    // Plain socket paths work without dbus-next's optional native module; abstract sockets don't.
    let addr = process.env.DBUS_SESSION_BUS_ADDRESS || '';
    const runtimeBus = process.env.XDG_RUNTIME_DIR ? path.join(process.env.XDG_RUNTIME_DIR, 'bus') : '';
    if ((!addr || /abstract=/.test(addr)) && runtimeBus && fs.existsSync(runtimeBus)) addr = 'unix:path=' + runtimeBus;
    if (!addr) return false;
    try {
      this.bus = dbus.sessionBus({ busAddress: addr });
      this.bus.on('error', () => {});
      const dbusObj = await this.bus.getProxyObject('org.freedesktop.DBus', '/org/freedesktop/DBus');
      const has = await dbusObj.getInterface('org.freedesktop.DBus').NameHasOwner('org.kde.KWin');
      if (!has) { this.close(); return false; }
      const self = this;
      class Bridge extends dbus.interface.Interface {
        Report(req, json) { self._report(req, json); }
      }
      Bridge.configureMembers({ methods: { Report: { inSignature: 'ss', outSignature: '' } } });
      this.busName = `app.slopremover.p${process.pid}`;
      await this.bus.requestName(this.busName, 0);
      this.bus.export('/', new Bridge(IFACE));
      this.scripting = true;
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const probe = await this.list();
      return Array.isArray(probe);
    } catch (e) {
      if (process.env.SLOPREMOVER_DEBUG) console.error('[kwin]', e);
      this.close();
      return false;
    }
  }

  _report(req, json) {
    const w = this.waiting.get(req);
    if (!w) return;
    this.waiting.delete(req);
    clearTimeout(w.timer);
    let v = null;
    try { v = JSON.parse(json); } catch (_) { /* ignore */ }
    w.resolve(v);
  }

  // Scripts run one at a time so KWin never has two of ours loaded at once.
  _run(body, args) {
    const job = this.queue.then(() => this._runNow(body, args));
    this.queue = job.catch(() => {});
    return job;
  }

  async _runNow(body, args) {
    if (!this.scripting) throw new Error('KWin is not available');
    const req = String(this.nextReq++);
    const name = `slopremover_${process.pid}_${req}`;
    const file = path.join(this.dir, name + '.js');
    const src = `const REQ = ${JSON.stringify(req)}; const BUS = ${JSON.stringify(this.busName)}; const ARGS = ${JSON.stringify(args || [])};\n` + PRELUDE + body;
    fs.writeFileSync(file, src, { mode: 0o600 });
    const result = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(req); reject(new Error('KWin did not answer')); }, 4000);
      this.waiting.set(req, { resolve, timer });
    });
    try {
      const id = await this._call('/Scripting', 'org.kde.kwin.Scripting', 'loadScript', 'ss', [file, name]);
      if (id < 0) throw new Error('KWin refused the script');
      let started = false;
      for (const p of [`/Scripting/Script${id}`, `/${id}`]) {
        try { await this._call(p, 'org.kde.kwin.Script', 'run'); started = true; break; } catch (_) { /* try the KWin 5 path */ }
      }
      if (!started) throw new Error('Could not start the KWin script');
      return await result;
    } finally {
      result.catch(() => {});
      try { await this._call('/Scripting', 'org.kde.kwin.Scripting', 'unloadScript', 's', [name]); } catch (_) { /* ignore */ }
      try { fs.unlinkSync(file); } catch (_) { /* ignore */ }
    }
  }

  async _call(objPath, iface, member, signature, body) {
    const msg = new dbus.Message({ destination: 'org.kde.KWin', path: objPath, interface: iface, member, signature: signature || '', body: body || [] });
    const reply = await this.bus.call(msg);
    return reply && reply.body ? reply.body[0] : undefined;
  }

  _num(uuid) {
    let n = this.ids.get(uuid);
    if (!n) { n = this.nextId++; this.ids.set(uuid, n); this.uuids.set(n, uuid); }
    return n;
  }

  async list() {
    const r = await this._run(LIST);
    if (!Array.isArray(r)) return null;
    const live = new Set(r.map((w) => w.id));
    for (const [uuid, n] of this.ids) if (!live.has(uuid)) { this.ids.delete(uuid); this.uuids.delete(n); }
    return r.map((w) => ({ ...w, id: this._num(w.id) }));
  }

  async action(id, action, arg, rect) {
    const uuid = this.uuids.get(Number(id));
    if (!uuid) return { ok: false, reason: 'That window has closed.' };
    const r = await this._run(ACT, [uuid, action, arg == null ? -1 : arg, rect || null]);
    return r && typeof r === 'object' ? r : { ok: false, reason: "KWin didn't answer." };
  }

  close() {
    try { if (this.bus) this.bus.disconnect(); } catch (_) { /* ignore */ }
    this.bus = null;
    this.scripting = null;
  }
}

module.exports = { KWinWindows };
