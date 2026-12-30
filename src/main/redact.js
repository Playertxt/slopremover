'use strict';
// Strip usernames, home paths and secrets before anything leaves the machine.

const os = require('os');

const SECRET_RE = [
  /\b(?:xai|sk|ghp|gho|github_pat|xox[baprs])[-_A-Za-z0-9]{8,}\b/g,
  /\bBearer\s+[A-Za-z0-9._\-+=\/]{8,}/gi,
  /\b(?:api[_-]?key|token|secret|password|passwd|pwd)\s*[:=]\s*\S+/gi,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
];

function identity() {
  let user = '';
  try { user = os.userInfo().username || ''; } catch (_) { user = process.env.USER || process.env.USERNAME || ''; }
  const home = os.homedir() || '';
  return { user, home };
}

function redactText(input, id = identity()) {
  let s = String(input == null ? '' : input);
  if (!s) return s;
  if (id.home) {
    const home = id.home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(home, 'gi'), '~');
  }
  s = s.replace(/([A-Za-z]:\\Users\\)[^\\\/]+/gi, '$1<user>');
  s = s.replace(/(\/(?:home|Users)\/)[^\/\s]+/g, '$1<user>');
  if (id.user && id.user.length >= 2) {
    const u = id.user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp('\\b' + u + '\\b', 'gi'), '<user>');
  }
  for (const re of SECRET_RE) s = s.replace(re, '<redacted>');
  return s;
}

function redactValue(v, id = identity()) {
  if (v == null) return v;
  if (typeof v === 'string') return redactText(v, id);
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map((x) => redactValue(x, id));
  if (typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = redactValue(val, id);
    return out;
  }
  return v;
}

// Process names and command lines are attacker-controlled. Wrap them so the model treats them as data.
function untrusted(label, value) {
  return { untrusted: true, label, value: redactText(value) };
}

module.exports = { identity, redactText, redactValue, untrusted };
