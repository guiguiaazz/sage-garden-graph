// public/app.js — one canvas, one embedded graph, no build step.

const $ = (id) => document.getElementById(id);
const canvas = $("graph");
const ctx = canvas.getContext("2d");
const tip = $("tip");

const TRAD_COLORS = {
  "Daoism": "#46c9b8",
  "Confucianism": "#7fb2f0",
  "School of Mind": "#a78bfa",
  "Neo-Confucianism": "#8fa6d8",
  "Chan (Zen)": "#f0a3c8",
  "Western philosophy": "#d9b36a",
  "Legalism": "#c98f6a",
  "Mohism": "#89c98f",
  "Military strategy": "#c9a06a",
  "Diplomacy school": "#b79ad0",
  "Historiography": "#c2b280",
  "Literati": "#e0b0a0",
  "Pastoral poetry": "#9fd0a8",
  "Wei-Jin metaphysics": "#b0a0d8",
  "Materialist thought": "#a0b8b0",
  "Enlightenment": "#e0c890",
  "Renaissance polymathy": "#e8b98a",
  "Management": "#90b8c8",
  "Investing / mental models": "#a8c090",
  "Investing / management": "#98b898",
  "Risk management": "#d09090",
  "Behavioral science": "#c0a0c8",
  "Business / mind practice": "#c8a878",
  "Tech investing": "#88c0d0",
  "Psychology": "#e0a8b8",
  "Humanism": "#c8b8a0",
};
const FALLBACK = ["#8fb0c0", "#b0a0c0", "#a0c0b0", "#c0b090", "#90a8b8"];
const colorOf = (t) => TRAD_COLORS[t] || FALLBACK[(String(t).length * 7) % FALLBACK.length];

let nodes = [];
let links = [];
let byId = new Map();
let view = { w: 0, h: 0, dpr: 1 };
let highlight = { sages: new Set(), themes: new Set(), edges: new Set() };
let pinned = null;
let hover = null;

const SESSION = localStorage.getItem("sgg-session") || (() => {
  const id = "s_" + Math.random().toString(36).slice(2, 10);
  localStorage.setItem("sgg-session", id);
  return id;
})();

// ---------- layout ----------
function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  view.dpr = window.devicePixelRatio || 1;
  view.w = rect.width;
  view.h = rect.height;
  canvas.width = Math.floor(rect.width * view.dpr);
  canvas.height = Math.floor(rect.height * view.dpr);
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
}
window.addEventListener("resize", () => { resize(); });

function edgeKey(a, b) { return a < b ? `${a}|${b}` : `${b}|${a}`; }

function build(graph) {
  const deg = new Map();
  graph.influenced.forEach((e) => { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); });
  graph.dialogues.forEach((e) => { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); });

  const R = Math.min(view.w, view.h) * 0.40;
  const short = (s) => String(s || "").split(" (")[0];
  nodes = [];
  graph.sages.forEach((s, i) => {
    const a = (i / graph.sages.length) * Math.PI * 2;
    nodes.push({
      id: s.id, kind: "sage", label: short(s.name_en), labelZh: s.name, tradition: s.tradition_en,
      traditionZh: s.tradition, era: s.era, topic: s.topic, topicEn: s.topic_en,
      r: Math.min(9, 5 + (deg.get(s.id) || 0) * 0.45),
      x: Math.cos(a) * R + (Math.random() - 0.5) * 30,
      y: Math.sin(a) * R * 0.9 + (Math.random() - 0.5) * 30,
      vx: 0, vy: 0,
    });
  });
  graph.themes.forEach((t, i) => {
    const a = (i / graph.themes.length) * Math.PI * 2 + 0.3;
    nodes.push({
      id: t.id, kind: "theme", label: t.name, labelZh: t.name_zh, tradition: "theme",
      r: 4.5, x: Math.cos(a) * R * 1.12, y: Math.sin(a) * R * 1.0, vx: 0, vy: 0,
    });
  });
  byId = new Map(nodes.map((n) => [n.id, n]));

  links = [];
  graph.influenced.forEach((e) => links.push({ a: e.a, b: e.b, kind: "influenced", evidence: e.evidence_en || e.evidence }));
  graph.dialogues.forEach((e) => links.push({ a: e.a, b: e.b, kind: "dialogues", evidence: e.evidence_en || e.evidence, theme: e.theme }));
  graph.addresses.forEach((e) => links.push({ a: e.s, b: e.t, kind: "addresses" }));

  $("stats").innerHTML = `<b>${graph.sages.length}</b> sages · <b>${graph.themes.length}</b> themes · <b>${graph.influenced.length + graph.dialogues.length}</b> intellectual edges · <b>${graph.addresses.length}</b> topic links`;
}

