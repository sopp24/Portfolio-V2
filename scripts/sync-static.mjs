// Generates, from src/data, every static mirror of the content:
//   1. the crawlable summary block in index.html (between the STATIC markers);
//   2. the accessible text version, one page per language: texte.html (FR) and text.html (EN). They need neither
//      JavaScript nor WebGL, and are styled by styles/text.css.
//   3. (phase 20) the head's generated parts: the Content-Security-Policy <meta> of every page (index.html's inline scripts by hash,
//      the assistant endpoint's origin read from its <meta name="assistant-endpoint">), the JSON-LD (schema.org: the site, the person,
//      the projects and applications, only what src/data holds) and the text pages' social cards;
//   4. 404.html (GitHub Pages serves it for any missing path, at any depth: its links are absolute, from the canonical URL);
//   5. robots.txt and sitemap.xml, from the same canonical URL (index.html's <link rel="canonical">: the one place to change for a fork
//      or a custom domain, docs/DEPLOY.md).
// Usage: `npm run sync` (write) or `node scripts/sync-static.mjs --check` (fails if any file is out of date).
// Importing this module has no side effect: tests call build() and compare its output with the files on disk.
// Rules: render only what src/data holds (nothing is invented or completed); null / unconfirmed data stays visibly flagged.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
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
    top: "Haut de page",
    goals: "Objectifs",
    ogDescription: "La version texte du portfolio d’Adam Soppelsa : profil, projets, applications web, musique, CV et contact.",
    ogAlt: "L’intérieur du disquaire SIDE A Records : les bacs de vinyles rangés par catégorie, l’enseigne au néon, le comptoir du disquaire et deux clients.",
    privacy: "Confidentialité",
    privacyItems: [
      "Aucun cookie, aucune mesure d’audience, aucun traceur publicitaire. Les polices et toutes les ressources du site sont servies par le site lui-même.",
      "Quelques préférences restent sur ton appareil (stockage local du navigateur, jamais envoyé) : la langue, les réglages du son, le fait d’être déjà venu, le mode de navigation, la qualité graphique choisie ou mesurée et l’avancement des astuces. Tu peux les effacer avec les données du site dans ton navigateur.",
      "La musique (lecteur YouTube, domaine youtube-nocookie.com) ne se charge que si tu l’actives ; YouTube applique alors ses propres règles de confidentialité.",
      "Le disquaire : si son service d’IA est en ligne, les questions que tu lui écris sont envoyées au serveur du site puis au fournisseur d’IA pour obtenir une réponse ; le site ne les conserve pas et la conversation disparaît quand la page se recharge. N’y écris pas de données personnelles. Sans ce service, il répond depuis la page, sans rien envoyer.",
      "Le site est hébergé par GitHub Pages : GitHub traite les données techniques de chaque requête (comme l’adresse IP) selon sa propre politique de confidentialité."
    ],
    notFoundTitle: "Page introuvable — Adam Soppelsa — Projects Store",
    notFoundHeading: "Ce disque n’est pas dans les bacs.",
    notFoundText: "La page demandée n’existe pas (ou plus). La boutique, elle, est toujours ouverte.",
    notFoundHome: "Entrer dans la boutique",
    notFoundText2: "Lire la version texte"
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
    top: "Back to top",
    goals: "Goals",
    ogDescription: "The text version of Adam Soppelsa’s portfolio: profile, projects, web applications, music, résumé and contact.",
    ogAlt: "Inside the SIDE A Records shop: record bins filed by category, the neon sign, the shopkeeper’s counter and two customers.",
    privacy: "Privacy",
    privacyItems: [
      "No cookies, no analytics, no advertising tracker. The fonts and every other file of the site are served by the site itself.",
      "A few preferences stay on your device (the browser’s local storage, never sent): the language, the sound settings, whether you have visited before, the navigation mode, the graphics quality chosen or measured and how far the tips have got. You can clear them with the site’s data in your browser.",
      "The music (the YouTube player, youtube-nocookie.com) only loads when you switch it on; YouTube’s own privacy rules then apply.",
      "The shopkeeper: when his AI service is online, the questions you type are sent to the site’s server and then to the AI provider to get an answer; the site does not keep them and the conversation disappears when the page reloads. Do not type personal data. Without that service he answers from the page itself and nothing is sent.",
      "The site is hosted on GitHub Pages: GitHub processes the technical data of every request (such as the IP address) under its own privacy statement."
    ],
    notFoundTitle: "Page not found — Adam Soppelsa — Projects Store",
    notFoundHeading: "That record is not in the bins.",
    notFoundText: "The page you asked for does not exist (or no longer does). The shop itself is still open.",
    notFoundHome: "Enter the shop",
    notFoundText2: "Read the text version"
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
  const { buildKnowledge } = await load("src/data/knowledge.js");
  return { PROJECTS, CATEGORIES, APPLICATIONS, PROFILE, MUSIC_PROJECTS, translate, buildKnowledge };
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

