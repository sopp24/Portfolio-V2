// Real-hardware stats overlay (phase 10, docs/PERFORMANCE.md "Measuring on your own machine"): opened with `?stats=1`, then toggled with
// F3 or the backquote key. Shows the frame rate (smoothed, and the 1 % low of the last 10 s), the frame time and the CPU time of the
// world's frame, the quality tier and its render scale, draw calls and triangles; "Copy" puts a one-line report on the clipboard (tier,
// GPU from WEBGL_debug_renderer_info when the browser gives it, resolution, fps average and 1 % low over the last 10 s) for the owner
// to paste. app.js imports this module only when `?stats=1` is in the address: without it, nothing here is loaded or run.
import { h } from "./dom.js";

const WINDOW_MS = 10000;      // the report's window
const REFRESH_MS = 250;       // text refresh (the samples are taken every frame)

/** Pure: frame times (ms) -> { fps, low1, avgMs, maxMs, frames }. 1 % low = the average frame rate of the slowest 1 % of frames. */
export function summarize(times) {
  const n = times.length;
  if (!n) return { fps: 0, low1: 0, avgMs: 0, maxMs: 0, frames: 0 };
  let sum = 0, max = 0;
  for (const t of times) { sum += t; if (t > max) max = t; }
  const sorted = Float64Array.from(times).sort();
  const k = Math.max(1, Math.round(n * .01));
  let worst = 0;
  for (let i = n - k; i < n; i++) worst += sorted[i];
  return { fps: 1000 * n / sum, low1: 1000 * k / worst, avgMs: sum / n, maxMs: max, frames: n };
}

function browserName(ua = navigator.userAgent) {
  for (const name of ["Firefox", "Edg", "OPR", "Chrome", "Version"]) {
    const m = ua.match(new RegExp(`${name}/([\\d.]+)`));
    if (m) return `${name === "Version" ? "Safari" : name === "Edg" ? "Edge" : name === "OPR" ? "Opera" : name} ${m[1]}`;
  }
  return "";
}

export function createStats({ world, root = document.body, gpu = "" }) {
  const samples = [];           // [timestamp, frame ms]
  let last = 0, ema = 0, raf = 0, shown = true, lastText = 0, copiedUntil = 0;

  const rows = {};
  const row = (key, label) => h("div", { class: "stats-row" }, h("span", { class: "stats-key", text: label }), rows[key] = h("span", { class: "stats-val", text: "…" }));
  const copyButton = h("button", { type: "button", class: "stats-copy", text: "Copy", onclick: () => copyReport() });
  const panel = h("section", { class: "stats-overlay", "aria-label": "Performance stats (F3)" },
    h("div", { class: "stats-head" }, h("strong", { text: "STATS" }), h("span", { class: "stats-hint", text: "F3 / `" }), copyButton),
    row("fps", "fps"), row("low", "1% low 10s"), row("ms", "frame"), row("cpu", "cpu"), row("tier", "tier"), row("scale", "scale"), row("paint", "paint filter"), row("auto", "auto tier"),
    row("draws", "draws"), row("tris", "tris"), row("gpu", "gpu"));
  rows.gpu.textContent = gpu || "hidden by the browser";
  rows.gpu.title = gpu;
  root.append(panel);
  world.setProfiling?.(true);

  function window10s(now) {
    while (samples.length && now - samples[0][0] > WINDOW_MS) samples.shift();
    return samples.map((s) => s[1]);
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    if (document.hidden) { last = 0; return; }        // a hidden tab is not a slow frame
    if (last) {
      const dt = now - last;
      if (dt < 1000) { samples.push([now, dt]); ema = ema ? ema + (dt - ema) * .08 : dt; }
    }
    last = now;
    if (!shown || now - lastText < REFRESH_MS) return;
    lastText = now;
    const s = world.stats();
    const sum = summarize(window10s(now));
    const dpr = window.devicePixelRatio || 1;
    rows.fps.textContent = ema ? (1000 / ema).toFixed(1) : "…";
    rows.low.textContent = sum.frames ? `${sum.low1.toFixed(1)} (avg ${sum.fps.toFixed(1)})` : "…";
    rows.ms.textContent = `${ema.toFixed(ema < 100 ? 2 : 0)} ms (max ${sum.maxMs.toFixed(0)})`;
    rows.cpu.textContent = s.cpuMs != null ? `${s.cpuMs.toFixed(2)} ms` : "n/a";
    rows.tier.textContent = s.tier;
    rows.scale.textContent = `${s.ratio.toFixed(2)} dpr · ${Math.round(100 * s.ratio / dpr)} %`;
    rows.paint.textContent = s.paint ?? "n/a";
    rows.auto.textContent = s.auto ?? "n/a";
    rows.draws.textContent = String(s.calls);
    rows.tris.textContent = s.triangles >= 1000 ? `${(s.triangles / 1000).toFixed(1)} k` : String(s.triangles);
    if (copiedUntil && now > copiedUntil) { copiedUntil = 0; copyButton.textContent = "Copy"; }
  }

  function report() {
    const s = world.stats();
    const sum = summarize(window10s(performance.now()));
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth, hgt = window.innerHeight;
    return [
      `SIDE A stats`, `tier ${s.tier}`, `scale ${s.ratio.toFixed(2)}/${dpr} dpr`, `paint filter ${s.paint ?? "n/a"}`, `auto tier ${s.auto ?? "n/a"}`,
      `${w}x${hgt} css = ${Math.round(w * s.ratio)}x${Math.round(hgt * s.ratio)} px`,
      `fps avg ${sum.fps.toFixed(1)} / 1% low ${sum.low1.toFixed(1)} over ${(Math.min(WINDOW_MS, sum.frames * sum.avgMs) / 1000).toFixed(1)} s`,
      `frame max ${sum.maxMs.toFixed(1)} ms`, s.cpuMs != null ? `cpu ${s.cpuMs.toFixed(2)} ms` : null,
      `${s.calls} draws, ${Math.round(s.triangles / 1000)}k tris`, `GPU ${gpu || "hidden"}`, browserName()
    ].filter(Boolean).join(" | ");
  }

  async function copyReport() {
    const text = report();
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* insecure context or denied: the fallback below */ }
    if (!ok) {
      const area = h("textarea", { class: "stats-copy-area", readonly: true, "aria-hidden": "true" });
      area.value = text;
      panel.append(area);
      area.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      area.remove();
    }
    if (!ok) window.prompt("Stats report", text);
    copyButton.textContent = ok ? "Copied" : "Copy";
    copiedUntil = performance.now() + 1600;
  }

  function setShown(v) {
    shown = !!v;
    panel.hidden = !shown;
  }
  const onKey = (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
    if (event.key === "F3" || event.code === "Backquote") { event.preventDefault(); setShown(!shown); }
  };
  window.addEventListener("keydown", onKey);
  raf = requestAnimationFrame(tick);

  return {
    report, setShown, isShown: () => shown,
    dispose() { cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey); world.setProfiling?.(false); panel.remove(); }
  };
}
