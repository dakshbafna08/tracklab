/**
 * TrackLab // Shared State, Bottom Progress Dock, DB Sync & Navigation
 * =========================================================================
 */

// Supabase Cloud Project Configuration
const SUPABASE_URL = 'https://ejbrepdwafsjxyhoufut.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_g-qWZ-McCCBXz-l7lcEVkQ_xOezN_Jw';

let supabaseClient = null;
function getSupabase() {
  if (supabaseClient) return supabaseClient;
  if (typeof window !== 'undefined' && window.supabase && typeof window.supabase.createClient === 'function') {
    try {
      supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      return supabaseClient;
    } catch (e) {
      console.warn('[TrackLab] Supabase client init warning:', e);
    }
  }
  return null;
}

// Auto-inject Supabase JS client from CDN if not already in document head
if (typeof window !== 'undefined' && typeof window.supabase === 'undefined' && typeof document !== 'undefined') {
  if (!document.getElementById('supabase-js-cdn')) {
    const s = document.createElement('script');
    s.id = 'supabase-js-cdn';
    s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
    s.onload = () => { getSupabase(); };
    document.head.appendChild(s);
  }
}

const DEFAULT_STATE = {
  track: 'Melbourne',
  trackKey: 'Melbourne',
  trackId: null,
  totalLaps: 58,
  stint1: 'SOFT',
  stint2: 'HARD',
  pitLap: 28,
  username: '',
  userId: null,
  email: '',
  startingFuelKg: 105,
  hasCompletedGuide: false,
  trackLocked: true,
  tiresLocked: false,
  pitLocked: false
};

const ALLOWED_TYRES = ['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'];

const SCREEN_PATHS = {
  0: 'pages/login/index.html',
  'login': 'pages/login/index.html',
  1: 'index.html',
  2: 'pages/02-intro/index.html',
  3: 'pages/03-track-select/index.html',
  4: 'pages/04-tire-lesson/index.html',
  5: 'pages/05-pick-tires/index.html',
  6: 'pages/06-pit-lesson/index.html',
  7: 'pages/07-pick-pit-lap/index.html',
  8: 'pages/08-confirm/index.html',
  9: 'pages/09-race-sim/index.html',
  10: 'pages/10-results/index.html',
  11: 'pages/11-dashboard/index.html',
  12: 'pages/12-f1-explained/index.html',
  13: 'pages/about/index.html',
  'about': 'pages/about/index.html'
};

const FLOW_GUIDE = [
  { screen: 2, label: 'Briefing' },
  { screen: 3, label: 'Circuit' },
  { screen: 4, label: 'Tire Guide' },
  { screen: 5, label: 'Compounds' },
  { screen: 6, label: 'Pit Guide' },
  { screen: 7, label: 'Pit Window' },
  { screen: 8, label: 'Grid' },
  { screen: 9, label: 'Telemetry' },
  { screen: 10, label: 'Debrief' }
];

const FLOW_STANDARD = [
  { screen: 3, label: 'Circuit' },
  { screen: 5, label: 'Compounds' },
  { screen: 7, label: 'Pit Window' },
  { screen: 8, label: 'Grid' },
  { screen: 9, label: 'Telemetry' },
  { screen: 10, label: 'Debrief' }
];

function getState() {
  try {
    const raw = sessionStorage.getItem('tracklab_session_state');
    return raw ? { ...DEFAULT_STATE, ...JSON.parse(raw) } : { ...DEFAULT_STATE };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function saveState(updates) {
  const next = { ...getState(), ...updates };
  try {
    sessionStorage.setItem('tracklab_session_state', JSON.stringify(next));
  } catch {}

  // Remember guide progress on the user's profile in Supabase,
  // so returning users can skip the tutorial on any device
  if ('hasCompletedGuide' in updates && next.userId) {
    const sb = getSupabase();
    if (sb) {
      sb.from('profiles')
        .update({ has_completed_guide: Boolean(next.hasCompletedGuide) })
        .eq('id', next.userId)
        .then(({ error }) => {
          if (error) console.warn('[TrackLab] Guide progress sync notice:', error);
        });
    }
  }

  return next;
}

const setState = saveState;

function getCurrentScreen() {
  if (typeof window === 'undefined') return 1;
  const path = window.location.pathname.replace(/\\/g, '/');
  if (path.includes('/pages/login/') || path.endsWith('/login.html')) return 0;
  for (const [num, relPath] of Object.entries(SCREEN_PATHS)) {
    if (Number(num) === 1) {
      if ((path.endsWith('/index.html') || path.endsWith('/')) && !path.includes('/pages/')) return 1;
    } else if (Number(num) > 1) {
      const folder = relPath.replace('/index.html', '');
      if (path.includes(folder)) return Number(num);
    }
  }
  return 1;
}

function goTo(screenNum) {
  if (typeof window === 'undefined') return;
  const target = SCREEN_PATHS[screenNum] || (screenNum === 0 || screenNum === 'login' ? 'pages/login/index.html' : null);
  if (!target) return;
  const isSubpage = window.location.pathname.replace(/\\/g, '/').includes('/pages/');
  const prefix = isSubpage ? '../../' : '';
  const url = prefix + target;

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) {
    window.location.href = url;
    return;
  }

  // Trigger F1 Car across screen transition
  let overlay = document.getElementById('f1-transition-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'f1-transition-overlay';
    overlay.innerHTML = `
      <div class="f1-speed-car-container">
        <div class="f1-aerodynamic-trail"></div>
        <svg class="f1-speed-car-svg" viewBox="0 0 320 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect x="20" y="10" width="16" height="42" rx="3" fill="#E10600"/>
          <path d="M 36 28 L 85 46 L 85 58 L 30 58 Z" fill="#18181B"/>
          <path d="M 85 52 L 130 25 C 145 22, 175 22, 190 32 L 245 48 L 290 56 L 290 62 L 75 62 Z" fill="#09090B" stroke="#E10600" stroke-width="2.5"/>
          <path d="M 145 25 C 160 22, 175 24, 185 30 L 175 38 C 165 34, 155 33, 145 35 Z" fill="#E10600"/>
          <path d="M 285 55 L 315 58 L 315 65 L 275 65 Z" fill="#E10600"/>
          <rect x="300" y="52" width="14" height="16" rx="2" fill="#FFFFFF"/>
          <circle cx="70" cy="58" r="16" fill="#18181B" stroke="#E10600" stroke-width="4"/>
          <circle cx="70" cy="58" r="7" fill="#E4E4E7"/>
          <circle cx="265" cy="58" r="15" fill="#18181B" stroke="#E10600" stroke-width="4"/>
          <circle cx="265" cy="58" r="6" fill="#E4E4E7"/>
        </svg>
      </div>
    `;
    document.body.appendChild(overlay);
  }

  overlay.classList.remove('active');
  void overlay.offsetWidth;
  overlay.classList.add('active');

  setTimeout(() => {
    window.location.href = url;
  }, 340);
}

const navigateTo = goTo;

/**
 * Cryptographic Password Hashing (Web Crypto API SHA-256 with Salt)
 */
async function hashPassword(plainText, salt = 'tracklab_f1_telemetry') {
  if (!plainText) return '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const enc = new TextEncoder();
      const data = enc.encode(`${salt}:${plainText}`);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return plainText;
    }
  }
  return plainText;
}

