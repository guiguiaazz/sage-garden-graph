// src/agents.mjs — three cooperating agents over one embedded graph.
// Locator finds themes + candidate sages. Bridge proves how the candidates connect
// (and refuses to claim a link it cannot show an edge for). Composer writes the answer,
// and may only cite a quote that matches the graph record character for character.
import { chat, parseJsonLoose } from "./llm.mjs";

const HAS_CJK = /[\u3400-\u9fff]/;

const LEXICON = {
  control: ["控制", "不可控", "失控", "焦虑", "担心", "不确定", "无力", "害怕", "怕选错", "control", "controllable", "anxiety", "anxious", "worry", "uncertain", "helpless", "afraid", "fear", "scared", "stuck", "overwhelm", "panic"],
  meaning: ["意义", "空虚", "无聊", "为什么活", "值得", "价值感", "没意思", "meaning", "meaningless", "empty", "purpose", "pointless", "worth", "why bother", "matter"],
  action: ["拖延", "行动", "执行", "坚持", "开始", "懒", "动力", "做不下去", "procrastinat", "action", "habit", "discipline", "motivation", "start", "consisten", "put off", "distract", "scroll", "phone"],
  learning: ["学习", "学不会", "记不住", "考试", "读书", "方法", "learn", "study", "skill", "practice", "memor", "exam", "read", "course", "lecture", "understand"],
  adversity: ["失败", "挫折", "逆境", "痛苦", "打击", "失业", "被拒", "丢脸", "失败感", "failure", "fail", "setback", "pain", "loss", "reject", "hardship", "suffer", "broke", "humiliat"],
  desire: ["欲望", "想要", "攀比", "比较", "嫉妒", "购物", "羡慕", "别人比我", "desire", "want", "envy", "compare", "comparison", "jealous", "greed", "behind", "ahead of me", "classmate", "peer"],
  self: ["自我", "自卑", "内耗", "怀疑自己", "自信", "我是谁", "否定自己", "identity", "self", "confidence", "worth", "impostor", "insecure", "doubt", "hate myself", "not good enough", "shame"],
  others: ["人际", "关系", "沟通", "社交", "别人", "父母", "同事", "孤独", "people", "relationship", "friend", "family", "lonely", "talk", "conversation", "alone"],
  strategy: ["竞争", "决策", "选择", "规划", "策略", "战略", "取舍", "选错", "岔路", "strategy", "decide", "decision", "plan", "compete", "trade-off", "priorit", "choose", "choice", "path", "fork", "direction"],
};

function detectThemes(text) {
  const lower = text.toLowerCase();
  // English is inflected ("comparing" vs "compare") and English words hide inside other
  // words ("read" in "already"), so every English term is matched on a word-boundary stem.
  const enHit = (w) => {
    const stem = w.length >= 6 ? w.slice(0, Math.max(4, w.length - 2)) : w;
    return new RegExp(`\\b${stem}`).test(lower);
  };
  const hits = [];
  for (const [id, words] of Object.entries(LEXICON)) {
    const matched = words.filter((w) => (HAS_CJK.test(w) ? text.includes(w) : enHit(w)));
    if (matched.length) hits.push({ id, matched, weight: matched.length });
  }
  return hits.sort((a, b) => b.weight - a.weight);
}

function detectSageMentions(conn, text) {
  const all = conn.query("MATCH (s:Sage) RETURN s.id AS id, s.name AS zh, s.name_en AS en").rows;
  const lower = text.toLowerCase();
  return all
    .filter((s) => text.includes(s.zh) || (s.en && lower.includes(String(s.en).toLowerCase().split(" (")[0])))
    .map((s) => s.id);
}

function themeList(conn) {
  return conn.query("MATCH (t:Theme) RETURN t.id AS id, t.name AS name, t.name_zh AS name_zh").rows;
}

