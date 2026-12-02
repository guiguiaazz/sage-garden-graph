// test/gate.test.mjs — the citation gate must keep the true quote and refuse the other two.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { openGraph } from "../src/graph.mjs";
import { locate, selectSet, bridge, compose } from "../src/agents.mjs";

const mock = spawn(process.execPath, ["test/mock-llm.mjs"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 700));

try {
  const { conn } = openGraph({ readOnly: true });
  const question = "I keep comparing myself to classmates and freeze when they get ahead";
  const loc = locate(conn, question);
  const chosen = selectSet(conn, loc.candidates);
  const bridges = bridge(conn, chosen.map((c) => c.id));

  const out = await compose({
    conn,
    question,
    candidates: chosen,
    bridges,
    themeHits: loc.themes,
    memory: null,
    llm: { baseUrl: "http://localhost:5199/v1", apiKey: "mock", model: "mock" },
  });

  console.log("mode:", out.mode);
  console.log("kept:", out.cites.map((c) => `${c.name_en}: ${c.quote.slice(0, 40)}…`));
  console.log("rejected:", out.rejected.map((r) => r.reason));

  assert.equal(out.mode, "llm", "should have used the router");
  assert.equal(out.cites.length, 1, "exactly one genuine citation survives");
  assert.equal(out.rejected.length, 2, "the altered quote and the out-of-dossier sage are refused");
  assert.ok(out.rejected.some((r) => /not found in source record/.test(r.reason)), "altered quote rejected");
  assert.ok(out.rejected.some((r) => /not in the dossier/.test(r.reason)), "out-of-dossier sage rejected");
  console.log("PASS — gate kept 1, refused 2");
} finally {
  mock.kill();
}
