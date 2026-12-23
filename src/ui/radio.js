// Radio card for the official YouTube player. YouTube's policy requires the embedded player to be
// visible at >= 200x200 px, so it lives in this card; "hide" is a user choice that moves the card
// off-screen AND pauses the music, so the player is never playing while hidden.
// The hidden card is `inert` (no focusable controls).
// Phase 19 (brief §12.2): the card and the menu drive the same sound controls (src/audio/sound-controls.js): play / pause, the music's
// mute and volume, the music turned off. When the music cannot play (offline, YouTube unreachable or refusing the embed, a stalled stream)
// the card says why in words, offers to try again (or to listen on YouTube itself), and nothing else in the shop waits for it.
import { $, ico, syncRange } from "./dom.js";
import { t } from "../core/i18n.js";
import { getPref, setPref } from "../core/storage.js";
import { createSoundControls } from "../audio/sound-controls.js";

/** One line for the music's state, shared by the card (announced) and the menu (not announced twice). */
export function musicStatusText(status, prefs) {
  const parts = [t("audio.state." + status.state)];
  if (status.reason) parts.push(t("audio.reason." + status.reason));
  if (status.state === "playing" || status.state === "paused") {
    if (status.title) parts.push(status.title);
    if (status.randomStart === "applied") parts.push(t("audio.random.applied"));
    if (status.randomStart === "unavailable") parts.push(t("audio.random.unavailable"));
  }
  if (status.state !== "off" && prefs && (prefs.muted || prefs.musicMuted)) parts.push(t("audio.state.muted"));
  return parts.join(" · ");
}

export function createRadio({ audio, isTouch }) {
  const card = $("#radio-card");
  const open = $("#radio-open");
  const playBtn = $("#radio-play");
  const muteBtn = $("#radio-mute");
  const volume = $("#radio-volume");
  const status = $("#radio-status");
  const fallback = $("#radio-fallback");
  const retry = $("#radio-retry");
  const youtube = $("#radio-youtube");
  let collapsed = false;          // visible whenever music is enabled (YouTube requires a visible player)
  void isTouch;

  const controls = createSoundControls({ audio, store: { get: getPref, set: setPref } });
  audio.music.mount($("#radio-player"));
  const videoId = audio.music.getVideoId ? audio.music.getVideoId() : "";
  if (videoId) youtube.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId);

  let lastText = "";
  let lastState = "off";
  function render() {
    const s = audio.music.getStatus();
    const { prefs } = controls.getState();
    const enabled = audio.music.isEnabled();
    const text = musicStatusText(s, prefs);
    if (text !== lastText) { status.textContent = text; lastText = text; }
    const playing = s.state === "playing";
    // whatever starts the music (menu, turntable), the player comes back into view: it is never playing hidden (YouTube's rule)
    if (playing && lastState !== "playing") collapsed = false;
    lastState = s.state;
    playBtn.replaceChildren(ico(playing ? "pause" : "play"));
    playBtn.setAttribute("aria-label", playing ? t("audio.pause") : t("audio.play"));
    if (s.state === "loading") playBtn.setAttribute("aria-busy", "true"); else playBtn.removeAttribute("aria-busy");
    const musicMuted = !!prefs.musicMuted;
    muteBtn.replaceChildren(ico(musicMuted || prefs.muted ? "mute" : "volume"));
    muteBtn.setAttribute("aria-pressed", String(musicMuted));
    const v = String(Math.round(prefs.musicVolume * 100));
    if (volume.value !== v && document.activeElement !== volume) { volume.value = v; syncRange(volume); }
    const failed = s.state === "error" || s.state === "blocked";
    fallback.hidden = !failed;
    retry.hidden = s.state !== "error";
    youtube.hidden = !(s.state === "blocked" || s.reason === "video");
    card.hidden = !enabled;
    open.hidden = !enabled || !collapsed;
    card.classList.toggle("is-offscreen", collapsed);
    card.inert = collapsed;
    card.classList.toggle("is-live", playing);
    card.classList.toggle("is-failed", failed);
  }

  // the focus must not be lost when a control hides the card: it goes to the menu button (always there in the shop)
  function keepFocus() {
    const back = $("#menu-button");
    if (card.contains(document.activeElement) && back && !back.hidden) back.focus({ preventScroll: true });
  }

  playBtn.addEventListener("click", () => controls.toggle());
  muteBtn.addEventListener("click", () => controls.setMusicMuted(!controls.getState().prefs.musicMuted));
  volume.addEventListener("input", () => { syncRange(volume); controls.setMusicVolume(Number(volume.value) / 100); });
  retry.addEventListener("click", () => controls.retry());
  $("#radio-off").addEventListener("click", () => { keepFocus(); controls.setMusic(false); });
  $("#radio-collapse").addEventListener("click", () => { if (audio.music.isPlaying()) controls.pause(); keepFocus(); collapsed = true; render(); });
  open.addEventListener("click", () => { collapsed = false; render(); });
  syncRange(volume);
  audio.on("change", render);
  controls.on("change", render);
  render();

  return {
    controls,
    statusText: () => musicStatusText(audio.music.getStatus(), controls.getState().prefs),
    setEnabled() { render(); },   // (the card follows the player itself; kept for the app's calls)
    render,
    expand() { collapsed = false; render(); }
  };
}
