import { prefetchShop } from "./scene/prefetch.js";

// The classic safety net in index.html reveals the static fallback when this module graph never runs (no ES modules,
// no import maps, a module that failed to load or parse). Reaching this line means it did run.
document.documentElement.setAttribute("data-boot", "started");

// phase 15: the baked shop's images are requested now (a tiny module), while the app's scripts are still arriving: app.js is imported
// dynamically for that reason (its graph is still preloaded by index.html)
try { prefetchShop(); } catch { /* the shop's own loader fetches them */ }

import("./app.js").then(({ boot }) => boot()).catch((error) => {
  console.error("Boot failed", error);
  const loading = document.getElementById("loading");
  if (loading) loading.hidden = true;
  // nothing could start (old browser, missing import map support, failed module): show the static, crawlable content
  // with its links back in the Tab order (boot() takes them out while the summary is visually hidden)
  for (const link of document.querySelectorAll("#seo-content a")) link.removeAttribute("tabindex");
  document.documentElement.classList.add("boot-failed");
});
