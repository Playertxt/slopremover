'use strict';
// Copy Lookout settings into the Slopremover folder on first run.

const fs = require('fs');
const path = require('path');
const os = require('os');

function oldDirs() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return [path.join(appData, 'Lookout')];
  }
  const cfg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return [path.join(cfg, 'Lookout'), path.join(cfg, 'lookout')];
}

function migrate({ userData, exists = fs.existsSync, read = fs.readFileSync, write = fs.writeFileSync, mkdir = fs.mkdirSync, copy = fs.copyFileSync } = {}) {
  const dest = path.join(userData, 'slopremover.json');
  if (exists(dest)) return { migrated: false, reason: 'already present' };
  for (const dir of oldDirs()) {
    const src = path.join(dir, 'lookout.json');
    if (!exists(src)) continue;
    mkdir(userData, { recursive: true });
    copy(src, dest);
    const safety = path.join(dir, 'safety.json');
    if (exists(safety)) copy(safety, path.join(userData, 'safety.json'));
    return { migrated: true, from: src, to: dest };
  }
  return { migrated: false, reason: 'no Lookout settings' };
}

module.exports = { migrate, oldDirs };
