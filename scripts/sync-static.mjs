// Generates, from src/data, every static mirror of the content:
//   1. the crawlable summary block in index.html (between the STATIC markers);
//   2. the accessible text version, one page per language: texte.html (FR) and text.html (EN). They need neither
//      JavaScript nor WebGL, and are styled by styles/text.css.
// Usage: `npm run sync` (write) or `node scripts/sync-static.mjs --check` (fails if any file is out of date).
// Importing this module has no side effect: tests call build() and compare its output with the files on disk.
// Rules: render only what src/data holds (nothing is invented or completed); null / unconfirmed data stays visibly flagged.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const TEXT_PAGES = { fr: "texte.html", en: "text.html" };

// Wording of the text pages that the app itself never shows (shared labels come from src/core/i18n.js).
// FR / EN parity of this table is checked by tests/text.test.mjs.
export const TEXT = {
  fr: {
    docTitle: "Version texte — Adam Soppelsa — Projects Store",
    description: "Version texte accessible du portfolio d’Adam Soppelsa : profil, projets, applications web, musique, CV et contact, sans 3D ni JavaScript.",
    skip: "Aller au contenu principal",
    kicker: "SIDE A RECORDS · Version texte",
    sub: "Projects Store · version texte",
    intro: "D’ordinaire, ce portfolio se visite comme un disquaire en 3D. Cette page en reprend tout le contenu sous forme de texte : elle fonctionne sans JavaScript ni 3D, au clavier, avec un lecteur d’écran, en zoom et à l’impression.",
    legend: "Les mentions « à confirmer » signalent une information pas encore validée par Adam : rien n’a été inventé pour la remplacer. Le symbole ↗ signale un lien vers un autre site.",
    otherWays: "Autres façons de visiter",
    shop3d: "Entrer dans la boutique 3D",
    shop3dNote: "immersive, demande WebGL et JavaScript",
    collection2d: "Parcourir la collection 2D",
    collection2dNote: "illustrée, demande JavaScript",
    otherLang: "English version",
    toc: "Sommaire",
    profile: "Profil et disponibilité",
    name: "Nom",
    situation: "Situation",
    availability: "Disponibilité",
    availabilityDate: "date exacte à confirmer",
    projects: "Projets",
    projectsIntro: "{n} projets, rangés par catégorie comme dans les bacs de la boutique : chacun figure dans son bac principal et peut relever d’autres catégories.",
    projectsCount: "{n} projets",
    projectCount: "1 projet",
    mainBin: "bac principal",
    apps: "Applications web — SOPP Agents",
    appsIntro: "{n} applications web, rangées sur le rayon SOPP Agents de la boutique.",
    appsCount: "{n} applications",
    appCategory: "Domaine",
    openApp: "Ouvrir {name}",
    appRepo: "Dépôt GitHub {ofName}",
    hub: "Toutes les applications sur la page SOPP Agents",
    music: "Musique",
    contact: "CV et contact",
    cv: "CV",
    cvDownload: "Télécharger le CV (PDF)",
    links: "Liens",
    backToc: "Retour au sommaire",
    external: "(autre site)",
    pending: "à confirmer",
    footer: "Cette page est générée à partir des données publiées du portfolio : elle contient les mêmes informations que la boutique 3D et la collection 2D, sans rien y ajouter.",
    top: "Haut de page"
  },
  en: {
    docTitle: "Text version — Adam Soppelsa — Projects Store",
    description: "Accessible text version of Adam Soppelsa’s portfolio: profile, projects, web applications, music, résumé and contact, without 3D or JavaScript.",
    skip: "Skip to main content",
    kicker: "SIDE A RECORDS · Text version",
    sub: "Projects Store · text version",
    intro: "This portfolio is usually visited as a 3D record shop. This page gives all of its content as text: it works without JavaScript or 3D, with a keyboard, with a screen reader, zoomed in and in print.",
    legend: "“To be confirmed” marks information Adam has not validated yet: nothing was invented to replace it. The ↗ symbol marks a link to another site.",
    otherWays: "Other ways to visit",
    shop3d: "Enter the 3D shop",
    shop3dNote: "immersive, needs WebGL and JavaScript",
    collection2d: "Browse the 2D collection",
    collection2dNote: "illustrated, needs JavaScript",
    otherLang: "Version française",
    toc: "Contents",
    profile: "Profile and availability",
    name: "Name",
    situation: "Status",
    availability: "Availability",
    availabilityDate: "exact date to be confirmed",
    projects: "Projects",
    projectsIntro: "{n} projects, filed by category as in the shop’s bins: each one sits in its main bin and can belong to other categories.",
    projectsCount: "{n} projects",
    projectCount: "1 project",
    mainBin: "main bin",
    apps: "Web applications — SOPP Agents",
    appsIntro: "{n} web applications, shelved on the shop’s SOPP Agents rack.",
    appsCount: "{n} applications",
    appCategory: "Field",
    openApp: "Open {name}",
    appRepo: "{ofName} GitHub repository",
    hub: "All the applications on the SOPP Agents page",
    music: "Music",
    contact: "Résumé and contact",
    cv: "Résumé",
    cvDownload: "Download the résumé (PDF)",
    links: "Links",
    backToc: "Back to contents",
    external: "(another site)",
    pending: "to be confirmed",
    footer: "This page is generated from the portfolio’s published data: it holds the same information as the 3D shop and the 2D collection, with nothing added.",
    top: "Back to top"
  }
};

