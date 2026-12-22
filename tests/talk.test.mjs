// Phase 10: the customers you can talk to. The pure logic of src/scene/talk-core.js (their lines, built from the site's data and the
// i18n tables; conversation decks; timing; word wrap) and the content rules: no invented fact about Adam, nothing about real people,
// artists or brands, FR and EN for every line. No DOM, no WebGL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildTalkLines, resolveLine, createTalkBook, lineTimes, walkedAway, wrapText, shortTitle, TALK_KEYS, POINTER_EXCLUDE, TALK
} from "../src/scene/talk-core.js";
import { createRng } from "../src/scene/behavior-core.js";
import { translate } from "../src/core/i18n.js";
import { PROJECTS, CATEGORIES } from "../src/data/projects.js";
import { APPLICATIONS } from "../src/data/applications.js";
import { labelOf } from "../src/scene/layout.js";

const LINES = buildTalkLines({ projects: PROJECTS, categories: CATEGORIES, applications: APPLICATIONS, binLabel: labelOf });
const ALL = (who) => Object.values(LINES[who]).flat();
const src = readFileSync(new URL("../src/core/i18n.js", import.meta.url), "utf8");
const table = (lang) => {
  const start = src.indexOf(lang === "fr" ? "  fr: {" : "  en: {");
  const end = src.indexOf("\n  }", start);
  return src.slice(start, end);
};