// ---- Agent 1: Locator -------------------------------------------------------
export function locate(conn, text) {
  const trace = [];
  const themeHits = detectThemes(text);
  const themes = themeList(conn);
  const named = detectSageMentions(conn, text);
  // hubs are better candidates than leaves: they carry more of the graph into the answer
  const degree = new Map(
    conn.query("MATCH (s:Sage)-[e]-(o:Sage) RETURN s.id AS id, count(e) AS deg").rows.map((r) => [Number(r.id), Number(r.deg)])
  );
  trace.push({ step: "locate", text: `matched ${themeHits.length} theme(s), ${named.length} named sage(s)` });

  const scored = new Map();
  const add = (id, weight, why) => {
    const cur = scored.get(id) || { id, score: 0, why: [] };
    cur.score += weight;
    if (why && !cur.why.includes(why)) cur.why.push(why);
    scored.set(id, cur);
  };

  named.forEach((id) => add(id, 100, "mentioned by you"));

  for (const h of themeHits) {
    const rows = conn.query(
      `MATCH (s:Sage)-[:ADDRESSES]->(t:Theme {id: $tid}) RETURN s.id AS id, s.topic AS topic, s.topic_en AS topic_en`,
      { tid: h.id }
    ).rows;
    for (const r of rows) add(r.id, 10, `theme:${h.id}`);
  }

  // keyword hit on the sage's own topic / core idea sharpens the ranking
  const lower = text.toLowerCase();
  const cand = [...scored.values()];
  for (const c of cand) {
    const row = conn.query(
      "MATCH (s:Sage {id:$id}) RETURN s.topic AS topic, s.topic_en AS topic_en, s.coreIdea AS core, s.coreIdea_en AS core_en, s.name AS name, s.name_en AS name_en, s.era AS era, s.era_en AS era_en, s.tradition AS tradition, s.tradition_en AS tradition_en, s.quote AS quote, s.quote_en AS quote_en, s.action AS action, s.action_en AS action_en",
      { id: c.id }
    ).single();
    c.sage = row;
    const blob = `${row.topic} ${row.topic_en} ${row.core} ${row.core_en}`.toLowerCase();
    if (row.topic && text.includes(row.topic)) c.score += 6;
    if (row.topic_en && lower.includes(String(row.topic_en).toLowerCase())) c.score += 6;
  }

  cand.sort((a, b) => b.score - a.score || (degree.get(b.id) || 0) - (degree.get(a.id) || 0) || a.id - b.id);
  // Diversify: a same-school pile-up is a worse answer than a real cross-tradition set.
  const picked = [];
  const perTradition = new Map();
  for (const c of cand) {
    const tr = c.sage.tradition_en || "unknown";
    const used = perTradition.get(tr) || 0;
    if (used >= 2) continue;
    perTradition.set(tr, used + 1);
    picked.push(c);
    if (picked.length >= 6) break;
  }
  for (const c of cand) {
    if (picked.length >= 6) break;
    if (!picked.includes(c)) picked.push(c);
  }
  const top = picked;
  trace.push({ step: "locate:rank", text: top.map((t) => `${t.sage.name_en}(${t.score})`).join(", ") });
  return { themes: themeHits.map((h) => ({ id: h.id, name: themes.find((t) => t.id === h.id)?.name, name_zh: themes.find((t) => t.id === h.id)?.name_zh, matched: h.matched })), named, candidates: top, trace };
}

// ---- Agent 2: Bridge --------------------------------------------------------
// The set the answer will actually use is chosen by the graph, not by score alone:
// start from the best candidate, then keep adding whoever is provably closest to the
// set already chosen, counting a cross-tradition hop as cheaper than a same-school one.
export function selectSet(conn, candidates, max = 3) {
  if (candidates.length <= 1) return candidates;
  const picked = [candidates[0]];
  const rest = candidates.slice(1);
  while (picked.length < max && rest.length) {
    let best = null;
    for (const c of rest) {
      let bestCost = Infinity;
      for (const p of picked) {
        const path = pathBetween(conn, p.id, c.id);
        if (!path) continue;
        const cross = p.sage.tradition_en !== c.sage.tradition_en;
        const cost = path.hops + (cross ? 0 : 1);
        if (cost < bestCost) bestCost = cost;
      }
      if (bestCost < Infinity && (!best || bestCost < best.cost)) best = { cand: c, cost: bestCost };
    }
    if (!best) { picked.push(rest.shift()); continue; }
    picked.push(best.cand);
    rest.splice(rest.indexOf(best.cand), 1);
  }
  return picked;
}