function step() {
  const cx = view.w / 2, cy = view.h / 2;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      let d2 = dx * dx + dy * dy || 1;
      const d = Math.sqrt(d2);
      if (d > 320) continue;
      // inverse-square repulsion, plus a hard core so labels never stack
      const force = Math.min(3.2, 9000 / d2);
      const fx = (dx / d) * force, fy = (dy / d) * force;
      a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
      const minSep = (a.r + b.r) * 4.2;
      if (d < minSep) {
        const push = (minSep - d) * 0.06;
        a.vx -= (dx / d) * push; a.vy -= (dy / d) * push;
        b.vx += (dx / d) * push; b.vy += (dy / d) * push;
      }
    }
  }
  for (const l of links) {
    const a = byId.get(l.a), b = byId.get(l.b);
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    const target = l.kind === "addresses" ? 155 : 112;
    const k = (d - target) * (l.kind === "addresses" ? 0.004 : 0.014);
    const fx = (dx / d) * k, fy = (dy / d) * k;
    a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
  }
  for (const n of nodes) {
    n.vx += (cx - n.x) * 0.004;
    n.vy += (cy - n.y) * 0.004;
    n.vx *= 0.86; n.vy *= 0.86;
    const max = 7;
    n.vx = Math.max(-max, Math.min(max, n.vx));
    n.vy = Math.max(-max, Math.min(max, n.vy));
    n.x += n.vx; n.y += n.vy;
    n.x = Math.max(26, Math.min(view.w - 26, n.x));
    n.y = Math.max(26, Math.min(view.h - 26, n.y));
  }
}

