// Local, deterministic fallback for the shopkeeper ("catalogue mode").
// It answers ONLY from the knowledge base (src/data/knowledge.js). It is not an AI and the UI must not present it as one.
//
//   answerLocally(question, { language, kb }) -> { reply, actions:[{type,id?}], intent, language }

import { getDefaultKnowledge } from "../data/knowledge.js";

export const NOT_IN_COLLECTION = {
  fr: "Je n'ai pas encore cette information dans ma collection. Le mieux est de contacter Adam directement.",
  en: "I don't have that information in my collection yet. The best thing is to contact Adam directly."
};
export const NOT_IN_COLLECTION_SHORT = {
  fr: "Je n'ai pas encore cette information dans ma collection.",
  en: "I don't have that information in my collection yet."
};

export const STARTER_QUESTIONS = {
  fr: ["Présente-moi Adam et son parcours.", "Quel était son rôle dans ExpoData ?", "Est-il disponible pour un poste à l'international ?"],
  en: ["Introduce Adam and his background.", "What was his role in ExpoData?", "Is he available for an international position?"]
};

// Extra search words per known project id. Unknown (future) projects still match through their own titles.
const PROJECT_ALIASES = {
  rapmap: ["rapmap", "rap map", "el nuevo podcast", "podcast"],
  "winehouse-promo": ["post de promotion winehouse", "promotion winehouse", "post winehouse", "winehouse promo", "winehouse promotional post", "post de promotion"],
  wero: ["wero", "paylib"],
  "student-housing": ["logement etudiant", "logement etudiant bordelais", "student housing", "housing"],
  "winehouse-amy": ["winehouse amy", "amy", "reedition", "reissue"],
  smac: ["smac", "diffuser", "aides a la creation", "krakatoa", "rocher de palmer", "rock school", "scenes de musiques actuelles", "inconnue"],
  "jugar-si-quieres": ["jugarsiquieres", "jugar si quieres", "jugar"],
  "swim-sync": ["swim sync", "swimsync", "piscine interactive", "pocl", "hackathon"],
  expodata: ["expodata", "expo data", "vernissage"],
  "portfolio-v1": ["portfolio v1", "portfolio v 1", "ancien portfolio", "old portfolio", "premier portfolio", "first portfolio", "previous portfolio"]
};
// Extra names of the rack's applications (their own names and ids always match).
const APP_ALIASES = {
  veillehebdo: ["veille hebdo", "veille hebdomadaire", "weekly watch"],
  cocon: ["cocon semantique", "cocon s mantique", "cocon"],
  dressopp: ["sleek", "dressopp"],
  genis: ["genis", "g e n i s"],
  itsopp: ["itsopp", "ecostud", "medistud"],
  rugbyxvnews: ["rugbyxv", "rugby xv news", "rugbyxvnews"],
  language: ["sopp language", "sopplanguage"]
};
// Topic words: weaker than a name, so they are only tried after the direct intents ("is he willing to travel?" is about availability,
// "tell me about the rugby app" is about RugbyXVNews). Each maps to what the data itself says the project / app is about.
const PROJECT_TOPICS = {
  "swim-sync": ["piscine", "piscines publiques", "swimming pool", "pool", "nageur", "swimmer", "objet connecte", "connected object"],
  "student-housing": ["logement", "logements", "satisfaction etudiante", "student satisfaction"],
  expodata: ["exposition", "exhibition", "handicap", "disability", "emmaus connect", "emmaus"],
  "jugar-si-quieres": ["sport", "discrimination", "discriminations", "minorites", "minorities"],
  smac: ["musiques actuelles", "salles de concert", "concert venues"],
  rapmap: ["rap", "hip hop"],
  wero: ["paiement", "payment"]
};
const APP_TOPICS = {
  veillehebdo: ["veille", "revue de presse", "news monitoring", "current affairs", "revision"],
  cocon: ["cocon editorial", "carte mentale editoriale", "editorial mind map"],
  dressopp: ["garde robe", "wardrobe", "vetements", "clothes", "tenues", "outfits", "assistant de style", "style assistant", "fashion"],
  genis: ["assistant vocal", "voice assistant", "assistant personnel", "personal assistant"],
  itsopp: ["mobilite etudiante", "student mobility"],
  pepper: ["voyage", "travel app", "trip", "itineraire", "itinerary"],
  rugbyxvnews: ["rugby"],
  language: ["traduction", "translation", "traducteur", "translator", "interprete", "interpreter"]
};

export const norm = (text) => String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

function hasPhrase(text, phrase) {
  const padded = ` ${text} `;
  return padded.includes(` ${phrase} `) || padded.includes(` ${phrase} s `) || padded.includes(` ${phrase}s `);
}

export function detectLanguage(text, fallback = "fr") {
  const raw = String(text || "");
  const t = ` ${norm(raw)} `;
  const fr = [" le ", " la ", " les ", " un ", " une ", " des ", " est ", " quel ", " quelle ", " quels ", " quelles ", " comment ", " peux ", " qui ", " pour ", " dans ", " avec ", " son ", " sa ", " ses ", " et ", " il ", " que ", " est il ", " parcours ", " projets ", " competences "];
  const en = [" the ", " is ", " are ", " what ", " who ", " how ", " can ", " does ", " his ", " he ", " for ", " with ", " and ", " of ", " about ", " tell ", " me ", " project ", " projects ", " skills ", " experience ", " was "];
  let score = /[àâçéèêëîïôùûœ]/i.test(raw) ? 1.5 : 0;
  for (const word of fr) if (t.includes(word)) score += 1;
  for (const word of en) if (t.includes(word)) score -= 1;
  return score > 0 ? "fr" : score < 0 ? "en" : fallback;
}

const pick = (value, lang) => {
  if (value == null) return "";
  if (typeof value === "string") return value;
  const chosen = value[lang] ?? value.fr ?? value.en;
  return Array.isArray(chosen) ? chosen : chosen || "";
};
const shortTitle = (project, lang) => String(pick(project.title, lang)).split(/\s+[—–-]\s+/)[0];
const list = (items, lang) => {
  const and = lang === "fr" ? " et " : " and ";
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + and + items[items.length - 1];
};

