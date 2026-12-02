// server.mjs — Sage Garden Graph. One embedded Relate database, three agents, no external service.
import express from "express";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openGraph } from "./src/graph.mjs";
import { locate, bridge, compose, remember, recall, sessionQuestions, selectSet, verifyCitations } from "./src/agents.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5178);

const { conn } = openGraph();
const app = express();
app.use(express.json({ limit: "256kb" }));
app.use(express.static(join(here, "public")));

app.get("/api/health", (req, res) => {
  const sages = conn.query("MATCH (s:Sage) RETURN count(s) AS c").single().c;
  const themes = conn.query("MATCH (t:Theme) RETURN count(t) AS c").single().c;
  const rels = conn.query("MATCH ()-[e]->() RETURN count(e) AS c").single().c;
  res.json({ ok: true, sages: Number(sages), themes: Number(themes), relationships: Number(rels), db: "data/sages.rl" });
});

app.get("/api/graph", (req, res) => {
  const sages = conn.query(
    "MATCH (s:Sage) RETURN s.id AS id, s.name AS name, s.name_en AS name_en, s.era AS era, s.eraNum AS eraNum, s.tradition AS tradition, s.tradition_en AS tradition_en, s.topic AS topic, s.topic_en AS topic_en"
  ).rows;
  const themes = conn.query("MATCH (t:Theme) RETURN t.id AS id, t.name AS name, t.name_zh AS name_zh").rows;
  const influenced = conn.query("MATCH (a:Sage)-[e:INFLUENCED]->(b:Sage) RETURN a.id AS a, b.id AS b, e.evidence AS evidence, e.evidence_en AS evidence_en").rows;
  const dialogues = conn.query("MATCH (a:Sage)-[e:DIALOGUES_WITH]->(b:Sage) RETURN a.id AS a, b.id AS b, e.theme AS theme, e.evidence AS evidence, e.evidence_en AS evidence_en").rows;
  const addresses = conn.query("MATCH (s:Sage)-[:ADDRESSES]->(t:Theme) RETURN s.id AS s, t.id AS t").rows;
  res.json({
    sages: sages.map((s) => ({ ...s, id: Number(s.id), eraNum: Number(s.eraNum) })),
    themes,
    influenced: influenced.map((e) => ({ ...e, a: Number(e.a), b: Number(e.b) })),
    dialogues: dialogues.map((e) => ({ ...e, a: Number(e.a), b: Number(e.b) })),
    addresses,
  });
});

app.get("/api/sage/:id", (req, res) => {
  const row = conn.query("MATCH (s:Sage {id:$id}) RETURN s", { id: Number(req.params.id) }).rows[0];
  if (!row) return res.status(404).json({ error: "not found" });
  const neighbors = conn.query(
    `MATCH (s:Sage {id:$id})-[e]-(o:Sage)
     RETURN type(e) AS type, e.evidence AS evidence, e.evidence_en AS evidence_en, e.kind AS kind, o.id AS id, o.name AS name, o.name_en AS name_en, startNode(e).id AS fromId`,
    { id: Number(req.params.id) }
  ).rows;
  res.json({ sage: row.s, neighbors: neighbors.map((n) => ({ ...n, id: Number(n.id), fromId: Number(n.fromId) })) });
});