/**
 * Helper to fetch a valid Track UUID from Supabase 'tracks' table
 */
async function getSupabaseTrackId(trackName = 'Melbourne') {
  const sb = getSupabase();
  if (sb) {
    try {
      const { data, error } = await sb.from('tracks').select('id, name');
      if (!error && data && data.length > 0) {
        const match = data.find(t => t.name && t.name.toLowerCase() === trackName.toLowerCase());
        return match ? match.id : null;
      }
    } catch (e) {
      console.warn('[TrackLab] Track UUID lookup warning:', e);
    }
  }
  return null;
}

/**
 * Supabase Cloud Persistence Client
 * Built-in Supabase Auth API & exact strategy/pit_stops schema
 */
const TrackLabDB = {
  /**
   * Supabase Auth: Sign Up with email, password, and username in options.data
   */
  async signUp(email, password, username = '') {
    const cleanEmail = (email || '').trim();
    const cleanUser = (username || '').trim() || cleanEmail.split('@')[0];
    if (!cleanEmail) return { ok: false, error: 'Please enter an email address.' };
    if (!password || password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };

    const sb = getSupabase();
    if (!sb || !sb.auth) {
      return { ok: false, error: 'Supabase client is not loaded. Please verify connection.' };
    }

    try {
      // Official Supabase Auth signUp as instructed
      const { data, error } = await sb.auth.signUp({
        email: cleanEmail,
        password: password,
        options: {
          data: {
            username: cleanUser
          }
        }
      });

      if (error) {
        return { ok: false, error: error.message };
      }

      const user = data.user;
      const driverName = user?.user_metadata?.username || cleanUser;
      saveState({
        username: driverName,
        userId: user?.id || null,
        email: user?.email || cleanEmail,
        hasCompletedGuide: false
      });

      return { ok: true, user, session: data.session, username: driverName, hasCompletedGuide: false };
    } catch (e) {
      return { ok: false, error: 'Registration failed: ' + (e.message || e) };
    }
  },

  /**
   * Supabase Auth: Sign In with email and password
   */
  async signInWithPassword(email, password) {
    const cleanEmail = (email || '').trim();
    if (!cleanEmail) return { ok: false, error: 'Please enter your email.' };
    if (!password) return { ok: false, error: 'Please enter your password.' };

    const sb = getSupabase();
    if (!sb || !sb.auth) {
      return { ok: false, error: 'Supabase client is not loaded. Please verify connection.' };
    }

    try {
      // Official Supabase Auth signInWithPassword as instructed
      const { data, error } = await sb.auth.signInWithPassword({
        email: cleanEmail,
        password: password
      });

      if (error) {
        return { ok: false, error: error.message };
      }

      const user = data.user;
      const driverName = user?.user_metadata?.username || user?.email?.split('@')[0] || 'Driver';

      // Check whether user has previously completed the guide in Supabase
      let hasCompleted = false;
      try {
          const { data: profileData } = await sb
            .from('profiles')
            .select('has_completed_guide')
            .eq('id', user.id)
            .maybeSingle();
        if (profileData && profileData.has_completed_guide) {
          hasCompleted = true;
        }
      } catch {}

      saveState({
        username: driverName,
        userId: user?.id || null,
        email: user?.email || cleanEmail,
        hasCompletedGuide: hasCompleted
      });

      return { ok: true, user, session: data.session, username: driverName, hasCompletedGuide: hasCompleted };
    } catch (e) {
      return { ok: false, error: 'Sign in failed: ' + (e.message || e) };
    }
  },

  /**
   * Supabase Auth: Sign Out
   */
  async signOut() {
    const sb = getSupabase();
    if (sb && sb.auth) {
      try {
        await sb.auth.signOut();
      } catch (e) {
        console.warn('[TrackLab] Supabase signOut notice:', e);
      }
    }
    saveState({ username: '', userId: null, email: '', hasCompletedGuide: false });
    return { ok: true };
  },

  // Aliases for compatibility
  async login(emailOrUser, password) {
    // If input is an email, sign in with password directly
    if (emailOrUser && emailOrUser.includes('@')) {
      return this.signInWithPassword(emailOrUser, password);
    }
    // If a username was entered without @, provide informative prompt or attempt sign in
    return this.signInWithPassword(emailOrUser, password);
  },

  async register(email, password, username) {
    return this.signUp(email, password, username);
  },

  /**
   * Save strategy to Supabase with exact column names:
   * strategies: user_id, track_id, name, starting_compound, starting_fuel_kg
   * pit_stops: strategy_id, stop_number, lap, new_compound
   * Allowed tyre names: SOFT, MEDIUM, HARD, INTERMEDIATE, WET (all capitalized)
   */
  async saveStrategy(strategyParams = {}) {
    const state = getState();
    const sb = getSupabase();
    if (!sb) {
      return { ok: false, savedToDb: false, error: 'Supabase client unavailable' };
    }

    // Retrieve active user UUID from Supabase Auth session
    let userId = state.userId;
    if (!userId && sb.auth) {
      try {
        const { data } = await sb.auth.getUser();
        userId = data?.user?.id || null;
        if (userId) saveState({ userId });
      } catch {}
    }

    // Resolve valid track UUID from Supabase tracks table
    const trackUuid = state.trackId || await getSupabaseTrackId(strategyParams.track || state.track || 'Melbourne');

    // Ensure tyre compounds are strictly uppercase & valid
    const rawStart = (strategyParams.starting_compound || strategyParams.stint1 || state.stint1 || 'SOFT').toUpperCase();
    const rawNew = (strategyParams.new_compound || strategyParams.stint2 || state.stint2 || 'HARD').toUpperCase();
    const startingCompound = ALLOWED_TYRES.includes(rawStart) ? rawStart : 'SOFT';
    const newCompound = ALLOWED_TYRES.includes(rawNew) ? rawNew : 'HARD';

    const pitLap = Number(strategyParams.lap || strategyParams.pit_lap || state.pitLap || 28);
    const startingFuelKg = Number(strategyParams.starting_fuel_kg || strategyParams.fuel || state.startingFuelKg || 105);
    const stratName = strategyParams.name || `${state.track || 'Melbourne'} Strategy: ${startingCompound} → ${newCompound} (L${pitLap})`;

    try {
      // 1. Insert into 'strategies'
      const { data: stratRow, error: stratErr } = await sb
        .from('strategies')
        .insert([{
          user_id: userId,
          track_id: trackUuid,
          name: stratName,
          starting_compound: startingCompound,
          starting_fuel_kg: startingFuelKg
        }])
        .select()
        .single();

      if (stratErr) {
        console.warn('[TrackLab] Error inserting into strategies table:', stratErr);
        return { ok: false, savedToDb: false, error: stratErr.message };
      }

      const strategyId = stratRow?.id;

      // 2. Insert into 'pit_stops'
      let pitStopRow = null;
      if (strategyId) {
        const { data: pitData, error: pitErr } = await sb
          .from('pit_stops')
          .insert([{
            strategy_id: strategyId,
            stop_number: 1,
            lap: pitLap,
            new_compound: newCompound
          }])
          .select()
          .single();

        if (pitErr) {
          console.warn('[TrackLab] Error inserting into pit_stops table:', pitErr);
        } else {
          pitStopRow = pitData;
        }
      }

      return {
        ok: true,
        savedToDb: true,
        source: 'supabase',
        strategy: stratRow,
        pitStop: pitStopRow,
        strategyId: strategyId
      };
    } catch (e) {
      console.warn('[TrackLab] saveStrategy exception:', e);
      return { ok: false, savedToDb: false, error: e.message || e };
    }
  },

  async saveRace(raceRecord) {
    return this.saveStrategy({
      track: raceRecord.track,
      name: raceRecord.track_name || `${raceRecord.track || 'Melbourne'} Grand Prix Run`,
      starting_compound: raceRecord.stint1,
      starting_fuel_kg: 105,
      lap: raceRecord.pit_lap,
      new_compound: raceRecord.stint2
    });
  },

  /**
   * Retrieve saved strategies with nested pit stops from Supabase
   */
  async getStrategies() {
    const sb = getSupabase();
    if (!sb) {
      return { source: 'none', strategies: [], error: 'Supabase client unavailable' };
    }

    try {
      const state = getState();
      let query = sb
        .from('strategies')
        .select('*, pit_stops(*), tracks(name, total_laps, pit_loss_seconds), simulation_results(total_time_seconds, optimal_time_seconds, created_at)')
        .order('created_at', { ascending: false });

      if (state.userId) {
        query = query.eq('user_id', state.userId);
      }

      const { data, error } = await query;
      if (error) {
        console.warn('[TrackLab] Supabase getStrategies error:', error);
        return { source: 'none', strategies: [], error: error.message };
      }

      return { source: 'supabase', strategies: data || [] };
    } catch (e) {
      console.warn('[TrackLab] getStrategies exception:', e);
      return { source: 'none', strategies: [], error: e.message || e };
    }
  },

  async getRaces() {
    const res = await this.getStrategies();
    const races = (res.strategies || [])
      .map(s => {
        const stop = (s.pit_stops && s.pit_stops[0]) || {};
        // Latest simulation result for this strategy
        const result = (s.simulation_results || [])
          .slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
        if (!result) return null; // never raced - skip it
        const total = Number(result.total_time_seconds);
        const optimal = result.optimal_time_seconds != null ? Number(result.optimal_time_seconds) : null;
        return {
          id: s.id,
          track: s.track_id,
          track_name: (s.tracks && s.tracks.name) || s.name || 'F1 Strategy Run',
          stint1: s.starting_compound || 'SOFT',
          stint2: stop.new_compound || 'HARD',
          pit_lap: stop.lap || 0,
          fuel_kg: s.starting_fuel_kg || 105,
          total_laps: s.tracks && s.tracks.total_laps,
          pit_loss: s.tracks && Number(s.tracks.pit_loss_seconds),
          total_time: total,
          optimal_time: optimal,
          gap: optimal != null ? total - optimal : null, // null = no optimal saved for this run
          data_source: 'SUPABASE_CLOUD'
        };
      })
      .filter(Boolean);
    return { source: res.source, races, error: res.error };
  },

  async clearOrDeleteRace(strategyId) {
    const sb = getSupabase();
    if (sb && strategyId) {
      try {
        await sb.from('pit_stops').delete().eq('strategy_id', strategyId);
        await sb.from('strategies').delete().eq('id', strategyId);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
    return { ok: false };
  }
};

document.addEventListener('DOMContentLoaded', () => {
  let state = getState();
  const currentScreen = getCurrentScreen();

  // 0. Normalize Top Header Navigation across all standard pages
  //    Keeps menu tabs identical everywhere & removes redundant Switch Driver / Sign Out
  const existingHeader = document.querySelector('header.app-header');
  if (existingHeader && currentScreen !== 9) {
    const isSignedIn = Boolean(state.userId || (state.username && state.username !== 'Guest' && state.username !== 'Guest Driver'));
    const driverLabel = state.username ? state.username : 'Guest';
    const activeCls = (targetScreen) => currentScreen === targetScreen ? 'text-white font-semibold' : '';

    existingHeader.innerHTML = `
      <button type="button" data-goto="1" class="flex items-center gap-3 cursor-pointer hover:opacity-85 transition-opacity bg-transparent border-0 p-0 text-left">
        <span class="f1-badge">F1</span>
        <span class="header-title tracking-widest">TRACKLAB</span>
      </button>
      <div class="flex items-center gap-5">
        <button type="button" data-goto="11" class="header-link ${activeCls(11)}">Dashboard</button>
        <button type="button" data-goto="12" class="header-link ${activeCls(12)}">What is F1?</button>
        <button type="button" data-goto="about" class="header-link ${activeCls(13)}">About</button>
        <span class="hidden sm:inline-block mono text-xs px-3 py-1 rounded-full bg-white/5 border border-white/10 text-zinc-300" id="header-driver-name">${driverLabel}</span>
        ${isSignedIn
          ? `<button type="button" id="header-auth-signout" class="header-link text-red-400 hover:text-red-300">Sign Out</button>`
          : `<button type="button" data-goto="login" class="btn-ghost text-xs text-zinc-300 hover:text-white ${activeCls(0)}">Sign In</button>`
        }
      </div>
    `;

    const signOutBtn = document.getElementById('header-auth-signout');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        await TrackLabDB.signOut();
        goTo('login');
      });
    }
  }

  // 1. Page transition class
  const mainEl = document.querySelector('main');
  if (mainEl) mainEl.classList.add('page-enter');

  // 2. Wire all [data-goto] buttons & links
  document.querySelectorAll('[data-goto]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const raw = el.dataset.goto;
      if (raw === '0' || raw === 'login') {
        goTo(0);
      } else if (raw !== undefined && raw !== null && raw !== '') {
        const target = Number(raw);
        if (!isNaN(target)) goTo(target);
        else goTo(raw);
      }
    });
  });

  // 3. Scroll Animation Observer (Apple reveal physics)
  const animTargets = document.querySelectorAll('.animate-on-scroll');
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (animTargets.length > 0) {
    if (reducedMotion || !('IntersectionObserver' in window)) {
      animTargets.forEach(el => {
        el.classList.add('is-visible', 'visible');
      });
    } else {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible', 'visible');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });

      animTargets.forEach(el => observer.observe(el));
    }
  }

  // 4. Inject Photoreal F1 Car Bottom Progress Dock (Screens 2 to 10)
  if (currentScreen >= 2 && currentScreen <= 10 && !document.querySelector('.progress-dock')) {
    const isGuideActive = !state.hasCompletedGuide || currentScreen === 2 || currentScreen === 4 || currentScreen === 6;
    const flow = isGuideActive ? FLOW_GUIDE : FLOW_STANDARD;
    const activeIdx = flow.findIndex(s => s.screen === currentScreen);
    const totalSteps = flow.length;
    const doneCount = activeIdx >= 0 ? activeIdx : 0;
    const isSubpage = window.location.pathname.replace(/\\/g, '/').includes('/pages/');
    const prefix = isSubpage ? '../../' : '';

    const compoundStroke = {
      'SOFT': '#E10600', 'MEDIUM': '#EAB308', 'HARD': '#F4F4F5',
      'INTERMEDIATE': '#22C55E', 'WET': '#3B82F6'
    };

    const renderDockCar = (liveState, animateMode = '') => {
      const hasTires = Boolean(liveState.tiresLocked) || currentScreen >= 5;
      const showMounts = currentScreen === 4 || !hasTires;
      const showRoad = currentScreen >= 3;
      const showPitCrew = currentScreen === 6 || currentScreen === 7;
      const isJacked = !hasTires || currentScreen === 6;
      const showPitLight = currentScreen === 7;
      const showGrid = currentScreen === 8;
      const showWifi = currentScreen === 9;
      const showFinish = currentScreen === 10;

      const rearColor = compoundStroke[(liveState.stint1 || 'SOFT').toUpperCase()] || '#E10600';
      const frontColor = compoundStroke[(liveState.stint2 || 'HARD').toUpperCase()] || '#F4F4F5';

      const wheelAnimClass = animateMode === 'install'
        ? 'dock-wheel-install'
        : (animateMode === 'swap' ? 'dock-wheel-swap' : '');
      const nutAnimClass = animateMode === 'swap' ? 'dock-nut-spin' : '';

      const makeWheel = (cx, cy, r, color, idPrefix) => `
        <g class="dock-wheel ${wheelAnimClass}" id="${idPrefix}" transform="translate(${cx} ${cy})">
          <circle r="${r}" fill="#0B0C10"/>
          <circle r="${r - 6}" fill="#171920" stroke="#2D303A" stroke-width="8"/>
          <circle r="${r - 22}" fill="none" stroke="${color}" stroke-width="8"/>
          <circle r="${r - 38}" fill="#1E2028" stroke="#525665" stroke-width="4"/>
          <path d="M-${r - 44} 0 H${r - 44} M0 -${r - 44} V${r - 44} M-${Math.round((r - 44) * 0.7)} -${Math.round((r - 44) * 0.7)} L${Math.round((r - 44) * 0.7)} ${Math.round((r - 44) * 0.7)} M-${Math.round((r - 44) * 0.7)} ${Math.round((r - 44) * 0.7)} L${Math.round((r - 44) * 0.7)} -${Math.round((r - 44) * 0.7)}" stroke="#717687" stroke-width="8" stroke-linecap="round"/>
          <g class="${nutAnimClass}">
            <circle r="16" fill="#D4D4D8" stroke="#18181B" stroke-width="5"/>
            <circle r="5" fill="${color}"/>
          </g>
        </g>
      `;

      const statusText = !hasTires
        ? (currentScreen === 4 ? 'MOUNTS READY' : 'ON JACKS')
        : (showPitCrew ? (currentScreen === 7 ? `BOX LAP ${liveState.pitLap || 28}` : 'PIT STOP')
        : (showGrid ? 'ON GRID'
        : (showWifi ? 'LIVE TELEM'
        : (showFinish ? 'FINISH' : `${liveState.stint1 || 'SOFT'} → ${liveState.stint2 || 'HARD'}`))));

      const sceneEl = document.getElementById('dock-car-scene');
      if (sceneEl) {
        sceneEl.innerHTML = `
          <div class="dock-car-stage">
            <div class="dock-car-rig ${isJacked ? 'is-jacked' : ''}">
              <img src="${prefix}assets/images/f1-side-profile.jpg" alt="Formula 1 car strategy assembly" class="dock-car-photo" draggable="false">
              <svg class="dock-car-overlay" viewBox="0 0 1600 900" xmlns="http://www.w3.org/2000/svg">
                <!-- Track surface line -->
                ${showRoad ? '<line x1="60" y1="610" x2="1540" y2="610" stroke="rgba(255,255,255,0.28)" stroke-width="5"/>' : ''}

                <!-- Black out wheels when tires are not yet mounted so car looks wheel-less -->
                ${!hasTires ? `
                  <circle cx="281" cy="500" r="112" fill="#09090B"/>
                  <circle cx="1226" cy="502" r="110" fill="#09090B"/>
                  <!-- Exposed brake discs / hubs -->
                  <circle cx="281" cy="500" r="42" fill="#18181B" stroke="#3F3F46" stroke-width="5"/>
                  <circle cx="281" cy="500" r="14" fill="#71717A"/>
                  <circle cx="1226" cy="502" r="40" fill="#18181B" stroke="#3F3F46" stroke-width="5"/>
                  <circle cx="1226" cy="502" r="14" fill="#71717A"/>
                ` : ''}

                <!-- Dashed target rings for empty tire mounts -->
                ${showMounts && !hasTires ? `
                  <circle cx="281" cy="500" r="106" fill="none" stroke="#F4F4F5" stroke-width="7" stroke-dasharray="24 16" opacity="0.75"/>
                  <circle cx="1226" cy="502" r="104" fill="none" stroke="#F4F4F5" stroke-width="7" stroke-dasharray="24 16" opacity="0.75"/>
                ` : ''}

                <!-- Front & rear pit jacks when car is raised -->
                ${isJacked ? `
                  <!-- Rear jack stand -->
                  <path d="M 175 612 L 195 570 L 235 570" fill="none" stroke="#E10600" stroke-width="10" stroke-linecap="round"/>
                  <line x1="150" y1="612" x2="215" y2="612" stroke="#D4D4D8" stroke-width="10" stroke-linecap="round"/>
                  <!-- Front quick-lift jack -->
                  <path d="M 1495 582 L 1545 582 L 1575 430" fill="none" stroke="#E10600" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
                  <circle cx="1540" cy="602" r="12" fill="#D4D4D8"/>
                ` : ''}

                <!-- Mounted Pirelli compound tires -->
                ${hasTires ? `
                  ${makeWheel(281, 500, 108, rearColor, 'dock-rear-wheel')}
                  ${makeWheel(1226, 502, 106, frontColor, 'dock-front-wheel')}
                ` : ''}

                <!-- Pit crew mechanic silhouettes with wheel gun & front jack man -->
                ${showPitCrew ? `
                  <!-- Front jack mechanic -->
                  <g transform="translate(1545 350)" opacity="0.95">
                    <circle cx="18" cy="24" r="20" fill="#E10600" stroke="#FFFFFF" stroke-width="4"/>
                    <rect x="6" y="18" width="16" height="9" rx="3" fill="#09090B"/>
                    <path d="M 0 52 C 0 42, 36 42, 36 52 L 42 155 L 26 245 L 8 245 L 14 155 L -4 155 Z" fill="#18181B" stroke="#E10600" stroke-width="4"/>
                  </g>
                  <!-- Wheel-gunner by front wheel -->
                  <g transform="translate(1155 375)" opacity="0.92">
                    <circle cx="20" cy="20" r="18" fill="#18181B" stroke="#F4F4F5" stroke-width="4"/>
                    <rect x="20" y="15" width="14" height="7" rx="2" fill="#E10600"/>
                    <path d="M 4 44 L 38 44 L 46 115 L 68 128 L 62 140 L 32 128 L 28 210 L 8 210 L 12 120 Z" fill="#27272A" stroke="#71717A" stroke-width="4"/>
                  </g>
                ` : ''}

                <!-- Pit gantry stoplight (red/green) -->
                ${showPitLight ? `
                  <g transform="translate(1430 165)">
                    <line x1="35" y1="150" x2="35" y2="445" stroke="#52525B" stroke-width="10"/>
                    <rect x="0" y="0" width="70" height="165" rx="18" fill="#111217" stroke="#52525B" stroke-width="6"/>
                    <circle class="dock-pit-red" cx="35" cy="48" r="22" fill="#EF4444"/>
                    <circle class="dock-pit-green" cx="35" cy="116" r="22" fill="#12361D"/>
                  </g>
                ` : ''}

                <!-- Starting Grid markers -->
                ${showGrid ? `
                  <path d="M 160 610 V 525 M 1365 610 V 525" stroke="#FFFFFF" stroke-width="12" stroke-linecap="square"/>
                ` : ''}

                <!-- Live Telemetry wireless icon -->
                ${showWifi ? `
                  <g transform="translate(715 215)" fill="none" stroke="#E10600" stroke-width="12" stroke-linecap="round">
                    <path class="dock-wifi-arc" d="M -60 0 Q 0 -54 60 0"/>
                    <path class="dock-wifi-arc" style="animation-delay:0.2s" d="M -38 26 Q 0 -10 38 26"/>
                    <circle cx="0" cy="52" r="9" fill="#E10600" stroke="none"/>
                  </g>
                ` : ''}

                <!-- Checkered finish marker -->
                ${showFinish ? `
                  <g transform="translate(1430 330)">
                    <line x1="0" y1="280" x2="0" y2="0" stroke="#D4D4D8" stroke-width="8"/>
                    <rect x="4" y="0" width="110" height="64" fill="#FFFFFF"/>
                    <rect x="4" y="0" width="27" height="32" fill="#09090B"/>
                    <rect x="59" y="0" width="27" height="32" fill="#09090B"/>
                    <rect x="31" y="32" width="28" height="32" fill="#09090B"/>
                    <rect x="86" y="32" width="28" height="32" fill="#09090B"/>
                  </g>
                ` : ''}
              </svg>
            </div>
          </div>
        `;
      }

      const labelEl = document.getElementById('dock-car-status-label');
      if (labelEl) labelEl.textContent = statusText;
    };

    // Build step buttons
    const stepsHTML = flow.map((step, idx) => {
      const isActive = step.screen === currentScreen;
      const isDone = activeIdx !== -1 && idx < activeIdx;
      const isLocked = activeIdx !== -1 && idx > activeIdx;
      const cls = isActive ? 'is-active' : (isDone ? 'is-done' : 'is-locked');
      const title = isLocked ? `Complete step ${activeIdx + 1} first` : `Go to ${step.label}`;
      return `
        <button type="button" ${isLocked ? 'disabled' : `data-dock-target="${step.screen}"`}
                class="dock-step ${cls}" title="${title}">
          <span class="dock-step-dot"></span>
          <span class="dock-step-label">${step.label}</span>
        </button>`;
    }).join('');

    const progressPct = totalSteps > 1 ? ((doneCount / (totalSteps - 1)) * 100).toFixed(1) : 0;

    const dock = document.createElement('nav');
    dock.className = 'progress-dock';
    dock.setAttribute('aria-label', 'Race Strategy Progress');
    dock.innerHTML = `
      <div class="dock-car-scene" id="dock-car-scene"></div>
      <div class="dock-steps-track">
        <div class="dock-progress-fill" style="width: ${progressPct}%"></div>
        ${stepsHTML}
      </div>
      <div class="dock-counter">
        <span class="dock-counter-num"><span>${String(doneCount + 1).padStart(2, '0')}</span>/${String(totalSteps).padStart(2, '0')}</span>
        <span class="dock-counter-label" id="dock-car-status-label">READY</span>
      </div>`;

    document.body.appendChild(dock);

    // Initial render with stage-appropriate animation
    const initialAnim = currentScreen === 5 ? 'install' : (currentScreen === 6 ? 'swap' : '');
    renderDockCar(state, initialAnim);

    // Live updates when compounds or pit lap change on Steps 5 & 7
    document.addEventListener('tracklab:tiresChanged', (e) => {
      renderDockCar(e.detail || getState(), 'install');
    });
    window.updateDockCar = (mode = '') => renderDockCar(getState(), mode);

    // Wire up clickable steps
    dock.querySelectorAll('[data-dock-target]').forEach(btn => {
      btn.addEventListener('click', () => goTo(Number(btn.dataset.dockTarget)));
    });
  } else if (currentScreen <= 1 || currentScreen >= 11) {
    document.body.classList.add('no-dock');
  }

  // 5. Hydrate Driver Name in Header if element present
  const driverEl = document.getElementById('header-driver-name');
  if (driverEl) {
    driverEl.textContent = state.username ? state.username : 'Guest';
  }

  // 6. Hydrate .total-laps-label everywhere
  document.querySelectorAll('.total-laps-label').forEach(el => {
    el.textContent = state.totalLaps;
  });

  // 7. Auto-wire Track Selection Cards if container exists
  const trackContainer = document.getElementById('track-cards-container');
  if (trackContainer) {
    const syncTrackUI = () => {
      trackContainer.querySelectorAll('.track-card[data-track]').forEach(card => {
        const isSelected = card.dataset.track === state.track;
        card.classList.toggle('track-selected', isSelected);
        const badge = card.querySelector('.selected-badge');
        if (badge) badge.classList.toggle('hidden', !isSelected);
      });
    };
    syncTrackUI();

    trackContainer.querySelectorAll('.track-card[data-track]').forEach(card => {
      card.addEventListener('click', () => {
        state = saveState({
          track: card.dataset.track,
          totalLaps: Number(card.dataset.laps) || 58
        });
        syncTrackUI();
        document.dispatchEvent(new CustomEvent('tracklab:trackChanged', { detail: state }));
      });
    });
  }

  // 8. Auto-wire Compound Buttons if present
  const compoundBtns = document.querySelectorAll('.compound-btn[data-stint][data-compound]');
  if (compoundBtns.length > 0) {
    const syncTires = () => {
      compoundBtns.forEach(btn => {
        const stint = Number(btn.dataset.stint);
        const comp = btn.dataset.compound;
        const active = stint === 1 ? state.stint1 === comp : state.stint2 === comp;
        btn.classList.toggle('compound-active', active);
      });
      const p1 = document.getElementById('preview-s1');
      const p2 = document.getElementById('preview-s2');
      if (p1) p1.textContent = `STINT 1: ${state.stint1}`;
      if (p2) p2.textContent = `STINT 2: ${state.stint2}`;

      const fiaWarn = document.getElementById('fia-compound-warning');
      if (fiaWarn) {
        const same = state.stint1 === state.stint2;
        fiaWarn.classList.toggle('hidden', !same);
      }
    };
    syncTires();

    compoundBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const stint = Number(btn.dataset.stint);
        const comp = btn.dataset.compound;
        state = saveState(stint === 1 ? { stint1: comp } : { stint2: comp });
        syncTires();
        document.dispatchEvent(new CustomEvent('tracklab:tiresChanged', { detail: state }));
      });
    });
  }

  // 9. Auto-check backend & Supabase status for header pill
  const apiStatusEl = document.getElementById('header-api-status');
  if (apiStatusEl) {
    const checkApi = async () => {
      let isSupabaseOnline = false;
      let isModelOnline = false;

      // Supabase connection test
      const sb = getSupabase();
      if (sb) {
        try {
          const { error } = await sb.from('tracks').select('id').limit(1);
          if (!error || error.code === 'PGRST116' || error.message) {
            isSupabaseOnline = true;
          }
        } catch {}
      }

      if (typeof TrackLabSim !== 'undefined') {
        const catalog = await TrackLabSim.fetchCatalog();
        isModelOnline = Boolean(catalog && catalog.tracks && catalog.tracks.length);
      }

      if (isSupabaseOnline && isModelOnline) {
        apiStatusEl.innerHTML = '<span class="w-2 h-2 rounded-full bg-[#22C55E] shadow-[0_0_8px_#22C55E]"></span> Supabase + Lap Sim';
      } else if (isSupabaseOnline) {
        apiStatusEl.innerHTML = '<span class="w-2 h-2 rounded-full bg-[#22C55E] shadow-[0_0_8px_#22C55E]"></span> Supabase Cloud';
      } else if (isModelOnline) {
        apiStatusEl.innerHTML = '<span class="w-2 h-2 rounded-full bg-[#22C55E] shadow-[0_0_8px_#22C55E]"></span> Lap Sim Model';
      } else {
        apiStatusEl.innerHTML = '<span class="w-2 h-2 rounded-full bg-[#E10600]"></span> Supabase Required';
      }
    };
    checkApi();
  }
});

