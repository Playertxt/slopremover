#!/usr/bin/env node
'use strict';
// Small CLI: status, mcp, doctor. Talks to a running Slopremover when it can, otherwise samples locally.

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { startStdio } = require('./main/mcp');
const { Monitor } = require('./main/monitor');
const { diagnose } = require('./main/diagnose');
const known = require('./main/known');
const { wrapProc } = require('./main/mcp');

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith('-')) || 'status';
const allowActions = argv.includes('--allow-actions');

function userDataGuess() {
  if (process.env.SLOPREMOVER_USER_DATA) return process.env.SLOPREMOVER_USER_DATA;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Slopremover');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Slopremover');
}

function readBridge() {
  try { return JSON.parse(fs.readFileSync(path.join(userDataGuess(), 'mcp.json'), 'utf8')); } catch (_) { return null; }
}

function post(bridge, msg) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(msg);
    const req = http.request({
      host: '127.0.0.1', port: bridge.port, path: '/', method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bridge.token, 'Content-Length': Buffer.byteLength(body) }
    }, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function localApi() {
  if (process.platform !== 'linux' && process.platform !== 'win32') throw new Error('Slopremover supports Windows and Linux.');
  const { createPlatform } = require('./main/platform');
  const platform = createPlatform();
  await platform.init(path.join(os.tmpdir(), 'slopremover-cli'));
  const monitor = new Monitor({ capacity: 120 });
  const sample = async () => {
    const s = await platform.sample();
    return monitor.ingest(s);
  };
  await sample();
  await new Promise((r) => setTimeout(r, 400));
  let snap = await sample();
  const refresh = async () => { snap = await sample(); return snap; };
  return {
    version: '2.0.0',
    snapshot: async () => { await refresh(); return { cpu: snap.cpu, memPct: snap.memPct, procs: snap.procs.length }; },
    processes: async (limit) => { await refresh(); return snap.procs.slice().sort((a, b) => b.cpu - a.cpu).slice(0, limit).map(wrapProc); },
    history: async (minutes, metric) => monitor.at(Date.now() - minutes * 60000, metric, 6),
    findings: async () => { await refresh(); return diagnose({ monitor, snap, displayName: (k) => k, disks: [], uptime: os.uptime(), paused: 0 }); },
    explain: async (name) => ({ name, about: known.about(name) }),
    end: async () => ({ ok: false, reason: 'Start the Slopremover window to run guarded actions.' }),
    pause: async () => ({ ok: false, reason: 'Start the Slopremover window to run guarded actions.' }),
    priority: async () => ({ ok: false, reason: 'Start the Slopremover window to run guarded actions.' })
  };
}

async function remoteApi(bridge) {
  const call = async (name, args) => {
    const reply = await post(bridge, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } });
    if (reply.error) throw new Error(reply.error.message);
    const text = reply.result && reply.result.content && reply.result.content[0] && reply.result.content[0].text;
    try { return JSON.parse(text); } catch (_) { return reply.result; }
  };
  return {
    version: '2.0.0',
    snapshot: () => call('snapshot'),
    processes: (limit) => call('processes', { limit }),
    history: (minutes_ago, metric) => call('history', { minutes_ago, metric }),
    findings: () => call('findings'),
    explain: (name) => call('explain_process', { name }),
    end: (pid) => call('end_process', { pid }),
    pause: (pid) => call('pause_process', { pid }),
    priority: (pid, level) => call('set_priority', { pid, level })
  };
}

async function main() {
  const bridge = readBridge();
  let api = null;
  if (bridge && bridge.port && bridge.token) {
    try { await post(bridge, { jsonrpc: '2.0', id: 0, method: 'ping' }); api = await remoteApi(bridge); } catch (_) { api = null; }
  }
  if (!api) api = await localApi();

  if (cmd === 'mcp') {
    startStdio(api, allowActions && !!bridge);
    return;
  }
  if (cmd === 'status') {
    const snap = await api.snapshot();
    const top = await api.processes(8);
    process.stdout.write(JSON.stringify({ snap, top }, null, 2) + '\n');
    return;
  }
  if (cmd === 'doctor') {
    const q = argv.filter((a) => a !== 'doctor' && !a.startsWith('-')).join(' ') || 'why is my PC slow?';
    const findings = await api.findings();
    const hist = await api.history(10, 'cpu');
    process.stdout.write(JSON.stringify({ question: q, findings, history_10m: hist, note: 'CLI doctor is offline. Open the app for a Grok conversation.' }, null, 2) + '\n');
    return;
  }
  process.stderr.write('Usage: slopremover [status|mcp|doctor] [--allow-actions]\n');
  process.exit(1);
}

main().catch((e) => { process.stderr.write(String(e.stack || e) + '\n'); process.exit(1); });
