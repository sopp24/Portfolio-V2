// Auto-upgrade (phase 13): the tier detection is cautious (Apple M-series base chips, Intel Iris, ... start on medium), and the 60 fps
// governor (governor.js) only ever steps DOWN. A capable "integrated" GPU therefore stays on medium even with plenty of headroom (measured
// on an Apple M4 at 1920x992: 75 fps average, 1 % low 70 fps, 14 ms worst frame, at the display's 75 Hz). This module decides, from the
// frame times alone, when to TRY the high tier and whether to KEEP it. Pure logic (no three.js, no DOM): world.js feeds it and applies the
// decisions; tests/upgrade.test.mjs drives it with simulated frame times.
//
//   1. Baseline: UPGRADE.baseline seconds of stable frames on medium (full resolution, painting filter on, no governor change, tab visible,
//      no hitch above 250 ms) whose average is at the display's refresh rate (>= 97 %) and whose 1 % low is >= 90 % of it.
//      The refresh rate is the median frame rate snapped to a common display rate (60, 75, 90, 100, 120, 144, 165, 240 Hz); below 50 Hz
//      (a browser capping rAF at 30 fps: battery saver) nothing is tried.
//   2. Trial: world.js preloads high's extra passes (GTAO / Bokeh code), switches while the camera is still (rebuilding the composer and
//      rendering high's first frame in the same task, so no cleared canvas is ever shown), and reports it; the first
//      UPGRADE.trialWarmup seconds are ignored, the next UPGRADE.trial seconds are measured. High is kept if its average is still at the
//      refresh rate (>= 97 %) and its 1 % low is >= 95 % of the baseline's 1 % low (and >= 88 % of the refresh rate). Any governor
//      decision during the trial (it would turn the filter off, lower the resolution or the tier) aborts it.
//   3. The verdict is remembered per device (localStorage, `store.autoTier`): a kept high starts the next visit on high; a failed trial is
//      not retried for UPGRADE.retryDays. A manual tier choice (the menu, `store.quality`, or ?quality=) always wins: nothing is tried.
export const UPGRADE = {
  baseline: 9, trialWarmup: 2, trial: 7,
  tryAvg: .97, tryLow: .9, keepAvg: .97, keepLowOfBase: .95, keepLowOfHz: .88,
  minHz: 50, hitchS: .25, maxBaselines: 4, retryDays: 14, key: "store.autoTier"
};
const RATES = [60, 75, 90, 100, 120, 144, 165, 240];

/** The display's refresh rate (Hz) from frame times (ms): the median frame rate, snapped to a common rate when within 4 %. */
export function refreshHz(times) {
  if (!times.length) return 0;
  const sorted = [...times].sort((a, b) => a - b);
  const hz = 1000 / sorted[sorted.length >> 1];
  const near = RATES.find((r) => Math.abs(hz - r) / r < .04);
  return near || hz;
}

/** Average fps and 1 % low fps (the average frame rate of the slowest 1 % of frames, at least one frame). */
export function frameStats(times) {
  if (!times.length) return { fps: 0, low1: 0 };
  const sum = times.reduce((a, b) => a + b, 0);
  const sorted = [...times].sort((a, b) => b - a);
  const n = Math.max(1, Math.round(sorted.length * .01));
  const slow = sorted.slice(0, n).reduce((a, b) => a + b, 0) / n;
  return { fps: 1000 * times.length / sum, low1: 1000 / slow };
}

/** May this device try the high tier now? (`record` = the stored verdict, see readRecord) */
export function upgradeAllowed({ tier, manual, record, now = Date.now(), saveData = false, reducedData = false, lowBattery = false }) {
  if (manual || tier !== "medium" || saveData || reducedData || lowBattery) return false;
  if (record?.tier === "high") return false;                                    // already decided (this visit started on high, or a step down follows)
  if (record?.fail && now - record.fail < UPGRADE.retryDays * 864e5) return false;
  return true;
}

