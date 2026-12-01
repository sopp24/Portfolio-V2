import { boot } from "./app.js";

// The classic safety net in index.html reveals the static fallback when this module graph never runs (no ES modules,
// no import maps, a module that failed to load or parse). Reaching this line means it did run.
document.documentElement.setAttribute("data-boot", "started");

boot().catch((error) => {
  console.error("Boot failed", error);
  const loading = document.getElementById("loading");
  if (loading) loading.hidden = true;
  // nothing could start (old browser, missing import map support, failed module): show the static, crawlable content
  // with its links back in the Tab order (boot() takes them out while the summary is visually hidden)
  for (const link of document.querySelectorAll("#seo-content a")) link.removeAttribute("tabindex");
  document.documentElement.classList.add("boot-failed");
});
