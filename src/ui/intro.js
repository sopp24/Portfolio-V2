// Loading screen (real progress ring) + closed-shop intro overlay.
import { $, $$, clockText } from "./dom.js";
import { t } from "../core/i18n.js";

export function createIntro({ onEnter, onDirect, onTwoD, onLanguage }) {
  const loading = $("#loading");
  const fill = $("#loading-fill");        // SVG ring (pathLength = 100)
  const label = $("#loading-label");
  const percent = $("#loading-percent");
  const ring = loading.querySelector(".loading-ring");
  const intro = $("#intro");
  const chip = $("#intro-status");
  const chipText = $("#intro-status-text");
  const clock = $("#intro-clock");
  let statusKey = "intro.closed";
  let state = "closed";

  function setStatus(key, cls = "") {
    statusKey = key;
    chip.classList.remove("is-open", "is-limited");
    if (cls) chip.classList.add(cls);
    chipText.textContent = t(key);
  }

  // the bottom ticker is a seamless marquee: clone the run until it covers any screen width
  const ticker = intro.querySelector(".ticker");
  const run = ticker && ticker.querySelector(".ticker-run");
  if (run) for (let i = 0; i < 3; i++) ticker.append(run.cloneNode(true));

  const tick = () => { clock.textContent = clockText(); };
  tick();
  setInterval(() => { if (!intro.hidden) tick(); }, 15000);

  $("#enter-sound").addEventListener("click", () => onEnter({ sound: true }));
  $("#enter-silent").addEventListener("click", () => onEnter({ sound: false }));
  $("#intro-direct").addEventListener("click", () => onDirect());
  $("#intro-2d").addEventListener("click", () => onTwoD());
  for (const el of $$("[data-lang]", intro)) el.addEventListener("click", () => onLanguage(el.dataset.lang));

  // phase 15: the intro is up while the 3D shop is still being built (app.js): `pending` until ready() (the enter buttons carry the real
  // progress as a bar); an Enter pressed meanwhile is `queued` (the status chip then reads the loading title and the percentage)
  let pending = false, queued = false, lastPct = 0, spoken = -1;
  const queuedText = () => `${t("loading.title")} ${lastPct}%`;
  return {
    progress(value, key) {
      const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
      lastPct = pct;
      fill.style.strokeDashoffset = String(100 - pct);
      percent.textContent = pct + "%";
      ring.setAttribute("aria-valuenow", String(pct));
      loading.style.setProperty("--p", (pct / 100).toFixed(2));   // the painted shopfront colours in with it (styles/app.css)
      intro.style.setProperty("--load", (pct / 100).toFixed(2));  // (the pending enter buttons' bar)
      if (key) { const text = t("loading." + key); label.textContent = text === "loading." + key ? "" : text; }
      if (queued && Math.floor(pct / 10) !== spoken) { spoken = Math.floor(pct / 10); chipText.textContent = queuedText(); }   // (a live region: every 10 %)
    },
    hideLoading() { loading.classList.add("is-done"); setTimeout(() => { loading.hidden = true; }, 800); },
    showLoading() { loading.hidden = false; loading.classList.remove("is-done"); },
    // the loading screen becomes the intro's backdrop (the painted shopfront under the intro; its card and live region step aside)
    backdrop() { loading.classList.add("is-backdrop"); loading.setAttribute("aria-hidden", "true"); loading.removeAttribute("aria-live"); },
    queue() {
      if (!pending || queued) return;
      queued = true; spoken = Math.floor(lastPct / 10);
      intro.classList.add("is-queued");
      setStatus("intro.closed", "is-limited");
      chipText.textContent = queuedText();
      for (const b of [$("#enter-sound"), $("#enter-silent")]) b.setAttribute("aria-disabled", "true");
    },
    ready() {
      performance.mark?.("intro:ready");   // (load profiling: the 3D shop can be entered from here)
      pending = queued = false;
      intro.classList.remove("is-pending", "is-queued");
      for (const b of [$("#enter-sound"), $("#enter-silent")]) b.removeAttribute("aria-disabled");
      if (state === "closed") setStatus("intro.closed");
      this.hideLoading();
    },
    show({ returning = false, limited = false, pending: wait = false } = {}) {
      state = limited ? "limited" : "closed";
      pending = wait || pending;
      intro.classList.toggle("is-pending", pending);
      intro.hidden = false; intro.classList.remove("is-leaving");
      setStatus(limited ? "intro.limited" : "intro.closed", limited ? "is-limited" : "");
      if (queued) chipText.textContent = queuedText();
      tick();
      $("#intro-direct").hidden = !returning;
      $("#enter-sound").disabled = $("#enter-silent").disabled = limited;
      // land on the main action, unless the visitor already chose a focus (e.g. the "text version" skip link during loading)
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body || loading.contains(active) || active.closest("[hidden]")) $("#enter-sound").focus({ preventScroll: true });
      });
    },
    // the shop "opens": chip flips to OPEN while the overlay fades
    opening() {
      setStatus("intro.open", "is-open");
      intro.classList.add("is-leaving");
      state = "opening";
    },
    hide() { intro.hidden = true; },
    isVisible: () => !intro.hidden,
    refresh() { chipText.textContent = queued ? queuedText() : t(statusKey); },
    getState: () => state
  };
}