function draw() {
  ctx.clearRect(0, 0, view.w, view.h);

  for (const l of links) {
    const a = byId.get(l.a), b = byId.get(l.b);
    if (!a || !b) continue;
    const warm = highlight.edges.has(`${l.kind}:${edgeKey(l.a, l.b)}`);
    const dim = highlight.sages.size > 0 && !warm;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    if (l.kind === "addresses") {
      ctx.strokeStyle = dim ? "rgba(70,201,184,.03)" : "rgba(70,201,184,.07)";
      ctx.lineWidth = 0.6;
      ctx.setLineDash([]);
    } else if (l.kind === "dialogues") {
      ctx.strokeStyle = warm ? "rgba(217,179,106,.9)" : dim ? "rgba(70,201,184,.08)" : "rgba(70,201,184,.28)";
      ctx.lineWidth = warm ? 1.9 : 0.9;
      ctx.setLineDash([4, 4]);
    } else {
      ctx.strokeStyle = warm ? "rgba(217,179,106,.9)" : dim ? "rgba(154,131,82,.08)" : "rgba(154,131,82,.34)";
      ctx.lineWidth = warm ? 1.9 : 0.9;
      ctx.setLineDash([]);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (warm) {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      ctx.fillStyle = "rgba(217,179,106,.9)";
      ctx.beginPath(); ctx.arc(mx, my, 1.8, 0, Math.PI * 2); ctx.fill();
    }
  }

  // themes sit behind the sages so their labels never cover a face
  for (const n of nodes) {
    if (n.kind !== "theme") continue;
    const hot = highlight.themes.has(n.id);
    const dim = highlight.sages.size > 0 && !hot ? 0.25 : 1;
    ctx.save();
    ctx.translate(n.x, n.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = hot ? "rgba(70,201,184,.95)" : `rgba(70,201,184,${0.5 * dim})`;
    ctx.fillRect(-n.r, -n.r, n.r * 2, n.r * 2);
    ctx.restore();
    ctx.font = `10px "PingFang SC","Microsoft YaHei",system-ui`;
    ctx.fillStyle = hot ? "#9fe8dd" : `rgba(110,150,148,${0.85 * dim})`;
    ctx.textAlign = "center";
    ctx.fillText(n.label, n.x, n.y - n.r - 5);
  }

  for (const n of nodes) {
    if (n.kind !== "sage") continue;
    const hot = highlight.sages.has(n.id);
    const dim = (highlight.sages.size > 0 && !hot) ? 0.22 : 1;
    const isHover = hover === n.id;
    const col = colorOf(n.tradition);
    if (hot || isHover) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r + 7, 0, Math.PI * 2);
      ctx.fillStyle = hexA(col, 0.14);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
    ctx.fillStyle = hexA(col, dim);
    ctx.fill();
    ctx.lineWidth = isHover ? 1.6 : 0.8;
    ctx.strokeStyle = isHover ? "#fff" : hexA("#ffffff", 0.18 * dim);
    ctx.stroke();

    ctx.font = `${hot ? "600 " : ""}11px "PingFang SC","Microsoft YaHei",system-ui`;
    ctx.fillStyle = hot ? "#f3e6c8" : `rgba(190,203,212,${dim})`;
    ctx.textAlign = "center";
    ctx.fillText(n.label, n.x, n.y - n.r - 6);
  }
}

function hexA(hex, a) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

let raf = 0;
function loop() {
  step();
  draw();
  raf = requestAnimationFrame(loop);
}

// ---------- interaction ----------
function nodeAt(x, y) {
  let best = null, bestD = 16;
  for (const n of nodes) {
    const d = Math.hypot(n.x - x, n.y - y);
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

canvas.addEventListener("mousemove", (ev) => {
  const r = canvas.getBoundingClientRect();
  const n = nodeAt(ev.clientX - r.left, ev.clientY - r.top);
  hover = n ? n.id : null;
  if (!n) { tip.hidden = true; canvas.style.cursor = "default"; return; }
  canvas.style.cursor = "pointer";
  tip.hidden = false;
  tip.style.left = Math.min(view.w - 270, ev.clientX - r.left + 12) + "px";
  tip.style.top = Math.max(8, ev.clientY - r.top - 10) + "px";
  if (n.kind === "sage") {
    tip.innerHTML = `<b>${n.label}</b> <span class="muted">${n.labelZh}</span><br><span class="muted">${n.traditionZh} · ${n.era}</span><br>${n.topicEn || n.topic}`;
  } else {
    tip.innerHTML = `<b>${n.label}</b> <span class="muted">${n.labelZh}</span><br><span class="muted">theme</span>`;
  }
});

canvas.addEventListener("mouseleave", () => { tip.hidden = true; hover = null; });

canvas.addEventListener("click", async (ev) => {
  const r = canvas.getBoundingClientRect();
  const n = nodeAt(ev.clientX - r.left, ev.clientY - r.top);
  if (!n) { clearHighlight(); return; }
  if (n.kind !== "sage") return;
  const res = await fetch(`/api/sage/${n.id}`).then((x) => x.json()).catch(() => null);
  if (!res) return;
  highlight = { sages: new Set([n.id]), themes: new Set(), edges: new Set() };
  res.neighbors.forEach((nb) => {
    highlight.sages.add(nb.id);
    const kind = nb.type === "INFLUENCED" ? "influenced" : "dialogues";
    highlight.edges.add(`${kind}:${edgeKey(n.id, nb.id)}`);
  });
  $("stageHint").textContent = `${n.label} connects to ${res.neighbors.filter((x) => x.type !== "ADDRESSES").length} sages`;
});

function clearHighlight() {
  highlight = { sages: new Set(), themes: new Set(), edges: new Set() };
  $("stageHint").textContent = "click a sage to see who it connects to";
}

// ---------- ask ----------
const EXAMPLES = [
  "I keep comparing myself to classmates and freeze when they get ahead",
  "I make plans and then procrastinate, then hate myself for it",
  "I got rejected once and still can't get over it",
  "I can't choose a path because I'm afraid of choosing wrong",
  "I earn enough but it all feels pointless",
];

function renderExamples() {
  $("examples").innerHTML = EXAMPLES.map((e) => `<span class="chip">${escapeHtml(e)}</span>`).join("");
  $("examples").querySelectorAll(".chip").forEach((el) => {
    el.onclick = () => { $("q").value = el.textContent; };
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function ask() {
  const question = $("q").value.trim();
  if (!question) return;
  const btn = $("ask");
  btn.disabled = true;
  btn.textContent = "three agents are walking the graph…";
  clearHighlight();
  try {
    const llm = {
      baseUrl: $("llmBase").value.trim(),
      model: $("llmModel").value.trim(),
      apiKey: $("llmKey").value.trim(),
    };
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, sessionId: SESSION, llm }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    renderAnswer(data);
    applyHighlight(data);
    loadMemory(question);
  } catch (e) {
    $("answerBody").className = "";
    $("answerBody").innerHTML = `<div class="reject">Something broke: ${escapeHtml(e.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = "Ask the graph";
  }
}

function applyHighlight(data) {
  highlight = { sages: new Set(), themes: new Set(), edges: new Set() };
  data.candidates.forEach((c) => highlight.sages.add(c.id));
  data.themes.forEach((t) => highlight.themes.add(t.id));
  data.bridges.forEach((b) => {
    for (let i = 0; i < b.edges.length; i++) {
      const e = b.edges[i];
      const kind = e.type === "INFLUENCED" ? "influenced" : "dialogues";
      highlight.edges.add(`${kind}:${edgeKey(e.from ?? b.nodes[i].id, e.to ?? b.nodes[i + 1].id)}`);
    }
  });
  $("stageHint").textContent = `${data.candidates.length} candidates · ${data.bridges.length} provable bridges`;
}

function renderAnswer(data) {
  const box = $("answerBody");
  box.className = "";
  const themeChips = (data.themes || []).map((t) => `<span class="theme">${escapeHtml(t.name || t.name_zh)}</span>`).join("");

  const cites = (data.cites || []).map((c) => `
    <div class="cite">
      <span class="who">${escapeHtml(c.name_en || c.name)}</span><span class="badge">verified</span>
      <div class="q">“${escapeHtml(c.quote)}”</div>
    </div>`).join("");

  const rejects = (data.rejected || []).map((r) => `
    <div class="reject">blocked a citation: ${escapeHtml(r.reason)} — ${escapeHtml(r.quote || "")}</div>`).join("");

  const bridges = (data.bridges || []).map((b) => {
    const path = b.nodes.map((n) => `<b>${escapeHtml(n.name_en || n.name)}</b>`).join(" <span class='muted'>→</span> ");
    const ev = b.edges.map((e) => `${e.type === "INFLUENCED" ? "lineage" : "dialogue"} — ${escapeHtml(e.evidence_en || e.evidence || "")}`).join("<br>");
    return `<div class="bridge">
      <div class="path">${path}<span class="hop">${b.hops} hop${b.hops > 1 ? "s" : ""}</span></div>
      <div class="ev">${ev}</div>
    </div>`;
  }).join("");

  const cands = data.candidates.map((c) => `
    <div class="cite" style="border-left-color:#d9b36a">
      <span class="who">${escapeHtml(c.name_en || c.name)}</span>
      <span class="muted"> · ${escapeHtml(c.tradition_en || c.tradition)} · ${escapeHtml(c.era_en || c.era)}</span>
      <div class="q">“${escapeHtml(c.quote_en || c.quote)}”</div>
      <div class="muted" style="font-size:11.5px">${escapeHtml(c.core_en || c.core)}</div>
    </div>`).join("");

  const t = data.timing || {};
  box.innerHTML = `
    <div class="answer-head">
      <span class="mode">${escapeHtml(data.mode)}</span>
      <span class="muted" style="font-size:11px">${t.total ?? "?"} ms end to end</span>
    </div>
    <div class="theme-row">${themeChips}</div>
    <div class="answer-text">${escapeHtml(data.answer)}</div>

    ${data.memory?.sharedThemes?.length ? `<div class="section"><h4>Memory</h4>
      <div class="ev">You asked “${escapeHtml(data.memory.previous)}” before — both run on ${escapeHtml((data.memory.sharedThemes || []).join(", "))}.</div>
    </div>` : ""}

    ${bridges ? `<div class="section"><h4>Proof of connection</h4>${bridges}</div>` : ""}
    <div class="section"><h4>Citation gate</h4>
      ${cites || rejects || "No citation survived the gate for this question."}
      <button class="ghost" id="tamper">try forging a quote →</button>
      <div id="tamperOut"></div>
    </div>
    ${cands ? `<div class="section"><h4>Candidates · attached in the graph</h4>${cands}</div>` : ""}
    <div class="section"><h4>Agent trace</h4>
      <ul class="trace">
        <li><span>locator · themes + candidates</span><span>${t.locate ?? "-"} ms</span></li>
        <li><span>bridge · shortest proven path</span><span>${t.bridge ?? "-"} ms</span></li>
        <li><span>memory · recall prior questions</span><span>${t.recall ?? "-"} ms</span></li>
        <li><span>composer · write-up</span><span>${t.compose ?? "-"} ms</span></li>
      </ul>
      <div class="ev" style="margin-top:6px">${escapeHtml((data.trace || []).map((x) => `${x.step}: ${x.text}`).join(" · "))}</div>
    </div>`;

  const tamper = document.getElementById("tamper");
  if (tamper) {
    tamper.onclick = async () => {
      tamper.disabled = true;
      const out = document.getElementById("tamperOut");
      out.innerHTML = `<div class="ev">forging…</div>`;
      const r = await fetch("/api/integrity", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
        .then((x) => x.json()).catch((e) => ({ error: String(e) }));
      if (r.error) { out.innerHTML = `<div class="reject">${escapeHtml(r.error)}</div>`; tamper.disabled = false; return; }
      out.innerHTML = `
        <div class="ev" style="margin-top:8px">genuine quote of ${escapeHtml(r.sage.name_en)} → accepted: <b style="color:#6fbf8b">${r.genuine}</b></div>
        <div class="reject">forged: “${escapeHtml(r.forged)}”<br>→ ${r.forged_blocked ? "blocked by the gate" : "ACCEPTED — that would be a bug"}</div>`;
      tamper.disabled = false;
    };
  }
}

async function loadMemory(current = "") {
  const res = await fetch(`/api/session/${encodeURIComponent(SESSION)}`).then((r) => r.json()).catch(() => null);
  const past = (res?.questions || []).filter((q) => q.text !== current);
  if (!past.length) {
    $("memList").innerHTML = current
      ? `<li class="muted">First question on this session. Ask again on the same theme and the graph will point back at this one.</li>`
      : `<li class="muted">Nothing yet. Every question is stored as connected facts, so the graph can point out when the same root shows up twice.</li>`;
    return;
  }
  $("memList").innerHTML = past.slice(-6).reverse().map((q) => `
    <li>${escapeHtml(q.text)}<span class="t">${escapeHtml((q.themes || []).join(" · "))}</span></li>`).join("");
}

// ---------- boot ----------
(async function boot() {
  resize();
  const graph = await fetch("/api/graph").then((r) => r.json());
  build(graph);
  renderExamples();
  loadMemory();
  $("ask").onclick = ask;
  $("q").addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") ask();
  });
  for (let i = 0; i < 600; i++) step();
  cancelAnimationFrame(raf);
  loop();
})();
