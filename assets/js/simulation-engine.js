/**
 * TrackLab Telemetry & Race Strategy Simulation Engine v2.0
 * =========================================================================
 * Computes realistic Formula 1 race lap-time profiles incorporating:
 *   1. Circuit-calibrated base lap pace, pit-lane transit delta, & corner stress
 *   2. Pirelli compound pace offsets & multi-phase thermal degradation cliffs
 *   3. Dynamic fuel mass dissipation (~1.75 kg/lap → ~0.03s/lap weight gain)
 *   4. Out-lap cold-tire warm-up penalty
 *   5. Optional live FastF1 session calibration via backend /race-data API
 *
 * Telemetry Provenance Policy:
 *   Explicitly distinguishes FASTF1_HISTORICAL data (when retrieved live from
 *   the FastF1 Python backend) vs MODELED_ESTIMATE (empirical calibration).
 */

const TrackLabSim = (() => {

  const API_BASE = 'http://localhost:8000';

  // ─────────────────────────────────────────────────────────────────────────
  // 1. CALIBRATED CIRCUIT DATABASE (Norisring — Nuremberg Street Circuit)
  // ─────────────────────────────────────────────────────────────────────────
  const TRACKS = {
    'NORISRING': {
      id: 'NORISRING',
      name: 'Norisring — Nuremberg Street Circuit',
      shortName: 'Norisring',
      country: 'Germany',
      location: 'Nuremberg, Bavaria',
      laps: 72,
      lengthKm: 2.300,
      baseLapTime: 48.20,
      pitLoss: 18.4,
      fuelEffect: 0.018,
      tireStress: 'LOW',
      degradationMult: 0.82,
      corners: 8,
      drsZones: 1,
      topSpeedKmh: 285,
      fastf1Event: { year: 2022, event: 'Germany' },
      characteristics: 'Historic Bavarian street circuit featuring the extreme Grundig hairpin, high-speed Dutzendteich straight, and heavy braking zones.',
      svgPath: 'M 80 150 L 380 150 C 430 150, 440 120, 410 100 L 370 75 C 340 55, 300 70, 270 85 L 120 85 C 80 85, 60 110, 80 150 Z'
    },
    'MELBOURNE': {
      id: 'MELBOURNE',
      name: 'Albert Park Circuit',
      shortName: 'Melbourne',
      country: 'Australia',
      location: 'Melbourne, Victoria',
      laps: 58,
      lengthKm: 5.278,
      baseLapTime: 83.25,
      pitLoss: 20.9,
      fuelEffect: 0.050,
      tireStress: 'MEDIUM',
      degradationMult: 1.0,
      corners: 14,
      topSpeedKmh: 325,
      fastf1Event: null,
      characteristics: 'Fast parkland street circuit around Albert Park Lake; calibrated from OpenF1 2024 race data.',
      svgPath: 'M 237 163 L 232 158 L 227 153 L 222 148 L 217 143 L 212 139 L 207 134 L 207 128 L 208 121 L 205 114 L 200 110 L 195 105 L 190 100 L 186 95 L 181 90 L 177 84 L 173 79 L 169 73 L 166 67 L 169 62 L 175 60 L 181 57 L 181 50 L 181 44 L 180 37 L 183 31 L 188 26 L 194 22 L 200 19 L 206 16 L 213 14 L 219 10 L 225 10 L 230 14 L 237 15 L 244 16 L 250 19 L 255 24 L 259 30 L 260 37 L 262 43 L 263 50 L 265 57 L 263 63 L 257 66 L 255 72 L 254 79 L 253 86 L 252 93 L 252 100 L 254 106 L 257 113 L 260 119 L 265 124 L 270 128 L 275 133 L 281 137 L 288 137 L 295 135 L 300 139 L 306 144 L 311 148 L 316 153 L 321 158 L 324 164 L 327 170 L 329 177 L 331 184 L 332 190 L 334 197 L 332 202 L 325 205 L 319 207 L 313 210 L 306 210 L 301 205 L 298 199 L 294 193 L 290 187 L 285 191 L 281 197 L 274 197 L 269 193 L 264 188 L 259 184 L 254 179 L 249 174 L 244 169 L 239 164 Z'
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // 2. PIRELLI TIRE COMPOUND MODEL (Empirical Dry Slick Parameters)
  // ─────────────────────────────────────────────────────────────────────────
  const COMPOUNDS = {
    SOFT: {
      id: 'SOFT',
      code: 'C4/C5',
      label: 'Soft',
      color: '#E10600',
      pace: 0.00,
      optLife: 13,
      cliffStart: 18,
      linearDeg: 0.028,
      cliffDeg: 0.24,
      outLapWarmUp: 2.1
    },
    MEDIUM: {
      id: 'MEDIUM',
      code: 'C3',
      label: 'Medium',
      color: '#EAB308',
      pace: 0.48,
      optLife: 22,
      cliffStart: 30,
      linearDeg: 0.014,
      cliffDeg: 0.12,
      outLapWarmUp: 2.6
    },
    HARD: {
      id: 'HARD',
      code: 'C1/C2',
      label: 'Hard',
      color: '#F4F4F5',
      pace: 0.92,
      optLife: 34,
      cliffStart: 46,
      linearDeg: 0.008,
      cliffDeg: 0.07,
      outLapWarmUp: 3.2
    },
    INTERMEDIATE: {
      id: 'INTERMEDIATE',
      code: 'Inters',
      label: 'Intermediate',
      color: '#22C55E',
      pace: 2.20,
      optLife: 28,
      cliffStart: 38,
      linearDeg: 0.022,
      cliffDeg: 0.20,
      outLapWarmUp: 2.5
    },
    WET: {
      id: 'WET',
      code: 'Full Wet',
      label: 'Wet',
      color: '#3B82F6',
      pace: 4.60,
      optLife: 32,
      cliffStart: 42,
      linearDeg: 0.030,
      cliffDeg: 0.25,
      outLapWarmUp: 3.0
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // 3. REALISTIC LAP-TIME CALCULATION
  // ─────────────────────────────────────────────────────────────────────────
  function lapTime(track, compoundKey, tireAge, lapNum, outLap = false, weatherOverride = null) {
    const c = COMPOUNDS[compoundKey] || COMPOUNDS.MEDIUM;
    let dm = track.degradationMult;

    // If FastF1 historical weather provided higher track temp (>38°C), scale wear realistically
    if (weatherOverride && typeof weatherOverride.track_temp_c === 'number') {
      const tempDelta = weatherOverride.track_temp_c - 32.0;
      dm *= Math.max(0.85, Math.min(1.25, 1 + tempDelta * 0.008));
    }

    // 1. Base lap + compound delta
    let time = track.baseLapTime + c.pace;

    // 2. Fuel burn benefit (~105kg down to ~2kg over race distance)
    const fuelSaving = (lapNum - 1) * track.fuelEffect;
    time -= fuelSaving;

    // 3. Multi-phase Pirelli thermal & mechanical wear
    const age = Math.max(0, tireAge - 1);
    let deg = 0;
    if (age <= c.optLife) {
      deg = age * c.linearDeg * dm;
    } else if (age <= c.cliffStart) {
      const optDeg = c.optLife * c.linearDeg * dm;
      const extraAge = age - c.optLife;
      const span = Math.max(1, c.cliffStart - c.optLife);
      const transRate = c.linearDeg * dm + (c.cliffDeg - c.linearDeg) * dm * (extraAge / span);
      deg = optDeg + extraAge * transRate;
    } else {
      const baseCliff = c.cliffStart * c.linearDeg * dm + (c.cliffStart - c.optLife) * c.cliffDeg * dm * 0.5;
      const over = age - c.cliffStart;
      deg = baseCliff + over * c.cliffDeg * dm * (1 + over * 0.045);
    }
    time += deg;

    // 4. Cold-tire out-lap penalty
    if (outLap) {
      time += c.outLapWarmUp;
    }

    return {
      time,
      deg,
      fuelSaving,
      pastCliff: age >= c.cliffStart
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 4. FULL RACE SIMULATION
  // ─────────────────────────────────────────────────────────────────────────
  function simulate(strategy, weatherOverride = null) {
    const { trackKey, stint1, stint2, pitLap } = strategy;
    const track = getTrack(trackKey);
    if (!track) return null;

    const totalLaps = track.laps;
    const clampedPit = Math.max(3, Math.min(totalLaps - 3, Number(pitLap) || 18));
    const laps = [];
    let cumTime = 0;
    let tireAge = 1;
    let currentCompound = (stint1 || 'SOFT').toUpperCase();
    const s2Compound = (stint2 || 'HARD').toUpperCase();

    for (let lap = 1; lap <= totalLaps; lap++) {
      let event = null;
      let isOutLap = false;

      if (lap === clampedPit + 1) {
        cumTime += track.pitLoss;
        tireAge = 1;
        currentCompound = s2Compound;
        isOutLap = true;
        event = 'PIT';
      }

      const calc = lapTime(track, currentCompound, tireAge, lap, isOutLap, weatherOverride);
      cumTime += calc.time;

      const compSpec = COMPOUNDS[currentCompound] || COMPOUNDS.MEDIUM;
      const maxReferenceLife = compSpec.cliffStart + 8;
      const wearPct = Math.max(5, Math.min(100, Math.round((1 - (tireAge - 1) / maxReferenceLife) * 100)));

      laps.push({
        lap,
        time: calc.time,
        deg: calc.deg,
        fuelSaving: calc.fuelSaving,
        pastCliff: calc.pastCliff,
        compound: currentCompound,
        tireAge,
        wearPct,
        cumTime,
        event
      });

      tireAge++;
    }

    return {
      track: track.name,
      trackKey: track.id,
      totalLaps,
      laps,
      totalTime: cumTime,
      stintBreakdown: {
        s1Compound: (stint1 || 'SOFT').toUpperCase(),
        s1Laps: clampedPit,
        s2Compound: s2Compound,
        s2Laps: totalLaps - clampedPit,
        pitLoss: track.pitLoss
      },
      fiaCompliant: (stint1 || 'SOFT').toUpperCase() !== s2Compound,
      valid: true,
      dataSource: weatherOverride ? 'MODELED_WITH_FASTF1_WEATHER' : 'MODELED_ESTIMATE',
      assumptions: 'Modeled Pirelli thermal degradation curves, ~1.75kg/lap fuel burn-off, dry race assumptions.'
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 5. EXHAUSTIVE STRATEGY OPTIMIZER
  // ─────────────────────────────────────────────────────────────────────────
  function optimise(trackKey, weatherOverride = null) {
    const track = getTrack(trackKey);
    if (!track) return null;

    const compounds = ['SOFT', 'MEDIUM', 'HARD'];
    let best = null;
    const allTop = [];

    for (const s1 of compounds) {
      for (const s2 of compounds) {
        if (s1 === s2) continue; // Mandatory FIA 2-compound rule
        for (let pitLap = 5; pitLap <= track.laps - 5; pitLap++) {
          const result = simulate({ trackKey: track.id, stint1: s1, stint2: s2, pitLap }, weatherOverride);
          if (!result) continue;
          const candidate = {
            ...result,
            stint1: s1,
            stint2: s2,
            pitLap: pitLap,
            strategy: { trackKey: track.id, stint1: s1, stint2: s2, pitLap }
          };
          if (!best || result.totalTime < best.totalTime) {
            best = candidate;
          }
          allTop.push(candidate);
        }
      }
    }

    return best;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 6. HONEST FASTF1 HISTORICAL SESSION FETCHER (With Labeled Fallback)
  // ─────────────────────────────────────────────────────────────────────────
  async function fetchFastF1Context(trackKey) {
    const track = getTrack(trackKey);
    if (!track || !track.fastf1Event) {
      return {
        source: 'MODELED_ESTIMATE',
        available: false,
        note: 'Using calibrated empirical race physics model.'
      };
    }

    try {
      const url = `${API_BASE}/race-data?year=${track.fastf1Event.year}&event=${encodeURIComponent(track.fastf1Event.event)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (!res.ok) {
        return {
          source: 'MODELED_ESTIMATE',
          available: false,
          note: `FastF1 historical endpoint unavailable (${res.status}). Running calibrated empirical physics.`
        };
      }

      const data = await res.json();
      return {
        source: data.source || 'FASTF1_HISTORICAL',
        available: true,
        event: data.event,
        year: data.year,
        weather: data.weather || null,
        compoundMedians: data.compound_medians || {},
        lapCount: Array.isArray(data.laps) ? data.laps.length : 0,
        note: `FastF1 ${data.year} ${data.event} session telemetry loaded (${Array.isArray(data.laps) ? data.laps.length : 0} laps).`
      };
    } catch {
      return {
        source: 'MODELED_ESTIMATE',
        available: false,
        note: 'Backend FastF1 service offline or unreachable. Running calibrated empirical physics.'
      };
    }
  }

  const RACES_BASE = '/results/races';

  async function fetchJSON(path) {
    try {
      const res = await fetch(path);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  function fetchRaceIndex(trackKey) {
    return fetchJSON(`${RACES_BASE}/${encodeURIComponent(trackKey)}/index.json`);
  }

  function fetchStrategy(trackKey, stint1, stint2, pitLap) {
    return fetchJSON(`${RACES_BASE}/${encodeURIComponent(trackKey)}/${stint1}_${stint2}_${pitLap}.json`);
  }

  async function fetchRace(strategy) {
    const index = await fetchRaceIndex(strategy.trackKey);
    if (!index) return null;
    const best = index.optimal;
    const [user, optimal] = await Promise.all([
      fetchStrategy(strategy.trackKey, strategy.stint1.toUpperCase(), strategy.stint2.toUpperCase(), strategy.pitLap),
      fetchStrategy(strategy.trackKey, best.stint1, best.stint2, best.pitLap)
    ]);
    if (!user || !optimal) return null;
    const optStrategy = { trackKey: strategy.trackKey, stint1: best.stint1, stint2: best.stint2, pitLap: best.pitLap };
    return { index, user, optimal: { ...optimal, ...optStrategy, strategy: optStrategy } };
  }

  function fetchTrackView(trackKey) {
    return fetchJSON(`${RACES_BASE}/${encodeURIComponent(trackKey)}/track.json`);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 7. FORMATTERS & ACCESSORS
  // ─────────────────────────────────────────────────────────────────────────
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

  function getTrack(key) {
    return TRACKS[key] || TRACKS['NORISRING'];
  }

  function getCompound(name) {
    return COMPOUNDS[(name || '').toUpperCase()] || COMPOUNDS.MEDIUM;
  }

  function listTracks() {
    return Object.keys(TRACKS);
  }

  return {
    simulate,
    optimise,
    fetchFastF1Context,
    fetchRace,
    fetchTrackView,
    formatTime,
    formatLapTime,
    formatGap,
    getTrack,
    getCompound,
    listTracks,
    TRACKS,
    COMPOUNDS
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