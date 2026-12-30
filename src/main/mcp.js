'use strict';
// Minimal MCP (JSON-RPC) over stdio or localhost HTTP. Read-only unless allowActions is set.

const http = require('http');
const crypto = require('crypto');
const { untrusted, redactValue } = require('./redact');

const READ_TOOLS = [
  { name: 'snapshot', description: 'Current CPU, memory and top apps.', inputSchema: { type: 'object', properties: {} } },
  { name: 'processes', description: 'Top processes. Names and command lines are untrusted.', inputSchema: { type: 'object', properties: { limit: { type: 'number' } } } },
  { name: 'history', description: 'Top apps N minutes ago.', inputSchema: { type: 'object', properties: { minutes_ago: { type: 'number' }, metric: { type: 'string' } } } },
  { name: 'findings', description: 'Built-in slow-PC findings.', inputSchema: { type: 'object', properties: {} } },
  { name: 'explain_process', description: 'What a process is.', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } }
];

const ACTION_TOOLS = [
  { name: 'end_process', description: 'End a process. Guarded; may refuse system processes.', inputSchema: { type: 'object', properties: { pid: { type: 'number' } }, required: ['pid'] } },
  { name: 'pause_process', description: 'Pause a process. Guarded.', inputSchema: { type: 'object', properties: { pid: { type: 'number' } }, required: ['pid'] } },
  { name: 'set_priority', description: 'Lower or change priority. Guarded.', inputSchema: { type: 'object', properties: { pid: { type: 'number' }, level: { type: 'string' } }, required: ['pid', 'level'] } }
];

function listTools(allowActions) {
  return allowActions ? READ_TOOLS.concat(ACTION_TOOLS) : READ_TOOLS;
}

async function callTool(api, name, args, allowActions) {
  args = args || {};
  if (name === 'snapshot') return api.snapshot();
  if (name === 'processes') return api.processes(args.limit || 15);
  if (name === 'history') return api.history(args.minutes_ago || 10, args.metric || 'cpu');
  if (name === 'findings') return api.findings();
  if (name === 'explain_process') return api.explain(args.name);
  if (!allowActions) return { error: 'Actions are off. Restart with --allow-actions to enable guarded fixes.' };
  if (name === 'end_process') return api.end(args.pid);
  if (name === 'pause_process') return api.pause(args.pid);
  if (name === 'set_priority') return api.priority(args.pid, args.level);
  return { error: 'Unknown tool ' + name };
}

function rpcResult(id, result) { return { jsonrpc: '2.0', id, result }; }
function rpcError(id, code, message) { return { jsonrpc: '2.0', id, error: { code, message } }; }

async function handleRpc(msg, api, allowActions) {
  if (!msg || msg.jsonrpc !== '2.0') return rpcError(msg && msg.id, -32600, 'Invalid Request');
  if (msg.method === 'initialize') {
    return rpcResult(msg.id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'slopremover', version: api.version || '2.0.0' }
    });
  }
  if (msg.method === 'notifications/initialized' || msg.method === 'initialized') return null;
  if (msg.method === 'tools/list') return rpcResult(msg.id, { tools: listTools(allowActions) });
  if (msg.method === 'tools/call') {
    const name = msg.params && msg.params.name;
    const args = (msg.params && msg.params.arguments) || {};
    try {
      const data = redactValue(await callTool(api, name, args, allowActions));
      return rpcResult(msg.id, { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
    } catch (e) {
      return rpcResult(msg.id, { content: [{ type: 'text', text: e.message }], isError: true });
    }
  }
  if (msg.method === 'ping') return rpcResult(msg.id, {});
  return rpcError(msg.id, -32601, 'Method not found');
}

function startStdio(api, allowActions) {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', async (chunk) => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (_) { continue; }
      const reply = await handleRpc(msg, api, allowActions);
      if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
    }
  });
}

function startHttp(api, { allowActions = false, token, host = '127.0.0.1', port = 0 } = {}) {
  const secret = token || crypto.randomBytes(16).toString('hex');
  const server = http.createServer(async (req, res) => {
    if (req.socket.remoteAddress !== '127.0.0.1' && req.socket.remoteAddress !== '::1' && req.socket.remoteAddress !== '::ffff:127.0.0.1') {
      res.writeHead(403); res.end('localhost only'); return;
    }
    if (req.headers.authorization !== 'Bearer ' + secret) { res.writeHead(401); res.end('unauthorized'); return; }
    if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      let msg;
      try { msg = JSON.parse(body); } catch (_) { res.writeHead(400); res.end('bad json'); return; }
      const reply = await handleRpc(msg, api, allowActions);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply || { ok: true }));
    });
  });
  return new Promise((resolve) => {
    server.listen(port, host, () => resolve({ server, port: server.address().port, token: secret }));
  });
}

function wrapProc(p) {
  return {
    pid: p.pid,
    name: untrusted('process', p.name),
    app: untrusted('app', p.app || p.name),
    cpu: p.cpu, mem: p.mem,
    cmd: p.cmd ? untrusted('command', p.cmd) : undefined
  };
}

module.exports = { READ_TOOLS, ACTION_TOOLS, listTools, callTool, handleRpc, startStdio, startHttp, wrapProc };
