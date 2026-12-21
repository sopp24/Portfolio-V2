// Phase 14: the handling of a record taken from the crates, as a small pure state machine (no three.js, no DOM: tests/record.test.mjs).
//
// Four channels move toward their targets at fixed speeds; interaction.js turns them into poses every frame:
//   carry   0 = standing in its slot, P = pulled up clear of the bin above its slot, 1 = in the visitor's hands
//           (P = pull / (pull + fly); the way back runs the SAME path in reverse, so a record lands exactly where it came from)
//   flip    0 = the front (recto) toward the visitor, +1 / -1 = turned over (verso) one way or the other (a drag can spin either way)
//   open    0 = closed sleeve, 1 = the disc slid out of the open edge
//   reveal  0..1 the liner notes unfolding beside the record once the disc is out (folded away first when the sleeve closes)
//
// Gating keeps every motion physical: nothing turns or opens before the record is in hand; the disc only slides out with the front
// toward the visitor (opening from the verso turns it back first) and goes back in before the sleeve turns; the record only leaves the
// hand once the disc is home and it faces front, so a put-back from any state plays the reverse motion (fold, disc in, turn, fly, drop).
// Requests repeated within `gap` seconds (a double-click, a double tap) count once. Reduced motion: every channel jumps to its target.
//
// Phases (derived): bin -> pull -> fly -> inspect <-> flipped, inspect -> open -> inspect, any -> return -> bin.

