const TrackLabSim = (() => {

  const RACES_BASE = '/results/races';
  const OPTIMAL_COLOR = '#A855F7';

  const COMPOUNDS = {
    SOFT: { id: 'SOFT', label: 'Soft', color: '#E10600', dark: '#7F1D1D', text: '#FFFFFF', ring: 'tire-soft' },
    MEDIUM: { id: 'MEDIUM', label: 'Medium', color: '#EAB308', dark: '#713F12', text: '#09090B', ring: 'tire-medium' },
    HARD: { id: 'HARD', label: 'Hard', color: '#F4F4F5', dark: '#3F3F46', text: '#09090B', ring: 'tire-hard' },
    INTERMEDIATE: { id: 'INTERMEDIATE', label: 'Intermediate', color: '#22C55E', dark: '#14532D', text: '#FFFFFF', ring: 'tire-intermediate' },
    WET: { id: 'WET', label: 'Wet', color: '#3B82F6', dark: '#1E3A8A', text: '#FFFFFF', ring: 'tire-wet' }
  };
  const UNKNOWN = { id: 'UNKNOWN', label: 'Unknown', color: '#71717A', dark: '#27272A', text: '#FFFFFF', ring: '' };

  function getCompound(name) {
    return COMPOUNDS[(name || '').toUpperCase()] || UNKNOWN;
  }

  function compoundColor(name) {
    return getCompound(name).color;
  }

  function compoundGradient(name) {
    const c = getCompound(name);
    return { bg: `linear-gradient(90deg, ${c.dark}, ${c.color})`, color: c.text };
  }

  function ringClass(name) {
    return getCompound(name).ring;
  }

  async function fetchJSON(path) {
    try {
      const res = await fetch(path);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  let catalogPromise = null;
  function fetchCatalog() {
    catalogPromise = catalogPromise || fetchJSON(`${RACES_BASE}/index.json`);
    return catalogPromise;
  }

  function fetchTrackIndex(trackKey) {
    return fetchJSON(`${RACES_BASE}/${encodeURIComponent(trackKey)}/index.json`);
  }

  function fetchRaces(trackKey) {
    return fetchJSON(`${RACES_BASE}/${encodeURIComponent(trackKey)}/races.json`);
  }

  function interp(x, xs, ys) {
    const last = xs.length - 1;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[last]) return ys[last];
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    return ys[lo] + (ys[hi] - ys[lo]) * (x - xs[lo]) / (xs[hi] - xs[lo]);
  }

  const round3 = (x) => Math.round(x * 1000) / 1000;

  function nominalConditions(model) {
    return {
      wearMult: Object.fromEntries(model.compounds.map(c => [c, 1])),
      fuelMult: 1,
      noise: new Array(model.totalLaps).fill(0)
    };
  }

  function buildRace(model, cond, stint1, stint2, pitLap) {
    const fuelAt = (i) => Math.max(model.fuelStart - model.burn * cond.fuelMult * i, 0);
    const fresh = (c, fuel) => interp(fuel, model.fuelGrid, model.fresh[c]);
    const wear = (c, age) => interp(age * cond.wearMult[c], model.wear[c].map((_, a) => a), model.wear[c]);
    const laps = [];
    let cumTime = 0;
    for (let i = 0; i < model.totalLaps; i++) {
      const second = i >= pitLap;
      const compound = second ? stint2 : stint1;
      const age = second ? i - pitLap : i;
      const pit = i === pitLap;
      const fuel = fuelAt(i);
      let time = fresh(compound, fuel) + wear(compound, age) + cond.noise[i];
      if (i === 0) time += model.startPenalty[compound];
      cumTime += time + (pit ? model.pitLoss : 0);
      laps.push({
        lap: i + 1,
        time: round3(time),
        cumTime: round3(cumTime),
        compound,
        tireAge: age + 1,
        deg: round3(wear(compound, age)),
        fuelSaving: round3(fresh(compound, model.fuelStart) - fresh(compound, fuel)),
        wearPct: Math.max(5, Math.round(100 * (1 - age * cond.wearMult[compound] / model.maxTyreAge))),
        pastCliff: false,
        event: pit ? 'PIT' : null
      });
    }
    return { laps, totalTime: laps[laps.length - 1].cumTime };
  }

  function fetchTrackView(trackKey) {
    return fetchJSON(`${RACES_BASE}/${encodeURIComponent(trackKey)}/track.json`);
  }

  async function findTrack(state) {
    const catalog = await fetchCatalog();
    const tracks = (catalog && catalog.tracks) || [];
    return tracks.find(t => t.trackKey === state.trackKey)
      || tracks.find(t => t.name === state.track)
      || null;
  }

  function formatTime(totalSeconds) {
    if (totalSeconds == null || isNaN(totalSeconds)) return '0:00.000';
    const hours = Math.floor(totalSeconds / 3600);
    const rem = totalSeconds % 3600;
    const mins = Math.floor(rem / 60);
    const secs = (rem % 60).toFixed(3).padStart(6, '0');
    if (hours > 0) return `${hours}:${String(mins).padStart(2, '0')}:${secs}`;
    return `${mins}:${secs}`;
  }

  function formatLapTime(seconds) {
    if (seconds == null || isNaN(seconds)) return '0:00.000';
    const mins = Math.floor(seconds / 60);
    const secs = (seconds % 60).toFixed(3).padStart(6, '0');
    return `${mins}:${secs}`;
  }

  function formatGap(diffSeconds) {
    if (diffSeconds == null || isNaN(diffSeconds)) return '+0.00s';
    const sign = diffSeconds >= 0 ? '+' : '-';
    return `${sign}${Math.abs(diffSeconds).toFixed(2)}s`;
  }

  return {
    OPTIMAL_COLOR,
    COMPOUNDS,
    getCompound,
    compoundColor,
    compoundGradient,
    ringClass,
    fetchCatalog,
    fetchTrackIndex,
    fetchRaces,
    nominalConditions,
    buildRace,
    fetchTrackView,
    findTrack,
    formatTime,
    formatLapTime,
    formatGap
  };
})();

/**
 * Web Audio API Synthesized F1 Gantry Lights & Radio Sound Effects
 */
const TrackLabAudio = (() => {
  let ctx = null;

  function getCtx() {
    try {
      if (!ctx && typeof window !== 'undefined') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) ctx = new AudioCtx();
      }
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function playLightBeep(isGo = false) {
    const c = getCtx();
    if (!c) return;
    try {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isGo ? 1860 : 1180, c.currentTime);
      gain.gain.setValueAtTime(0.14, c.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + (isGo ? 0.36 : 0.09));
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start();
      osc.stop(c.currentTime + (isGo ? 0.38 : 0.1));
    } catch {}
  }

  function playRadioChime() {
    const c = getCtx();
    if (!c) return;
    try {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(840, c.currentTime);
      osc.frequency.setValueAtTime(1240, c.currentTime + 0.07);
      gain.gain.setValueAtTime(0.09, c.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start();
      osc.stop(c.currentTime + 0.24);
    } catch {}
  }

  return { playLightBeep, playRadioChime };
})();

if (typeof window !== 'undefined') {
  window.TrackLabSim = TrackLabSim;
  window.TrackLabAudio = TrackLabAudio;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TrackLabSim, TrackLabAudio };
}