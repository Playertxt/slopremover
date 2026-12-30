'use strict';
// Thin Grok Responses client: streaming, tool calls, prompt cache key. No SDK.

const API = 'https://api.grok.com/v1/responses';
const DEFAULT_MODEL = 'grok-4.7';
const DEFAULT_EFFORT = 'low';

function parseSseBlock(block) {
  const data = [];
  for (const line of String(block || '').split(/\r?\n/)) {
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  const payload = data.join('\n').trim();
  if (!payload || payload === '[DONE]') return null;
  try { return JSON.parse(payload); } catch (_) { return null; }
}

async function readStream(res, onEvent) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let completed = null;
  const items = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    const parts = buf.split(/\n\n/);
    buf = parts.pop();
    for (const part of parts) {
      const ev = parseSseBlock(part);
      if (!ev) continue;
      if (onEvent) onEvent(ev);
      if (ev.type === 'response.output_item.done' && ev.item) items.push(ev.item);
      if ((ev.type === 'response.completed' || ev.type === 'response.failed' || ev.type === 'response.incomplete') && ev.response) completed = ev.response;
      if (ev.type === 'error') completed = { output: items, status: 'failed', error: ev.error || ev };
    }
  }
  if (!completed) completed = { output: items, status: 'incomplete' };
  else if ((!completed.output || !completed.output.length) && items.length) completed.output = items;
  return completed;
}

function textOf(response) {
  const out = [];
  for (const item of response.output || []) {
    if (item.type !== 'message') continue;
    for (const c of item.content || []) if (c.type === 'output_text' && c.text) out.push(c.text);
  }
  return out.join('');
}

function callsOf(response) {
  return (response.output || []).filter((i) => i.type === 'function_call');
}

async function createResponse({ apiKey, body, fetchImpl = fetch, onEvent, timeoutMs = 300000 }) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify(body),
      signal: ac.signal
    });
    if (!res.ok) {
      let detail = '';
      try { detail = await res.text(); } catch (_) { /* ignore */ }
      const err = new Error('Grok API ' + res.status + (detail ? ': ' + detail.slice(0, 240) : ''));
      err.status = res.status;
      throw err;
    }
    if (body.stream) return readStream(res, onEvent);
    return res.json();
  } finally { clearTimeout(timer); }
}

// One user turn, with a local tool loop. `runTool(name, args)` returns a JSON-serialisable value.
async function runTurn({
  apiKey, model = DEFAULT_MODEL, effort = DEFAULT_EFFORT, cacheKey, instructions, input, tools,
  runTool, onText, onTool, fetchImpl, stream = true, maxRounds = 5
}) {
  let conversation = Array.isArray(input) ? input.slice() : [{ role: 'user', content: String(input || '') }];
  let last = null;
  const usage = { input_tokens: 0, output_tokens: 0, cached_tokens: 0 };
  const evidence = [];

  for (let round = 0; round < maxRounds; round++) {
    const body = {
      model,
      reasoning: { effort },
      store: false,
      prompt_cache_key: cacheKey || undefined,
      instructions,
      input: conversation,
      tools,
      stream: !!stream,
      include: ['reasoning.encrypted_content'],
      max_output_tokens: 1200
    };
    last = await createResponse({
      apiKey, body, fetchImpl,
      onEvent: (ev) => { if (ev.type === 'response.output_text.delta' && ev.delta && onText) onText(ev.delta); }
    });
    if (last.usage) {
      usage.input_tokens += last.usage.input_tokens || last.usage.prompt_tokens || 0;
      usage.output_tokens += last.usage.output_tokens || last.usage.completion_tokens || 0;
      const cached = (last.usage.input_tokens_details && last.usage.input_tokens_details.cached_tokens)
        || (last.usage.prompt_tokens_details && last.usage.prompt_tokens_details.cached_tokens) || 0;
      usage.cached_tokens += cached;
    }
    const calls = callsOf(last);
    if (!calls.length) {
      const trace = conversation.concat(last.output && last.output.length ? last.output : [{ role: 'assistant', content: textOf(last) }]);
      return { text: textOf(last), response: last, usage, evidence, rounds: round + 1, trace };
    }
    conversation = conversation.concat(last.output || []);
    for (const call of calls) {
      let args = {};
      try { args = JSON.parse(call.arguments || '{}'); } catch (_) { args = {}; }
      if (onTool) onTool(call.name, args);
      let result;
      try { result = await runTool(call.name, args); } catch (e) { result = { error: e.message }; }
      evidence.push({ tool: call.name, args, result });
      conversation.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
    }
  }
  return { text: textOf(last) || 'Stopped after too many tool calls.', response: last, usage, evidence, rounds: maxRounds, trace: conversation };
}

module.exports = { API, DEFAULT_MODEL, DEFAULT_EFFORT, parseSseBlock, textOf, callsOf, createResponse, runTurn };
