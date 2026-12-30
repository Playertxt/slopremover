'use strict';
/* global window, document */
(function () {
  const boot = () => {
    const { api, $, esc, toast, S, VIEWS } = window.SR;
    if (!api) return;

    const FIX = { end: 'End', pause: 'Pause', lower: 'Lower priority', focus: 'Focus mode' };

    function cssVar(name) {
      return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    }

    function clock(t) {
      return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    function drawChart(canvas, chart) {
      if (!canvas || !chart || !chart.t || !chart.t.length) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || 640, h = canvas.clientHeight || 168;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      const g = canvas.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const pad = { l: 8, r: 8, t: 16, b: 22 };
      const series = [{ name: 'Whole PC', values: chart.system, system: true }].concat(chart.series || []);
      let max = 1;
      for (const s of series) for (const v of s.values || []) if (v > max) max = v;
      const xAt = (i) => pad.l + (i / Math.max(1, chart.t.length - 1)) * (w - pad.l - pad.r);
      const yAt = (v) => pad.t + (1 - v / max) * (h - pad.t - pad.b);
      g.strokeStyle = cssVar('--line');
      g.beginPath(); g.moveTo(pad.l, h - pad.b); g.lineTo(w - pad.r, h - pad.b); g.stroke();
      if (chart.spike) {
        g.fillStyle = cssVar('--accent-soft') || 'rgba(224, 177, 90, .2)';
        const x1 = xAt(chart.spike.from), x2 = xAt(chart.spike.to);
        g.fillRect(x1, pad.t, Math.max(4, x2 - x1), h - pad.t - pad.b);
        g.fillStyle = cssVar('--accent');
        g.font = '11px Inter, sans-serif';
        g.fillText(chart.spike.label || 'spike', Math.min(x1, w - 72), 12);
      }
      const colors = [cssVar('--muted'), cssVar('--c2'), cssVar('--c3'), cssVar('--c4'), cssVar('--c5')];
      series.forEach((s, si) => {
        g.beginPath();
        (s.values || []).forEach((v, i) => { const x = xAt(i), y = yAt(v); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
        g.strokeStyle = s.culprit ? cssVar('--bad') : s.victim ? cssVar('--info') : (s.system ? cssVar('--text') : colors[si % colors.length]);
        g.lineWidth = s.culprit || s.victim || s.system ? 2.2 : 1.3;
        g.stroke();
      });
      g.fillStyle = cssVar('--muted');
      g.font = '11px Inter, sans-serif';
      g.fillText(clock(chart.t[0]), pad.l, h - 6);
      const end = clock(chart.t[chart.t.length - 1]);
      g.fillText(end, w - pad.r - g.measureText(end).width, h - 6);
    }

    function chartHtml(chart, id) {
      if (!chart || !chart.t || !chart.t.length) return '';
      const bits = ['<span><i class="swatch sys"></i>Whole PC</span>'].concat((chart.series || []).map((s) => {
        const tag = s.culprit ? 'culprit' : s.victim ? 'hitched' : '';
        const kind = s.culprit ? 'culprit' : s.victim ? 'victim' : '';
        return `<span><i class="swatch ${kind}"></i>${s.culprit || s.victim ? '<b>' + esc(s.name) + '</b>' : esc(s.name)}${tag ? ', ' + tag : ''}</span>`;
      }));
      const metric = chart.metric === 'io' ? 'Disk' : chart.metric === 'mem' ? 'Memory' : chart.metric === 'net' ? 'Network' : 'CPU';
      return `<div class="chart-wrap"><div class="chart-metric">${esc(metric)}</div><canvas data-chart="${esc(id)}"></canvas><div class="chart-legend">${bits.join('')}</div></div>`;
    }

    function paintCharts(root) {
      root.querySelectorAll('canvas[data-chart]').forEach((c) => {
        const msg = S.doctor.messages.find((m) => m.chartId === c.dataset.chart);
        const inc = (S.incidents || []).find((m) => m.id === c.dataset.chart);
        drawChart(c, (msg && msg.chart) || (inc && inc.chart));
      });
    }

    function renderThread() {
      const box = $('#doctorThread');
      const msgs = S.doctor.messages;
      if (!msgs.length) {
        box.innerHTML = '<div class="empty">Ask why the PC felt slow, what a process is, or describe a rule in plain English.</div>';
        return;
      }
      box.innerHTML = msgs.map((m, i) => {
        const id = m.chartId || ('c' + i);
        return `<div class="bubble ${m.role}"><div class="who">${m.role === 'user' ? 'You' : 'Doctor'}</div><div class="txt">${esc(m.text)}</div>${m.role === 'assistant' ? chartHtml(m.chart, id) : ''}</div>`;
      }).join('');
      paintCharts(box);
      box.scrollTop = box.scrollHeight;
    }

    function renderFixes() {
      const box = $('#doctorFixes');
      const fixes = S.doctor.fixes || [];
      if (!fixes.length) { box.innerHTML = ''; return; }
      box.innerHTML = fixes.map((f) => {
        const app = String(f.app || '');
        const label = app ? app.charAt(0).toUpperCase() + app.slice(1) : app;
        return `<div class="fix" data-id="${esc(f.id)}"><div><b>${esc(FIX[f.action] || f.action)} ${esc(label)}</b><div class="hint">${esc(f.reason || 'Needs your approval.')}</div></div><div class="row"><button class="btn primary small" data-fix="ok">Approve</button><button class="btn small" data-fix="no">Dismiss</button></div></div>`;
      }).join('');
    }

    function renderSent() {
      $('#doctorSent').textContent = S.doctor.sent ? JSON.stringify(S.doctor.sent, null, 2) : 'Nothing sent yet.';
    }

    VIEWS.doctor = {
      enter() {
        const chips = [];
        if (S.demo) chips.push('<span class="chip warn">Demo data</span>');
        chips.push(S.grok && S.grok.configured ? '<span class="chip on">Grok key ready</span>' : '<span class="chip">No Grok key, local answers</span>');
        $('#doctorChips').innerHTML = chips.join('');
        renderThread(); renderFixes(); renderSent();
      },
      render() { this.enter(); }
    };

    async function ask(question) {
      question = String(question || '').trim();
      if (!question || S.doctor.busy) return;
      S.doctor.busy = true;
      S.doctor.messages.push({ role: 'user', text: question });
      S.doctor.messages.push({ role: 'assistant', text: '' });
      renderThread();
      const r = await api.invoke('doctor:ask', { question });
      S.doctor.busy = false;
      const last = S.doctor.messages[S.doctor.messages.length - 1];
      if (!r || !r.ok) last.text = (r && r.reason) || 'Doctor could not answer.';
      else {
        last.text = r.text || last.text || 'No answer.';
        last.chart = r.chart || null;
        last.chartId = 'ans-' + S.doctor.messages.length;
        S.doctor.sent = r.sent;
        S.doctor.fixes = r.fixes || [];
      }
      renderThread(); renderFixes(); renderSent();
    }

    $('#doctorForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('#doctorInput').value;
      $('#doctorInput').value = '';
      ask(q);
    });
    $('#doctorQuick').addEventListener('click', (e) => {
      const b = e.target.closest('[data-q]');
      if (b) ask(b.dataset.q);
    });
    $('#doctorFixes').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-fix]');
      if (!b) return;
      const id = b.closest('.fix').dataset.id;
      if (b.dataset.fix === 'no') { await api.invoke('doctor:dismiss', { id }); S.doctor.fixes = S.doctor.fixes.filter((f) => f.id !== id); renderFixes(); return; }
      const r = await api.invoke('doctor:approve', { id });
      toast(r && (r.ok || r.active) ? 'Fix applied.' : ((r && r.reason) || 'Could not apply that fix.'), { err: !(r && (r.ok || r.active)) });
      if (r && (r.ok || r.active)) { S.doctor.fixes = S.doctor.fixes.filter((f) => f.id !== id); renderFixes(); }
    });

    api.on('doctor', (ev) => {
      if (ev.type === 'delta') {
        const last = S.doctor.messages[S.doctor.messages.length - 1];
        if (last && last.role === 'assistant') { last.text += ev.delta; renderThread(); }
      }
      if (ev.type === 'fix' && ev.item) { S.doctor.fixes = (S.doctor.fixes || []).concat([ev.item]); renderFixes(); }
    });

    VIEWS.cleanup = {
      async enter() {
        const plan = await api.invoke('cleanup:plan');
        S.cleanup = plan || { items: [], startup: [] };
        $('#cleanupSummary').textContent = plan.summary || '';
        $('#cleanupList').innerHTML = (plan.items || []).map((it) => `<label class="card cleanup-item"><input type="checkbox" data-clean="${esc(it.id)}" checked><div><b>${esc(it.label)}</b><div class="hint">${esc(it.reason)}</div></div></label>`).join('') || '<div class="empty">Nothing to clean up.</div>';
        $('#cleanupStartup').innerHTML = (plan.startup || []).map((s) => `<div class="card"><b>${esc(s.name)}</b><div class="hint">${s.junk ? 'Looks like a helper or updater. Review it before the next login.' : 'Starts with your session.'}</div></div>`).join('') || '<div class="empty">No startup entries found.</div>';
        $('#cleanupUndo').hidden = !plan.canUndo;
      },
      render() { this.enter(); }
    };
    $('#cleanupApply').addEventListener('click', async () => {
      const ids = [...document.querySelectorAll('[data-clean]:checked')].map((el) => el.dataset.clean);
      const r = await api.invoke('cleanup:apply', { ids });
      toast(r && r.ok ? `Applied ${r.done} step${r.done === 1 ? '' : 's'}.` : ((r && r.reason) || 'Could not apply the plan.'), { err: !(r && r.ok) });
      VIEWS.cleanup.enter();
    });
    $('#cleanupUndo').addEventListener('click', async () => {
      const r = await api.invoke('cleanup:undo');
      toast(r && r.ok ? 'Clean-up undone.' : ((r && r.reason) || 'Could not undo.'), { err: !(r && r.ok) });
      VIEWS.cleanup.enter();
    });

    VIEWS.incidents = {
      async enter() {
        const r = await api.invoke('incidents:list');
        S.incidents = (r && r.items) || [];
        const box = $('#incidentList');
        if (!S.incidents.length) { box.innerHTML = '<div class="empty">No slowdown in the recorded history yet.</div>'; return; }
        box.innerHTML = S.incidents.map((it) => `<article class="card incident"><h3>${esc(it.title)}</h3><p>${esc(it.cause)}</p>${chartHtml(it.chart, it.id)}</article>`).join('');
        paintCharts(box);
      },
      render() { this.enter(); }
    };

    let pendingRule = null;
    $('#rulePlainGo').addEventListener('click', async () => {
      const text = $('#rulePlain').value.trim();
      if (!text) return;
      const r = await api.invoke('doctor:rule', { text });
      const box = $('#rulePlainPreview');
      if (!r || !r.ok) { box.innerHTML = `<div class="notice bad">${esc((r && r.reason) || 'Could not parse that.')}</div>`; pendingRule = null; return; }
      pendingRule = r.rule;
      box.innerHTML = `<div class="preview">${esc(r.preview)}</div><button class="btn primary" id="rulePlainSave">Save this rule</button>`;
    });
    $('#rulePlainPreview').addEventListener('click', async (e) => {
      if (!e.target.closest('#rulePlainSave') || !pendingRule) return;
      const v = await api.invoke('rules:validate', { rule: pendingRule });
      if (!v.ok) return toast(v.reason, { err: true });
      await window.SR.saveRules(S.rules.concat([{ ...v.rule, id: null, enabled: true }]));
      pendingRule = null;
      $('#rulePlainPreview').innerHTML = '';
      toast('Rule saved.');
    });

    document.addEventListener('click', async (e) => {
      if (e.target.closest('[data-grok-save]')) {
        const key = ($('#grokKey') && $('#grokKey').value) || '';
        const r = await api.invoke('grok:key', { key });
        toast(r.ok ? 'Key saved.' : r.reason, { err: !r.ok });
        S.grok = await api.invoke('grok:status');
        if (S.view === 'settings') VIEWS.settings.render();
      }
      if (e.target.closest('[data-grok-clear]')) {
        const r = await api.invoke('grok:key', { clear: true });
        toast(r.ok ? 'Key cleared.' : r.reason, { err: !r.ok });
        S.grok = await api.invoke('grok:status');
        if (S.view === 'settings') VIEWS.settings.render();
      }
    });
  };

  if (window.SR) boot();
  else document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 0));
})();
