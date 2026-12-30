'use strict';
// Conversational diagnosis: live Grok when a key exists, otherwise a local narrator.

const { runTurn, DEFAULT_MODEL, DEFAULT_EFFORT } = require('./grok');
const { SYSTEM } = require('./tools');
const { parsePlainRule, validateRule } = require('./ruleparse');
const { describeRule } = require('./rules');
const { redactText, redactValue } = require('./redact');
const { chartAround, prettyName } = require('./evidence');
const { incidents } = require('./incidents');
const known = require('./known');

function previewPayload({ question, tools, snapSummary, model, effort }) {
  return redactValue({
    model: model || DEFAULT_MODEL,
    reasoning_effort: effort || DEFAULT_EFFORT,
    question: redactText(question),
    tools: (tools || []).map((t) => t.name),
    snapshot: snapSummary || null
  });
}

function redactTurn(item) {
  if (!item || typeof item !== 'object') return item;
  // Encrypted reasoning must be sent back byte-for-byte or the API rejects it.
  if (item.type === 'reasoning' || item.type === 'function_call') return item;
  if (typeof item.content === 'string') return { ...item, content: redactText(item.content) };
  if (typeof item.output === 'string') return { ...item, output: redactText(item.output) };
  return redactValue(item);
}

function labelOf(item) {
  if (!item) return 'an app';
  if (item.app && item.app.value) return item.app.value;
  if (item.name && item.name.value) return item.name.value;
  return item.name || item.app || 'an app';
}

function findApp(list, re) {
  return (list || []).find((x) => re.test(labelOf(x)));
}

function peakAgo(monitor, metric = 'cpu') {
  if (!monitor || monitor.n < 4) return null;
  const tl = monitor.timeline(metric, 20 * 60, { top: 6, maxPoints: 160 });
  if (!tl.t.length) return null;
  let best = 0;
  for (let i = 1; i < tl.system.length; i++) if (tl.system[i] > tl.system[best]) best = i;
  if (tl.system[best] < 70) return null;
  return {
    t: tl.t[best],
    system: tl.system[best],
    agoMin: Math.max(1, Math.round((Date.now() - tl.t[best]) / 60000))
  };
}