/** The tier to start on: the detected one, or high when a previous visit kept high on this device (never above what detection allows
 *  for a phone or a software renderer: only a detected medium is promoted). */
export function startTier(detectedId, { manual = false, record = null } = {}) {
  if (!manual && detectedId === "medium" && record?.tier === "high") return "high";
  return detectedId;
}

export function readRecord(storage = globalThis.localStorage) {
  try { const v = JSON.parse(storage?.getItem(UPGRADE.key) || "null"); return v && typeof v === "object" ? v : null; } catch { return null; }
}
export function writeRecord(record, storage = globalThis.localStorage) {
  try { if (record) storage?.setItem(UPGRADE.key, JSON.stringify(record)); else storage?.removeItem(UPGRADE.key); } catch { /* storage blocked */ }
}

/**
 * The decision machine. sample(dt, { stable }) per frame (dt in seconds; `stable` = full resolution, filter on, no governor change, not
 * in a door transition). Returns null, or an action: { action: "try", hz, base } | { action: "keep", hz, base, trial } |
 * { action: "revert", reason, ... }. Then: trialStarted() once high is live; abort(reason) on a governor decision during the trial;
 * stop(reason) to give up for this session (a manual tier choice).
 */
export function createUpgrader(options = {}) {
  const U = { ...UPGRADE, ...options };
  let phase = "baseline", times = [], acc = 0, baselines = 0, base = null, hz = 0, note = "measuring";
  const resetWindow = () => { times = []; acc = 0; };
  const verdict = (extra) => ({ hz, base, ...extra });
  return {
    sample(dt, { stable = true } = {}) {
      if (phase === "done" || phase === "switching") return null;
      if (dt > U.hitchS) { if (phase === "baseline") resetWindow(); else if (phase === "trial") { phase = "done"; note = "reverted (hitch)"; return { action: "revert", reason: "hitch", ...verdict() }; } return null; }
      if (phase === "baseline") {
        if (!stable) { resetWindow(); return null; }
        times.push(dt * 1000); acc += dt;
        if (acc < U.baseline) return null;
        const s = frameStats(times);
        hz = refreshHz(times);
        resetWindow();
        baselines++;
        if (hz >= U.minHz && s.fps >= U.tryAvg * hz && s.low1 >= U.tryLow * hz) {
          base = s; phase = "switching"; note = "trying high";
          return { action: "try", hz, base };
        }
        note = `no headroom (${s.fps.toFixed(0)} fps, 1% low ${s.low1.toFixed(0)}, ${hz.toFixed(0)} Hz)`;
        if (baselines >= U.maxBaselines) { phase = "done"; }
        return null;
      }
      if (phase === "warmup") {
        acc += dt;
        if (acc >= U.trialWarmup) { phase = "trial"; resetWindow(); }
        return null;
      }
      // trial
      times.push(dt * 1000); acc += dt;
      if (acc < U.trial) return null;
      const s = frameStats(times);
      phase = "done";
      const ok = s.fps >= U.keepAvg * hz && s.low1 >= U.keepLowOfBase * base.low1 && s.low1 >= U.keepLowOfHz * hz;
      note = ok ? "high kept" : `reverted (high: ${s.fps.toFixed(0)} fps, 1% low ${s.low1.toFixed(0)})`;
      return ok ? { action: "keep", ...verdict({ trial: s }) } : { action: "revert", reason: "slow", ...verdict({ trial: s }) };
    },
    trialStarted() { if (phase === "switching") { phase = "warmup"; resetWindow(); note = "trying high"; } },
    abort(reason = "governor") {
      if (phase === "warmup" || phase === "trial" || phase === "switching") { phase = "done"; note = `reverted (${reason})`; return { action: "revert", reason, ...verdict() }; }
      return null;
    },
    stop(reason = "manual") { if (phase !== "done") { phase = "done"; note = reason; } },
    status: () => ({ phase, note })
  };
}