test("every line exists in French and in English, with the same placeholders", () => {
  const keys = new Set([...Object.values(TALK_KEYS.a).flat(), ...Object.values(TALK_KEYS.b).flat(), "customer.a.name", "customer.b.name", "hover.customer"]);
  for (const key of keys) {
    for (const lang of ["fr", "en"]) assert.ok(table(lang).includes(`"${key}":`), `${key} missing in ${lang}`);
    const holes = (lang) => [...translate(lang, key).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    assert.equal(holes("fr"), holes("en"), `${key}: same placeholders`);
  }
});

test("pointer lines name real projects in their real crate, real applications with their real category, and nothing else", () => {
  const byId = new Map(PROJECTS.map((p) => [p.id, p]));
  const apps = new Map(APPLICATIONS.map((a) => [a.id, a]));
  const cats = new Map(CATEGORIES.map((c) => [c.id, c]));
  let projectLines = 0, appLines = 0;
  for (const who of ["a", "b"]) for (const line of LINES[who].point) {
    assert.ok(line.ref, `${line.id} names its source`);
    for (const lang of ["fr", "en"]) {
      const text = resolveLine(line, lang, translate);
      assert.ok(!/\{\w+\}/.test(text), `${line.id} ${lang}: every placeholder filled (${text})`);
      if (byId.has(line.ref)) {
        const p = byId.get(line.ref);
        assert.ok(!POINTER_EXCLUDE.has(p.id), "no project whose title names a brand or an artist");
        assert.ok(text.includes(shortTitle(p.title[lang])), `${line.id} ${lang}: the real title`);
        assert.ok(p.title[lang].startsWith(shortTitle(p.title[lang])));
        assert.ok(text.includes(labelOf(cats.get(p.categories[0]), lang)), `${line.id} ${lang}: the crate it really stands in`);
        projectLines++;
      } else {
        const a = apps.get(line.ref);
        assert.ok(a, `${line.ref} is a real application`);
        assert.ok(text.includes(a.name), `${line.id}: its real name`);
        assert.ok(text.toLowerCase().includes(a.category[lang].toLowerCase()), `${line.id} ${lang}: its real category`);
        appLines++;
      }
    }
  }
  assert.ok(projectLines >= 2 * 2 * 5, `pointers to several projects (${projectLines / 2})`);
  assert.ok(appLines >= 2 * APPLICATIONS.length, "B points at every application");
  for (const id of POINTER_EXCLUDE) assert.ok(!ALL("a").concat(ALL("b")).some((l) => l.ref === id));
});

test("the hand-written lines invent nothing: no year, number, school, employer, skill or work claim, no brand", () => {
  // what a customer may say about Adam: only where to find things (the About corner); never what he did, studied, made or won
  const forbidden = /\b(19|20)\d\d\b|\d+ ?(ans|years|projets|projects)|diplôm|degree|school|école|universit|master|award|prix|client|stage|intern|employ|travaill|worked|a fait|a créé|made by|created by|built|il a |he (did|made|built|created|studied|won)|spotify|youtube|instagram|apple|google|deezer/i;
  const handWritten = [...Object.values(TALK_KEYS.a).flat(), ...Object.values(TALK_KEYS.b).flat()];
  for (const key of handWritten) for (const lang of ["fr", "en"]) {
    const text = translate(lang, key);
    assert.ok(!forbidden.test(text), `${key} (${lang}): "${text}"`);
    assert.ok(text.length <= 110, `${key} (${lang}) is short: ${text.length} chars`);
    // Adam is only ever mentioned as someone to learn about in the About corner
    if (/adam/i.test(text)) assert.match(key, /suggest\.about/);
  }
});

test("conversations: 2 to 4 lines, a greeting first, the first one points at something real; lines rotate", () => {
  for (const who of ["a", "b"]) {
    const book = createTalkBook(LINES[who], createRng(who === "a" ? 31 : 47));
    const seen = new Map();
    let prev = null;
    for (let i = 0; i < 40; i++) {
      const conv = book.next();
      assert.ok(conv.length >= 2 && conv.length <= 4, `${who} #${i}: ${conv.length} lines`);
      assert.ok(LINES[who].greet.includes(conv[0]), "opens with a greeting");
      if (i === 0) assert.ok(conv.some((l) => LINES[who].point.includes(l)), "the first conversation points at real content");
      assert.equal(new Set(conv).size, conv.length, "no line twice in one conversation");
      // consecutive conversations never share a non-greeting line
      if (prev) for (const l of conv.slice(1)) assert.ok(!prev.includes(l), `${who} #${i}: "${l.id}" repeated right away`);
      for (const l of conv) seen.set(l.id, (seen.get(l.id) || 0) + 1);
      prev = conv;
    }
    // over 40 talks every small-talk and suggestion line came up
    for (const k of ["small", "suggest"]) for (const l of LINES[who][k]) assert.ok(seen.has(l.id), `${who}: ${l.id} came up`);
  }
  // seeded: the same visit gives the same talks
  const x = createTalkBook(LINES.a, createRng(5)), y = createTalkBook(LINES.a, createRng(5));
  for (let i = 0; i < 6; i++) assert.deepEqual(x.next().map((l) => l.id), y.next().map((l) => l.id));
});

test("timing and walking away", () => {
  const short = lineTimes("Salut."), long = lineTimes("x".repeat(100)), last = lineTimes("Salut.", true);
  assert.ok(short.hold >= TALK.minHold && long.hold <= TALK.maxHold && long.hold > short.hold);
  assert.ok(last.hold > short.hold);
  assert.ok(short.speak >= 0.9 && long.speak <= 3.6);
  assert.equal(walkedAway(1.4, 1.2), false);
  assert.equal(walkedAway(2.6, 1.2), true, "walking off past 2.5 m ends it");
  assert.equal(walkedAway(5.5, 5), false, "a fixed camera 5 m away does not end it by standing there");
  assert.equal(walkedAway(6.0, 5), true);
  assert.equal(walkedAway(3, NaN), true);
});

test("word wrap: fits the width, keeps French punctuation with its word, cuts what is too long", () => {
  const measure = (s) => s.length * 10;                       // 10 px per character
  const lines = wrapText("Dans le bac DATA, je suis tombé sur « EXPODATA 2025 ».", measure, 160);
  assert.ok(lines.every((l) => measure(l) <= 160), lines.join("|"));
  assert.ok(lines.some((l) => l.includes("« EXPODATA")), "the guillemet stays with the title");
  assert.ok(!lines.some((l) => l.startsWith("»")), "no closing guillemet alone at the start of a line");
  assert.deepEqual(wrapText("", measure, 100), []);
  const cut = wrapText("Supercalifragilistic", measure, 80);
  assert.ok(cut.every((l) => measure(l) <= 80) && cut.join("").replaceAll("-", "") === "Supercalifragilistic");
  const many = wrapText("a b c d e f g h", measure, 10, 3);
  assert.equal(many.length, 3);
  assert.ok(many[2].endsWith("…"));
  assert.equal(shortTitle("EXPODATA 2025 — Datavisualisation"), "EXPODATA 2025");
  assert.equal(shortTitle("#JugarSiQuieres"), "#JugarSiQuieres");
});

// ---------------------------------------------------------------------------------------------- phase 15: the walk-in
import { createWalkInTalkBook } from "../src/scene/talk-core.js";

test("walk-in lines: FR and EN, same placeholders, only real crates (categories that hold a project), by their card label", () => {
  for (const key of [...Object.values(TALK_KEYS.w).flat(), "customer.w.name"]) {
    for (const lang of ["fr", "en"]) assert.ok(table(lang).includes(`"${key}":`), `${key} missing in ${lang}`);
    const holes = (lang) => [...translate(lang, key).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    assert.equal(holes("fr"), holes("en"), `${key}: same placeholders`);
  }
  const cats = new Map(CATEGORIES.map((c) => [c.id, c]));
  assert.ok(LINES.w.point.length >= 3);
  for (const line of LINES.w.point) {
    const c = cats.get(line.ref);
    assert.ok(c, `${line.id}: a real category`);
    assert.ok(PROJECTS.some((p) => p.categories.includes(c.id)), `${line.id}: a crate with a project in it`);
    for (const lang of ["fr", "en"]) {
      const text = resolveLine(line, lang, translate);
      assert.ok(text.includes(labelOf(c, lang)), `${line.id} ${lang}: names the crate's label (${text})`);
      assert.ok(!/\{|\}|undefined|null/.test(text), `${line.id} ${lang}: fully resolved`);
    }
  }
  // nothing about Adam, a project, a person or a brand: the walk-in only knows the shop
  for (const key of Object.values(TALK_KEYS.w).flat()) for (const lang of ["fr", "en"]) {
    const text = translate(lang, key);
    assert.ok(!/Adam|SOPP|«|“/.test(text), `${key} ${lang}: no names, no titles (${text})`);
    assert.ok(text.length <= 60, `${key} ${lang}: short (${text.length})`);
  }
});

test("walk-in conversations: 2-3 lines the first time (greeting, a real crate); after that, or when tired, a goodbye that sends it off", () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const book = createWalkInTalkBook(LINES.w, createRng(seed));
    const first = book.next();
    assert.ok(first.length >= 2 && first.length <= 3, `seed ${seed}: ${first.length} lines`);
    assert.equal(first.leave, false);
    assert.ok(TALK_KEYS.w.greet.includes(first[0].key), "starts with a greeting");
    assert.ok(first[first.length - 1].ref, "ends on a real crate");
    const again = book.next();
    assert.equal(again.length, 1); assert.equal(again.leave, true); assert.ok(TALK_KEYS.w.bye.includes(again[0].key));
    book.reset();
    assert.equal(book.next().leave, false, "a new visit greets again");
    book.reset();
    const tired = book.next({ tired: true });
    assert.equal(tired.leave, true, "talked too long: straight to the goodbye");
  }
});
