'use strict';
// Reads the installed .desktop files so Linux apps get their real names, descriptions and icons.

const fs = require('fs');
const os = require('os');
const path = require('path');

const home = os.homedir();
const dataDirs = () => {
  const xdgHome = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  const xdg = (process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean);
  const extra = [path.join(home, '.local/share/flatpak/exports/share'), '/var/lib/flatpak/exports/share', '/var/lib/snapd/desktop'];
  return [...new Set([xdgHome, ...xdg, ...extra])];
};

// Parses the [Desktop Entry] group of a .desktop file. Localised keys (Name[de]=…) are ignored.
function parseDesktopEntry(text) {
  const e = {};
  let inEntry = false;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    if (line[0] === '[') { inEntry = line === '[Desktop Entry]'; continue; }
    if (!inEntry) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const k = line.slice(0, eq).trim();
    if (k.includes('[')) continue;
    e[k] = line.slice(eq + 1).trim();
  }
  return e;
}

// The program an Exec= line starts: skips `env VAR=x`, field codes and quotes.
function execProgram(exec) {
  const words = [];
  const re = /"((?:[^"\\]|\\.)*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(exec || '')))) words.push(m[1] != null ? m[1].replace(/\\(.)/g, '$1') : m[2]);
  let i = 0;
  if (words[i] && path.basename(words[i]) === 'env') { i++; while (words[i] && (/^\w+=/.test(words[i]) || words[i].startsWith('-'))) i++; }
  const prog = words[i] || '';
  return /^%[a-zA-Z]$/.test(prog) ? '' : prog;
}

function which(prog) {
  if (!prog) return '';
  if (prog.includes('/')) return prog;
  for (const dir of (process.env.PATH || '/usr/local/bin:/usr/bin:/bin').split(':')) {
    const f = path.join(dir, prog);
    try { if (fs.statSync(f).isFile()) return f; } catch (_) { /* next */ }
  }
  return '';
}

function realpath(f) { try { return fs.realpathSync(f); } catch (_) { return ''; } }

class DesktopIndex {
  constructor() {
    this.byPath = new Map();
    this.byName = new Map();
    this.builtAt = 0;
    this.iconCache = new Map();
    this.iconDirs = null;
  }

  build() {
    this.byPath.clear();
    this.byName.clear();
    // Earlier directories win (the user's own entries override system ones).
    const seen = new Set();
    for (const base of dataDirs()) {
      const dir = path.join(base, 'applications');
      let files = [];
      try { files = fs.readdirSync(dir, { recursive: true }); } catch (_) { continue; }
      for (const f of files) {
        if (!String(f).endsWith('.desktop')) continue;
        const id = String(f).replace(/\//g, '-');
        if (seen.has(id)) continue;
        seen.add(id);
        let e;
        try { e = parseDesktopEntry(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (_) { continue; }
        if (e.Type && e.Type !== 'Application') continue;
        if (!e.Name) continue;
        const entry = { name: e.Name, generic: e.GenericName || '', comment: e.Comment || '', icon: e.Icon || '', hidden: e.NoDisplay === 'true' || e.Hidden === 'true' };
        const progs = [execProgram(e.Exec), e.TryExec].filter(Boolean);
        for (const prog of progs) {
          const full = which(prog);
          for (const p of [full, realpath(full)]) if (p) this._put(this.byPath, p, entry);
          this._put(this.byName, path.basename(prog).toLowerCase(), entry);
        }
        if (e.StartupWMClass) this._put(this.byName, e.StartupWMClass.toLowerCase(), entry);
      }
    }
    this.builtAt = Date.now();
  }

  // Visible menu entries beat hidden helper entries for the same program.
  _put(map, key, entry) {
    const old = map.get(key);
    if (!old || (old.hidden && !entry.hidden)) map.set(key, entry);
  }

  lookup(exe) {
    if (!exe) return null;
    if (Date.now() - this.builtAt > 10 * 60000) this.build();
    const hit = this.byPath.get(exe) || this.byPath.get(realpath(exe));
    if (hit) return hit;
    const base = path.basename(exe).toLowerCase();
    // Generic interpreters would give every script the same name.
    if (/^(python[\d.]*|node|electron[\d.]*|java|bash|sh|perl|ruby|wine.*)$/.test(base)) return null;
    return this.byName.get(base) || null;
  }

  _themes() {
    const themes = [];
    const kde = (() => { try { return fs.readFileSync(path.join(home, '.config', 'kdeglobals'), 'utf8'); } catch (_) { return ''; } })();
    const m = kde.match(/\[Icons\][^[]*?^Theme=(.+)$/m);
    if (m) themes.push(m[1].trim());
    themes.push('breeze', 'Adwaita', 'hicolor');
    return [...new Set(themes)];
  }

  // Directories holding app icons, best first: bitmaps around 48 px, then scalable, then anything.
  _dirs() {
    if (this.iconDirs) return this.iconDirs;
    const out = [];
    const bases = [path.join(home, '.local', 'share', 'icons'), path.join(home, '.icons'), ...dataDirs().map((d) => path.join(d, 'icons'))];
    for (const theme of this._themes()) {
      for (const b of bases) {
        const root = path.join(b, theme);
        let subs = [];
        try { subs = fs.readdirSync(root, { recursive: true }); } catch (_) { continue; }
        for (const s of subs) {
          const parts = String(s).split('/');
          if (parts.length > 2 || !parts.includes('apps')) continue;
          const size = parseInt(parts.find((x) => /^\d+/.test(x)) || '', 10);
          const score = /scalable/.test(s) ? 3 : !size ? 4 : size >= 48 && size <= 128 ? 1 : size > 128 ? 2 : 5;
          out.push({ dir: path.join(root, s), score });
        }
      }
    }
    out.sort((a, b) => a.score - b.score);
    for (const d of dataDirs()) out.push({ dir: path.join(d, 'pixmaps'), score: 6 });
    out.push({ dir: '/usr/share/pixmaps', score: 6 });
    this.iconDirs = out;
    return out;
  }

  // Resolves an Icon= value to a PNG or SVG file the window can show.
  iconFile(icon) {
    if (!icon) return '';
    if (this.iconCache.has(icon)) return this.iconCache.get(icon);
    let found = '';
    if (path.isAbsolute(icon)) found = /\.(png|svg)$/i.test(icon) && fs.existsSync(icon) ? icon : '';
    else {
      for (const { dir } of this._dirs()) {
        for (const ext of ['.png', '.svg']) {
          const f = path.join(dir, icon + ext);
          if (fs.existsSync(f)) { found = f; break; }
        }
        if (found) break;
      }
    }
    this.iconCache.set(icon, found);
    return found;
  }
}

module.exports = { DesktopIndex, parseDesktopEntry, execProgram };
