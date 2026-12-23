// Shop music through the official YouTube IFrame Player API (privacy-enhanced host).
// Nothing is downloaded or re-hosted. Nothing loads until `enable()` is called from a user gesture path.
// Phase 19 (brief §12.1): every failure ends in a state the UI can explain (`status.reason`), never in an endless "loading": offline
// (no request is made), the API script blocked or slow, the player not ready, embedding refused, the video gone, autoplay refused, a play
// that never starts. The random start is attempted once per enable and verified (see src/audio/README.md for what a live stream allows).

export const DEFAULT_VIDEO_ID = "mM1dIwGO00w"; // https://www.youtube.com/live/mM1dIwGO00w

const API_URL = "https://www.youtube.com/iframe_api";
const API_TIMEOUT_MS = 10000;
const READY_TIMEOUT_MS = 15000;
const PLAY_TIMEOUT_MS = 20000;   // a play that never turns into "playing" (a stalled stream) hands the button back to the visitor
// A live stream's getDuration() is the time since the stream began (days for a 24/7 radio), far beyond the DVR window YouTube keeps (when
// the stream has one at all): the random point is drawn in the last LIVE_WINDOW_S seconds only, at least LIVE_EDGE_S behind the live edge.
const LIVE_WINDOW_S = 2 * 3600;
const LIVE_EDGE_S = 90;
const PLAYER_SIZE = 200; // YouTube policy: embedded players must be visible and at least 200×200.

let apiPromise = null;
const LATE_EVENT = "sidea:yt-api-late";   // the API script arrived after API_TIMEOUT_MS (a slow phone or network)

function loadApi() {
  if (typeof window === "undefined" || typeof document === "undefined") return Promise.reject(new Error("no-dom"));
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    let done = false;
    let script = null;
    let timer = null;
    const previous = window.onYouTubeIframeAPIReady;
    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) {
        apiPromise = null; // allow a later retry
        // a script that failed to load goes; one that is only slow stays (removing it would not stop it): a retry reuses it, and if it
        // arrives after the timeout, the callback below tells the players so a timed-out radio recovers by itself
        if (error.message !== "api-timeout" && script && script.parentNode) script.parentNode.removeChild(script);
        reject(error);
      } else resolve(window.YT);
    };
    window.onYouTubeIframeAPIReady = () => {
      try { if (typeof previous === "function") previous(); } catch { /* ignore foreign callback errors */ }
      if (done) { try { window.dispatchEvent(new Event(LATE_EVENT)); } catch { /* no events: the retry button still works */ } return; }
      finish(null);
    };
    script = document.querySelector("script[data-yt-api]");
    if (!script) {
      script = document.createElement("script");
      script.src = API_URL;
      script.async = true;
      script.dataset.ytApi = "";
      document.head.appendChild(script);
    }
    script.onerror = () => finish(new Error("api-load-failed"));
    timer = setTimeout(() => finish(new Error("api-timeout")), API_TIMEOUT_MS);
  });
  return apiPromise;
}

const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const rnd = (a, b) => a + Math.random() * (b - a);

