import { openGraph } from "./src/graph.mjs";

const { conn } = openGraph();

console.log("sages:", conn.query("MATCH (s:Sage) RETURN count(s) AS c").single().c);
console.log("themes:", conn.query("MATCH (t:Theme) RETURN count(t) AS c").single().c);
console.log("influenced:", conn.query("MATCH ()-[e:INFLUENCED]->() RETURN count(e) AS c").single().c);
console.log("dialogues:", conn.query("MATCH ()-[e:DIALOGUES_WITH]->() RETURN count(e) AS c").single().c);

const rows = conn.query(
  `MATCH (a:Sage {id:1}), (b:Sage {id:22})
   MATCH p = shortestPath((a)-[*..6]-(b))
   RETURN [n IN nodes(p) | coalesce(n.name_en, n.id)] AS path,
          [e IN relationships(p) | type(e)] AS rels`
).rows;
console.log("path zhuangzi->stoics:", JSON.stringify(rows));

const t = conn.query(
  `MATCH (s:Sage)-[:ADDRESSES]->(t:Theme {id:'control'})
   RETURN s.name_en AS sage, s.quote AS quote ORDER BY s.eraNum LIMIT 8`
).rows;
console.log("control sages:", JSON.stringify(t));
