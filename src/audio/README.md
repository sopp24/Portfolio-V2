# Audio

Plain ES modules, no build, no audio files. Silent until `engine.start()` is called from a click.

| File | Role |
| --- | --- |
| `engine.js` | Public API. Owns the `AudioContext`, the bus graph (sfx / ambience → compressor → fade → master) and the music object. Phase 19: nothing before `start()` (no context, and `sfx.js` / `ambience.js` are imported inside `start()`, off the page's critical path); a hidden tab suspends the context and pauses a playing music, coming back resumes only what was on; master volume 0.7 by default (= the menu's slider); reduced motion → a firmer, slower compressor (no sudden peak, nothing muted); `setListenerSource(world.getListener)` (the soundscape follows the visitor); `stats()` for the probes. |
| `sfx.js` | 32 synthesized effects (noise bursts, filtered sweeps, inharmonic bells). Phase 19: the handling sounds have 2–3 variants each (`VARIANTS`), never the same one twice in a row (`createVariantPicker`), a pitch (±6 %) and gain (−14 / +8 %) jitter on every play, and a minimum gap per sound (`MIN_GAP`); `opts` = `{ gain, rate, pan }` (pan through a few shared stereo panners). Works on any `BaseAudioContext`, so it can be rendered offline for tests. Tested in `tests/sound.test.mjs`. |
| `sound-controls.js` | Phase 19: the visitor's controls (menu and radio card share them): what was chosen last time (`store.sound`: music / effects / shop sound, general and music volumes, the two mutes) and what is on in this visit. Pure state machine (`soundStep`, `soundTargets`, tested in `tests/sound.test.mjs`) + `createSoundControls(audio)`, which drives the engine and the player. A remembered preference never makes a sound: every visit starts silent. |
| `footsteps.js` | Phase 12, pure: the footstep cadence (one step per stride, on the head bob's low points; phase 19: a run lands heavier), what is underfoot (tiles, the entrance mat, the lounge rug), the door bell's once-per-crossing logic, a cheap distance gain + pan for the cast's small sounds. Tested in `tests/hints.test.mjs`. |
| `sound-bus.js` | Phase 12: scene code dispatches `sidea:sound` window events (`emitSound`); the app plays them through the engine (`listenSounds`), which already respects the sound toggles, mute and volume. `ambient` sounds (footsteps, the customers' record flips) play at 70 % with prefers-reduced-motion (phase 19: reduced motion mutes nothing). Phase 13: people.js also sends the shop's events from where they happen (spatial gain / pan): the door opening / closing for a walk-in or the visitor, the paper bag and the register when the shopkeeper serves a walk-in, the needle drop when he changes the record. |
| `ambience.js` | Phase 19, the shop's soundscape ("Son de la boutique"), all synthesised. Room: tone, a faint mains hum, the record's crackle bed, rare creaks. The street through the open door: a traffic hush, a summer breeze in the leaves, the open air, and sparse one-shots (a car, a scooter, a bicycle bell, sparrows, swifts, cicadas), through one low-pass + panner set from where the visitor stands (clear in the street at the intro, louder and brighter at the door, muffled at the back, heard from the door's side). Beds: loops of 7.3 / 11.9 / 5.3 / 6.7 / 9.1 s at low sample rates under unrelated slow LFOs. ~40 persistent nodes, ~2.1 MB of buffers (8 / 16 / 22 kHz, never the context's rate); one 400 ms `setTimeout` chain while running, cleared on stop / dispose. Ducks while music plays. |
| `ambience-plan.js` | Phase 19, pure (tested in `tests/ambience.test.mjs`): `createPlanner` (when the one-shots play: a gap range per kind, a 1.6 s global minimum gap, never the same sound twice in a row, sparser with reduced motion), `streetMix` (listener → street gain / cutoff / pan, room level), `busGains` (switches + volume + hidden tab → bus levels). No imports. |
| `youtube-music.js` | Official YouTube IFrame Player API (`youtube-nocookie.com`). Lazy: nothing loads before `music.enable()`. Phase 19: `status.reason` says why it is not playing (see below). |

## Usage

```js
const audio = createAudioEngine();             // default video: DEFAULT_VIDEO_ID in youtube-music.js
audio.music.mount(document.querySelector("#radio"));  // before start(): moving an iframe reloads it
await audio.start({ music: true });            // inside a click handler
audio.sfx("vinyl-pull");
audio.stop();                                  // leave the store
```

SFX names: `hover click vinyl-pull vinyl-return flip sleeve-open sleeve-close disc-slide needle-drop tonearm door-open door-close neon-on lights-on register cat-tap handle secret paper page chat-open chat-message error zoom` (+ the phase 10–12 cast and footstep sounds).

Where the brief's sounds (§12.3) play (variants in brackets): a record pulled out of its crate `crate-flip` (3) then `vinyl-pull` (3: a plain
pull, a quick pull that catches halfway, a slow careful one), put back `vinyl-return` (3); a record placed on a deck `needle-drop` (3: plain,
cueing lever first, softer with more crackle) — the turntable, the shopkeeper changing the record (with a `tonearm` click when he lifts the
arm) and his phase-18 needle gesture (`tonearm` on the lift, `needle-drop` on the drop); small mechanical noises `tonearm` (3), `click` (3) and
`register` (2: bell then drawer, or drawer then bell); the shop ambience (`ambience.js`, its own switch); handled objects `handle` (3: a
light knock of plastic or wood, a slide, the set-down; the personal cassette stereo, mapped to `handle` in `src/app.js`), `cat-tap` (3, the lucky
cat), `secret` (the "Winehouse" cassette); paper and sleeves `paper` (3), `page` (3), `flip` (3), `sleeve-open` (2), `sleeve-close` (3),
`disc-slide` (2), `sleeve-rustle` (3) (posters, the photo, the orders notebook, the CV, the cards, the shopkeeper's sleeve gesture). Music,
effects and ambience are switched independently in the menu; muting the effects (`sfxBus` gain 0) leaves the music and the ambience alone.

Not repetitive (phase 19): a variant is never played twice in a row; every play also gets a random pitch (±6 %) and gain (−14 % / +8 %)
on top of the caller's (the cast's sounds add their own distance gain and pitch); a minimum gap per sound (0.06 s for a click up to 1 s for
the register) turns a burst into one sound; the cast's ambient sounds are also throttled for the whole cast (people.js).

### Provenance of the sounds (brief §12.3: original or properly licensed)

Every effect is **original**: it is synthesized at run time by the code in `sfx.js` (oscillators, a white-noise buffer filled with
`Math.random()`, biquad filters and gain envelopes), written for this project. No recording, sample, sound bank or third-party sound
library is used, shipped or downloaded; there is no audio file in the repository. Nothing to license or credit. The ambience
(`ambience.js`) is synthesized the same way. The only third-party audio is the music, played by YouTube's own player (below).

## Controls (phase 19, brief §12.2)

One state for the menu's "Sound" group and the radio card (`sound-controls.js`):

| Control | Menu | Radio card | Keyboard / screen reader |
| --- | --- | --- | --- |
| Music on / off (full disable of the player) | "Music" switch | power button | checkbox / button with a name |
| Play / pause | play button | play button | button; its name says the action |
| Music volume | slider | slider | range "Music volume" (arrow keys) |
| Music mute | button | button | toggle (`aria-pressed`) |
| Effects on / off | switch | — | checkbox |
| Shop sound on / off | switch | — | checkbox |
| General volume (effects, shop sound, and scales the music) | slider | — | range |
| Mute everything (settings kept) | "Mute" | — | toggle (`aria-pressed`) |
| Turn everything off (player removed, audio engine stopped) | "Sound off" | — | button |

The menu opens with Esc or the MENU button (desktop and phone); the radio card is visible whenever the music is on. The radio card's
status line is a live region (state, why it does not play, the random start); the menu shows the same text without announcing it twice.

Remembered across visits (`localStorage` `store.sound`): the three switches, both volumes, both mutes. Never auto-started: a new visit
starts with nothing live and no `AudioContext` or YouTube request; "enter with sound" (once the app routes it through
`radio.controls.enter`) brings back the remembered mix and lifts a remembered mute; "enter without sound" keeps everything off; a switch,
play or the turntable is a voluntary action of this visit.

## YouTube: limits and honesty

- **Visible player.** YouTube's embedded-player policy requires the player to be visible and at least 200×200 px. The player lives in `div.music-player` (200×200); the UI must show it (a small "radio" card). Without `mount()` it is pinned bottom-left. Do not hide it with `display:none`/`visibility:hidden`.
- **Autoplay.** Starting needs a user gesture. `start({music:true})` calls `enable()`+`play()` without awaiting. If the browser still blocks autoplay, the state becomes `paused` and the visitor presses play.
- **Failures never leave a stuck UI** (phase 19, `status.reason`, shown in words on the radio card with "Try again", or the official "Listen on YouTube" link when embedding is refused): `offline` (`navigator.onLine` false: no request is made), `network` (the API script failed to load: network, content blocker), `timeout` (API 10 s, player 15 s), `embed` (error 101 / 150 → `state: "blocked"`), `video` (2 / 5 / 100: bad id, player error, removed or private), `autoplay` (the browser refused: `paused`, press play), `stalled` (a play that is not `playing` after 20 s: back to `paused`, the button works again). Nothing throws; the shop never waits for the music.
- **The video.** `DEFAULT_VIDEO_ID` is `mM1dIwGO00w` (a live stream, chosen by the site's owner on 2026-12-16 in place of the brief's `RSXMwOvUui4`); `createAudioEngine({ youtubeVideoId })` overrides it.
- **Random start.** Once per enable (each new visit, and again when the visitor turns the music back on), after the first `playing` event. For a finite video: a random second in `[0, duration-60]`. For a live stream: YouTube's `getDuration()` is the time since the stream began (days for a 24/7 radio), so a point anywhere in it would fall outside the DVR window; the point is drawn in the last 2 h only, at least 90 s behind the live edge. Only a stream with a DVR window can go back at all. The result is **verified** with `getCurrentTime()` 2.5 s later and reported as `randomStart: "applied"`, otherwise `"unavailable"` (the live edge is kept and playback goes on); `"not-applicable"` = very short video. The radio card says which. A live stream without DVR cannot be seeked: that is a YouTube limit, not something we can work around (and starting from the live edge is then what "a random point" means in practice: the visitor joins the stream wherever it is).
- **What the live stream allows: not verifiable from the build sandbox** (YouTube is unreachable there, the proxy refuses `www.youtube.com`). Whether `mM1dIwGO00w` has a DVR window, its real `getDuration()`, embedding permission, actual playback and autoplay on iOS Safari still have to be checked in a real browser: open the shop, turn the music on, read the radio card's line ("Random start applied" or "Random start impossible on this stream"). The code paths themselves were exercised with a scripted stand-in of the IFrame API (a live stream with and without DVR, embedding refused, a stalled stream, the API unreachable, offline).
