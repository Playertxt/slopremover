'use strict';
// Small chart payloads for Doctor answers and incident reports.

function prettyName(name) {
  const s = String(name || '');
  if (!s) return s;
  return s === s.toLowerCase() ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function sliceTimeline(monitor, metric, seconds, only) {
  const tl = monitor.timeline(metric, seconds, { top: 4, maxPoints: 90, only: only && only.length ? only : null });
  return {
    metric,
    t: tl.t,
    system: tl.system.map((v) => Math.round(v * 10) / 10),
    series: (tl.series || []).map((s) => ({
      key: s.key,
      name: prettyName(s.name),
      values: s.values.map((v) => Math.round(v * 10) / 10)
    }))
  };
}

function markSpike(chart, fromT, toT, label) {
  if (!chart || !chart.t.length) return chart;
  let from = 0, to = chart.t.length - 1;
  for (let i = 0; i < chart.t.length; i++) {
    if (chart.t[i] >= fromT) { from = i; break; }
  }
  for (let i = chart.t.length - 1; i >= 0; i--) {
    if (chart.t[i] <= toT) { to = i; break; }
  }
  chart.spike = { from, to, label: label || 'spike' };
  return chart;
}

function highlight(chart, culprit, victim) {
  if (!chart) return chart;
  for (const s of chart.series) {
    s.culprit = !!(culprit && (s.key === culprit || String(s.name).toLowerCase() === String(culprit).toLowerCase()));
    s.victim = !!(victim && (s.key === victim || String(s.name).toLowerCase() === String(victim).toLowerCase()));
  }
  return chart;
}

function chartAround(monitor, { minutes = 15, metric = 'cpu', culprit, victim, spikeAgoMin, spikeWidthMin = 1, label } = {}) {
  const chart = sliceTimeline(monitor, metric, minutes * 60);
  if (spikeAgoMin != null && chart.t.length) {
    const end = chart.t[chart.t.length - 1];
    const mid = end - spikeAgoMin * 60000;
    markSpike(chart, mid - (spikeWidthMin * 60000) / 2, mid + (spikeWidthMin * 60000) / 2, label);
  }
  return highlight(chart, culprit, victim);
}

module.exports = { sliceTimeline, markSpike, highlight, chartAround, prettyName };