const fill = (text, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), text);
// French elision for "de" before a vowel ("d’ActuSUP", "de DRESSOPP").
const ofName = (lang, name) => (lang === "fr" ? (/^[aeiouyàâäéèêëîïôöùûüœæ]/i.test(name) ? `d’${name}` : `de ${name}`) : name);

async function loadData() {
  const { PROJECTS, CATEGORIES } = await load("src/data/projects.js");
  const { APPLICATIONS } = await load("src/data/applications.js");
  const { PROFILE } = await load("src/data/profile.js");
  const { MUSIC_PROJECTS } = await load("src/data/music.js");
  const { translate } = await load("src/core/i18n.js");
  return { PROJECTS, CATEGORIES, APPLICATIONS, PROFILE, MUSIC_PROJECTS, translate };
}

// ------------------------------------------------------------------------------------------------ index.html block
function staticBlock({ PROJECTS, CATEGORIES, APPLICATIONS, PROFILE }) {
  const lines = [];
  lines.push('  <section id="seo-content" class="visually-hidden" aria-label="Adam Soppelsa — summary">');
  lines.push("    <h2>Adam Soppelsa — Projects Store</h2>");
  lines.push(`    <p><a href="${TEXT_PAGES.fr}" hreflang="fr" lang="fr">Version texte (français)</a> · <a href="${TEXT_PAGES.en}" hreflang="en" lang="en">Text version (English)</a></p>`);
  lines.push(`    <p lang="en">${esc(PROFILE.headline.en)} ${esc(PROFILE.availabilityLine.en)}</p>`);
  lines.push(`    <p lang="fr">${esc(PROFILE.headline.fr)} ${esc(PROFILE.availabilityLine.fr)}</p>`);
  for (const cat of CATEGORIES) {
    const items = PROJECTS.filter((p) => p.categories[0] === cat.id);
    if (!items.length) continue;
    lines.push(`    <h3>${esc(cat.en)} / ${esc(cat.fr)}</h3>`);
    lines.push("    <ul>");
    for (const p of items) lines.push(`      <li><strong>${esc(p.title.en)}</strong> — ${esc(p.short.en)}</li>`);
    lines.push("    </ul>");
  }
  lines.push("    <h3>SOPP Agents — web applications</h3>");
  lines.push("    <ul>");
  for (const a of APPLICATIONS) lines.push(`      <li><a href="${esc(a.url)}">${esc(a.name)}</a> — ${esc(a.description.en)}</li>`);
  lines.push("    </ul>");
  const links = PROFILE.contact.links.filter((l) => l.url).map((l) => `<a href="${esc(l.url)}">${esc(l.label)}</a>`);
  links.push(`<a href="${esc(PROFILE.portfolioV1)}">Previous portfolio</a>`);
  lines.push(`    <p>${links.join(" · ")}</p>`);
  lines.push("  </section>");
  return lines.join("\n");
}