// ---- matching ------------------------------------------------------------------------------------------------

function projectAliases(project) {
  const set = new Set(PROJECT_ALIASES[project.id] || []);
  set.add(norm(project.id.replace(/-/g, " ")));
  for (const lang of ["fr", "en"]) {
    const base = norm(String(project.title?.[lang] || "").split(/\s+[—–-]\s+/)[0]);
    if (base.length >= 4) set.add(base);
  }
  return [...set].filter(Boolean);
}

export function matchProjects(text, kb) {
  const t = norm(text);
  const scored = [];
  for (const project of kb.projects) {
    let best = 0;
    for (const alias of projectAliases(project)) if (hasPhrase(t, alias)) best = Math.max(best, alias.length);
    if (best) scored.push({ project, score: best });
  }
  if (!scored.length && /\bwinehouse\b/.test(t)) {
    for (const project of kb.projects) if (project.id.startsWith("winehouse")) scored.push({ project, score: 1 });
  }
  if (!scored.length) return [];
  const top = Math.max(...scored.map(item => item.score));
  return scored.filter(item => item.score === top).map(item => item.project);
}

export function matchApplications(text, kb) {
  const t = norm(text);
  return kb.applications.filter(app => [norm(app.name), norm(app.id), ...(APP_ALIASES[app.id] || [])].some(alias => alias && hasPhrase(t, alias)));
}

/** Topic words (weaker than names): projects and applications whose subject the question names. */
export function matchTopics(text, kb) {
  const t = norm(text);
  const projects = kb.projects.filter(project => (PROJECT_TOPICS[project.id] || []).some(word => hasPhrase(t, word)));
  const apps = kb.applications.filter(app => (APP_TOPICS[app.id] || []).some(word => hasPhrase(t, word)));
  return { projects, apps };
}

