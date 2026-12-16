# Audio

Plain ES modules, no build, no audio files. Silent until `engine.start()` is called from a click.

| File | Role |
| --- | --- |
| `engine.js` | Public API. Owns the `AudioContext`, the bus graph (sfx / ambience → compressor → fade → master) and the music object. |
| `sfx.js` | 30 synthesized effects (noise bursts, filtered sweeps, inharmonic bells). Randomized pitch on every play; `opts` = `{ gain, rate, pan }` (pan through a few shared stereo panners). Works on any `BaseAudioContext`, so it can be rendered offline for tests. |
| `footsteps.js` | Phase 12, pure: the footstep cadence (one step per stride, on the head bob's low points), what is underfoot (tiles, the entrance mat, the lounge rug), the door bell's once-per-crossing logic, a cheap distance gain + pan for the cast's small sounds. Tested in `tests/hints.test.mjs`. |
| `sound-bus.js` | Phase 12: scene code dispatches `sidea:sound` window events (`emitSound`); the app plays them through the engine (`listenSounds`), which already respects the sound toggles, mute and volume. `ambient` sounds (footsteps, the customers' record flips) are dropped with prefers-reduced-motion. Phase 13: people.js also sends the shop's events from where they happen (spatial gain / pan): the door opening / closing for a walk-in or the visitor, the paper bag and the register when the shopkeeper serves a walk-in, the needle drop when he changes the record. |
| `ambience.js` | Room tone, 50 Hz mains hum, muffled street with random car pass-bys, vinyl-crackle bed, rare creaks. One look-ahead `setTimeout` chain on the audio clock; cleared on stop/dispose. Ducks while music plays (the crackle bed almost disappears). |
| `youtube-music.js` | Official YouTube IFrame Player API (`youtube-nocookie.com`). Lazy: nothing loads before `music.enable()`. |

## Usage

```js
const audio = createAudioEngine();             // default video: RSXMwOvUui4
audio.music.mount(document.querySelector("#radio"));  // before start(): moving an iframe reloads it
await audio.start({ music: true });            // inside a click handler
audio.sfx("vinyl-pull");
audio.stop();                                  // leave the store
```

SFX names: `hover click vinyl-pull vinyl-return flip sleeve-open sleeve-close disc-slide needle-drop door-open door-close neon-on lights-on register cat-tap secret paper page chat-open chat-message error zoom`.

Where the brief's sounds (§12.3) play: a record pulled out of its crate `vinyl-pull` (put back `vinyl-return`); a record placed on a deck
`needle-drop` (the turntable starts or resumes the music); small mechanical noises `register` (the cash register's bell and drawer, clicking
the till) and `click`; the shop ambience (`ambience.js`, its own switch); handled objects `cat-tap` (the lucky cat, the Walkman), `secret`
(the "Winehouse" cassette); paper and sleeves `paper`, `page`, `flip`, `sleeve-open`, `disc-slide` (posters, the photo, the orders notebook,
the CV and the cards). Music, effects and ambience are switched independently in the menu.

## YouTube: limits and honesty

- **Visible player.** YouTube's embedded-player policy requires the player to be visible and at least 200×200 px. The player lives in `div.music-player` (200×200); the UI must show it (a small "radio" card). Without `mount()` it is pinned bottom-left. Do not hide it with `display:none`/`visibility:hidden`.
- **Autoplay.** Starting needs a user gesture. `start({music:true})` calls `enable()`+`play()` without awaiting. If the browser still blocks autoplay, the state becomes `paused` and the visitor presses play.
- **Embedding disabled** (error 101/150) → `state: "blocked"`; 2/5/100, API load failure or timeout (10 s / 15 s) → `state: "error"`. Nothing throws.
- **Random start.** Once per visit, after the first `playing` event. For a finite video: seek to a random second in `[0, duration-60]`. For a live stream: only possible when the stream has a DVR window (`getDuration()` > 120 s); a seek into it is attempted. The result is **verified** with `getCurrentTime()` 2.5 s later and reported as `randomStart: "applied"`, otherwise `"unavailable"` (live edge kept). `"not-applicable"` = very short video. A live stream without DVR cannot be seeked: this is a YouTube limit, not something we can work around. Whether `RSXMwOvUui4` exposes a DVR window could not be tested from the build sandbox (YouTube is unreachable there), so treat the random start as best-effort until verified in a real browser.
- Not tested from the sandbox: actual YouTube playback, the real `getDuration()` of this live stream, autoplay behavior on iOS Safari.