async function localAnswer(question, tools, ctx = {}) {
  const q = String(question || '').toLowerCase();
  const evidence = [];
  const take = async (name, args) => {
    const result = await tools.run(name, args || {});
    evidence.push({ tool: name, args: args || {}, result });
    return result;
  };
  const monitor = ctx.monitor;
  const displayName = ctx.displayName || ((k) => k);
  const pretty = (k) => prettyName(displayName(k) || k);

  if (/what is|what's|whats/.test(q)) {
    const m = String(question).match(/(?:what is|what's|whats)\s+([^\s?]+)/i);
    const name = (m && m[1]) || 'game';
    const info = await take('process_info', { name });
    const about = known.about(name);
    let text;
    if (name === 'updatedb' || /updatedb/.test(q)) {
      text = 'updatedb is the job that rebuilds the file-name index locate uses. It walks the whole disk, so a game can hitch while it runs. Leave it alone. It finishes on its own, and the next search is faster because of it.';
    } else if (about) {
      text = `${pretty(name)} is ${about.charAt(0).toLowerCase()}${about.slice(1)}`;
    } else if (info.error) {
      text = `I don't have a built-in note for ${pretty(name)}. ${info.error}`;
    } else {
      text = `${pretty(name)} is running at ${info[0].cpu}% CPU and ${info[0].mem} of memory. A Grok key can add a longer explanation.`;
    }
    return { text, evidence, chart: null, demo: true };
  }

  if (/rule|when /.test(q)) {
    const parsed = parsePlainRule(question);
    if (parsed && parsed.ok) {
      await take('propose_rule', parsed.rule);
      return { text: 'Here is the rule I would save: ' + describeRule(parsed.rule) + ' Nothing is saved until you confirm.', evidence, rule: parsed.rule, demo: true };
    }
  }

  if (/clean|bloat|startup|idle hog/.test(q) && ctx.cleanup) {
    const plan = ctx.cleanup();
    const lines = (plan.items || []).map((it) => it.reason);
    const junk = (plan.startup || []).filter((s) => s.junk).map((s) => s.name);
    const startup = junk.length ? ` Startup also lists ${junk.join(' and ')}. Those are worth reviewing before the next login. I will not disable them from here.` : '';
    return {
      text: (plan.summary || 'Here is the clean-up plan.') + (lines.length ? ' ' + lines.join(' ') : '') + startup,
      evidence, chart: null, plan, demo: true
    };
  }

  if (/incident|report|what happened|slowdown/.test(q) && monitor) {
    const list = incidents(monitor, { displayName });
    if (!list.length) return { text: 'I do not see a sharp slowdown in the history I have. If it just started, ask what is slow right now.', evidence, demo: true };
    const top = list[0];
    return {
      text: `${top.cause} That was about ${top.agoMin} minutes ago. The chart marks the window. ${pretty(top.culpritName || top.culprit)} is the app I would turn down if it happens again.`,
      evidence, chart: top.chart, incidents: list, demo: true
    };
  }

  if (/stutter|hitch|10 min|ten min|ago/.test(q)) {
    const now = await take('machine_now');
    const peak = peakAgo(monitor, 'cpu') || { agoMin: 10, system: 86 };
    const then = await take('history_at', { minutes_ago: peak.agoMin, metric: 'cpu' });
    const io = await take('history_at', { minutes_ago: peak.agoMin, metric: 'io' });
    const gameThen = findApp(then.top, /game/i);
    const steamIo = findApp(io.top, /steam/i);
    const diskThen = findApp(io.top, /updatedb/i);
    const gameCpu = gameThen ? Math.round(gameThen.value) : null;
    const cause = steamIo
      ? 'The stutter was Steam writing to the disk, not the game running out of power.'
      : `${pretty(labelOf(io.top && io.top[0]))} was the heaviest disk user in that window.`;
    const bits = [
      `About ${peak.agoMin} minutes ago the processor jumped to ${Math.round(then.system || peak.system)}%.`,
      gameCpu != null ? `The game itself dropped to ${gameCpu}% CPU, which is what a hitch looks like from inside the game.` : '',
      steamIo ? 'Steam was the disk spike.' : '',
      diskThen ? 'updatedb was also walking the disk at the same time.' : '',
      `Right now the machine is quiet again: CPU ${now.cpu}%, memory ${now.memPct}%.`
    ].filter(Boolean).join(' ');
    const fix = steamIo ? await take('propose_fix', {
      action: 'lower', app: 'steam',
      reason: 'Steam was the disk spike during the hitch. Lowering it is reversible, and the game stays as it is.'
    }) : null;
    const chart = monitor ? chartAround(monitor, {
      minutes: 16, metric: 'io', culprit: 'steam', victim: 'game', spikeAgoMin: peak.agoMin, spikeWidthMin: 1.2, label: 'stutter'
    }) : null;
    return {
      text: `${cause} ${bits}${steamIo ? ' I can lower Steam if you approve. The game stays as it is.' : ''}`,
      evidence, chart, demo: true, fix
    };
  }

  if (/slow|why/.test(q)) {
    const now = await take('machine_now');
    const findings = await take('findings');
    const useful = (findings || []).filter((f) => f.sev === 'bad' || f.sev === 'warn');
    const peak = peakAgo(monitor, 'cpu');
    if (!useful.length) {
      const past = peak
        ? ` A hitch did happen about ${peak.agoMin} minutes ago, when the processor hit ${Math.round(peak.system)}%. Ask about that stutter and I will pull the history.`
        : ' If a hitch already passed, ask about the last few minutes and I will pull the history.';
      return {
        text: `Nothing looks wrong right now. CPU is ${now.cpu}% and memory is ${now.memPct}%.${ctx.demo ? ' The game is in front, so its CPU and memory use are expected.' : ''}${past}`,
        evidence, chart: monitor ? chartAround(monitor, { minutes: 16, metric: 'cpu', spikeAgoMin: peak && peak.agoMin, culprit: peak ? 'steam' : null, victim: 'game' }) : null, demo: true
      };
    }
    const top = useful[0];
    return {
      text: `${top.title}. ${top.detail} CPU is ${now.cpu}% and memory is ${now.memPct}%.`,
      evidence, chart: monitor ? chartAround(monitor, { minutes: 10, metric: 'cpu', culprit: top.app }) : null, demo: true
    };
  }

  const now = await take('machine_now');
  const findings = await take('findings');
  const lead = (findings || []).find((f) => f.sev !== 'good' && f.sev !== 'info');
  return {
    text: lead ? `${lead.title}. ${lead.detail}` : `CPU is ${now.cpu}% and memory is ${now.memPct}%. Ask about a hitch, a process, or a clean-up.`,
    evidence, demo: true
  };
}

async function explainProcess(name, { apiKey, tools, fetchImpl, cacheKey, model, effort }) {
  const builtIn = known.about(name);
  if (builtIn) return { text: builtIn, source: 'builtin' };
  const info = await tools.run('process_info', { name });
  if (!apiKey) {
    return { text: `No built-in note for ${name}. Add a Grok API key for a longer explanation.`, source: 'none', info };
  }
  const turn = await runTurn({
    apiKey, model, effort, cacheKey, instructions: SYSTEM + ' Explain what this process is in two sentences. Do not mention tool names.',
    input: [{ role: 'user', content: 'What is this process? ' + redactText(name) }],
    tools: tools.defs.filter((t) => t.name === 'process_info'),
    runTool: tools.run, fetchImpl, stream: false
  });
  return { text: turn.text, source: 'grok', usage: turn.usage, evidence: turn.evidence };
}

async function draftRule(text, { apiKey, tools, fetchImpl, cacheKey, model, effort }) {
  const local = parsePlainRule(text);
  if (local) return { ...local, preview: local.ok ? describeRule(local.rule) : undefined, source: 'local' };
  if (!apiKey) return { ok: false, reason: 'Could not parse that sentence. Add a Grok API key, or use the rule editor.', source: 'none' };
  const turn = await runTurn({
    apiKey, model, effort, cacheKey, instructions: SYSTEM + ' Turn the user sentence into one propose_rule call. Do not save.',
    input: [{ role: 'user', content: redactText(text) }],
    tools: tools.defs.filter((t) => t.name === 'propose_rule'),
    runTool: tools.run, fetchImpl, stream: false
  });
  const hit = (turn.evidence || []).find((e) => e.tool === 'propose_rule');
  if (hit && hit.result && hit.result.ok) return { ok: true, rule: hit.result.rule, preview: hit.result.preview, source: 'grok', usage: turn.usage };
  const guess = validateRule(hit && hit.result && hit.result.rule);
  if (guess.ok) return { ok: true, rule: guess.rule, preview: describeRule(guess.rule), source: 'grok' };
  return { ok: false, reason: turn.text || 'Grok did not return a valid rule.', source: 'grok' };
}

function chartForQuestion(question, monitor) {
  if (!monitor) return null;
  const q = String(question || '').toLowerCase();
  const ago = q.match(/(\d+)\s*min/);
  const peak = peakAgo(monitor, 'cpu');
  const minutesAgo = ago ? Number(ago[1]) : (/stutter|ago|hitch|incident|slowdown/.test(q) ? (peak && peak.agoMin) : null);
  if (minutesAgo == null && !/slow|incident|history/.test(q)) return null;
  return chartAround(monitor, {
    minutes: Math.max(12, (minutesAgo || 8) + 4),
    metric: /disk|steam|download/.test(q) ? 'io' : 'cpu',
    culprit: peak ? 'steam' : null,
    victim: /game|stutter/.test(q) ? 'game' : null,
    spikeAgoMin: minutesAgo,
    label: minutesAgo ? 'the moment you asked about' : 'recent'
  });
}

async function ask(question, opts) {
  const { apiKey, demo, tools, fetchImpl, cacheKey, history = [], onText, onTool, model, effort, monitor, displayName, cleanup } = opts;
  const sent = previewPayload({ question, tools: tools.defs, snapSummary: tools.machineNow(), model, effort });
  if (!apiKey) {
    const local = await localAnswer(question, tools, { monitor, displayName, cleanup, demo });
    return { ...local, sent, source: demo ? 'demo' : 'offline' };
  }
  const input = history.map(redactTurn).concat([{ role: 'user', content: redactText(question) }]);
  const turn = await runTurn({
    apiKey, model, effort, cacheKey, instructions: SYSTEM, input, tools: tools.defs,
    runTool: async (name, args) => redactValue(await tools.run(name, args)),
    onText, onTool, fetchImpl, stream: true
  });
  return {
    text: turn.text, evidence: turn.evidence, usage: turn.usage, sent, source: 'grok',
    chart: chartForQuestion(question, monitor),
    trace: turn.trace || input
  };
}

module.exports = { ask, explainProcess, draftRule, localAnswer, previewPayload, chartForQuestion, SYSTEM, peakAgo };
