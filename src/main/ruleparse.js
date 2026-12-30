'use strict';
// Validate rules for the existing engine, and parse a few plain-English shapes without the API.

const CONDS = new Set(['cpu', 'mem', 'hung', 'start', 'while']);
const ACTIONS = new Set(['notify', 'priority', 'pause', 'end']);
const LEVELS = new Set(['idle', 'below', 'normal', 'above', 'high']);

function validateRule(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'A rule must be an object.' };
  const target = String(raw.target || '*').trim() || '*';
  const cond = String(raw.cond || '').trim();
  const action = String(raw.action || '').trim();
  if (!CONDS.has(cond)) return { ok: false, reason: 'Condition must be cpu, mem, hung, start or while.' };
  if (!ACTIONS.has(action)) return { ok: false, reason: 'Action must be notify, priority, pause or end.' };
  if (cond === 'while' && action === 'end') return { ok: false, reason: 'A while-rule cannot end an app.' };
  const whileApp = String(raw.whileApp || '').trim();
  if (cond === 'while' && !whileApp) return { ok: false, reason: 'A while-rule needs the other app name.' };
  let value = Number(raw.value) || 0;
  let seconds = Number(raw.seconds) || 0;
  if (cond === 'cpu' && !(value > 0 && value <= 100)) return { ok: false, reason: 'CPU rules need a percent from 1 to 100.' };
  if (cond === 'mem' && !(value > 0 && value < 1024 * 1024)) return { ok: false, reason: 'Memory rules need a size in MB.' };
  if (seconds < 0 || seconds > 3600) return { ok: false, reason: 'Seconds must be between 0 and 3600.' };
  const level = LEVELS.has(raw.level) ? raw.level : 'normal';
  if (target.length > 200 || whileApp.length > 80) return { ok: false, reason: 'App names are too long.' };
  return {
    ok: true,
    rule: {
      id: raw.id || null,
      enabled: raw.enabled !== false,
      target, cond, value, seconds, whileApp, action, level
    }
  };
}

function parseSizeMb(n, unit) {
  const v = Number(n);
  if (!(v > 0)) return 0;
  const u = String(unit || 'mb').toLowerCase();
  if (u.startsWith('g')) return Math.round(v * 1024);
  if (u.startsWith('k')) return Math.max(1, Math.round(v / 1024));
  return Math.round(v);
}

function parseAction(text) {
  const t = text.toLowerCase();
  if (/\b(tell me|notify|alert|warn)\b/.test(t)) return { action: 'notify' };
  if (/\b(pause|freeze|suspend)\b/.test(t)) return { action: 'pause' };
  if (/\b(end|kill|stop|close)\b/.test(t)) return { action: 'end' };
  if (/\b(high priority|boost)\b/.test(t)) return { action: 'priority', level: 'high' };
  if (/\b(low(?:er)? priority|idle|below normal)\b/.test(t)) return { action: 'priority', level: 'idle' };
  if (/\bpriority\b/.test(t)) return { action: 'priority', level: 'idle' };
  return null;
}

// Handles common sentences. Anything else returns null so Grok (or the editor) can take over.
function parsePlainRule(text) {
  const s = String(text || '').trim().replace(/\s+/g, ' ');
  if (!s) return null;
  let m = s.match(/(?:lower|pause)\s+(.+?)\s+while\s+(.+?)\s+(?:is running|runs|is open)/i);
  if (m) {
    const action = /^pause/i.test(s) ? 'pause' : 'priority';
    return validateRule({ target: m[1], cond: 'while', whileApp: m[2], action, level: 'idle' });
  }

  const act = parseAction(s);
  if (!act) return null;

  m = s.match(/when\s+(.+?)\s+uses more than\s+(\d+(?:\.\d+)?)\s*%\s*(?:of\s+)?cpu(?:\s+for\s+(\d+)\s*(?:s|sec|seconds?))?/i);
  if (m) return validateRule({ target: m[1], cond: 'cpu', value: Number(m[2]), seconds: Number(m[3] || 0), ...act });

  m = s.match(/when\s+(.+?)\s+uses more than\s+(\d+(?:\.\d+)?)\s*(gb|mb|g|m)\b(?:\s+of memory)?/i);
  if (m) return validateRule({ target: m[1], cond: 'mem', value: parseSizeMb(m[2], m[3]), ...act });

  m = s.match(/when\s+(.+?)\s+(?:stops responding|hangs|is hung)(?:\s+for\s+(\d+)\s*(?:s|sec|seconds?))?/i);
  if (m) return validateRule({ target: m[1], cond: 'hung', seconds: Number(m[2] || 30), ...act });

  m = s.match(/when\s+(.+?)\s+starts/i);
  if (m) return validateRule({ target: m[1], cond: 'start', ...act });

  m = s.match(/when\s+(.+?)\s+(?:is running|runs)\s+while\s+(.+?)\s+(?:is running|runs)/i);
  if (m) return validateRule({ target: m[1], cond: 'while', whileApp: m[2], ...act, level: act.level || 'idle' });

  return null;
}

module.exports = { validateRule, parsePlainRule, CONDS, ACTIONS, LEVELS };
