'use strict';
// API key: environment first, then Electron safeStorage. Never write the key in plain text.

const fs = require('fs');
const path = require('path');

const ENV_NAMES = ['GROK_API_KEY', 'XAI_API_KEY'];

function envKey(env = process.env) {
  for (const n of ENV_NAMES) {
    const v = String(env[n] || '').trim();
    if (v) return { key: v, source: 'env', name: n };
  }
  return null;
}

function keyPath(userData) { return path.join(userData, 'grok-key.bin'); }

function loadStored(userData, safeStorage) {
  const file = keyPath(userData);
  if (!fs.existsSync(file) || !safeStorage || !safeStorage.isEncryptionAvailable()) return null;
  try {
    const key = safeStorage.decryptString(fs.readFileSync(file)).trim();
    return key ? { key, source: 'safeStorage' } : null;
  } catch (_) { return null; }
}

function saveStored(userData, safeStorage, key) {
  key = String(key || '').trim();
  const file = keyPath(userData);
  if (!key) {
    try { fs.unlinkSync(file); } catch (_) { /* already gone */ }
    return { ok: true, stored: false };
  }
  if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
    return { ok: false, reason: 'This system cannot encrypt the key. Set GROK_API_KEY in the environment instead.' };
  }
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(file, safeStorage.encryptString(key));
  return { ok: true, stored: true };
}

function resolveKey(userData, safeStorage, env = process.env) {
  return envKey(env) || loadStored(userData, safeStorage);
}

function keyStatus(userData, safeStorage, env = process.env) {
  const found = resolveKey(userData, safeStorage, env);
  return {
    configured: !!found,
    source: found ? found.source : null,
    envName: found && found.name ? found.name : null,
    encryption: !!(safeStorage && safeStorage.isEncryptionAvailable())
  };
}

module.exports = { ENV_NAMES, envKey, loadStored, saveStored, resolveKey, keyStatus, keyPath };
