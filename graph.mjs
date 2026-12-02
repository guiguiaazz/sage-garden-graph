// src/graph.mjs — open the embedded Relate graph and seed it if empty.
import { Database } from "@relate/relate";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");

export const DB_PATH = process.env.RELATE_DB || join(ROOT, "data", "sages.rl");

const sages = JSON.parse(readFileSync(join(ROOT, "seed", "sages.json"), "utf8")).sages;
const rel = JSON.parse(readFileSync(join(ROOT, "seed", "relations.json"), "utf8"));

const byId = new Map(sages.map((s) => [s.id, s]));

function seed(conn) {
  const t0 = Date.now();

  // Themes
  conn.query(
    `UNWIND $rows AS r
     MERGE (t:Theme {id: r.id})
     SET t.name = r.name, t.name_zh = r.name_zh`,
    { rows: rel.themes }
  );

  // Sages + traditions + specific topics
  conn.query(
    `UNWIND $rows AS r
     MERGE (s:Sage {id: r.id})
     SET s.name = r.name, s.name_en = r.name_en, s.era = r.era, s.era_en = r.era_en, s.eraNum = r.eraNum,
         s.tradition = r.tradition, s.tradition_en = r.tradition_en,
         s.topic = r.topic, s.topic_en = r.topic_en,
         s.oneLiner = r.oneLiner, s.oneLiner_en = r.oneLiner_en,
         s.coreIdea = r.coreIdea, s.coreIdea_en = r.coreIdea_en,
         s.quote = r.keyQuote, s.quote_en = r.quote_en,
         s.action = r.action, s.action_en = r.action_en
     MERGE (tr:Tradition {name: r.tradition_en})
     SET tr.name_zh = r.tradition
     MERGE (s)-[:BELONGS_TO]->(tr)
     MERGE (tp:Topic {id: r.topic_en})
     SET tp.name_zh = r.topic
     MERGE (s)-[:FOCUSES_ON]->(tp)`,
    { rows: sages }
  );

  // Theme membership (Sage -ADDRESSES-> Theme), and Topic -UNDER-> Theme
  const themeRows = [];
  for (const [sid, tids] of Object.entries(rel.sageThemes)) {
    for (const tid of tids) themeRows.push({ sid: Number(sid), tid, topic_en: byId.get(Number(sid))?.topic_en });
  }
  conn.query(
    `UNWIND $rows AS r
     MATCH (s:Sage {id: r.sid}), (t:Theme {id: r.tid})
     MERGE (s)-[:ADDRESSES]->(t)
     WITH r
     MATCH (tp:Topic {id: r.topic_en})
     MERGE (tp)-[:UNDER]->(t)`,
    { rows: themeRows }
  );

  // Documented intellectual transmission
  conn.query(
    `UNWIND $rows AS r
     MATCH (a:Sage {id: r.from}), (b:Sage {id: r.to})
     MERGE (a)-[e:INFLUENCED]->(b)
     SET e.evidence = r.evidence, e.evidence_en = r.evidence_en, e.kind = 'historical'`,
    { rows: rel.influenced }
  );

  // Comparative bridges (explicitly not influence)
  conn.query(
    `UNWIND $rows AS r
     MATCH (a:Sage {id: r.a}), (b:Sage {id: r.b})
     MERGE (a)-[e:DIALOGUES_WITH]->(b)
     SET e.evidence = r.evidence, e.evidence_en = r.evidence_en, e.theme = r.theme, e.kind = 'comparative'`,
    { rows: rel.dialogues }
  );

  // Indexes for the lookups the agents make
  for (const q of [
    "CREATE INDEX sage_id IF NOT EXISTS FOR (n:Sage) ON (n.id)",
    "CREATE INDEX theme_id IF NOT EXISTS FOR (n:Theme) ON (n.id)",
    "CREATE INDEX question_id IF NOT EXISTS FOR (n:Question) ON (n.id)",
    "CREATE INDEX session_id IF NOT EXISTS FOR (n:Session) ON (n.id)",
  ]) {
    try { conn.query(q); } catch (e) { console.warn("index skipped:", e.message.slice(0, 80)); }
  }

  const c = conn.query("MATCH (n) RETURN count(n) AS nodes").single().nodes;
  const r = conn.query("MATCH ()-[e]->() RETURN count(e) AS rels").single().rels;
  console.log(`seeded ${c} nodes / ${r} relationships in ${Date.now() - t0}ms`);
}

export function openGraph({ readOnly = false } = {}) {
  const db = Database.open(DB_PATH, readOnly ? { readOnly: true } : undefined);
  const conn = db.connect();
  if (!readOnly) {
    const n = conn.query("MATCH (n:Sage) RETURN count(n) AS c").single().c;
    if (Number(n) === 0) seed(conn);
  }
  return { db, conn, close: () => { try { db.checkpoint(); } catch {} } };
}

export function sageRows() {
  return sages;
}