app.post("/api/ask", async (req, res) => {
  const t0 = Date.now();
  const question = String(req.body?.question || "").trim().slice(0, 600);
  const sessionId = String(req.body?.sessionId || "anonymous").slice(0, 80);
  const llm = req.body?.llm && req.body.llm.apiKey ? {
    baseUrl: String(req.body.llm.baseUrl || "https://api.openai.com/v1"),
    apiKey: String(req.body.llm.apiKey),
    model: String(req.body.llm.model || "gpt-4o-mini"),
  } : null;
  if (!question) return res.status(400).json({ error: "question required" });

  try {
    const tLoc = Date.now();
    const loc = locate(conn, question);
    const chosen = selectSet(conn, loc.candidates);
    const tBridge = Date.now();
    const bridges = bridge(conn, chosen.map((c) => c.id));
    const tRecall = Date.now();
    const memory = recall(conn, { sessionId, themeIds: loc.themes.map((t) => t.id), sageIds: chosen.map((c) => c.id) });
    const tCompose = Date.now();
    const out = await compose({ conn, question, candidates: chosen, bridges, themeHits: loc.themes, memory, llm });
    const tEnd = Date.now();

    try {
      remember(conn, {
        sessionId,
        question,
        themeIds: loc.themes.map((t) => t.id),
        sageIds: chosen.slice(0, 3).map((c) => c.id),
      });
    } catch (e) { console.warn("memory write failed:", e.message.slice(0, 120)); }

    res.json({
      question,
      answer: out.answer,
      cites: out.cites,
      rejected: out.rejected,
      mode: out.mode,
      themes: loc.themes,
      candidates: chosen.map((c) => ({
        id: c.id, score: c.score, why: c.why,
        name: c.sage.name, name_en: c.sage.name_en, era: c.sage.era, era_en: c.sage.era_en,
        tradition: c.sage.tradition, tradition_en: c.sage.tradition_en,
        topic: c.sage.topic, topic_en: c.sage.topic_en,
        core: c.sage.core, core_en: c.sage.core_en,
        quote: c.sage.quote, quote_en: c.sage.quote_en,
        action: c.sage.action, action_en: c.sage.action_en,
      })),
      bridges: bridges.slice(0, 4).map((b) => ({
        a: b.a, b: b.b, hops: b.hops,
        aName: b.aName, bName: b.bName,
        nodes: b.nodeNames.map((n, i) => ({ id: b.nodes[i], name: n.zh, name_en: n.en })),
        edges: b.edges.map((e) => ({ type: e.type, kind: e.kind, evidence: e.evidence, evidence_en: e.evidence_en })),
      })),
      memory,
      trace: [...loc.trace, ...out.trace],
      timing: {
        locate: tBridge - tLoc,
        bridge: tRecall - tBridge,
        recall: tCompose - tRecall,
        compose: tEnd - tCompose,
        total: Date.now() - t0,
      },
    });
  } catch (e) {
    console.error("ask failed:", e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get("/api/session/:id", (req, res) => {
  res.json({ questions: sessionQuestions(conn, String(req.params.id)) });
});

// A live tamper test: take a real sage, submit a plausible-but-wrong quote, show the gate refuse it.
app.post("/api/integrity", (req, res) => {
  const id = Number(req.body?.sage_id || 21);
  const row = conn.query("MATCH (s:Sage {id:$id}) RETURN s.name AS name, s.name_en AS en, s.quote AS quote, s.quote_en AS quote_en", { id }).rows[0];
  if (!row) return res.status(404).json({ error: "no such sage" });
  const base = String(row.quote_en || row.quote);
  const swaps = [
    [/\bnothing\b/i, "everything"],
    [/\bknow\b/i, "doubt"],
    [/\bwater\b/i, "fire"],
    [/\bcannot\b/i, "can"],
    [/\bnever\b/i, "always"],
    [/\bno\b/i, "every"],
    [/\babsolute\b/i, "partial"],
  ];
  let forged = base;
  for (const [re, rep] of swaps) {
    if (re.test(forged)) { forged = forged.replace(re, rep); break; }
  }
  if (forged === base) {
    const words = base.split(" ");
    forged = words.slice(0, Math.ceil(words.length * 0.6)).join(" ") + " — and the rest hardly matters.";
  }
  const good = verifyCitations(conn, [{ sage_id: id, quote: base }]);
  const bad = verifyCitations(conn, [{ sage_id: id, quote: forged }]);
  res.json({ sage: { id, name: row.name, name_en: row.en }, genuine: good.kept.length === 1, forged, forged_blocked: bad.kept.length === 0, rejected: bad.rejected });
});

app.listen(PORT, () => {
  console.log(`Sage Garden Graph on http://localhost:${PORT}`);
});
