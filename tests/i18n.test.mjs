// Bilingual guards (brief §14): every interface string, label and data field exists in French AND English, and the interface code
// carries no hard-coded French or English text (it goes through t() / L()). Plain node:test, no browser needed.
// (Key parity of the two tables and "every key used exists" live in ui.test.mjs.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { translate } from "../src/core/i18n.js";
import { PROJECTS, CATEGORIES } from "../src/data/projects.js";
import { APPLICATIONS } from "../src/data/applications.js";
import { PROFILE } from "../src/data/profile.js";
import { MUSIC_PROJECTS } from "../src/data/music.js";
import { STARTER_QUESTIONS } from "../src/ai/local-faq.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(path.join(root, p), "utf8");

async function tableKeys() {
  const src = await read("src/core/i18n.js");
  const start = src.indexOf("const STRINGS = {");
  const split = src.indexOf("\n  en: {", start);
  const end = src.indexOf("\n};", split);
  const keys = (block) => [...block.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]);
  return { fr: keys(src.slice(start, split)), en: keys(src.slice(split, end)) };
}

// Strings that are deliberately the same in both languages: names, brand signage, and words that are spelled the same.
const SAME_IN_BOTH = new Set([
  "site.title", "store.name", "intro.title", "intro.subtitle", "hud.menuButton", "hud.k.zoom", "hud.k.menu", "hud.kc.tab", "hud.zoomIn", "hud.zoomOut",
  "hover.secret", "menu.gyro", "menu.quality.auto", "menu.contact", "liner.collaborators", "liner.documents", "cv.title", "audio.pause"
]);

test("i18n: a key in one language only fails; no empty value; the same {placeholders} on both sides", async () => {
  const { fr, en } = await tableKeys();
  const onlyFr = fr.filter((key) => !en.includes(key));
  const onlyEn = en.filter((key) => !fr.includes(key));
  assert.deepEqual(onlyFr, [], "keys only in the French table");
  assert.deepEqual(onlyEn, [], "keys only in the English table");
  for (const key of fr) {
    const a = translate("fr", key), b = translate("en", key);
    assert.ok(a.trim() && b.trim(), `empty value for "${key}"`);
    const vars = (text) => (text.match(/\{\w+\}/g) || []).sort().join(",");
    assert.equal(vars(a), vars(b), `"${key}": the two languages use different {placeholders}`);
  }
});

test("i18n: an English string never stands in for French (identical values only for names and shared words)", async () => {
  const { fr } = await tableKeys();
  const same = fr.filter((key) => translate("fr", key) === translate("en", key) && !SAME_IN_BOTH.has(key));
  assert.deepEqual(same, [], "untranslated: the French and English values are identical");
});

// ---- data -----------------------------------------------------------------------------------------------------------

function bilingualProblems(value, where, out = []) {
  if (Array.isArray(value)) { value.forEach((item, i) => bilingualProblems(item, `${where}[${i}]`, out)); return out; }
  if (!value || typeof value !== "object") return out;
  if ("fr" in value || "en" in value) {
    const { fr, en } = value;
    const filled = (v) => (Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim() !== "" : v != null);
    if (filled(fr) !== filled(en)) out.push(`${where}: only ${filled(fr) ? "French" : "English"} is filled`);
    else if (Array.isArray(fr) !== Array.isArray(en)) out.push(`${where}: French and English have different shapes`);
    else if (Array.isArray(fr) && fr.length !== en.length) out.push(`${where}: ${fr.length} French items vs ${en.length} English items`);
  }
  for (const [key, item] of Object.entries(value)) if (key !== "fr" && key !== "en") bilingualProblems(item, `${where}.${key}`, out);
  return out;
}

test("data: every bilingual field of src/data is filled in both languages, with the same number of items", () => {
  const problems = [
    ...bilingualProblems(PROJECTS, "PROJECTS"), ...bilingualProblems(CATEGORIES, "CATEGORIES"), ...bilingualProblems(APPLICATIONS, "APPLICATIONS"),
    ...bilingualProblems(PROFILE, "PROFILE"), ...bilingualProblems(MUSIC_PROJECTS, "MUSIC_PROJECTS")
  ];
  for (const project of [...PROJECTS, ...MUSIC_PROJECTS]) {
    if ((project.skills || []).length !== (project.skillsEn || project.skills || []).length) problems.push(`${project.id}: skills and skillsEn differ in length`);
  }
  assert.equal(STARTER_QUESTIONS.fr.length, STARTER_QUESTIONS.en.length);
  assert.deepEqual(problems, []);
});

// ---- hard-coded interface text ----------------------------------------------------------------------------------------

