// Pure logic of the customers' conversations (phase 10: "customers you can talk to"; wired in people.js, drawn by bubble.js). No three.js,
// no DOM: unit-tested in tests/talk.test.mjs.
//
// Content rules (hard): a customer never states anything about Adam or his work that is not in the site's data. Their lines are
//   * small talk about the shop itself (the light, the music, digging through records, the plants): i18n keys `talk.<who>.small.*`;
//   * pointers to real content, generated from src/data: a real project title and the real crate it stands in (its first category, the
//     crate's card label), or a real application name and its real category on the SOPP Agents rack;
//   * suggestions: ask the shopkeeper, look at the SOPP Agents rack, the About shelf, the 2D collection or the text version.
// Nothing about real people, artists or brands: projects whose title names one are left out of the pointers (POINTER_EXCLUDE).
// A conversation is 2-4 lines: a greeting, then a mix of the above. Each kind of line is a shuffled deck per customer (seeded), so a line
// never comes back before the deck is used up, and never twice in a row across a reshuffle.
import { createRng } from "./behavior-core.js";

/** Projects never pointed at by a customer: their titles name a real brand or artist (the shopkeeper and the panels present them). */
export const POINTER_EXCLUDE = new Set(["wero", "winehouse-promo", "winehouse-amy"]);

/** Conversation timing and distances. */
export const TALK = {
  dismiss: 2.5,          // m: the visitor walking away past this (or past where they stood + `dismissSlack`) ends the conversation
  dismissSlack: 0.9,     // m
  turnDelay: 0.35,       // s: the customer turns to the visitor before the bubble opens
  closeDelay: 0.45,      // s: the bubble folds away, then the customer goes back to their business
  minHold: 4.2,          // s: a line stays at least this long before it moves on by itself
  maxHold: 8.5,
  perChar: 0.065,        // s of reading per character
  speakPerChar: 0.045,   // s of talking (mouth moving) per character
  lastHold: 1.4          // s more for the last line before the bubble closes by itself
};

/** The short form of a project title, as a customer says it: the part before " — " ("EXPODATA 2025 — …" -> "EXPODATA 2025"). */
export function shortTitle(title) {
  const s = String(title || "").trim();
  const i = s.indexOf(" — ");
  return i > 0 ? s.slice(0, i).trim() : s;
}
const lowerFirst = (s) => (s ? s.charAt(0).toLocaleLowerCase() + s.slice(1) : s);
const both = (fn) => ({ fr: fn("fr"), en: fn("en") });

// the keys of the hand-written lines (FR + EN in src/core/i18n.js)
export const TALK_KEYS = {
  a: {
    greet: ["talk.a.greet.1", "talk.a.greet.2", "talk.a.greet.3"],
    small: ["talk.a.small.1", "talk.a.small.2", "talk.a.small.3", "talk.a.small.4", "talk.a.small.5"],
    suggest: ["talk.a.suggest.keeper", "talk.a.suggest.text", "talk.a.suggest.d2", "talk.a.suggest.agents"],
    point: ["talk.a.point.1", "talk.a.point.2"]
  },
  b: {
    greet: ["talk.b.greet.1", "talk.b.greet.2", "talk.b.greet.3"],
    small: ["talk.b.small.1", "talk.b.small.2", "talk.b.small.3", "talk.b.small.4"],
    suggest: ["talk.b.suggest.about", "talk.b.suggest.keeper", "talk.b.suggest.agents", "talk.b.suggest.d2"],
    point: ["talk.b.point.1", "talk.b.point.2"],
    app: ["talk.b.app"]
  },
  // phase 15: the walk-in, a passer-by in a hurry: a greeting, maybe a word about the shop, a real crate worth a look; talked to again
  // (or for too long), a polite goodbye and it goes
  w: {
    greet: ["talk.w.greet.1", "talk.w.greet.2", "talk.w.greet.3"],
    small: ["talk.w.small.1", "talk.w.small.2", "talk.w.small.3"],
    point: ["talk.w.point.1", "talk.w.point.2", "talk.w.point.3"],
    bye: ["talk.w.bye.1", "talk.w.bye.2"]
  }
};

/**
 * Every line a customer can say. projects / categories / applications: the site's data (src/data); binLabel(category, lang): the label on
 * that category's crate (layout.js labelOf). Returns { a: { greet, small, point, suggest }, b: { ... } }, each a list of
 * { id, key, vars } (vars: plain strings or { fr, en }). Pointer lines carry `ref` (the project or application id they name).
 */
export function buildTalkLines({ projects = [], categories = [], applications = [], binLabel = (c, lang) => String(c?.[lang] || c?.id || "") } = {}) {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const plain = (keys) => keys.map((key) => ({ id: key, key, vars: null }));
  const pointable = projects.filter((p) => p && !POINTER_EXCLUDE.has(p.id) && catById.has(p.categories?.[0]) && p.title);
  const projectLines = (who) => pointable.map((p, i) => {
    const keys = TALK_KEYS[who].point, key = keys[i % keys.length];
    const cat = catById.get(p.categories[0]);
    return { id: `${who}.point.${p.id}`, key, ref: p.id, vars: { title: both((l) => shortTitle(p.title[l] ?? p.title.fr)), bin: both((l) => binLabel(cat, l)) } };
  });
  const appLines = (applications || []).filter((a) => a?.name && a.category).map((a) => ({
    id: `b.app.${a.id}`, key: TALK_KEYS.b.app[0], ref: a.id,
    vars: { app: a.name, cat: both((l) => lowerFirst(a.category[l] ?? a.category.fr)) }
  }));
  // the walk-in points at a real crate only (a category that holds at least one project), by the label on its card
  const used = categories.filter((c) => projects.some((p) => p?.categories?.includes(c.id)));
  const binLines = used.map((c, i) => {
    const keys = TALK_KEYS.w.point, key = keys[i % keys.length];
    return { id: `w.point.${c.id}`, key, ref: c.id, vars: { bin: both((l) => binLabel(c, l)) } };
  });
  return {
    w: { greet: plain(TALK_KEYS.w.greet), small: plain(TALK_KEYS.w.small), point: binLines, bye: plain(TALK_KEYS.w.bye) },
    a: { greet: plain(TALK_KEYS.a.greet), small: plain(TALK_KEYS.a.small), point: projectLines("a"), suggest: plain(TALK_KEYS.a.suggest) },
    b: { greet: plain(TALK_KEYS.b.greet), small: plain(TALK_KEYS.b.small), point: projectLines("b").concat(appLines), suggest: plain(TALK_KEYS.b.suggest) }
  };
}