// ------------------------------------------------------------------------------------------------ head: structured data, CSP
// schema.org JSON-LD in the page's language. Only what src/data states, and only what it states as confirmed: the person's name, the
// public links that are set, the headline and skill families (validated in the brief); each project's title, summary, categories and
// skills, its year only when known; the applications with their links. Nothing unconfirmed (education, internships, historical music
// figures, the e-mail) and nothing still null.
// Who made what follows the individual-vs-collective rule of the shopkeeper's knowledge (src/data/knowledge.js `workMode`): Adam is the
// `creator` only of a project the data calls personal; a collaborative project lists him and its named collaborators as `contributor`s,
// and a project whose split is not documented lists him as a `contributor` only. An application is his own (`creator`) only when its
// repository is under his GitHub account and its description mentions no collaboration. A collaborative application is listed only
// once the data names its collaborators in a `collaborators` field (they and Adam are then its `contributor`s): a partner named only in
// prose (Veille hebdomadaire today) is not parsed out of a sentence, so that application stays out of the structured data until then.
export function jsonLd({ PROJECTS, CATEGORIES, APPLICATIONS, PROFILE, buildKnowledge }, lang, base) {
  const L = (v) => (v == null ? "" : typeof v === "string" ? v : v[lang] ?? v.fr ?? "");
  const page = lang === "fr" ? TEXT_PAGES.fr : TEXT_PAGES.en;
  const person = { "@id": `${base}#person` };
  const sameAs = (PROFILE.contact?.links || []).filter((l) => /^https:\/\//.test(l.url || "")).map((l) => l.url);
  const modes = new Map(buildKnowledge({ projects: PROJECTS, categories: CATEGORIES, applications: APPLICATIONS, profile: PROFILE }).projects.map((p) => [p.id, p.workMode]));
  const credit = (sole, collaborators) => {
    if (sole) return { creator: person };
    const others = (collaborators || []).filter((n) => typeof n === "string" && n.trim()).map((name) => ({ "@type": "Person", name }));
    return { contributor: others.length ? [person, ...others] : person };
  };
  const github = (PROFILE.contact?.links || []).find((l) => l.id === "github" && /^https:\/\//.test(l.url || ""))?.url.replace(/\/$/, "");
  const ownApp = (a) => !!github && (a.repository || "").startsWith(`${github}/`) && !/collaborat/i.test(`${a.description?.fr || ""} ${a.description?.en || ""}`);
  const apps = APPLICATIONS.filter((a) => ownApp(a) || (a.collaborators || []).length);
  const cat = (id) => L(CATEGORIES.find((c) => c.id === id)) || id;
  const graph = [
    { "@type": "WebSite", "@id": `${base}#website`, name: `${PROFILE.name} — Projects Store`, url: base, inLanguage: ["fr", "en"], author: person },
    {
      "@type": "Person", "@id": `${base}#person`, name: PROFILE.name, url: base,
      description: L(PROFILE.headline),
      ...(sameAs.length ? { sameAs } : {}),
      knowsAbout: (PROFILE.skillGroups || []).map((g) => L(g))
    },
    {
      "@type": "ItemList", name: lang === "fr" ? "Projets" : "Projects", numberOfItems: PROJECTS.length,
      itemListElement: PROJECTS.map((p, i) => ({
        "@type": "ListItem", position: i + 1,
        item: {
          "@type": "CreativeWork", name: L(p.title), description: L(p.short), url: `${base}${page}#project-${p.id}`, inLanguage: lang,
          ...credit(modes.get(p.id) === "personal", p.collaborators), genre: p.categories.map(cat),
          ...(Number.isInteger(p.year) ? { dateCreated: String(p.year) } : {}),
          ...((lang === "fr" ? p.skills : p.skillsEn)?.length ? { keywords: (lang === "fr" ? p.skills : p.skillsEn).join(", ") } : {})
        }
      }))
    },
    {
      "@type": "ItemList", name: "SOPP Agents", numberOfItems: apps.length,
      itemListElement: apps.map((a, i) => ({
        "@type": "ListItem", position: i + 1,
        item: { "@type": "WebApplication", name: a.name, description: L(a.description), url: a.url, applicationCategory: L(a.category), sameAs: a.repository, ...credit(ownApp(a), a.collaborators) }
      }))
    }
  ];
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  return `  <script type="application/ld+json">${json}</script>`;
}

// The Content-Security-Policy of a page, as a <meta> (GitHub Pages sets no headers: frame-ancestors, report-to and the other
// header-only directives cannot be used, see docs/DEPLOY.md). index.html: its executable inline scripts (the import map, the
// modulepreload block, the boot safety net) by SHA-256, the WebAssembly of the meshopt decoder ('wasm-unsafe-eval'), the YouTube
// IFrame API (script from www.youtube.com, player frame from www.youtube-nocookie.com) and the assistant endpoint's origin.
export const sha256 = (text) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
export function inlineScripts(html) {
  return [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .filter(([, attrs = ""]) => !/\ssrc\s*=/.test(attrs) && !/type\s*=\s*["']application\/ld\+json["']/i.test(attrs))
    .map((m) => m[2]);
}
export function endpointOrigin(html) {
  const value = (html.match(/<meta name="assistant-endpoint" content="([^"]*)">/) || [])[1] || "";
  try { return value.trim() ? new URL(value.trim()).origin : ""; } catch { throw new Error(`assistant-endpoint "${value}" is not an absolute URL`); }
}
export function appCsp(html) {
  const hashes = [...new Set(inlineScripts(html).map(sha256))];
  const api = endpointOrigin(html);
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(" ")} 'wasm-unsafe-eval' https://www.youtube.com https://s.ytimg.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' data: blob:${api ? " " + api : ""}`,
    "media-src 'self' blob:",
    "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join("; ");
}
// the text pages and 404.html: no script at all
// (connect-src 'self': no script runs on these pages; it lets audit tools such as Lighthouse read robots.txt from the page)
const STATIC_CSP = "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
const cspMeta = (policy) => `  <meta http-equiv="Content-Security-Policy" content="${esc(policy)}">`;

// ------------------------------------------------------------------------------------------------ 404.html
function notFoundPage(base) {
  const fr = TEXT.fr, en = TEXT.en;
  const css = "body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fff6e3;color:#12162b;font:1.05rem/1.55 system-ui,sans-serif}"
    + "main{max-width:34rem;padding:2rem 1.25rem}h1{font-size:1.6rem;line-height:1.2;margin:0 0 .5rem}p{margin:.4rem 0 1rem}"
    + "a{color:#4a2fd0;font-weight:600}a:focus-visible{outline:3px solid #12162b;outline-offset:2px}hr{border:0;border-top:1px solid #d9cdb3;margin:1.75rem 0}";
  const out = [
    "<!doctype html>",
    '<html lang="fr">',
    "<head>",
    '  <meta charset="utf-8">',
    cspMeta(`default-src 'none'; style-src ${sha256(css)}; img-src ${new URL(base).origin}; connect-src 'self'; base-uri 'none'; form-action 'none'`),
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <meta name="robots" content="noindex">',
    `  <meta name="description" content="${esc(fr.notFoundText)}">`,
    `  <title>${esc(fr.notFoundTitle)}</title>`,
    `  <link rel="icon" href="${esc(base)}assets/favicon.svg" type="image/svg+xml">`,
    `  <style>${css}</style>`,
    "</head>",
    "<body>",
    "  <main>",
    `    <h1>${esc(fr.notFoundHeading)}</h1>`,
    `    <p>${esc(fr.notFoundText)}</p>`,
    `    <p><a href="${esc(base)}">${esc(fr.notFoundHome)}</a> · <a href="${esc(base + TEXT_PAGES.fr)}" hreflang="fr">${esc(fr.notFoundText2)}</a></p>`,
    "    <hr>",
    '    <div lang="en">',
    `      <h2>${esc(en.notFoundHeading)}</h2>`,
    `      <p>${esc(en.notFoundText)}</p>`,
    `      <p><a href="${esc(base)}">${esc(en.notFoundHome)}</a> · <a href="${esc(base + TEXT_PAGES.en)}" hreflang="en">${esc(en.notFoundText2)}</a></p>`,
    "    </div>",
    "  </main>",
    "</body>",
    "</html>"
  ];
  return out.join("\n") + "\n";
}

// ------------------------------------------------------------------------------------------------ robots.txt, sitemap.xml
const robots = (base) => `User-agent: *\nAllow: /\n\nSitemap: ${base}sitemap.xml\n`;
function sitemap(base) {
  const alt = [`    <xhtml:link rel="alternate" hreflang="fr" href="${base}${TEXT_PAGES.fr}"/>`, `    <xhtml:link rel="alternate" hreflang="en" href="${base}${TEXT_PAGES.en}"/>`];
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    "  <url>", `    <loc>${base}</loc>`, "  </url>",
    ...Object.values(TEXT_PAGES).flatMap((file) => ["  <url>", `    <loc>${base}${file}</loc>`, ...alt, "  </url>"]),
    "</urlset>"].join("\n") + "\n";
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
  w(cspMeta(STATIC_CSP));
  w('  <meta name="viewport" content="width=device-width, initial-scale=1">');
  w('  <meta name="color-scheme" content="light dark">');
  w(`  <title>${esc(T.docTitle)}</title>`);
  w(`  <meta name="description" content="${esc(T.description)}">`);
  w(`  <meta name="author" content="${esc(PROFILE.name)}">`);
  w(`  <link rel="canonical" href="${esc(base + TEXT_PAGES[lang])}">`);
  w(`  <link rel="alternate" hreflang="fr" href="${esc(base + TEXT_PAGES.fr)}">`);
  w(`  <link rel="alternate" hreflang="en" href="${esc(base + TEXT_PAGES.en)}">`);
  w(`  <link rel="alternate" hreflang="x-default" href="${esc(base + TEXT_PAGES.fr)}">`);
  // social cards in the page's language
  const image = `${base}assets/og-image.jpg`;
  w('  <meta property="og:type" content="website">');
  w(`  <meta property="og:site_name" content="${esc(PROFILE.name)} — Projects Store">`);
  w(`  <meta property="og:locale" content="${lang === "fr" ? "fr_FR" : "en_GB"}">`);
  w(`  <meta property="og:locale:alternate" content="${lang === "fr" ? "en_GB" : "fr_FR"}">`);
  w(`  <meta property="og:title" content="${esc(T.docTitle)}">`);
  w(`  <meta property="og:description" content="${esc(T.ogDescription)}">`);
  w(`  <meta property="og:url" content="${esc(base + TEXT_PAGES[lang])}">`);
  w(`  <meta property="og:image" content="${esc(image)}">`);
  w('  <meta property="og:image:type" content="image/jpeg">');
  w('  <meta property="og:image:width" content="1200">');
  w('  <meta property="og:image:height" content="630">');
  w(`  <meta property="og:image:alt" content="${esc(T.ogAlt)}">`);
  w('  <meta name="twitter:card" content="summary_large_image">');
  w(`  <meta name="twitter:title" content="${esc(T.docTitle)}">`);
  w(`  <meta name="twitter:description" content="${esc(T.ogDescription)}">`);
  w(`  <meta name="twitter:image" content="${esc(image)}">`);
  w(`  <meta name="twitter:image:alt" content="${esc(T.ogAlt)}">`);
  w('  <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">');
  w('  <link rel="stylesheet" href="assets/fonts/fonts.css">');
  w('  <link rel="stylesheet" href="styles/text.css">');
  w(jsonLd(data, lang, base));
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
  w(`        <li><a href="#privacy">${esc(T.privacy)}</a></li>`);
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
      if (has(p.goals)) w(`              ${fact(T.goals, esc(L(p.goals)))}`);
      if (has(p.role)) w(`              ${fact(tr("liner.role"), esc(L(p.role)))}`);
      const work = (p.work && (p.work[lang] || p.work.fr)) || [];
      if (work.length) w(`              ${fact(tr("liner.work"), `<ul>${work.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`)}`);
      const skills = (lang === "en" ? p.skillsEn : p.skills) || p.skills || [];
      if (skills.length) w(`              ${fact(tr("liner.skills"), tags(skills))}`);
      if ((p.tools || []).length) w(`              ${fact(tr("liner.tools"), tags(p.tools))}`);
      if ((p.collaborators || []).length) w(`              ${fact(tr("liner.collaborators"), esc(p.collaborators.join(", ")))}`);
      if (has(p.outcome)) w(`              ${fact(tr("liner.outcome"), esc(L(p.outcome)))}`);
      // (a relative path is a file shipped with the site, e.g. assets/docs/<file>.pdf)
      const usable = (u) => isHttp(u) || (typeof u === "string" && /^[\w.-][\w./-]*$/.test(u) && !u.includes(".."));
      const images = (p.images || []).filter((img) => img && usable(img.src));
      if (images.length) w(`              ${fact(tr("liner.documents"), `<ul>${images.map((img) => `<li>${link(img.src, L(img.alt) || L(p.title))}</li>`).join("")}</ul>`)}`);
      const links = [...(p.links || []), ...(p.documents || []), ...(p.videos || [])].filter((l) => l && usable(l.url));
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

  // ---- privacy (brief §22): what the site keeps, sends and loads
  w('      <section id="privacy" aria-labelledby="privacy-title">');
  w(`        <h2 id="privacy-title">${esc(T.privacy)}</h2>`);
  w("        <ul>");
  for (const item of T.privacyItems) w(`          <li>${esc(item)}</li>`);
  w("        </ul>");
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

// the module graph, flattened into modulepreload hints (index.html, between the PRELOAD markers). Without them the browser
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
  // (main.js imports app.js dynamically, to request the shop's images first: app.js and its graph are still boot-critical)
  const app = [...new Set([...(await moduleGraph("src/main.js")), ...(await moduleGraph("src/app.js"))])];
  const shop = (await moduleGraph("src/scene/world.js")).filter((f) => !app.includes(f));
  const list = (files) => files.map((f) => JSON.stringify(f)).join(", ");
  const manifest = JSON.parse(await readFile(path.join(root, "assets/shop/shop.json"), "utf8"));
  const glb = manifest.glbGzip ? `assets/shop/${manifest.glbGzip}` : null;
  return [
    "  <script>",
    "    // generated by scripts/sync-static.mjs (`npm run sync`): the ES module graph as modulepreload hints (docs/PERFORMANCE.md)",
    "    (function () {",
    `      var app = [${list(app)}];`,
    `      var shop = [${list(shop)}];`,
    "      var files = /[?&]mode=2d/.test(location.search) ? app : shop.slice(0, 1).concat(app, shop.slice(1));",
    "      // the baked shop's two small manifests first (src/scene/prefetch.js reads shop.json; greenery.js the paper decor's frame table): on",
    "      // HTTP/1.1, queued after the ~70 module hints, shop.json came in last. The shop's images are not preloaded here: prefetch.js",
    "      // requests them once three.js has arrived, so the scripts do not share the link with them (docs/PERFORMANCE.md)",
    "      var baked = files !== app && !/[?&]procedural/.test(location.search);",
    "      var fetchHint = function (href) { var d = document.createElement(\"link\"); d.rel = \"preload\"; d.as = \"fetch\"; d.crossOrigin = \"anonymous\"; d.href = href; document.head.appendChild(d); };",
    "      if (baked) { fetchHint(\"assets/shop/shop.json\"); fetchHint(\"assets/sprites/decor/decor.json\"); }",
    "      // phase 23: over HTTP/1.1 (six connections, the requests served in the order they were made) the shop's geometry is requested",
    "      // here, between the app's scripts and the 3D engine's: requested by prefetch.js once three.js was in, it came after all ~80 of",
    "      // them and the build waited for it. (The gzipped file needs DecompressionStream: shop.js. Over HTTP/2 the requests share one",
    "      // connection and the geometry would share the link with three.js: prefetch.js requests it once three.js is in.)",
    "      var nav = performance.getEntriesByType && performance.getEntriesByType(\"navigation\")[0];",
    glb ? `      var glb = baked && typeof DecompressionStream === "function" && /^http\\/1/.test(nav && nav.nextHopProtocol || "") ? ${JSON.stringify(glb)} : null;` : "      var glb = null;",
    "      for (var i = 0; i < files.length; i++) {",
    "        if (glb && files[i] === shop[1]) fetchHint(glb);",
    "        var l = document.createElement(\"link\"); l.rel = \"modulepreload\"; l.href = files[i]; document.head.appendChild(l);",
    "      }",    "    })();",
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
  const index = html.replace(/(<!-- STATIC:BEGIN -->\n)[\s\S]*?(\n  <!-- STATIC:END -->)/, `$1${staticBlock(data)}$2`)
    .replace(/(<!-- PRELOAD:BEGIN -->\n)[\s\S]*?(\n  <!-- PRELOAD:END -->)/, `$1${await preloadBlock()}$2`)
    .replace(/(<!-- LDJSON:BEGIN -->\n)[\s\S]*?(  <!-- LDJSON:END -->)/, `$1${jsonLd(data, "fr", base)}\n$2`);
  // (the policy last: it hashes the inline scripts as they will be served)
  files["index.html"] = index.replace(/(<!-- CSP:BEGIN -->\n)[\s\S]*?(  <!-- CSP:END -->)/, `$1${cspMeta(appCsp(index))}\n$2`);
  for (const [lang, file] of Object.entries(TEXT_PAGES)) files[file] = textPage(lang, data, base);
  files["404.html"] = notFoundPage(base);
  files["robots.txt"] = robots(base);
  files["sitemap.xml"] = sitemap(base);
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
