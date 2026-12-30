'use strict';
// Finds past slowdowns in the monitor history and names the likely culprit.

const { chartAround, prettyName } = require('./evidence');

function incidents(monitor, { displayName = (k) => k, seconds = 20 * 60 } = {}) {
  if (!monitor || monitor.n < 8) return [];
  const cpu = monitor.timeline('cpu', seconds, { top: 5, maxPoints: 240 });
  const io = monitor.timeline('io', seconds, { top: 5, maxPoints: 240 });
  const out = [];
  let run = null;
  for (let i = 0; i < cpu.t.length; i++) {
    const hot = cpu.system[i] >= 75 || (io.system[i] || 0) >= 20 * 2 ** 20;
    if (hot) {
      if (!run) run = { from: i, to: i, peak: cpu.system[i], peakIo: io.system[i] || 0 };
      else {
        run.to = i;
        run.peak = Math.max(run.peak, cpu.system[i]);
        run.peakIo = Math.max(run.peakIo, io.system[i] || 0);
      }
    } else if (run) {
      out.push(finish(run, cpu, io, monitor, displayName));
      run = null;
    }
  }
  if (run) out.push(finish(run, cpu, io, monitor, displayName));
  return out.filter(Boolean).slice(-6).reverse();
}

function finish(run, cpu, io, monitor, displayName) {
  const mid = Math.round((run.from + run.to) / 2);
  const t = cpu.t[mid];
  const cpuAt = monitor.at(t, 'cpu', 4);
  const ioAt = monitor.at(t, 'io', 4);
  const cpuTop = cpuAt.items[0];
  const ioTop = ioAt.items[0];
  const culprit = (ioTop && ioTop.value >= 5 * 2 ** 20 ? ioTop : cpuTop) || cpuTop;
  if (!culprit) return null;
  const victim = cpuAt.items.find((x) => x.key !== culprit.key && /game/i.test(x.key))
    || cpuAt.items.find((x) => x.key !== culprit.key);
  const agoMin = Math.max(1, Math.round((Date.now() - t) / 60000));
  const chart = chartAround(monitor, {
    minutes: 20, metric: ioTop && ioTop.value >= 5 * 2 ** 20 ? 'io' : 'cpu',
    culprit: culprit.key, victim: victim && victim.key, spikeAgoMin: agoMin, spikeWidthMin: Math.max(1, (cpu.t[run.to] - cpu.t[run.from]) / 60000),
    label: 'slowdown'
  });
  const pretty = prettyName(displayName(culprit.key) || culprit.name);
  const victimName = victim ? prettyName(displayName(victim.key) || victim.name) : '';
  const victimBit = victim && victim.value < 15 ? ` ${/^game$/i.test(victim.key) ? 'The game' : victimName} dropped to ${Math.round(victim.value)}% CPU in that same window.` : '';
  const cause = (ioTop && ioTop.value >= 5 * 2 ** 20
    ? `${pretty} was writing hard while the processor hit ${Math.round(run.peak)}%.`
    : `${pretty} was the busiest app while the processor hit ${Math.round(run.peak)}%.`) + victimBit;
  return {
    id: 'inc-' + t,
    t,
    agoMin,
    peakCpu: Math.round(run.peak),
    culprit: culprit.key,
    culpritName: displayName(culprit.key) || culprit.name,
    victim: victim ? victim.key : null,
    title: `Slowdown about ${agoMin} min ago`,
    cause,
    chart
  };
}

module.exports = { incidents };