export const RECORD_TIMING = Object.freeze({
  pull: .44,      // out of the bin, straight up its slot
  fly: .7,        // the arc from above the slot to the hands
  flip: .62,      // a half turn
  open: .74,      // the disc sliding out
  reveal: .8,     // the liner notes unfolding
  fold: .3,       // the liner notes folding away
  back: .92,      // the way back is a touch quicker than the way out (fraction of the same durations)
  gap: .22,       // a repeat of the same request within this window is a double-click: ignored
  flipGate: .3    // |flip| below which the record counts as facing front (the disc may slide, the record may leave the hand)
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createRecordMachine({ timing = {}, reduced = false, canFlip = true, canOpen = canFlip } = {}) {
  const T = { ...RECORD_TIMING, ...timing };
  const P = T.pull / (T.pull + T.fly);
  const s = {
    carry: 0, carryTarget: 0, flip: 0, flipTarget: 0, open: 0, openTarget: 0, reveal: 0,
    dragging: false, dragBase: 0, time: 0, P, canFlip, canOpen
  };
  const last = Object.create(null);
  const events = [];
  const emit = (name, data) => { events.push(data === undefined ? name : { name, ...data }); };
  // a request repeated within T.gap is the second click of a double-click
  function fresh(name) {
    const at = last[name];
    if (at !== undefined && s.time - at < T.gap) return false;
    last[name] = s.time;
    return true;
  }
  const inHand = () => s.carryTarget === 1;

  // ---- requests (each returns whether it was taken) ------------------------------------------------------------------
  function take() {
    if (s.carryTarget === 1) return false;
    if (!fresh("take")) return false;
    s.carryTarget = 1;
    emit("take");
    return true;
  }
  // put back (the dock's button, R, Esc): from any state; while it is still coming out it turns round at once
  function back() {
    if (s.carryTarget === 0) return false;
    if (!fresh("back")) return false;
    s.carryTarget = 0; s.openTarget = 0; s.flipTarget = 0; s.dragging = false;
    emit("back");
    return true;
  }
  function flip(dir = 1) {
    if (!s.canFlip || !inHand() || s.dragging) return false;
    if (!fresh("flip")) return false;
    s.flipTarget = s.flipTarget === 0 ? (dir < 0 ? -1 : 1) : 0;
    if (s.flipTarget !== 0) s.openTarget = 0;   // turning over an open sleeve: the disc goes back in first
    emit("flip", { to: s.flipTarget === 0 ? "front" : "back" });
    return true;
  }
  function setOpen(on) {
    if (!s.canOpen || !inHand() || s.dragging) return false;
    const target = on ? 1 : 0;
    if (s.openTarget === target) return false;
    if (!fresh("open")) return false;
    s.openTarget = target;
    if (target) s.flipTarget = 0;                // opening from the verso: it turns back to the front first
    emit(target ? "open" : "close");
    return true;
  }
  const toggleOpen = () => setOpen(!s.openTarget);
  // Enter / Space: one key walks through the record: front -> verso -> open -> closed (front)
  function next() {
    const ph = phase();
    if (ph === "inspect") return s.canFlip ? flip(1) : false;
    if (ph === "flipped") return s.canOpen ? setOpen(true) : flip(1);
    if (ph === "open") return setOpen(false);
    return false;
  }
  // a drag turns the record by hand (units of half turns); released, it settles on the nearest face, or the next one for a quick swipe
  function dragStart() {
    if (!s.canFlip || !inHand() || s.carry < 1 || s.openTarget || s.open > 0) return false;
    s.dragging = true; s.dragBase = s.flip;
    return true;
  }
  function dragTo(delta) {
    if (!s.dragging) return;
    s.flip = clamp(s.dragBase + delta, -1.35, 1.35);
  }
  function dragEnd(velocity = 0) {
    if (!s.dragging) return false;
    s.dragging = false;
    const was = s.flipTarget;
    let aim = s.flip + clamp(velocity, -4, 4) * .18;
    aim = Math.round(clamp(aim, -1, 1));
    // a swipe that crossed the edge-on point lands on the other face even when slow; a nudge that did not stays
    s.flipTarget = aim === 0 ? 0 : aim;
    const changed = (was === 0) !== (s.flipTarget === 0);
    if (changed) { last.flip = s.time; emit("flip", { to: s.flipTarget === 0 ? "front" : "back", drag: true }); }
    return changed;
  }

  // ---- time ------------------------------------------------------------------------------------------------------------
  function toward(cur, target, rate, dt) {
    if (reduced) return target;
    const d = target - cur, step = rate * dt;
    return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
  }
  function stepOnce(dt) {
    const before = { carry: s.carry, flip: s.flip, open: s.open, reveal: s.reveal };
    // reveal: unfolds once the disc is out, folds away as soon as the sleeve is asked to close
    if (s.openTarget === 1 && s.open >= 1) s.reveal = toward(s.reveal, 1, 1 / T.reveal, dt);
    else if (s.openTarget === 0) s.reveal = toward(s.reveal, 0, 1 / T.fold, dt);
    // open: out only in hand, front toward the visitor; in only once the notes are (nearly) folded
    if (s.openTarget === 1) { if (s.carry >= 1 && Math.abs(s.flip) <= T.flipGate && s.flipTarget === 0) s.open = toward(s.open, 1, 1 / T.open, dt); }
    else if (s.reveal <= .35) s.open = toward(s.open, 0, 1 / (T.open * .8), dt);
    // flip: only in hand, only with the disc home (the end of a turn back to the front may overlap the disc starting to slide)
    if (!s.dragging && s.carry >= 1 && (s.open <= 0 || s.flipTarget === 0)) s.flip = toward(s.flip, s.flipTarget, 1 / T.flip, dt);
    // carry: out freely; back only with the disc home and the front toward the visitor (the last of the turn overlaps the flight)
    if (s.carryTarget === 1) {
      const rate = s.carry < P ? P / T.pull : (1 - P) / T.fly;
      s.carry = toward(s.carry, 1, rate, dt);
    } else if (s.open <= 0 && s.reveal <= 0 && Math.abs(s.flip) <= T.flipGate) {
      const rate = (s.carry > P ? (1 - P) / T.fly : P / T.pull) / T.back;
      s.carry = toward(s.carry, 0, rate, dt);
      if (s.carry < 1 && !s.dragging) s.flip = toward(s.flip, 0, 1 / T.flip, dt);   // whatever is left of the turn finishes in flight
    }
    // events from the crossings
    if (Math.abs(before.flip) <= .5 && Math.abs(s.flip) > .5) emit("side", { side: "back" });
    if (Math.abs(before.flip) > .5 && Math.abs(s.flip) <= .5) emit("side", { side: "front" });
    if (before.open < .3 && s.open >= .3) emit("disc-out");
    if (before.open < 1 && s.open >= 1) emit("opened");
    if (before.open > 0 && s.open <= 0) emit("closed");
    if (before.reveal < 1 && s.reveal >= 1) emit("revealed");
    if (before.carry < P && s.carry >= P && s.carryTarget === 1) emit("lifted");
    if (before.carry < 1 && s.carry >= 1) emit("in-hand");
    if (before.carry >= 1 && s.carry < 1) emit("leave-hand");
    if (before.carry > P && s.carry <= P && s.carryTarget === 0) emit("over-slot");
    if (before.carry > 0 && s.carry <= 0) emit("in-slot");
    return before.carry !== s.carry || before.flip !== s.flip || before.open !== s.open || before.reveal !== s.reveal;
  }
  function update(dt) {
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, .1);
    s.time += dt;
    if (reduced) { for (let i = 0; i < 8 && stepOnce(0); i++); }   // instant: settle every gated step in one frame
    else stepOnce(dt);
  }
  function drain() { const out = events.slice(); events.length = 0; return out; }

  function phase() {
    if (s.carryTarget === 0) return s.carry <= 0 ? "bin" : "return";
    if (s.carry < P) return "pull";
    if (s.carry < 1) return "fly";
    if (s.openTarget === 1 || s.open > 0) return "open";
    if (s.flipTarget !== 0 || Math.abs(s.flip) > .5) return "flipped";
    return "inspect";
  }
  const side = () => (Math.abs(s.flip) > .5 ? "back" : "front");
  // settled: nothing left to move (tests, and the reduced-motion paths)
  const settled = () => s.carry === s.carryTarget && (s.dragging || s.flip === s.flipTarget) && s.open === s.openTarget * s.carryTarget && s.reveal === s.openTarget * s.carryTarget;

  return { state: s, take, back, flip, setOpen, toggleOpen, next, dragStart, dragTo, dragEnd, update, drain, phase, side, settled, P };
}
