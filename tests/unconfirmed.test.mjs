// Facts the owner marked "À confirmer avant republication" must not be republished anywhere (text pages, AI context, catalogue answers)
// until the data says confirmed: true.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PROFILE } from "../src/data/profile.js";
import { getDefaultKnowledge, renderKnowledgeForPrompt } from "../src/data/knowledge.js";
import { answerLocally } from "../src/ai/local-faq.js";

const hist = PROFILE.music.historical;

test("unconfirmed historical music figures are withheld from every published output", async (t) => {
  if (!hist || hist.confirmed === true) { t.skip("the figures are confirmed in the data"); return; }
  const needles = [String(hist.streamsOrUses.fr), String(hist.streamsOrUses.en), `${hist.yearsOfPractice} ans`, `${hist.yearsOfPractice} years`];
  const outputs = {
    "texte.html": await readFile(new URL("../texte.html", import.meta.url), "utf8"),
    "text.html": await readFile(new URL("../text.html", import.meta.url), "utf8"),
    "index.html": await readFile(new URL("../index.html", import.meta.url), "utf8"),
    "AI context": renderKnowledgeForPrompt(getDefaultKnowledge()),
    "catalogue FR": answerLocally("Parle-moi de sa musique", { lang: "fr" }).reply,
    "catalogue EN": answerLocally("Tell me about his music", { lang: "en" }).reply
  };
  for (const [name, text] of Object.entries(outputs)) for (const needle of needles) assert.ok(!text.includes(needle), `${name} contains "${needle}"`);
});