export function createYouTubeMusic({ videoId = DEFAULT_VIDEO_ID } = {}) {
  const listeners = new Set();
  const timers = new Set();
  // state: off | loading | ready | playing | paused | error | blocked
  // reason (why it is not playing): null | offline | network | timeout | video | embed | autoplay | stalled
  let status = { state: "off", live: null, randomStart: null, title: null, reason: null };
  let enabled = false;
  let wantPlay = false;
  let ready = false;
  let player = null;
  let wrapper = null;
  let target = null;
  let floating = false;
  let generation = 0;
  let volume = 0.55;
  let muted = false;
  let randomDone = false;     // one random start per enable (a new visit, or the music turned back on)
  let buildPromise = Promise.resolve();
  let disposed = false;

  function emit() {
    for (const cb of [...listeners]) { try { cb(getStatus()); } catch { /* listener errors never break playback */ } }
  }
  function setState(patch) {
    const next = { ...status, ...patch };
    if ("state" in patch) next.reason = patch.reason ?? null;   // a new state brings its own reason (or none)
    if (next.state === status.state && next.live === status.live && next.randomStart === status.randomStart && next.title === status.title && next.reason === status.reason) return;
    status = next;
    emit();
  }
  function getStatus() { return { ...status }; }
  function later(fn, ms) {
    const handle = setTimeout(() => { timers.delete(handle); fn(); }, ms);
    timers.add(handle);
    return handle;
  }
  function clearTimers() { for (const handle of timers) clearTimeout(handle); timers.clear(); }
  function call(fn) { try { return fn(); } catch { return undefined; } }

  function ensureWrapper() {
    if (wrapper || typeof document === "undefined") return;
    wrapper = document.createElement("div");
    wrapper.className = "music-player";
    wrapper.style.width = PLAYER_SIZE + "px";
    wrapper.style.height = PLAYER_SIZE + "px";
    wrapper.style.overflow = "hidden";
    resetTarget();
  }
  function resetTarget() {
    target = document.createElement("div");
    target.className = "music-player-target";
    wrapper.replaceChildren(target);
  }
  function attachFloatingIfNeeded() {
    if (!wrapper || wrapper.parentNode || typeof document === "undefined") return;
    floating = true;
    Object.assign(wrapper.style, { position: "fixed", left: "12px", bottom: "12px", zIndex: "5" });
    document.body.appendChild(wrapper);
  }
  function clearFloatingStyle() {
    if (!floating || !wrapper) return;
    floating = false;
    for (const key of ["position", "left", "bottom", "zIndex"]) wrapper.style[key] = "";
  }

  function teardownPlayer() {
    ready = false;
    if (player) {
      call(() => player.destroy());
      player = null;
    }
    if (wrapper) resetTarget();
  }

  function updateMeta() {
    if (!player || !ready) return;
    const data = call(() => player.getVideoData());
    const patch = {};
    if (data && typeof data.title === "string" && data.title) patch.title = data.title;
    if (data && data.isLive === true) patch.live = true;
    if (Object.keys(patch).length) setState(patch);
  }

  // --- Random start (once per visit) -------------------------------------------------------------
  function maybeRandomStart(gen) {
    if (randomDone) return;
    randomDone = true; // never re-run on later plays, even if this attempt fails
    let tries = 0;
    const attempt = () => {
      if (gen !== generation || !player || !ready) return;
      const data = call(() => player.getVideoData());
      const isLive = !!(data && data.isLive === true);
      const duration = Number(call(() => player.getDuration())) || 0;
      if (!(duration > 0) && tries < 8) { tries++; later(attempt, 500); return; }
      if (isLive) setState({ live: true });
      else if (duration > 0) setState({ live: false });
      if (!(duration > 0)) { setState({ randomStart: "unavailable" }); return; }
      let targetTime;
      if (isLive) {
        // only a stream with a DVR window can go back in time; the point stays inside the window YouTube is likely to keep
        const back = Math.min(duration - 30, LIVE_WINDOW_S);
        if (back <= LIVE_EDGE_S + 30) { setState({ randomStart: "unavailable" }); return; }
        targetTime = duration - rnd(LIVE_EDGE_S, back);
      } else {
        const span = duration - 60;
        if (duration <= 120 || span <= 0) { setState({ randomStart: "not-applicable" }); return; }
        targetTime = rnd(0, span);
      }
      call(() => player.seekTo(targetTime, true));
      // Verify: never claim a random start that did not happen.
      later(() => {
        if (gen !== generation || !player) return;
        const now = Number(call(() => player.getCurrentTime()));
        const ok = Number.isFinite(now) && Math.abs(now - targetTime) < 45;
        setState({ randomStart: ok ? "applied" : "unavailable" });
        // a refused seek can leave the player waiting: ask it to carry on from wherever it is (the live edge)
        if (!ok && wantPlay && status.state !== "playing") call(() => player.playVideo());
      }, 2500);
    };
    later(attempt, 700);
  }

  // --- Player events ------------------------------------------------------------------------------
  function onStateChange(gen, event) {
    if (gen !== generation) return;
    const code = event && event.data;
    if (code === 1) {                // playing
      clearPlayWatch();
      setState({ state: "playing" });
      updateMeta();
      maybeRandomStart(gen);
    } else if (code === 2) {         // paused (the player's own echo of our pause keeps the reason we gave: stalled, autoplay)
      clearPlayWatch();
      setState({ state: "paused", reason: status.state === "paused" ? status.reason : null });
    } else if (code === 3) {         // buffering
      if (status.state !== "playing") setState({ state: "loading" });
    } else if (code === 0) {         // ended
      setState({ state: "paused" });
    } else if (code === 5 || code === -1) {
      if (!(wantPlay && status.state === "loading")) setState({ state: wantPlay ? "loading" : "ready" });
    }
  }
  function onError(gen, event) {
    if (gen !== generation) return;
    const code = event && event.data;
    wantPlay = false;
    clearPlayWatch();
    // 101 / 150: the owner does not allow embedding; 2 / 5 / 100: bad id, HTML5 player error, video removed or private
    if (code === 101 || code === 150) setState({ state: "blocked", reason: "embed" });
    else setState({ state: "error", reason: "video" });
  }

  // a play request that never becomes "playing" (stream down, network stall): back to "paused" so the button works again
  let playWatch = null;
  function clearPlayWatch() { if (playWatch !== null) { clearTimeout(playWatch); timers.delete(playWatch); playWatch = null; } }
  function watchPlay(gen) {
    clearPlayWatch();
    playWatch = later(() => {
      playWatch = null;
      if (gen !== generation || status.state === "playing" || !wantPlay) return;
      wantPlay = false;
      call(() => player && player.pauseVideo());
      setState({ state: "paused", reason: "stalled" });
    }, PLAY_TIMEOUT_MS);
  }

  async function build(gen) {
    // offline: say so at once, without a request that can only fail (the visitor tries again from the radio)
    if (typeof navigator !== "undefined" && navigator.onLine === false) { wantPlay = false; setState({ state: "error", reason: "offline" }); return; }
    setState({ state: "loading" });
    let YT;
    try { YT = await loadApi(); } catch (error) {
      if (gen === generation) { wantPlay = false; setState({ state: "error", reason: error && error.message === "api-timeout" ? "timeout" : "network" }); }
      return;
    }
    if (gen !== generation || disposed) return;
    ensureWrapper();
    attachFloatingIfNeeded();
    await new Promise((resolve) => {
      let settled = false;
      const settle = () => { if (!settled) { settled = true; clearTimeout(guard); resolve(); } };
      const guard = setTimeout(() => {
        if (gen === generation && !ready) { wantPlay = false; setState({ state: "error", reason: "timeout" }); }
        settle();
      }, READY_TIMEOUT_MS);
      const playerVars = { autoplay: 0, controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1, iv_load_policy: 3, enablejsapi: 1 };
      if (/^https?:$/.test(location.protocol)) playerVars.origin = location.origin;
      try {
        player = new YT.Player(target, {
          host: "https://www.youtube-nocookie.com",
          width: PLAYER_SIZE, height: PLAYER_SIZE, videoId, playerVars,
          events: {
            onReady: () => {
              if (gen !== generation) { settle(); return; }
              ready = true;
              call(() => player.setVolume(Math.round(volume * 100)));
              call(() => (muted ? player.mute() : player.unMute()));
              updateMeta();
              setState({ state: wantPlay ? "loading" : "ready" });
              if (wantPlay) { call(() => player.playVideo()); watchPlay(gen); }
              settle();
            },
            onStateChange: (e) => onStateChange(gen, e),
            onError: (e) => { onError(gen, e); settle(); },
            onAutoplayBlocked: () => {
              if (gen !== generation) return;
              wantPlay = false;
              clearPlayWatch();
              setState({ state: "paused", reason: "autoplay" });
            }
          }
        });
      } catch {
        if (gen === generation) { wantPlay = false; setState({ state: "error", reason: "network" }); }
        settle();
      }
    });
  }

  function start() {
    generation++;
    buildPromise = build(generation).catch(() => { /* build never throws; belt and braces */ });
    return buildPromise;
  }

  function rebuild() {
    const resume = status.state === "playing" || wantPlay;
    clearTimers();
    teardownPlayer();
    wantPlay = resume;
    return start();
  }

  // the radio timed out waiting for the API, which then arrived: start again without making the visitor press "retry"
  const onLateApi = () => {
    if (disposed || !enabled || status.state !== "error" || status.reason !== "timeout") return;
    clearTimers(); teardownPlayer(); wantPlay = true; start();
  };
  if (typeof window !== "undefined" && window.addEventListener) window.addEventListener(LATE_EVENT, onLateApi);

  const api = {
    enable() {
      if (disposed) return Promise.resolve();
      if (enabled) {
        if (status.state === "error" || status.state === "blocked") { clearTimers(); teardownPlayer(); return start(); }
        return buildPromise;
      }
      enabled = true;
      randomDone = false;   // a new random point each time the visitor turns the music on
      return start();
    },
    disable() {
      generation++;
      clearTimers();
      teardownPlayer();
      enabled = false;
      wantPlay = false;
      if (floating && wrapper && wrapper.parentNode) { wrapper.parentNode.removeChild(wrapper); floating = false; }
      setState({ state: "off", title: null, reason: null, randomStart: null });
    },
    play() {
      if (!enabled) return;
      wantPlay = true;
      if (ready && player) {
        if (status.state === "ready" || status.state === "paused") setState({ state: "loading" });
        call(() => player.playVideo());
        watchPlay(generation);
      }
    },
    pause() {
      wantPlay = false;
      clearPlayWatch();
      if (ready && player) call(() => player.pauseVideo());
      else if (status.state === "loading") setState({ state: "ready" });
    },
    toggle() { if (status.state === "playing") api.pause(); else api.play(); },
    setVolume(v) {
      volume = clamp01(v);
      if (ready && player) call(() => player.setVolume(Math.round(volume * 100)));
    },
    getVolume: () => volume,
    setMuted(value) {
      muted = !!value;
      if (ready && player) call(() => (muted ? player.mute() : player.unMute()));
    },
    isMuted: () => muted,
    isPlaying: () => status.state === "playing",
    isEnabled: () => enabled,
    getVideoId: () => videoId,
    getStatus,
    /** Put the visible player wrapper inside the UI's "radio" card. Call before enable() when possible:
     *  moving an iframe reloads it, so if a player already exists it is rebuilt (and resumed if it was playing). */
    mount(container) {
      if (disposed || !container || typeof document === "undefined") return;
      ensureWrapper();
      clearFloatingStyle();
      if (wrapper.parentNode !== container) {
        container.appendChild(wrapper);
        if (enabled && player) rebuild();
      }
    },
    on(eventName, cb) {
      if (eventName !== "change" || typeof cb !== "function") return () => {};
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose() {
      api.disable();
      disposed = true;
      if (typeof window !== "undefined" && window.removeEventListener) window.removeEventListener(LATE_EVENT, onLateApi);
      listeners.clear();
      if (wrapper && wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      wrapper = null;
      target = null;
    }
  };
  return api;
}