/**
 * F1 Strategy Car Builder Tracker (Assembles parts across Steps 3, 5, 7)
 */
function renderStrategyCarTracker(containerEl, currentStep = 1) {
  const state = getState();
  const trackLocked = state.trackLocked !== false; // Norisring auto-selected & locked
  const tiresLocked = Boolean(state.tiresLocked);
  const pitLocked = Boolean(state.pitLocked);

  const s1 = state.stint1 || 'SOFT';
  const s2 = state.stint2 || 'HARD';
  const pitLap = state.pitLap || 28;

  const compoundColors = {
    'SOFT': '#E10600',
    'MEDIUM': '#EAB308',
    'HARD': '#FFFFFF',
    'INTERMEDIATE': '#22C55E',
    'WET': '#3B82F6'
  };

  const frontWheelColor = tiresLocked ? (compoundColors[s1] || '#E10600') : '#52525B';
  const rearWheelColor = tiresLocked ? (compoundColors[s2] || '#FFFFFF') : '#52525B';

  const partsCompleted = (trackLocked ? 1 : 0) + (tiresLocked ? 1 : 0) + (pitLocked ? 1 : 0);

  const html = `
    <div class="strategy-builder-sidebar animate-on-scroll">
      <div class="flex justify-between items-center mb-3">
        <div class="flex items-center gap-2">
          <span class="f1-badge text-[9px]">CAR TRACKER</span>
          <h3 class="font-bold text-white text-xs uppercase tracking-wider">Strategy Assembly</h3>
        </div>
        <span class="mono text-[11px] font-bold text-[#E10600]">${partsCompleted}/3 PARTS</span>
      </div>

      <!-- Assembly Progress Bar -->
      <div class="w-full bg-white/10 h-1.5 rounded-full overflow-hidden mb-4">
        <div class="bg-gradient-to-r from-[#E10600] to-[#22C55E] h-full transition-all duration-500" style="width: ${(partsCompleted / 3) * 100}%"></div>
      </div>

      <!-- Visual F1 Car Blueprint -->
      <div class="car-assembly-stage">
        <svg class="car-svg-container" viewBox="0 0 320 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <!-- Part 1: Rear Wing & Wing Endplates -->
          <rect x="20" y="10" width="16" height="42" rx="3" fill="${trackLocked ? '#E10600' : 'rgba(255,255,255,0.08)'}" stroke="${trackLocked ? '#FFFFFF' : '#52525B'}" stroke-width="1.5" class="${trackLocked ? 'car-part-active' : 'car-part-ghost'}"/>
          <path d="M 36 28 L 85 46 L 85 58 L 30 58 Z" fill="${trackLocked ? '#18181B' : 'rgba(255,255,255,0.04)'}"/>

          <!-- Part 1: Main Monocoque Chassis -->
          <path d="M 85 52 L 130 25 C 145 22, 175 22, 190 32 L 245 48 L 290 56 L 290 62 L 75 62 Z" 
                fill="${trackLocked ? '#09090B' : 'rgba(255,255,255,0.05)'}" 
                stroke="${trackLocked ? '#E10600' : '#52525B'}" 
                stroke-width="2.5" 
                class="${trackLocked ? 'car-part-active' : 'car-part-ghost'}"/>

          <!-- Part 3: Power Unit Engine Bay Core & Halo -->
          <path d="M 145 25 C 160 22, 175 24, 185 30 L 175 38 C 165 34, 155 33, 145 35 Z" 
                fill="${pitLocked ? '#22C55E' : (trackLocked ? '#E10600' : 'rgba(255,255,255,0.08)')}"
                class="${pitLocked ? 'car-part-active' : ''}"/>
          ${pitLocked ? '<circle cx="160" cy="30" r="4.5" fill="#22C55E"><animate attributeName="opacity" values="0.4;1;0.4" dur="1.2s" repeatCount="indefinite"/></circle>' : ''}

          <!-- Part 1: Front Nosecone & Wing -->
          <path d="M 285 55 L 315 58 L 315 65 L 275 65 Z" fill="${trackLocked ? '#E10600' : 'rgba(255,255,255,0.08)'}" class="${trackLocked ? 'car-part-active' : 'car-part-ghost'}"/>

          <!-- Part 2: Rear Wheel (Stint 2 Compound) -->
          <circle cx="70" cy="58" r="16" fill="#18181B" stroke="${rearWheelColor}" stroke-width="${tiresLocked ? '4.5' : '1.5'}" class="${tiresLocked ? 'car-part-active' : 'car-part-ghost'}"/>
          <circle cx="70" cy="58" r="7" fill="${tiresLocked ? rearWheelColor : '#3F3F46'}" opacity="0.9"/>

          <!-- Part 2: Front Wheel (Stint 1 Compound) -->
          <circle cx="265" cy="58" r="15" fill="#18181B" stroke="${frontWheelColor}" stroke-width="${tiresLocked ? '4.5' : '1.5'}" class="${tiresLocked ? 'car-part-active' : 'car-part-ghost'}"/>
          <circle cx="265" cy="58" r="6" fill="${tiresLocked ? frontWheelColor : '#3F3F46'}" opacity="0.9"/>
        </svg>
      </div>

      <!-- 3 Locked Part Checklist -->
      <div class="space-y-2 mono text-xs">
        <div class="p-2.5 rounded-lg flex items-center justify-between ${trackLocked ? 'bg-white/5 border border-white/10 text-white' : 'bg-black/30 text-zinc-500'}">
          <div class="flex items-center gap-2">
            <span class="${trackLocked ? 'text-[#22C55E]' : 'text-zinc-600'}">${trackLocked ? '✓' : '○'}</span>
            <span class="font-semibold">1. Chassis: Norisring</span>
          </div>
          <span class="text-[10px] ${trackLocked ? 'text-[#22C55E]' : 'text-zinc-500'}">${trackLocked ? 'LOCKED' : 'PENDING'}</span>
        </div>

        <div class="p-2.5 rounded-lg flex items-center justify-between ${tiresLocked ? 'bg-white/5 border border-white/10 text-white' : 'bg-black/30 text-zinc-500'}">
          <div class="flex items-center gap-2">
            <span class="${tiresLocked ? 'text-[#22C55E]' : 'text-zinc-600'}">${tiresLocked ? '✓' : '○'}</span>
            <span class="font-semibold">2. Rubber: ${tiresLocked ? `${s1} &rarr; ${s2}` : 'Pirelli Tires'}</span>
          </div>
          <span class="text-[10px] ${tiresLocked ? 'text-[#22C55E]' : 'text-zinc-500'}">${tiresLocked ? 'LOCKED' : 'PENDING'}</span>
        </div>

        <div class="p-2.5 rounded-lg flex items-center justify-between ${pitLocked ? 'bg-white/5 border border-white/10 text-white' : 'bg-black/30 text-zinc-500'}">
          <div class="flex items-center gap-2">
            <span class="${pitLocked ? 'text-[#22C55E]' : 'text-zinc-600'}">${pitLocked ? '✓' : '○'}</span>
            <span class="font-semibold">3. Pit Brain: ${pitLocked ? `Lap ${pitLap}` : 'Pit Window'}</span>
          </div>
          <span class="text-[10px] ${pitLocked ? 'text-[#22C55E]' : 'text-zinc-500'}">${pitLocked ? 'LOCKED' : 'PENDING'}</span>
        </div>
      </div>
    </div>
  `;

  const target = typeof containerEl === 'string' ? document.getElementById(containerEl) : containerEl;
  if (target) {
    target.innerHTML = html;
  }
}

if (typeof window !== 'undefined') {
  window.getState = getState;
  window.saveState = saveState;
  window.setState = setState;
  window.goTo = goTo;
  window.navigateTo = navigateTo;
  window.getCurrentScreen = getCurrentScreen;
  window.TrackLabDB = TrackLabDB;
  window.renderStrategyCarTracker = renderStrategyCarTracker;
}