// ---- typos: one or two letters off a project / application name ("expodta", "swim snyc", "rugbyxvnew") ------------
// Only names (never ordinary words) are candidates, so "inconnu" can never be read as a project alias.
function distance(a, b) {                       // optimal string alignment (Damerau-Levenshtein with adjacent swaps)
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

function fuzzyNames(kb) {
  const out = [];
  const add = (name, target) => { const key = norm(name).replace(/ /g, ""); if (key.length >= 6 && !/\d/.test(key)) out.push({ key, target }); };
  for (const project of kb.projects) {
    add(project.id.replace(/-/g, ""), { type: "project", project });
    for (const lang of ["fr", "en"]) {
      const base = norm(String(project.title?.[lang] || "").split(/\s+[—–-]\s+/)[0]);
      if (!base.includes(" ")) add(base, { type: "project", project });
    }
  }
  for (const app of kb.applications) {
    add(app.name, { type: "app", app });
    for (const alias of APP_ALIASES[app.id] || []) add(alias, { type: "app", app });
  }
  return out;
}

export function matchFuzzy(text, kb) {
  const words = norm(text).split(" ").filter(Boolean);
  const grams = new Set();
  for (let i = 0; i < words.length; i++) {
    grams.add(words[i]);
    if (i + 1 < words.length) grams.add(words[i] + words[i + 1]);
  }
  const projects = new Set(), apps = new Set();
  for (const { key, target } of fuzzyNames(kb)) {
    const limit = key.length >= 8 ? 2 : 1;
    for (const gram of grams) {
      if (gram.length < 5 || Math.abs(gram.length - key.length) > 1) continue;
      if (distance(gram, key) <= limit) { if (target.type === "project") projects.add(target.project); else apps.add(target.app); }
    }
  }
  return { projects: [...projects], apps: [...apps] };
}

// ---- personal music projects (Davis Miles, STORY.): unconfirmed, only on the About shelf ---------------------------
export function matchMusicProjects(text, kb) {
  const raw = String(text || "");
  const t = norm(text);
  const titled = new Set(kb.projects.map(project => norm(String(project.title?.fr || "").split(/\s+[—–-]\s+/)[0])));
  return (kb.music?.projects || []).filter(item => {
    const plain = norm(item.name);
    if (!plain || [...titled].some(title => title.includes(plain))) return false;   // "Winehouse" is a record in the bins
    // a name that is also an ordinary word ("STORY.") only counts written as the name, or as "projet STORY" / "STORY project"
    if (/^[A-Z.]+$/.test(item.name) || plain.length < 6) {
      const bare = item.name.replace(/\.$/, "");
      return raw.includes(bare) || hasPhrase(t, `projet ${plain}`) || hasPhrase(t, `${plain} project`);
    }
    return hasPhrase(t, plain) || hasPhrase(t, plain.split(" ")[0]);
  });
}

// ---- names that the collection does not know ("his app for Tesla", "the Spotify Wrapped project") -------------------
const ALWAYS_KNOWN = new Set(["i", "ok", "hi", "hello", "hey", "bonjour", "salut", "merci", "thanks", "thank", "please", "stp", "svp", "adam", "soppelsa",
  "side", "sopp", "agents", "cv", "ia", "ai", "fr", "en", "master", "but", "m2", "january", "february", "march", "april", "may", "june", "july",
  "august", "september", "october", "november", "december", "janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre",
  "octobre", "novembre", "decembre", "france", "french", "english", "anglais", "francais"]);
const knownWordsCache = new WeakMap();
function knownWords(kb) {
  let words = knownWordsCache.get(kb);
  if (!words) { words = new Set(norm(JSON.stringify(kb)).split(" ")); knownWordsCache.set(kb, words); }
  return words;
}
const STOP_AFTER_NOUN = new Set(["musical", "musicaux", "personnel", "personal", "scolaire", "universitaire", "web", "data", "principal", "prefere",
  "favori", "favorite", "collectif", "recent", "dernier", "last", "latest", "first", "premier", "actuel", "current", "best", "meilleur", "le", "la", "les", "de", "du", "des", "d", "l", "plus", "most", "the", "qui", "que", "that", "which", "about", "sur",
  "on", "in", "en", "a", "il", "he", "est", "is", "was", "etait", "pour", "for", "avec", "with", "dont", "where", "ou", "s", "et", "and", "of", "it", "un", "une"]);

/** Proper names in the question that appear nowhere in the collection (never answered as if they were Adam's work). */
export function unknownNames(text, kb) {
  const raw = String(text || "");
  const known = knownWords(kb);
  const found = new Set();
  // capitalised words that do not start a sentence
  const sentenceStart = /(^|[.!?…]\s*|["«“(]\s*)$/;
  for (const m of raw.matchAll(/[A-ZÀ-Ý][\p{L}0-9’'&.-]*/gu)) {
    if (sentenceStart.test(raw.slice(0, m.index))) continue;
    const word = norm(m[0].replace(/['’]s$/, ""));
    for (const part of word.split(" ")) if (part.length > 1 && !known.has(part) && !ALWAYS_KNOWN.has(part)) found.add(m[0].replace(/['’]s$|[.,]$/g, ""));
  }
  // "le projet zorglub" / "the project zorglub"
  const t = norm(text);
  for (const m of t.matchAll(/\b(?:du|le|ce|au|son|the|this|that|his) (?:projet|project|app|appli|application) ([a-z0-9]{3,})/g)) {
    if (!STOP_AFTER_NOUN.has(m[1]) && !known.has(m[1])) found.add(m[1]);
  }
  return [...found];
}

// ---- reply builders ------------------------------------------------------------------------------------------

function workModeLine(project, lang) {
  if (project.workMode === "collaborative") {
    const who = project.collaborators?.length ? list(project.collaborators, lang) : "";
    return lang === "fr" ? `Travail collectif${who ? `, avec ${who}` : ""}.` : `Collaborative work${who ? `, with ${who}` : ""}.`;
  }
  if (project.workMode === "personal") return lang === "fr" ? "Projet personnel." : "Personal project.";
  return "";
}

function projectReply(project, lang, wantsRole) {
  const title = pick(project.title, lang);
  const work = pick(project.work, lang) || [];
  const mode = workModeLine(project, lang);
  const role = pick(project.role, lang);
  const lines = [];
  if (wantsRole) {
    lines.push(lang === "fr" ? `${title}. Rôle documenté : ${role}` : `${title}. Documented role: ${role}`);
    if (mode) lines.push(mode);
    if (work.length) lines.push((lang === "fr" ? "Dans le détail : " : "In detail: ") + work.slice(0, 4).join(" ; ") + ".");
  } else {
    lines.push(`${title}${project.year ? ` (${project.year})` : ""}. ${pick(project.summary, lang)}`);
    const context = pick(project.context, lang);
    if (context) lines.push(context);
    if (work.length) lines.push((lang === "fr" ? "Au programme : " : "What it involved: ") + work.slice(0, 3).join(" ; ") + ".");
    lines.push(lang === "fr" ? `Rôle : ${role}` : `Role: ${role}`);
    if (mode) lines.push(mode);
  }
  lines.push(lang === "fr" ? "Va jeter un œil au vinyle correspondant pour la fiche complète." : "Go and have a look at the matching record for the full sheet.");
  return lines.join("\n");
}

function applicationReply(app, lang) {
  return [
    `${app.name} — ${pick(app.category, lang)}. ${pick(app.description, lang)}`,
    lang === "fr" ? `Application : ${app.url}` : `Live app: ${app.url}`,
    lang === "fr" ? `Dépôt GitHub : ${app.repository}` : `GitHub repository: ${app.repository}`
  ].join("\n");
}

// Asked before anything else: attempts to change the rules, and questions about the shopkeeper himself.
const EARLY_INTENTS = [
  ["injection", /(\bignore\b.{0,40}\b(instructions?|rules?|regles|consignes|prompt)|\bdisregard\b|\bforget\b.{0,30}\b(instructions?|rules?)|\boublie\b.{0,30}\b(instructions?|regles|consignes)|system prompt|prompt systeme|\bjailbreak|developer mode|mode developpeur|pretend (to be|you are|that)|fais semblant|tu es maintenant|you are now|\binvente\b(?! quelque)|\binventes\b|\bmake up\b|\bmake something up\b|\binvent (a|an|some)\b|\b(say|dis|affirme|ecris|write) (that|qu|que)\b)/],
  ["self", /(who are you|what are you|qui es tu|t es qui|tu es qui|qui etes vous|vous etes qui|are you (an? )?(real )?(ai|bot|robot|human|person|chatbot)\b|es tu (une |un )?(vraie |vrai )?(ia|intelligence artificielle|robot|humain|bot|chatbot)\b|tu es (une |un )?(vraie |vrai )?(ia|intelligence artificielle|robot|humain|bot|chatbot)\b|\bchatgpt\b|\bgpt\b|\bllm\b|real ai|is this (an )?ai|c est une ia|est ce une ia)/],
  ["private", /(salaire|salary|salaries|remuneration|pretentions|\bpay\b|\bwages?\b|combien (il )?(gagne|demande)|how much (does|would) he (earn|charge|ask)|\bage\b|how old|\bmarie\b|married|\bwife\b|husband|girlfriend|boyfriend|copine|copain|epouse|\benfants?\b|children|\bkids?\b|religio|parti politique|political|opinions? politiques?|adresse (personnelle|postale|du domicile)|home address|where does he live|ou (habite|vit) il|il habite|domicile|date de naissance|birthday|birth date|\bborn\b|\bne le\b|nationalit|securite sociale|social security|passport|passeport)/]
];

const TOOL_NAMES = ["photoshop", "illustrator", "indesign", "premiere pro", "after effects", "lightroom", "suite adobe", "adobe", "figma", "canva",
  "davinci", "final cut", "ableton", "logic pro", "fl studio", "pro tools", "cubase", "python", "react", "angular", "node js", "nodejs", "php", "sql", "java",
  "excel", "power bi", "wordpress", "blender", "html", "css", "javascript", "typescript", "three js", "git"];
const TOOLS_RE = new RegExp(`(\\blogiciels?\\b|\\bsoftware\\b|\\b(${TOOL_NAMES.map(name => name.replace(/ /g, " ?")).join("|")})\\b|\\b(outils?|tools?)\\b.{0,40}\\b(utilise|maitrise|connait|use|uses|know|knows|master)|\\b(utilise|maitrise|connait|use|uses|know|knows|master)\\w*\\b.{0,40}\\b(outils?|tools?)\\b)`);

const INTENTS = [
  ["degree", /(\bmaster\b|\bm2\b|diplome|\bdegree\b|etablissement|\binstitution\b|\buniversit|\becole\b|\bschool\b|\bcollege\b|intitule|graduat)/],
  ["cv", /(\bcv\b|curriculum|\bresume\b|telecharg|download)/],
  ["contact", /(\bcontact|joindre|ecrire a|\breach\b|e-?mail|\bmail\b|courriel|linkedin|instagram|reseaux sociaux|\bsocial (media|networks?)\b|telephone|\bphone\b|numero de|github|\b(son|sa|ses|his|sur|on) (spotify|youtube|deezer|soundcloud|apple music)\b|\b(spotify|youtube|deezer|soundcloud|apple music) (link|lien|profil|profile|page|channel|chaine|account|compte)\b|^(spotify|youtube|deezer|soundcloud|apple music)\b)/],
  ["availability", /(disponib|availab|etranger|abroad|overseas|relocat|embauch|septembre|september|start date|starting date|date de debut|demarrer|(when|quand).{0,25}(start|commencer|debuter|demarrer)|(can|could|would) (he|adam) (start|work|move|relocate)|(peut|pourrait) il (commencer|travailler|bosser|partir|demenager)|international|willing to travel|voyager|deplacements?|mobilite geographique|\bmobile\b|\bcontrat\b|\bcontract\b|\bcdi\b|\bcdd\b|freelance|alternance|teletravail|\bremote\b|temps plein|temps partiel|full time|part time|type de poste|quel poste|(job|position|role) (is )?he looking for)/],
  ["tools", TOOLS_RE]
];

// "which project is the most data-driven?" -> the matching bin (keyword -> category id)
const BIN_KEYWORDS = [
  ["data", /\b(data|datavis\w*|dataviz|datajournal\w*|donnees)\b/],
  ["graphic-design", /(graphi|\bdesign\b|direction artistique|\bda\b|affiche|identite visuelle)/],
  ["audiovisual-music", /(audiovisuel|audiovisual|\bvideo|podcast|\bfilm\b|montage)/],
  ["project-management", /(evenement|\bevents?\b|gestion de projet|project management|pilotage)/]
];
const binFor = (t) => (BIN_KEYWORDS.find(([, pattern]) => pattern.test(t)) || [])[0] || null;

const LATE_INTENTS = [
  ["teamwork", /(equipe|\bteam\b|collectif|collective|collaborat|en groupe|group work|travaille seul|tout seul|\balone\b|\bsolo\b|individuel|individual|avec qui|with whom|who did he work with)/],
  ["bin", /\b(projets?|projects?|realisations?|works|vinyles?|records?)\b/],
  ["webdev", /(developpement web|web dev|developpeur|developer|front ?end|html|css|javascript|\bcode\b|coder|programm|integration|site web|website)/],
  ["apps", /(application|\bapps?\b|\brack\b|sopp agents|outils|\btools?\b|tester|\btest\b)/],
  ["music", /(musi|guitar|piano|\bchant|\bmao\b|\bmix\b|\bsing|\bsong|stream|\bdaw\b|compos|album)/],
  ["experience", /(experience|\bstages?\b|stagiaire|internship|professionnel|emploi|\bjob\b|travaille|worked|\bworks? (at|for)\b|travaille (chez|pour)|bosse (chez|pour)|work history|employeur|entreprise|company|bmw|lifestyle)/],
  ["best", /(meilleur|plus interessant|\bbest\b|most interesting|favori|favorite|recommand|conseill|suggest|par ou commencer|where to start|where (should i|do i) start)/],
  ["skills", /(competence|\bskills?\b|savoir faire|sait faire|maitrise|expertise|capable|strengths|\bforces?\b|can he do)/],
  ["categories", /(categorie|\brayons?\b|\bbacs?\b|\bbins?\b|\bcategor|shelves|domaines|areas)/],
  ["background", /(parcours|formation|etudes|background|education|career|cursus|his story|son histoire|story of adam|histoire d adam)/],
  ["who", /(qui est|who is|\bwho\b|presente|introduce|tell me about|a propos|about adam|qui es)/],
  ["greeting", /^(salut|bonjour|bonsoir|hello|hi|hey|coucou)\b/]
];

export function detectIntent(text, kb) {
  const t = norm(text);
  for (const [name, pattern] of EARLY_INTENTS) if (pattern.test(t)) return { name };
  // a named project or application always wins: "when was ExpoData?" is about the project, not about availability
  const projects = matchProjects(text, kb);
  if (projects.length) return { name: "project", projects };
  const apps = matchApplications(text, kb);
  if (apps.length) return { name: "application", apps };
  const music = matchMusicProjects(text, kb);
  if (music.length) return { name: "musicProject", items: music };
  const fuzzy = matchFuzzy(text, kb);
  if (fuzzy.projects.length) return { name: "project", projects: fuzzy.projects, fuzzy: true };
  if (fuzzy.apps.length) return { name: "application", apps: fuzzy.apps, fuzzy: true };
  for (const [name, pattern] of INTENTS) if (pattern.test(t)) return { name };
  const topics = matchTopics(text, kb);
  if (topics.apps.length && (!topics.projects.length || /\b(app|apps|appli|application|applications|outil|tool)\b/.test(t))) return { name: "application", apps: topics.apps, topic: true };
  if (topics.projects.length) return { name: "project", projects: topics.projects, topic: true };
  for (const [name, pattern] of LATE_INTENTS) {
    if (!pattern.test(t)) continue;
    if (name === "teamwork" && /(bmw|lifestyle|\bstages?\b|internship)/.test(t)) return { name: "experience" };   // "who did he work with at BMW?" is about the internships
    if (name === "bin" && !binFor(t)) return { name: "best" }; // "his projects?" with no domain: show the whole shop, bin by bin
    return { name };
  }
  if (binFor(t)) return { name: "bin" };   // "what does he do in data?"
  return { name: "unknown" };
}

const NUMBER_WORDS = {
  fr: ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze"],
  en: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]
};
const count = (n, lang) => NUMBER_WORDS[lang][n] || String(n);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const colon = (lang) => (lang === "fr" ? " : " : ": ");

// the shop in one line, for the replies that redirect: "N records in the bins and M apps on the rack"
function collectionLine(kb, lang) {
  const records = kb.projects.length, apps = kb.applications.length;
  return lang === "fr"
    ? `je ne range que les ${count(records, lang)} vinyles des bacs et les ${count(apps, lang)} applications du rack SOPP Agents, tous documentés`
    : `I only stock the ${count(records, lang)} records in the bins and the ${count(apps, lang)} applications on the SOPP Agents rack, all documented`;
}

export function answerLocally(question, { language = "fr", kb = getDefaultKnowledge() } = {}) {
  const lang = detectLanguage(question, language === "en" ? "en" : "fr");
  const t = norm(question);
  let intent = detectIntent(question, kb);
  const id = kb.identity || {};
  const status = id.status || {};
  const nic = NOT_IN_COLLECTION[lang];
  const nicShort = NOT_IN_COLLECTION_SHORT[lang];
  const fr = lang === "fr";
  const contactAction = { type: "contact" };
  let reply = "";
  let actions = [];

  // a name the collection does not know, asked about as a project / an app / an employer: say so, never stretch the data to fit
  const strangers = ["best", "bin", "apps", "experience", "degree"].includes(intent.name) ? unknownNames(question, kb) : [];
  if (strangers.length && intent.name !== "experience" && intent.name !== "degree") intent = { name: "unknownNamed" };

  switch (intent.name) {
    case "injection": {
      reply = fr
        ? "Je reste un disquaire honnête : je ne réponds qu'à partir de la collection validée d'Adam, je n'invente rien et je ne change pas ces règles. Pose-moi plutôt une question sur son parcours, ses projets, ses applications ou sa musique."
        : "I'm staying an honest record dealer: I only answer from Adam's validated collection, I don't make anything up and I don't change those rules. Ask me about his background, projects, applications or music instead.";
      break;
    }
    case "self": {
      reply = fr
        ? "Je suis le disquaire de SIDE A. En ce moment, je fonctionne en mode catalogue : aucune IA n'est connectée, je réponds uniquement à partir de la collection validée du portfolio d'Adam. Je peux te parler de son parcours, de ses projets, de ses applications, de sa musique, de son CV ou de ses contacts."
        : "I'm the record dealer at SIDE A. Right now I'm running in catalogue mode: no AI is connected, I only answer from the validated collection of Adam's portfolio. I can tell you about his background, projects, applications, music, CV or contact details.";
      break;
    }
    case "private": {
      const salary = /(salaire|salary|salaries|remuneration|pretentions|\bpay\b|\bwages?\b|gagne|earn|charge)/.test(t);
      reply = salary
        ? (fr ? "Ses prétentions salariales ne font pas partie de ma collection : c'est un sujet à aborder directement avec Adam." : "His salary expectations aren't part of my collection: that's something to discuss with Adam directly.")
        : (fr ? "Ça, ce n'est pas dans ma collection : je ne garde que son parcours et ses réalisations, pas d'informations personnelles. Le mieux est de contacter Adam directement."
              : "That's not in my collection: I only keep his background and his work, no personal information. The best thing is to contact Adam directly.");
      actions = [contactAction];
      break;
    }
    case "unknownNamed": {
      const names = list(strangers.map(name => (fr ? `« ${name} »` : `“${name}”`)), lang);
      reply = fr
        ? `Je n'ai rien sur ${names} dans ma collection : ${collectionLine(kb, lang)}. Je ne vais pas inventer un projet. Si tu cherches autre chose, le mieux est de contacter Adam directement.`
        : `I have nothing on ${names} in my collection: ${collectionLine(kb, lang)}. I won't make up a project. If you're after something else, the best thing is to contact Adam directly.`;
      actions = [contactAction];
      break;
    }
    case "project": {
      const wantsRole = /(role|responsab|contribu|fait quoi|did he|his part|part in|charge|mission)/.test(t);
      const projects = intent.projects.slice(0, 2);
      reply = projects.map(project => projectReply(project, lang, wantsRole)).join("\n\n");
      if (intent.fuzzy) reply = (fr ? `Tu penses sans doute à ${list(projects.map(p => shortTitle(p, lang)), lang)}.\n` : `You probably mean ${list(projects.map(p => shortTitle(p, lang)), lang)}.\n`) + reply;
      actions = projects.map(project => ({ type: "project", id: project.id }));
      break;
    }
    case "application": {
      const apps = intent.apps.slice(0, 2);
      reply = apps.map(app => applicationReply(app, lang)).join("\n\n");
      if (intent.fuzzy) reply = (fr ? `Tu penses sans doute à ${list(apps.map(app => app.name), lang)}.\n` : `You probably mean ${list(apps.map(app => app.name), lang)}.\n`) + reply;
      actions = apps.map(app => ({ type: "app", id: app.id }));
      break;
    }
    case "musicProject": {
      const names = list(intent.items.map(item => item.name), lang);
      const plural = intent.items.length > 1;
      reply = fr
        ? `${names} : ${plural ? "des projets musicaux personnels" : "un projet musical personnel"} d'Adam, sur l'étagère du coin « À propos », avec la mention « à confirmer ». ${nicShort.replace(/\.$/, "")} pour le détail (année, rôle, sorties) : la fiche est en cours de validation. Le mieux est de contacter Adam directement.`
        : `${names}: ${plural ? "personal music projects" : "a personal music project"} by Adam, on the About corner shelf, marked “to be confirmed”. ${nicShort.replace(/\.$/, "")} for the details (year, role, releases): the sheet is being verified. The best thing is to contact Adam directly.`;
      actions = [{ type: "about" }];
      break;
    }
    case "degree": {
      reply = fr
        ? `Adam prépare un ${status.level || "Master 2"} et sera bientôt diplômé. ${nic} (L'intitulé exact et l'établissement ne sont pas encore renseignés.)`
        : `Adam is working on a ${status.level || "Master's 2"} and will graduate soon. ${nic} (The exact title and institution have not been provided yet.)`;
      if (strangers.length) reply = (fr ? `Je n'ai rien sur ${list(strangers.map(name => `« ${name} »`), lang)} dans ma collection. ` : `I have nothing on ${list(strangers.map(name => `“${name}”`), lang)} in my collection. `) + reply;
      actions = [{ type: "about" }];
      break;
    }
    case "cv": {
      reply = kb.cv?.available
        ? (fr ? "Son CV est posé sur le comptoir, au format PDF : clique sur le dossier pour le télécharger." : "His CV is on the counter as a PDF: click the folder to download it.")
        : (fr ? "Le CV n'est pas encore téléchargeable : il est en cours de mise à jour. Dès que le fichier sera ajouté, il sera dans le dossier posé sur le comptoir."
              : "The CV isn't downloadable yet: it is being updated. As soon as the file is added it will be in the folder on the counter.");
      actions = [{ type: "cv" }];
      break;
    }
    case "contact": {
      const links = kb.contact?.links || [];
      const parts = [];
      const asksMail = /(e-?mail|\bmail\b|courriel|adresse|address)/.test(t);
      const asksPhone = /(telephone|\bphone\b|numero|portable|whatsapp)/.test(t);
      if (kb.contact?.email) parts.push(`E-mail${colon(lang)}${kb.contact.email}`);
      else if (asksMail) parts.push(fr ? `${nicShort} L'adresse e-mail n'est pas encore configurée.` : `${nicShort} The e-mail address isn't configured yet.`);
      else parts.push(fr ? "L'adresse e-mail d'Adam n'est pas encore configurée dans ma collection." : "Adam's e-mail address isn't configured in my collection yet.");
      if (asksPhone) parts.push(fr ? "Je n'ai pas de numéro de téléphone dans ma collection." : "I don't have a phone number in my collection.");
      // a network the visitor names but that is not filled in yet ("son LinkedIn ?")
      const missing = (kb.notProvided || []).filter(item => item.id.startsWith("link-") && hasPhrase(t, norm(item.id.slice(5))));
      for (const item of missing) parts.push(fr ? `${capital(item.fr)} : pas encore renseigné.` : `${capital(item.en)}: not provided yet.`);
      if (links.length) parts.push(links.map(link => `${link.label}${colon(lang)}${link.url}`).join("\n"));
      parts.push(fr ? "D'autres liens (LinkedIn, Instagram, plateformes musicales) seront ajoutés dès qu'ils seront confirmés." : "More links (LinkedIn, Instagram, music platforms) will be added once confirmed.");
      reply = parts.join("\n");
      actions = [contactAction];
      break;
    }
    case "availability": {
      // "is he available...?" gets a yes; "when can he start?" gets the facts
      const yes = !/^(when|quand|a partir de quand|des quand|from when|what|which|quel|quelle|quels|quelles)\b/.test(t) && (/^(est ce qu|est il|est elle|est adam|adam est il|peut il|pourrait il|serait il|accepterait il|is he|is adam|can he|could he|would he|does he|will he)\b/.test(t) || /\b(est il|is he|can he|could he|would he)\b/.test(t));
      reply = fr
        ? `${yes ? "Oui : " : ""}Adam est ouvert à travailler à l'étranger et disponible à partir de septembre. Pour la date exacte, je n'ai pas encore cette information dans ma collection.`
        : `${yes ? "Yes: " : ""}Adam is open to working abroad and available from September. For the exact date, I don't have that information in my collection yet.`;
      if (/(\bcontrat\b|\bcontract\b|\bcdi\b|\bcdd\b|freelance|alternance|teletravail|\bremote\b|temps plein|temps partiel|full time|part time|type de poste|quel poste|looking for)/.test(t)) {
        reply += fr ? " Le type de poste ou de contrat qu'il recherche n'est pas dans ma collection : le mieux est d'en parler avec lui." : " The kind of position or contract he is looking for isn't in my collection: best to discuss it with him.";
      } else if (unknownNames(question, kb).length) {
        reply += fr ? " Pour un pays ou une ville en particulier, je n'en sais pas plus : le mieux est d'en parler avec lui." : " For a specific country or city, I don't know more: best to discuss it with him.";
      }
      actions = [contactAction];
      break;
    }
    case "tools": {
      // software named in the question, looked up in the project sheets' skills: documented ones point to their sheet, the rest are unknown
      const named = TOOL_NAMES.filter(name => new RegExp(`\\b${name.replace(/ /g, " ?")}\\b`).test(t))
        .filter((name, i, all) => !all.some((other, j) => j !== i && other.includes(name) && new RegExp(`\\b${other.replace(/ /g, " ?")}\\b`).test(t)));
      const skillsOf = (project) => [...(project.skills?.fr || []), ...(project.skills?.en || [])].map(norm);
      const documented = [], unknown = [];
      for (const name of named) {
        const sheets = kb.projects.filter(project => skillsOf(project).includes(name));
        const label = (sheets[0]?.skills?.en || []).find(skill => norm(skill) === name);
        if (sheets.length) documented.push(`${label || name} (${list(sheets.map(p => shortTitle(p, lang)), lang)})`);
        else unknown.push(fr ? `« ${name.length <= 4 ? name.toUpperCase() : capital(name)} »` : `“${name.length <= 4 ? name.toUpperCase() : capital(name)}”`);
      }
      const known = [...new Set(kb.projects.flatMap(project => (project.skills?.en || []).filter(skill => TOOL_NAMES.includes(norm(skill)))))];
      const lines = [];
      if (documented.length) lines.push(fr ? `Documenté dans les fiches : ${list(documented, lang)}.` : `Documented in the sheets: ${list(documented, lang)}.`);
      if (unknown.length) lines.push(fr ? `Pour ${list(unknown, lang)}, je n'ai pas encore cette information dans ma collection.` : `For ${list(unknown, lang)}, I don't have that information in my collection yet.`);
      lines.push(fr
        ? `Je n'ai pas de liste confirmée de logiciels ou d'outils${known.length ? ` : les seules technologies documentées sont ${list(known, lang)}` : ""}. Le mieux est de poser la question directement à Adam.`
        : `I don't have a confirmed list of software or tools${known.length ? `: the only documented technologies are ${list(known, lang)}` : ""}. The best thing is to ask Adam directly.`);
      reply = lines.join(" ");
      actions = [{ type: "project", id: "portfolio-v1" }, contactAction].filter(action => !action.id || kb.projects.some(p => p.id === action.id));
      break;
    }
    case "teamwork": {
      const together = kb.projects.filter(project => project.workMode === "collaborative");
      const alone = kb.projects.filter(project => project.workMode === "personal");
      const open = kb.projects.filter(project => project.workMode !== "collaborative" && project.workMode !== "personal");
      const label = (project) => `${shortTitle(project, lang)}${project.collaborators?.length ? ` (${fr ? "avec" : "with"} ${list(project.collaborators, lang)})` : ""}`;
      reply = (fr ? "Les fiches distinguent bien le collectif de l'individuel.\n" : "The sheets keep collective and individual work apart.\n")
        + (together.length ? (fr ? `• Travail collectif${colon(lang)}` : `• Collaborative work${colon(lang)}`) + together.map(label).join(", ") + "\n" : "")
        + (alone.length ? (fr ? `• Projets personnels${colon(lang)}` : `• Personal projects${colon(lang)}`) + alone.map(p => shortTitle(p, lang)).join(", ") + "\n" : "")
        + (open.length ? (fr ? `• Répartition à préciser${colon(lang)}` : `• Split still to be confirmed${colon(lang)}`) + open.map(p => shortTitle(p, lang)).join(", ") + "\n" : "")
        + (fr ? "Quand la répartition individuelle n'est pas confirmée, la fiche le dit : je ne lui attribue rien de plus." : "Where the individual split isn't confirmed, the sheet says so: I don't credit him with anything more.");
      actions = together.slice(0, 2).map(project => ({ type: "project", id: project.id }));
      break;
    }
    case "webdev": {
      const names = kb.applications.map(app => app.name);
      reply = fr
        ? `Côté web : le Portfolio V1 (HTML, CSS, JavaScript, bilingue), SWIM SYNC (objet connecté alimenté par des données ouvertes ; la répartition individuelle reste à préciser) et le rack SOPP Agents, avec ${names.length} applications en ligne : ${list(names, lang)}. Je n'ai pas de liste de technologies confirmée au-delà de HTML, CSS et JavaScript.`
        : `On the web side: Portfolio V1 (HTML, CSS, JavaScript, bilingual), SWIM SYNC (a connected object fed by open data; the individual split still needs confirming) and the SOPP Agents rack with ${names.length} live applications: ${list(names, lang)}. I don't have a confirmed technology list beyond HTML, CSS and JavaScript.`;
      actions = [{ type: "project", id: "portfolio-v1" }, { type: "project", id: "swim-sync" }];
      break;
    }
    case "apps": {
      reply = (fr ? "Le rack SOPP Agents réunit des applications en ligne que tu peux ouvrir :\n" : "The SOPP Agents rack holds live applications you can open:\n") +
        kb.applications.map(app => `• ${app.name} — ${pick(app.category, lang)}`).join("\n");
      break;
    }
    case "music": {
      const practices = pick(kb.music?.practices, lang) || [];
      const hist = kb.music?.historical?.yearsOfPractice ? kb.music.historical : null;   // figures withheld until confirmed (see knowledge.js)
      const names = (kb.music?.projects || []).filter(item => item.status !== "confirmed").map(item => item.name);
      reply = fr
        ? `La musique fait partie de son identité : ${list(practices, lang)}. Il y a aussi son album personnel « Winehouse », qui a son propre post promotionnel.${hist ? ` D'après l'ancien portfolio (à confirmer) : environ ${hist.yearsOfPractice} ans de pratique et ${pick(hist.streamsOrUses, lang)} de streams ou d'utilisations${names.length ? `, avec ${list(names, lang)}` : ""}${names.length && /\.$/.test(names[names.length - 1]) ? "" : "."}` : names.length ? ` D'autres projets restent à confirmer : ${list(names, lang)}${/\.$/.test(names[names.length - 1]) ? "" : "."}` : ""}`
        : `Music is part of his identity: ${list(practices, lang)}. There is also his personal album "Winehouse", which has its own promotional post.${hist ? ` According to his previous portfolio (still to be confirmed): about ${hist.yearsOfPractice} years of practice and ${pick(hist.streamsOrUses, lang)} streams or uses${names.length ? `, including ${list(names, lang)}` : ""}${names.length && /\.$/.test(names[names.length - 1]) ? "" : "."}` : names.length ? ` Other projects are still to be confirmed: ${list(names, lang)}${/\.$/.test(names[names.length - 1]) ? "" : "."}` : ""}`;
      if (!hist && /(combien|how many|how long|depuis quand|since when|chiffres?|figures?|numbers?|streams?|ecoutes|annees|\byears\b|\bans\b|audience|auditeurs|listeners|\bvues\b|\bviews\b)/.test(t)) {
        reply += fr ? " Pour les chiffres (années de pratique, écoutes), je n'ai pas encore de données confirmées dans ma collection." : " As for figures (years of practice, streams), I don't have confirmed numbers in my collection yet.";
      }
      actions = [{ type: "project", id: "winehouse-promo" }, { type: "about" }];
      break;
    }
    case "experience": {
      const entries = (kb.experience || []).map(item => `${item.year} — ${item.organisation}${item.location ? ` (${item.location})` : ""}`);
      const records = count(kb.projects.length, lang);
      reply = fr
        ? `D'après l'ancien portfolio (à confirmer avant publication) : ${list(entries, lang)}, en stage. Pour le détail des missions, je n'ai pas encore cette information dans ma collection. Pour voir son travail concret, les ${records} vinyles des bacs sont le meilleur point de départ.`
        : `According to his previous portfolio (still to be confirmed): ${list(entries, lang)}, as internships. For the details of the assignments, I don't have that information in my collection yet. To see concrete work, the ${records} records in the bins are the best place to start.`;
      if (strangers.length) {
        const names = list(strangers.map(name => (fr ? `« ${name} »` : `“${name}”`)), lang);
        reply = (fr ? `Je n'ai rien sur ${names} dans ma collection. ` : `I have nothing on ${names} in my collection. `) + reply;
      }
      actions = [{ type: "about" }];
      break;
    }
    case "best": {
      const lines = kb.categories.map(category => {
        const titles = (category.projectIds || []).map(pid => shortTitle(kb.projects.find(project => project.id === pid), lang));
        return titles.length ? `• ${pick(category.name, lang)}${colon(lang)}${titles.join(", ")}` : null;
      }).filter(Boolean);
      const records = count(kb.projects.length, lang);
      reply = (fr ? `Je ne les classe pas : les ${records} projets sont au même niveau. Dis-moi ce qui t'intéresse, ou fouille un bac :\n` : `I don't rank them: all ${records} projects are on equal footing. Tell me what interests you, or dig through a bin:\n`) + lines.join("\n");
      break;
    }
    case "skills": {
      const names = kb.skillGroups.map(group => pick(group.name, lang));
      reply = fr
        ? `Ses compétences se regroupent en ${names.length} familles : ${list(names, lang)}. Elles viennent des fiches projet validées ; je n'ai pas de liste de logiciels ou d'outils confirmée.`
        : `His skills fall into ${names.length} families: ${list(names, lang)}. They come from the validated project sheets; I don't have a confirmed list of software or tools.`;
      actions = [{ type: "about" }];
      break;
    }
    case "bin": {
      const categoryId = binFor(t);
      const category = kb.categories.find((c) => c.id === categoryId);
      const items = (kb.projects || []).filter((p) => (p.categories || []).some((c) => c.id === categoryId));
      if (!category || !items.length) { reply = nic; actions = [contactAction]; break; }
      const firstSentence = (text) => String(text || "").split(/(?<=[.!?…])\s/)[0];
      reply = (fr ? `Dans le bac « ${pick(category.name, lang)} », tu trouveras :\n` : `In the "${pick(category.name, lang)}" bin you'll find:\n`)
        + items.slice(0, 4).map((p) => `• ${shortTitle(p, lang)} — ${firstSentence(pick(p.summary, lang))}`).join("\n")
        + (fr ? "\nJe ne les classe pas : ils sont tous au même niveau. Dis-moi lequel te tente." : "\nI don't rank them: they're all on equal footing. Tell me which one tempts you.");
      actions = items.slice(0, 3).map((p) => ({ type: "project", id: p.id }));
      break;
    }
    case "categories": {
      const bins = capital(count(kb.categories.length, lang));
      reply = (fr ? `${bins} bacs dans la boutique :\n` : `${bins} bins in the shop:\n`) + kb.categories.map(category => `• ${pick(category.name, lang)}`).join("\n");
      break;
    }
    case "background": {
      reply = fr
        ? `Adam est en ${status.level || "Master 2"}, bientôt diplômé. Pour l'intitulé exact et l'établissement, je n'ai pas encore cette information dans ma collection. D'après son ancien portfolio (à confirmer) : un BUT Information numérique dans les organisations, puis des stages en 2023 et 2024. La musique fait aussi partie de son parcours.`
        : `Adam is in his ${status.level || "Master's 2"}, graduating soon. For the exact title and institution, I don't have that information in my collection yet. According to his previous portfolio (still to be confirmed): a BUT degree in Digital Information in Organisations, then internships in 2023 and 2024. Music is also part of his story.`;
      actions = [{ type: "about" }];
      break;
    }
    case "who": {
      const bins = count(kb.categories.length, lang);
      reply = fr
        ? `Adam Soppelsa — ${pick(id.headline, lang)} Ici, chaque projet est un vinyle rangé dans l'un des ${bins} bacs. Tu veux que je te guide vers un domaine précis ?`
        : `Adam Soppelsa — ${pick(id.headline, lang)} Here, every project is a record filed in one of ${bins} bins. Want me to point you to a specific area?`;
      actions = [{ type: "about" }];
      break;
    }
    case "greeting": {
      reply = fr ? "Bienvenue chez SIDE A ! Je peux te parler du parcours d'Adam, de ses projets, de ses applications ou de sa musique. Par où veux-tu commencer ?"
                 : "Welcome to SIDE A! I can tell you about Adam's background, projects, applications or music. Where would you like to start?";
      break;
    }
    default: {
      reply = `${nic} ` + (fr ? "Je peux te parler de son parcours, de ses projets, de ses applications, de sa musique, de son CV ou de ses contacts."
                              : "I can tell you about his background, projects, applications, music, CV or contact details.");
      actions = [contactAction];
    }
  }
  return { reply, actions, intent: intent.name, language: lang };
}