function pathBetween(conn, a, b) {
  const direct = conn.query(
    `MATCH (a:Sage {id:$a})-[e]-(b:Sage {id:$b})
     RETURN type(e) AS type, e.evidence AS evidence, e.evidence_en AS evidence_en, e.theme AS theme, e.kind AS kind, startNode(e).id AS fromId, endNode(e).id AS toId`,
    { a, b }
  ).rows;
  if (direct.length) return { hops: 1, edges: direct, nodes: [a, b] };

  const p = conn.query(
    `MATCH (a:Sage {id:$a}), (b:Sage {id:$b})
     MATCH p = shortestPath((a)-[:INFLUENCED|DIALOGUES_WITH*..6]-(b))
     RETURN [n IN nodes(p) | n.id] AS ids,
            [e IN relationships(p) | {type: type(e), evidence: e.evidence, evidence_en: e.evidence_en, kind: e.kind, from: startNode(e).id, to: endNode(e).id}] AS edges`,
    { a, b }
  ).rows[0];
  if (!p) return null;
  return { hops: p.ids.length - 1, edges: p.edges, nodes: p.ids };
}

export function bridge(conn, candidateIds) {
  const pairs = [];
  const ids = candidateIds.slice(0, 4);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const p = pathBetween(conn, ids[i], ids[j]);
      if (p) pairs.push({ a: ids[i], b: ids[j], ...p });
    }
  }
  // keep the tightest links as the answer's skeleton, but prefer bridges that cross
  // traditions — a same-school lineage is background, not the interesting claim.
  pairs.sort((x, y) => (x.crossTradition === y.crossTradition ? x.hops - y.hops : x.crossTradition ? -1 : 1));
  const names = (id) => conn.query("MATCH (s:Sage {id:$id}) RETURN s.name AS zh, s.name_en AS en, s.tradition_en AS tradition", { id }).single();
  for (const p of pairs) {
    p.aName = names(p.a);
    p.bName = names(p.b);
    p.nodeNames = p.nodes.map((n) => names(n));
    p.crossTradition = p.aName.tradition !== p.bName.tradition;
    p.crossCount = p.nodeNames.reduce((acc, n, i) => (i > 0 && n.tradition !== p.nodeNames[i - 1].tradition ? acc + 1 : acc), 0);
  }
  pairs.sort((x, y) => (y.crossCount - x.crossCount) || (x.hops - y.hops));
  return pairs;
}