// ------------------------------------------------------------------------------------------------ text pages
function textPage(lang, data, base) {
  const { PROJECTS, CATEGORIES, APPLICATIONS, PROFILE, MUSIC_PROJECTS, translate } = data;
  const other = lang === "fr" ? "en" : "fr";
  const T = TEXT[lang];
  const tr = (key, vars) => translate(lang, key, vars);
  const L = (value) => (value == null ? "" : typeof value === "string" ? value : value[lang] ?? value.fr ?? value.en ?? "");
  const has = (value) => !!L(value).trim();
  const isHttp = (url) => /^https?:\/\//i.test(url || "");
  const flag = `<span class="flag">${esc(T.pending)}</span>`;
  // a link to another site carries a visible arrow and a spoken hint; links never open a new window
  const link = (href, text, { extra = "", attrs = "" } = {}) => {
    const external = isHttp(href) && !href.startsWith(base);
    return `<a href="${esc(href)}"${attrs}${external ? ' class="ext"' : ""}>${esc(text)}${extra}${external ? `<span class="ext-mark" aria-hidden="true"> ↗</span><span class="visually-hidden"> ${esc(T.external)}</span>` : ""}</a>`;
  };
  const tags = (items) => `<ul class="tags">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const fact = (term, html) => `<div><dt>${esc(term)}</dt><dd>${html}</dd></div>`;
  const back = `<p class="back"><a href="#toc">${esc(T.backToc)}</a></p>`;
  const catLabel = (id) => { const c = CATEGORIES.find((x) => x.id === id); return c ? L(c) : id; };
  const bins = CATEGORIES.map((cat, index) => ({ cat, index, items: PROJECTS.filter((p) => p.categories[0] === cat.id) })).filter((b) => b.items.length);
  const TONES = ["cyan", "sun", "coral", "violet", "mint", "sky"];
  const out = [];
  const w = (s = "") => out.push(s);

  w("<!doctype html>");
  w(`<html lang="${lang}">`);
  w("<head>");
  w('  <meta charset="utf-8">');
  w('  <meta name="viewport" content="width=device-width, initial-scale=1">');
  w('  <meta name="color-scheme" content="light dark">');
  w(`  <title>${esc(T.docTitle)}</title>`);
  w(`  <meta name="description" content="${esc(T.description)}">`);
  w(`  <link rel="canonical" href="${esc(base + TEXT_PAGES[lang])}">`);
  w(`  <link rel="alternate" hreflang="fr" href="${esc(base + TEXT_PAGES.fr)}">`);
  w(`  <link rel="alternate" hreflang="en" href="${esc(base + TEXT_PAGES.en)}">`);
  w('  <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">');
  w('  <link rel="stylesheet" href="assets/fonts/fonts.css">');
  w('  <link rel="stylesheet" href="styles/text.css">');
  w("</head>");
  w("<body>");
  w(`  <a class="skip" href="#content">${esc(T.skip)}</a>`);

  // ---- header (banner)
  w('  <header class="masthead" id="top">');
  w('    <div class="wrap">');
  w(`      <p class="langs">${link(TEXT_PAGES[other], T.otherLang, { attrs: ` hreflang="${other}" lang="${other}"` })}</p>`);
  w(`      <p class="kicker">${esc(T.kicker)}</p>`);
  w(`      <h1><span class="name">${esc(PROFILE.name)}</span> <span class="sub">${esc(T.sub)}</span></h1>`);
  w(`      <p class="lead">${esc(T.intro)}</p>`);
  w(`      <p class="legend">${esc(T.legend)}</p>`);
  w(`      <h2 class="small-title">${esc(T.otherWays)}</h2>`);
  w('      <ul class="ways">');
  w(`        <li><a href="index.html">${esc(T.shop3d)}</a> <span class="muted">(${esc(T.shop3dNote)})</span></li>`);
  w(`        <li><a href="index.html?mode=2d">${esc(T.collection2d)}</a> <span class="muted">(${esc(T.collection2dNote)})</span></li>`);
  w("      </ul>");
  w("    </div>");
  w("  </header>");

  // ---- table of contents (nav)
  w('  <nav class="toc" id="toc" aria-labelledby="toc-title">');
  w('    <div class="wrap">');
  w(`      <h2 id="toc-title">${esc(T.toc)}</h2>`);
  w("      <ol>");
  w(`        <li><a href="#profile">${esc(T.profile)}</a></li>`);
  w(`        <li><a href="#projects">${esc(T.projects)}</a>`);
  w("          <ol>");
  for (const b of bins) w(`            <li><a href="#cat-${esc(b.cat.id)}">${esc(L(b.cat))}</a> <span class="muted">— ${esc(b.items.length === 1 ? T.projectCount : fill(T.projectsCount, { n: b.items.length }))}</span></li>`);
  w("          </ol>");
  w("        </li>");
  w(`        <li><a href="#apps">${esc(T.apps)}</a> <span class="muted">— ${esc(fill(T.appsCount, { n: APPLICATIONS.length }))}</span></li>`);
  w(`        <li><a href="#music">${esc(T.music)}</a></li>`);
  w(`        <li><a href="#contact">${esc(T.contact)}</a></li>`);
  w("      </ol>");
  w("    </div>");
  w("  </nav>");

  w('  <main id="content" tabindex="-1">');
  w('    <div class="wrap">');

  // ---- profile
  const st = PROFILE.status || {};
  w('      <section id="profile" aria-labelledby="profile-title">');
  w(`        <h2 id="profile-title">${esc(T.profile)}</h2>`);
  if (has(PROFILE.headline)) w(`        <p class="lead">${esc(L(PROFILE.headline))}</p>`);
  w('        <dl class="facts">');
  w(`          ${fact(T.name, esc(PROFILE.name))}`);
  const situation = [st.level ? esc(tr("about.master")) + (st.graduatingSoon ? " · " + esc(tr("about.soon")) : "") + "." : ""];
  if (!st.degreeTitle || !st.institution) situation.push(`<span class="pending">${esc(tr("about.pendingDegree"))}</span>`);
  else situation.push(esc(`${st.degreeTitle} — ${st.institution}`));
  w(`          ${fact(T.situation, situation.filter(Boolean).join(" "))}`);
  if (has(PROFILE.availabilityLine)) w(`          ${fact(T.availability, esc(L(PROFILE.availabilityLine)) + (st.availableFromDate ? ` (${esc(st.availableFromDate)})` : ` <span class="flag">${esc(T.availabilityDate)}</span>`))}`);
  w("        </dl>");
  if ((PROFILE.skillGroups || []).length) {
    w(`        <h3>${esc(tr("about.skills"))}</h3>`);
    w('        <dl class="facts">');
    for (const g of PROFILE.skillGroups) w(`          ${fact(L(g), tags((g.items && (g.items[lang] || g.items.fr)) || []))}`);
    w("        </dl>");
  }
  const pathItems = [
    ...(PROFILE.education || []).map((e) => ({ text: [L(e.title), e.institution, e.years].filter(Boolean).join(" — "), confirmed: e.confirmed })),
    ...(PROFILE.experience || []).map((e) => ({ text: `${L(e.title)} — ${[e.organisation, e.location, e.year].filter(Boolean).join(", ")}`, confirmed: e.confirmed }))
  ];
  if (pathItems.length) {
    w(`        <h3>${esc(tr("about.path"))}</h3>`);
    if (pathItems.some((p) => p.confirmed === false)) w(`        <p class="pending">${esc(tr("about.pathNote"))}</p>`);
    w("        <ul>");
    for (const p of pathItems) w(`          <li>${esc(p.text)}${p.confirmed === false ? " " + flag : ""}</li>`);
    w("        </ul>");
  }
  w(`        ${back}`);
  w("      </section>");

  // ---- projects
  w('      <section id="projects" aria-labelledby="projects-title">');
  w(`        <h2 id="projects-title">${esc(T.projects)}</h2>`);
  w(`        <p>${esc(fill(T.projectsIntro, { n: PROJECTS.length }))}</p>`);
  if (PROJECTS.some((p) => p.visualStatus === "provisional")) w(`        <p class="note">${esc(tr("liner.provisionalNote"))}</p>`);
  for (const b of bins) {
    w(`        <section class="bin" id="cat-${esc(b.cat.id)}" data-tone="${TONES[b.index % TONES.length]}">`);
    w(`          <h3>${esc(L(b.cat))}</h3>`);
    for (const p of b.items) {
      const id = `project-${p.id}`;
      w(`          <article class="project" id="${esc(id)}" aria-labelledby="${esc(id)}-title">`);
      w(`            <h4 id="${esc(id)}-title">${esc(L(p.title))}</h4>`);
      if (has(p.short)) w(`            <p class="summary">${esc(L(p.short))}</p>`);
      w('            <dl class="facts">');
      w(`              ${fact(tr("liner.year"), p.year ? esc(String(p.year)) : flag)}`);
      w(`              ${fact(tr("liner.categories"), (p.categories || []).map((c, i) => esc(catLabel(c)) + (i === 0 ? ` <span class="muted">(${esc(T.mainBin)})</span>` : "")).join(", "))}`);
      if (has(p.context)) w(`              ${fact(tr("liner.context"), esc(L(p.context)))}`);
      if (has(p.challenge)) w(`              ${fact(tr("liner.challenge"), esc(L(p.challenge)))}`);
      if (has(p.role)) w(`              ${fact(tr("liner.role"), esc(L(p.role)))}`);
      const work = (p.work && (p.work[lang] || p.work.fr)) || [];
      if (work.length) w(`              ${fact(tr("liner.work"), `<ul>${work.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`)}`);
      const skills = (lang === "en" ? p.skillsEn : p.skills) || p.skills || [];
      if (skills.length) w(`              ${fact(tr("liner.skills"), tags(skills))}`);
      if ((p.tools || []).length) w(`              ${fact(tr("liner.tools"), tags(p.tools))}`);
      if ((p.collaborators || []).length) w(`              ${fact(tr("liner.collaborators"), esc(p.collaborators.join(", ")))}`);
      if (has(p.outcome)) w(`              ${fact(tr("liner.outcome"), esc(L(p.outcome)))}`);
      const links = [...(p.links || []), ...(p.documents || []), ...(p.videos || [])].filter((l) => l && isHttp(l.url));
      if (p.externalUrl && isHttp(p.externalUrl)) links.unshift({ label: tr("liner.externalLink"), url: p.externalUrl });
      if (links.length) w(`              ${fact(tr("liner.links"), `<ul>${links.map((l) => `<li>${link(l.url, L(l.label) || l.url)}</li>`).join("")}</ul>`)}`);
      w("            </dl>");
      if (!p.year) w(`            <p class="note">${esc(tr("liner.pendingNote"))}</p>`);
      w("          </article>");
    }
    w("        </section>");
  }
  w(`        ${back}`);
  w("      </section>");

  // ---- applications
  w('      <section id="apps" aria-labelledby="apps-title">');
  w(`        <h2 id="apps-title">${esc(T.apps)}</h2>`);
  w(`        <p>${esc(fill(T.appsIntro, { n: APPLICATIONS.length }))}</p>`);
  for (const a of APPLICATIONS) {
    const id = `app-${a.id}`;
    w(`        <article class="app" id="${esc(id)}" aria-labelledby="${esc(id)}-title">`);
    w(`          <h3 id="${esc(id)}-title">${esc(a.name)}</h3>`);
    w(`          <p class="muted">${esc(T.appCategory)}${lang === "fr" ? " : " : ": "}${esc(L(a.category))}</p>`);
    if (has(a.description)) w(`          <p>${esc(L(a.description))}</p>`);
    const appLinks = [];
    if (isHttp(a.url)) appLinks.push(link(a.url, fill(T.openApp, { name: a.name })));
    if (isHttp(a.repository)) appLinks.push(link(a.repository, fill(T.appRepo, { ofName: ofName(lang, a.name) })));
    if (appLinks.length) w(`          <ul class="links">${appLinks.map((x) => `<li>${x}</li>`).join("")}</ul>`);
    w("        </article>");
  }
  if (isHttp(PROFILE.applicationsHub)) w(`        <p>${link(PROFILE.applicationsHub, T.hub)}</p>`);
  w(`        ${back}`);
  w("      </section>");

  // ---- music
  const music = PROFILE.music || {};
  w('      <section id="music" aria-labelledby="music-title">');
  w(`        <h2 id="music-title">${esc(T.music)}</h2>`);
  w(`        <p>${esc(tr("about.musicIntro"))}</p>`);
  const practices = (music.practices && (music.practices[lang] || music.practices.fr)) || [];
  if (practices.length) { w(`        <h3>${esc(tr("about.practices"))}</h3>`); w(`        ${tags(practices)}`); }
  if ((music.projects || []).length) {
    w(`        <h3>${esc(tr("about.releases"))}</h3>`);
    w("        <ul>");
    for (const m of music.projects) {
      const sheet = (MUSIC_PROJECTS || []).find((x) => x.id === m.id);
      const about = has(m.note) ? L(m.note) : sheet && has(sheet.short) ? L(sheet.short) : "";
      w(`          <li><strong>${esc(m.name)}</strong>${about ? ` — ${esc(about)}` : ""}${m.confirmed === false ? " " + flag : ""}</li>`);
    }
    w("        </ul>");
  }
  const hist = music.historical;
  if (hist && hist.confirmed === true && hist.yearsOfPractice) w(`        <p class="pending">${esc(tr("about.historicalMusic", { years: hist.yearsOfPractice, streams: L(hist.streamsOrUses) }))}</p>`);
  w(`        ${back}`);
  w("      </section>");

  // ---- CV & contact: only confirmed links; the e-mail only if the data has one
  const contact = PROFILE.contact || {};
  w('      <section id="contact" aria-labelledby="contact-title">');
  w(`        <h2 id="contact-title">${esc(T.contact)}</h2>`);
  w(`        <h3>${esc(T.cv)}</h3>`);
  if (PROFILE.cv && PROFILE.cv.url) w(`        <p>${link(PROFILE.cv.url, T.cvDownload)}</p>`);
  else w(`        <p class="pending">${esc(tr("cv.missing"))}</p>`);
  w(`        <h3>${esc(tr("contact.email"))}</h3>`);
  if (contact.email) w(`        <p><a href="mailto:${esc(contact.email)}">${esc(contact.email)}</a></p>`);
  else w(`        <p class="pending">${esc(tr("contact.emailMissing"))}</p>`);
  w(`        <h3>${esc(T.links)}</h3>`);
  const confirmed = (contact.links || []).filter((l) => isHttp(l.url));
  const shown = (url) => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  w('        <ul class="links">');
  for (const l of confirmed) w(`          <li>${link(l.url, `${l.label} (${shown(l.url)})`)}</li>`);
  if (isHttp(PROFILE.portfolioV1)) w(`          <li>${link(PROFILE.portfolioV1, tr("contact.legacy"))}</li>`);
  w("        </ul>");
  if ((contact.links || []).some((l) => !l.url)) w(`        <p class="pending">${esc(tr("contact.linksMissing"))}</p>`);
  w(`        ${back}`);
  w("      </section>");
  w("    </div>");
  w("  </main>");

  // ---- footer
  w('  <footer class="site-foot">');
  w('    <div class="wrap">');
  w(`      <p>${esc(T.footer)}</p>`);
  w('      <ul class="foot-links">');
  w(`        <li><a href="#top">${esc(T.top)}</a></li>`);
  w(`        <li>${link(TEXT_PAGES[other], T.otherLang, { attrs: ` hreflang="${other}" lang="${other}"` })}</li>`);
  w(`        <li><a href="index.html">${esc(T.shop3d)}</a></li>`);
  w(`        <li><a href="index.html?mode=2d">${esc(T.collection2d)}</a></li>`);
  w("      </ul>");
  w(`      <p class="muted">${esc(PROFILE.name)} — Projects Store · SIDE A RECORDS</p>`);
  w("    </div>");
  w("  </footer>");
  w("</body>");
  w("</html>");
  return out.join("\n") + "\n";
}

// Phase 14: the module graph, flattened into modulepreload hints (index.html, between the PRELOAD markers). Without them the browser
// discovers the ES modules one import level at a time: ~8 round trips before three.js even starts downloading (4.5 s of pure latency
// on a "Fast 3G" link). The app's own graph (src/main.js) is always preloaded; the 3D shop's (src/scene/world.js, imported by app.js
// once WebGL is known to work) only when the page is not opened in its 2D mode. Dynamic imports inside the graph (the procedural room,
// the 3D characters, the stats overlay) stay lazy.
const SPECIFIERS = { three: "vendor/three.module.min.js", "three-addons": "vendor/three-addons.min.js" };
export async function moduleGraph(entry) {
  const seen = new Map();
  const queue = [[entry, 0]];
  while (queue.length) {
    const [file, depth] = queue.shift();
    if (seen.has(file)) continue;
    seen.set(file, depth);
    if (file.startsWith("vendor/")) continue;
    const src = await readFile(path.join(root, file), "utf8");
    const deps = [...src.matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']|^\s*export\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1] || m[2] || m[3]);
    for (const d of deps) {
      const target = SPECIFIERS[d] || (d.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), d)) : null);
      if (target && !seen.has(target)) queue.push([target, depth + 1]);
    }
  }
  // the biggest file (three.js) first, then by depth: the leaves the browser would otherwise find last
  return [...seen.keys()].sort((a, b) => (b.startsWith("vendor/") - a.startsWith("vendor/")) || seen.get(a) - seen.get(b) || a.localeCompare(b));
}
async function preloadBlock() {
  // (main.js imports app.js dynamically since phase 15, to request the shop's images first: app.js and its graph are still boot-critical)
  const app = [...new Set([...(await moduleGraph("src/main.js")), ...(await moduleGraph("src/app.js"))])];
  const shop = (await moduleGraph("src/scene/world.js")).filter((f) => !app.includes(f));
  const list = (files) => files.map((f) => JSON.stringify(f)).join(", ");
  return [
    "  <script>",
    "    // generated by scripts/sync-static.mjs (`npm run sync`): the ES module graph as modulepreload hints (docs/PERFORMANCE.md, phase 14)",
    "    (function () {",
    `      var app = [${list(app)}];`,
    `      var shop = [${list(shop)}];`,
    "      var files = /[?&]mode=2d/.test(location.search) ? app : shop.slice(0, 1).concat(app, shop.slice(1));",
    "      for (var i = 0; i < files.length; i++) { var l = document.createElement(\"link\"); l.rel = \"modulepreload\"; l.href = files[i]; document.head.appendChild(l); }",
    "      // the baked shop's tier-independent files (its manifest and geometry, the paper decor's frame table), at low priority: they fill the",
    "      // network while the modules are evaluated and the 3D engine starts, instead of waiting for world.js to ask for them",
    "      if (files === app || /[?&]procedural/.test(location.search)) return;",
    "      // (phase 15: the two small manifests at the normal priority: src/scene/prefetch.js reads shop.json to request the tier's images early)",
    "      var data = [\"assets/shop/shop.json\", \"assets/shop/shop.glb\", \"assets/sprites/decor/decor.json\"];",
    "      for (var j = 0; j < data.length; j++) { var d = document.createElement(\"link\"); d.rel = \"preload\"; d.as = \"fetch\"; d.crossOrigin = \"anonymous\"; if (j === 1) d.setAttribute(\"fetchpriority\", \"low\"); d.href = data[j]; document.head.appendChild(d); }",
    "    })();",
    "  </script>"
  ].join("\n");
}

// Returns { "index.html": next, "texte.html": ..., "text.html": ... } without touching the disk.
export async function build() {
  const data = await loadData();
  const indexPath = path.join(root, "index.html");
  const html = await readFile(indexPath, "utf8");
  const base = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1] || "./";
  const files = {};
  files["index.html"] = html.replace(/(<!-- STATIC:BEGIN -->\n)[\s\S]*?(\n  <!-- STATIC:END -->)/, `$1${staticBlock(data)}$2`)
    .replace(/(<!-- PRELOAD:BEGIN -->\n)[\s\S]*?(\n  <!-- PRELOAD:END -->)/, `$1${await preloadBlock()}$2`);
  for (const [lang, file] of Object.entries(TEXT_PAGES)) files[file] = textPage(lang, data, base);
  return files;
}

async function main() {
  const files = await build();
  const stale = [];
  for (const [file, next] of Object.entries(files)) {
    const current = await readFile(path.join(root, file), "utf8").catch(() => null);
    if (current === next) continue;
    stale.push(file);
    if (!process.argv.includes("--check")) await writeFile(path.join(root, file), next);
  }
  if (process.argv.includes("--check")) {
    if (stale.length) { console.error(`Out of date: ${stale.join(", ")}. Run \`npm run sync\`.`); process.exit(1); }
    console.log("static block and text version up to date");
  } else console.log(stale.length ? `regenerated: ${stale.join(", ")}` : "static block and text version already up to date");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