/** The text of a line in a language: translate(lang, key, vars) is src/core/i18n.js `translate`. */
export function resolveLine(line, lang, translate) {
  if (!line) return "";
  let vars = null;
  if (line.vars) { vars = {}; for (const [k, v] of Object.entries(line.vars)) vars[k] = v && typeof v === "object" ? (v[lang] ?? v.fr ?? "") : v; }
  return translate(lang, line.key, vars);
}

// a deck: the items shuffled; drawn one by one; reshuffled when empty, never starting with the item drawn last
function createDeck(items, rng) {
  let order = [], last = null;
  const shuffle = () => {
    order = items.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    if (order.length > 1 && order[order.length - 1] === last) [order[0], order[order.length - 1]] = [order[order.length - 1], order[0]];
  };
  return {
    draw() { if (!items.length) return null; if (!order.length) shuffle(); last = order.pop(); return last; },
    get size() { return items.length; }
  };
}

/**
 * A customer's conversations: next() returns the lines of the next conversation (2-4: a greeting, then small talk / a pointer / a
 * suggestion). Seeded: the same visit gives the same conversations; decks rotate so lines do not repeat until each deck is used up.
 */
export function createTalkBook(pools, rng = createRng(1)) {
  const decks = {};
  for (const k of ["greet", "small", "point", "suggest"]) decks[k] = createDeck(pools[k] || [], rng);
  let count = 0;
  return {
    next() {
      count++;
      const r = rng();
      // the first conversation always points at something real; later ones vary in length and mix
      const body = count === 1 ? ["point", "suggest"]
        : r < 0.28 ? [rng() < 0.5 ? "point" : "suggest"]
        : r < 0.72 ? (rng() < 0.5 ? ["small", "point"] : ["point", "suggest"])
        : ["small", "point", "suggest"];
      const out = [decks.greet.draw()];
      for (const k of body) { const l = decks[k].draw(); if (l) out.push(l); }
      return out.filter(Boolean);
    },
    get count() { return count; }
  };
}

/**
 * The walk-in's conversations (phase 15): the first is 2-3 lines (a greeting, sometimes a word about the shop, a real crate worth a
 * look); any later one in the same visit, or one once it has talked long enough (`tired`), is a single polite goodbye and the result
 * carries `leave: true` (people.js sends it on its way when the bubble closes). reset() starts a new visit.
 */
export function createWalkInTalkBook(pools, rng = createRng(1)) {
  const decks = {};
  for (const k of ["greet", "small", "point", "bye"]) decks[k] = createDeck(pools[k] || [], rng);
  let count = 0;
  return {
    next({ tired = false } = {}) {
      count++;
      if (count > 1 || tired) { const out = [decks.bye.draw()].filter(Boolean); out.leave = true; return out; }
      const out = [decks.greet.draw()];
      if (rng() < 0.4) out.push(decks.small.draw());
      out.push(decks.point.draw());
      const lines = out.filter(Boolean);
      lines.leave = false;
      return lines;
    },
    reset() { count = 0; },
    get count() { return count; }
  };
}

/** Line timing: `speak` (the mouth moves), `hold` (the line stays before it moves on by itself). */
export function lineTimes(text, last = false) {
  const n = String(text || "").length;
  const speak = Math.min(3.6, Math.max(0.9, n * TALK.speakPerChar));
  const hold = Math.min(TALK.maxHold, Math.max(TALK.minHold, 1.6 + n * TALK.perChar)) + (last ? TALK.lastHold : 0);
  return { speak, hold };
}

/** Does the visitor's distance end the conversation? `start`: the distance when it began (a fixed camera far away never walks off). */
export function walkedAway(distance, start) {
  return distance > Math.max(TALK.dismiss, (Number.isFinite(start) ? start : 0) + TALK.dismissSlack);
}

/**
 * Word wrap for the bubble: `measure(text)` -> width (px); returns the lines (at most `maxLines`, the last one ending with an ellipsis
 * when cut). Non-breaking spaces (U+00A0, U+202F) keep French punctuation with its word; a word longer than the width is cut.
 */
export function wrapText(text, measure, maxWidth, maxLines = 6) {
  const words = String(text || "").trim().split(/[ \t\n]+/).filter(Boolean);
  const lines = [];
  let cur = "";
  const pushWord = (w) => {
    // a single word wider than the line: cut it
    while (measure(w) > maxWidth && w.length > 1) {
      let k = w.length - 1;
      while (k > 1 && measure(w.slice(0, k) + "-") > maxWidth) k--;
      lines.push(w.slice(0, k) + "-");
      w = w.slice(k);
    }
    return w;
  };
  for (const word of words) {
    const tryLine = cur ? cur + " " + word : word;
    if (measure(tryLine) <= maxWidth) { cur = tryLine; continue; }
    if (cur) lines.push(cur);
    cur = pushWord(word);
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && measure(last + "…") > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = last.trimEnd() + "…";
    return kept;
  }
  return lines;
}