// ---- Agent 3: Composer ------------------------------------------------------
// The gate: a citation survives only if its quote is an exact substring of the quote
// stored on that sage node. Anything else is rejected and reported, never silently kept.
export function verifyCitations(conn, cites = [], allowedIds = null) {
  const kept = [];
  const rejected = [];
  const allowed = allowedIds ? new Set(allowedIds.map(Number)) : null;
  for (const c of cites) {
    const id = Number(c.sage_id);
    if (allowed && !allowed.has(id)) { rejected.push({ ...c, reason: "sage is not in the dossier the model was given" }); continue; }
    const row = conn.query(
      "MATCH (s:Sage {id:$id}) RETURN s.quote AS quote, s.quote_en AS quote_en, s.name AS zh, s.name_en AS en",
      { id }
    ).rows[0];
    if (!row) { rejected.push({ ...c, reason: "no such sage" }); continue; }
    const q = String(c.quote || "").trim().replace(/^[“"']|[”"']$/g, "");
    if (!q) { rejected.push({ ...c, reason: "empty quote" }); continue; }
    const okZh = String(row.quote || "").includes(q);
    const okEn = String(row.quote_en || "").includes(q);
    if (!okZh && !okEn) { rejected.push({ ...c, reason: "quote not found in source record" }); continue; }
    kept.push({ sage_id: Number(c.sage_id), name: row.zh, name_en: row.en, quote: q, lang: okZh ? "zh" : "en" });
  }
  return { kept, rejected };
}

function deterministicAnswer({ question, candidates, bridges, themeHits, memory }) {
  const zh = HAS_CJK.test(question);
  const lines = [];
  const top = candidates.slice(0, 3);
  const b = bridges[0];

  if (zh) {
    lines.push(themeHits.length
      ? `你说的这件事，落在「${themeHits.map((t) => t.name_zh).join("、")}」这几条线上。图里同时连着这几位：`
      : "图里没有直接命中主题，但下面这几位与问题的结构最近：");
    lines.push("");
    top.forEach((c) => {
      const s = c.sage;
      lines.push(`· ${s.name}（${s.tradition} · ${s.era}）「${s.quote}」`);
      lines.push(`  他的判断：${s.core}`);
      lines.push(`  今天可做：${s.action}`);
      lines.push("");
    });
    if (b) {
      const chain = b.nodeNames.map((n) => n.zh).join(" → ");
      const edge = b.edges[0];
      const kind = edge?.type === "INFLUENCED" ? "传承" : "对话";
      lines.push(`为什么是这几位：图上最短的一条链是 ${chain}（${b.hops} 跳）。其中一段的依据（${kind}）：${edge?.evidence || ""}`);
    }
    if (memory && (memory.sharedThemes?.length || memory.sharedSages?.length)) {
      lines.push("");
      const on = memory.sharedThemes?.length ? `和这次共用「${memory.sharedThemes.join("、")}」这条线` : `这次又碰到同几位：${memory.sharedSages.join("、")}`;
      lines.push(`另外，你之前问过「${memory.previous}」，${on}——同一个根，换了个出口。`);
    }
  } else {
    lines.push(themeHits.length ? `This sits on the lines: ${themeHits.map((t) => t.name).join(", ")}.` : "No direct theme hit; these are structurally closest:");
    lines.push("");
    top.forEach((c) => {
      const s = c.sage;
      lines.push(`· ${s.name_en} (${s.tradition_en}, ${s.era_en}) — “${s.quote_en || s.quote}”`);
      lines.push(`  Their read: ${s.core_en}`);
      lines.push(`  Try today: ${s.action_en}`);
      lines.push("");
    });
    if (b) {
      const chain = b.nodeNames.map((n) => n.en).join(" → ");
      lines.push(`Why these belong together: the shortest path in the graph is ${chain} (${b.hops} hop). Evidence: ${b.edges[0]?.evidence_en || b.edges[0]?.evidence || ""}`);
    }
    if (memory && (memory.sharedThemes?.length || memory.sharedSages?.length)) {
      lines.push("");
      const on = memory.sharedThemes?.length ? `both run on ${memory.sharedThemes.join(", ")}` : `the same sages came up: ${memory.sharedSages.join(", ")}`;
      lines.push(`You asked "${memory.previous}" before; ${on}.`);
    }
  }
  return lines.join("\n").trim();
}

export async function compose({ conn, question, candidates, bridges, themeHits, memory, llm }) {
  const trace = [];
  // the only material the composer is ever allowed to see
  const dossier = candidates.slice(0, 4).map((c) => {
    const q = conn.query("MATCH (s:Sage {id:$id}) RETURN s.quote AS zh, s.quote_en AS en", { id: c.id }).single();
    return {
      id: c.id,
      name: c.sage.name,
      name_en: c.sage.name_en,
      era: c.sage.era_en || c.sage.era,
      tradition_en: c.sage.tradition_en,
      core: c.sage.core_en,
      action: c.sage.action_en,
      quote_zh: q.zh,
      quote_en: q.en,
      themes: c.why,
    };
  });
  const bridgeText = bridges.slice(0, 3).map((b) => ({
    path: b.nodeNames.map((n) => n.en).join(" -> "),
    hops: b.hops,
    evidence: b.edges.map((e) => `${e.kind}:${e.evidence_en || e.evidence}`).join(" | "),
  }));

  const zh = HAS_CJK.test(question);

  if (!llm?.apiKey) {
    trace.push({ step: "compose", text: "no router configured — deterministic composer" });
    const answer = deterministicAnswer({ question, candidates, bridges, themeHits, memory });
    // The gate runs on our own output too: nothing gets a "verified" badge for free.
    const proposed = candidates.slice(0, 3).map((c) => ({ sage_id: c.id, quote: zh ? c.sage.quote : c.sage.quote_en || c.sage.quote }));
    const { kept, rejected } = verifyCitations(conn, proposed);
    trace.push({ step: "verify", text: `${kept.length} citation(s) verified, ${rejected.length} rejected` });
    return { answer, cites: kept, rejected, trace, mode: "deterministic" };
  }

  const sys = zh
    ? "你是一个只依据给定资料作答的顾问。资料外的事实一律不说。你必须输出 JSON。"
    : "You answer only from the supplied dossier. Never introduce outside facts. Output JSON only.";
  const user = `QUESTION: ${question}

DOSSIER (the only sages you may use):
${JSON.stringify(dossier, null, 1)}

VERIFIED RELATIONSHIPS BETWEEN THEM (cite these when explaining why they belong together):
${JSON.stringify(bridgeText, null, 1)}

${memory?.sharedThemes?.length ? `USER MEMORY: they previously asked "${memory.previous}" — shared themes: ${memory.sharedThemes.join(", ")}.` : ""}

Return JSON:
{"answer": "<${zh ? "中文" : "English"}, 120-220 words, name the sages, explain how they connect using the relationships above, end with one concrete action>",
 "cites": [{"sage_id": <id from dossier>, "quote": "<verbatim substring of that sage's ${zh ? "quote_zh" : "quote_en"} field>"}],
 "bridges_used": [<index into the relationships array you actually used>]}
Only include a cite if the quote appears verbatim in the dossier. Max 3 cites.`;

  trace.push({ step: "compose", text: `router ${llm.model}` });
  const raw = await chat({ ...llm, messages: [{ role: "system", content: sys }, { role: "user", content: user }] });
  let parsed;
  try { parsed = parseJsonLoose(raw); } catch (e) {
    trace.push({ step: "compose:repair", text: "model output was not JSON — falling back to deterministic answer" });
    return { answer: deterministicAnswer({ question, candidates, bridges, themeHits, memory }), cites: [], rejected: [], trace, mode: "deterministic-fallback" };
  }
  const { kept, rejected } = verifyCitations(conn, parsed.cites || [], dossier.map((d) => d.id));
  trace.push({ step: "verify", text: `${kept.length} citation(s) verified, ${rejected.length} rejected` });
  return { answer: String(parsed.answer || "").trim(), cites: kept, rejected, trace, mode: "llm" };
}

// ---- Memory ----------------------------------------------------------------
export function remember(conn, { sessionId, question, themeIds, sageIds }) {
  const id = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  conn.query(
    `MERGE (sess:Session {id:$sid})
     CREATE (q:Question {id:$qid, text:$text, at:$at})
     CREATE (sess)-[:ASKED]->(q)
     WITH q
     UNWIND $tids AS tid
     MATCH (t:Theme {id: tid})
     MERGE (q)-[:ABOUT]->(t)`,
    { sid: sessionId, qid: id, text: question, at: new Date().toISOString(), tids: themeIds }
  );
  if (sageIds.length) {
    conn.query(
      `MATCH (q:Question {id:$qid}) UNWIND $sids AS sid MATCH (s:Sage {id:sid}) MERGE (q)-[:CITED]->(s)`,
      { qid: id, sids: sageIds }
    );
  }
  return id;
}

export function recall(conn, { sessionId, themeIds = [], sageIds = [] }) {
  if (!themeIds.length && !sageIds.length) return null;
  const row = conn.query(
    `MATCH (sess:Session {id:$sid})-[:ASKED]->(q:Question)
     OPTIONAL MATCH (q)-[:ABOUT]->(t:Theme)
     OPTIONAL MATCH (q)-[:CITED]->(s:Sage)
     WITH q,
          [x IN collect(DISTINCT t) WHERE x.id IN $tids | x.name] AS themes,
          [y IN collect(DISTINCT s) WHERE y.id IN $sids | y.name_en] AS sages
     WHERE size(themes) > 0 OR size(sages) > 0
     RETURN q.text AS previous, themes AS sharedThemes, sages AS sharedSages, q.at AS at
     ORDER BY at DESC LIMIT 1`,
    { sid: sessionId, tids: themeIds, sids: sageIds }
  ).rows[0];
  if (!row?.previous) return null;
  return {
    previous: row.previous,
    sharedThemes: (row.sharedThemes || []).filter(Boolean),
    sharedSages: (row.sharedSages || []).filter(Boolean),
  };
}

export function sessionQuestions(conn, sessionId) {
  return conn.query(
    `MATCH (sess:Session {id:$sid})-[:ASKED]->(q:Question)
     OPTIONAL MATCH (q)-[:ABOUT]->(t:Theme)
     OPTIONAL MATCH (q)-[:CITED]->(s:Sage)
     RETURN q.text AS text, q.at AS at, collect(DISTINCT t.name) AS themes, collect(DISTINCT s.name_en) AS sages
     ORDER BY at`,
    { sid: sessionId }
  ).rows;
}
