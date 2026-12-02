# Sage Garden Graph

**A connected-context agent that answers "who should I read?" with a path you can check, and refuses to quote anything the graph cannot prove.**

Built for the [Relate by Neo4j Hackathon](https://devpost.com) — theme: *Context, Connected*.

![answer view](shots/04-proof.png)

**Demo video (68 s, screen recording, captions on screen, no audio):** https://youtu.be/2JquS7NArrM

---

## The problem with "who should I read?"

Ask an LLM *"I keep comparing myself to my classmates and freeze when they get ahead — who should I read?"* and you get a plausible list: Marcus Aurelius, maybe Epictetus, maybe a Stoic podcast. The list is fluent and unfalsifiable. Nothing tells you **why those names belong together**, and nothing stops the model from inventing a quotation to make the recommendation feel earned.

Retrieval doesn't fix this. RAG returns *chunks that are individually similar to the question*. But the interesting claim — "Zhuangzi and Epictetus are answering the same question" — is not in any single chunk. It lives in the **relations between** the chunks. That is a graph question, not a vector question.

Sage Garden Graph answers it as one:

> **Zhuangzi → Huineng → Wang Yangming → Mencius**, 3 hops.
> lineage — Chan Buddhism borrowed heavily from Zhuangzi's vocabulary of "no-mind" and "naturalness" (an influence, not a lineage).
> lineage — Yangming's school absorbed Chan's "point straight at the mind"…

Every hop is an edge in the graph with a written historical justification attached. The recommendation is not "these texts are semantically close"; it is **"here is the chain, here is the evidence on each link, go check it."**

---

## What it does

A local web app. You type the situation you're stuck in. Three agents work over one embedded graph:

**1. Locator** — maps the free-text situation to themes (bilingual vocabulary, stem matching), then ranks sages by `ADDRESSES` hits + keyword overlap + graph degree. Diversity rule: at most **2 sages per tradition**, so a question about self-worth doesn't return three Daoists.

**2. Bridge** — proves the chosen sages belong together. It runs `shortestPath` over `INFLUENCED` and `DIALOGUES_WITH` edges only, returns the chain with each edge's evidence, and sorts **cross-tradition links first** — the whole point is connecting thinkers who never met.

**3. Composer** — writes the answer. Two modes:
- *deterministic* (default, no key needed): template over graph records, always available;
- *BYOK router* (optional): any OpenAI-compatible endpoint writes the prose — and its citations are then audited by the gate below.

**The citation gate** — every quote a model emits is checked against the `Sage` node it claims to come from: substring match against the recorded original, plus a check that the sage was actually in the dossier the model was given. A citation that fails is removed, and the UI shows **what was blocked and why**. The demo has a "try forging a quote" button that takes a real Socrates line, alters one word, and watches the gate reject it.

**Memory** — each question is written back as `(:Session)-[:ASKED]->(:Question)-[:ABOUT]->(:Theme)`. Ask a second question on the same theme and the app says so: *"you asked about Self before."* The graph is not only read; it accumulates.

![tamper test](shots/05-tamper.png)

---

## Why a graph database, concretely

| The question | Vector store | Graph |
| --- | --- | --- |
| Which texts are about my situation? | ✅ | ✅ |
| **Why do these three belong in one answer?** | ❌ | ✅ `shortestPath` with per-edge evidence |
| Which link is a lineage and which is a comparison? | ❌ | ✅ edge `kind` |
| Have I asked about this before? | ❌ | ✅ session trail as edges |
| Did the model invent a quote? | ❌ | ✅ quote verified against the node it cites |

The 45 intellectual edges are the product. 21 are documented influence (Laozi → Zhuangzi, Xunzi → Han Fei, Huineng → Wang Yangming); 24 are **comparative** edges that explicitly say "these two answer the same question, and here is the difference" — Zhuangzi ↔ the Stoics on control, Zhuangzi ↔ Schopenhauer on desire, Mozi ↔ Drucker on action. Comparative edges are labelled as such; the app never presents a comparison as a historical influence.

---

## Run it

Requires Node 20+. No database server, no Docker, no account.

```bash
npm install
npm start         # http://localhost:5178 — the graph file ships with the repo
npm run seed      # optional: rebuild data/sages.rl from seed/*.json (143 nodes, 241 relationships, ~70 ms)
```

`npm test` runs the citation-gate test against a deliberately misbehaving mock model that returns one true quote, one silently altered quote, and one quote from a sage outside the dossier. Expected: 1 kept, 2 refused.

Optional, to use your own model instead of the deterministic writer: open **Router (optional, BYOK)** in the left column and fill in base URL, model and key. Nothing is stored server-side; the key is sent per request and never written to disk.

---

## How it uses Relate

**Mode: single file.** The whole store is `@relate/relate` — an embedded graph database, one file on disk (`data/sages.rl`, 196 KB, committed to this repo), no server to run. Why this mode: the knowledge base *is* the product, so it should ship as one artifact — cloneable, diffable, openable read-only by the test suite, and rebuildable from `seed/*.json` in 70 ms when the edges change. `src/graph.mjs` opens it with `Database.open(DB_PATH, { readOnly })`, seeds it on first run if it is empty, and every agent talks to it through `conn.query(cypher, params)`:

```js
import { Database } from "@relate/relate";
const db   = Database.open("data/sages.rl");
const conn = db.connect();
conn.query("MATCH (a:Sage {id:$a}), (b:Sage {id:$b}) " +
           "MATCH p = shortestPath((a)-[:INFLUENCED|DIALOGUES_WITH*..6]-(b)) " +
           "RETURN [n IN nodes(p) | n.id] AS ids", { a, b });
```

Graph shape:

```
(:Sage)-[:INFLUENCED {evidence, evidence_en, kind}]->(:Sage)
(:Sage)-[:DIALOGUES_WITH {evidence, theme, kind:'comparative'}]-(:Sage)
(:Sage)-[:ADDRESSES]->(:Theme)
(:Theme)-[:HAS_TOPIC]->(:Topic)
(:Session)-[:ASKED]->(:Question)-[:ABOUT]->(:Theme)
```

36 sages from six traditions (Daoism, Confucianism, Chan, Stoicism, early modern European, and contemporary operators), 9 themes, 88 topic links. Each sage carries an original-language quote, an English translation, an era, a one-line core idea, and a concrete action.

---

## Honest limitations

- The 36 sages and 45 edges were curated by hand from standard scholarly accounts; the evidence strings are short justifications, not citations to page numbers. They are meant to be checkable, not authoritative.
- The deterministic writer produces competent but repetitive prose. The BYOK router is where the writing gets good — and the gate matters most exactly there.
- The gate checks **quotes and provenance**, not whether an interpretation is sound. It stops fabrication; it cannot stop a bad reading of a real passage.
- Cross-tradition "comparative" edges are interpretations. That is why edge `kind` is a first-class field and the UI labels them `dialogue` rather than `lineage`.

## License

MIT.