// Literal strings allowed in UI code: the shop's brand signage and the language switch, which is labelled in both languages on purpose.
const ALLOWED_LITERALS = new Set(["SIDE A", "SIDE A · ", "ADAM SOPPELSA — PROJECTS STORE", "FR / EN", "Language / Langue", "E — ${action}"]);
// `?stats=1` developer overlay: not part of the visitor's interface
const DEV_ONLY = new Set(["src/ui/stats.js"]);

const LABEL_LITERAL = new RegExp([
  String.raw`(?:\btext|"aria-label"|\btitle|placeholder|\balt|\blabel)\s*:\s*(["'\x60])((?:(?!\1).)*)\1`,
  String.raw`\b(?:toast|announce)\(\s*(["'\x60])((?:(?!\3).)*)\3`,
  String.raw`\.(?:textContent|innerText|title|placeholder|alt)\s*=\s*(["'\x60])((?:(?!\5).)*)\5`,
  String.raw`setAttribute\(\s*"(?:aria-label|aria-description|aria-valuetext|title|alt|placeholder)"\s*,\s*(["'\x60])((?:(?!\7).)*)\7`
].join("|"), "g");

async function uiModules() {
  const files = ["src/app.js"];
  for (const entry of await readdir(path.join(root, "src/ui"))) if (entry.endsWith(".js")) files.push(`src/ui/${entry}`);
  return files.filter((file) => !DEV_ONLY.has(file));
}
const codeLines = (src) => src.split("\n").map((line, i) => [i + 1, line]).filter(([, line]) => !/^\s*(\/\/|\*|\/\*)/.test(line));

test("UI modules: labels, toasts and texts never carry hard-coded French or English words (they go through t() / L())", async () => {
  const found = [];
  for (const file of await uiModules()) {
    for (const [n, line] of codeLines(await read(file))) {
      for (const m of line.matchAll(LABEL_LITERAL)) {
        const literal = m[2] ?? m[4] ?? m[6] ?? m[8];
        if (literal == null || ALLOWED_LITERALS.has(literal)) continue;
        const words = literal.replace(/\$\{[^}]*\}/g, " ");
        if (/[A-Za-zÀ-ÿ]{3,}/.test(words)) found.push(`${file}:${n} ${JSON.stringify(literal)}`);
      }
      // French-only letters outside comments are a sure sign of a hard-coded French string
      const code = line.replace(/\/\/.*$/, "");
      if (/[éèàçêôûùâîœÉÈÀÇ]/.test(code)) found.push(`${file}:${n} French text in code`);
    }
  }
  assert.deepEqual(found, []);
});

test("index.html: the app shell's visible text and labels all go through data-i18n", async () => {
  let html = await read("index.html");
  html = html.slice(html.indexOf("<body"));
  // bilingual by design: the no-JS notice, the boot-failure notice and the crawlable summary (generated from src/data)
  html = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, "").replace(/<!-- STATIC:BEGIN -->[\s\S]*?<!-- STATIC:END -->/, "")
    .replace(/<script[\s\S]*?<\/script>/g, "").replace(/<div id="boot-fallback"[\s\S]*?<\/div>/, "");
  const ALLOWED_TEXT = new Set(["FR", "EN", "ESC", "SIDE A", "--:--", "/", "A"]);
  const problems = [];
  for (const m of html.matchAll(/<(\w+)([^>]*)>([^<]*)</g)) {
    const text = m[3].replace(/&[a-z#0-9]+;/g, " ").trim();
    if (!/[A-Za-zÀ-ÿ]{2,}/.test(text) || ALLOWED_TEXT.has(text)) continue;
    if (/\bdata-i18n="/.test(m[2]) || /\bid="(intro-status-text|hud-status-text)"/.test(m[2])) continue;   // set by intro.js / hud.js
    problems.push(`<${m[1]}> "${text.slice(0, 60)}"`);
  }
  for (const m of html.matchAll(/<(\w+)\b([^>]*)>/g)) {
    const attrs = m[2];
    for (const [attr, key] of [["aria-label", "data-i18n-aria"], ["title", "data-i18n-title"], ["placeholder", "data-i18n-placeholder"]]) {
      const value = attrs.match(new RegExp(`\\s${attr}="([^"]*)"`));
      if (!value || attrs.includes(`${key}=`) || value[1] === "Language / Langue") continue;
      problems.push(`<${m[1]} ${attr}="${value[1]}"> has no ${key}`);
    }
    if (/\salt="[^"]*[A-Za-z]{3,}/.test(attrs)) problems.push(`<${m[1]}> has a hard-coded alt text`);
  }
  assert.deepEqual(problems, []);
});
