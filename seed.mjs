// npm run seed — wipe the embedded store and rebuild it from seed/*.json
import fs from "node:fs";

for (const f of fs.readdirSync("data")) {
  if (f.startsWith("sages.rl")) fs.rmSync(`data/${f}`, { force: true });
}
const { openGraph } = await import("../src/graph.mjs");
const { db, conn } = openGraph();
const nodes = conn.query("MATCH (n) RETURN count(n) AS c").single().c;
const rels = conn.query("MATCH ()-[e]->() RETURN count(e) AS c").single().c;
console.log(`built ${nodes} nodes / ${rels} relationships -> data/sages.rl`);
db.checkpoint();
