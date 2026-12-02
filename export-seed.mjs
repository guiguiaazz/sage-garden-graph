// export-seed.mjs — provenance for seed/sages.json.
// Pulls the 36 sages from the Sage Garden knowledge base (https://github.com/... see README),
// attaches the English quotes + era labels in seed/english.json, and writes seed/sages.json.
// Usage: node export-seed.mjs [path/to/knowledge.json]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = process.argv[2] || join(here, "..", "sage-garden", "knowledge.json");
const k = JSON.parse(readFileSync(sourcePath, "utf8"));
const en = JSON.parse(readFileSync(join(here, "seed", "english.json"), "utf8"));

const sages = k.sages.map((s) => ({
  id: s.id,
  name: s.name,
  name_en: s.name_en,
  era: s.era,
  era_en: en.era[s.era] || s.era,
  eraNum: s.eraNum,
  tradition: s.tradition,
  tradition_en: s.tradition_en,
  topic: s.topic,
  topic_en: s.topic_en,
  oneLiner: s.oneLiner,
  oneLiner_en: s.oneLiner_en,
  coreIdea: s.coreIdea,
  coreIdea_en: s.coreIdea_en,
  keyQuote: s.keyQuote,
  quote_en: en.quotes[String(s.id)] || "",
  action: s.action,
  action_en: s.action_en,
}));

mkdirSync(join(here, "seed"), { recursive: true });
writeFileSync(join(here, "seed", "sages.json"), JSON.stringify({ license: k.license, count: sages.length, sages }, null, 1), "utf8");
const missing = sages.filter((s) => !s.quote_en).map((s) => s.name_en);
console.log("wrote", sages.length, "sages; missing quote_en:", missing.length ? missing.join(", ") : "none");
