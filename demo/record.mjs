// demo/record.mjs — records the 80-second screen-share demo, with captions burned in.
// Playwright is installed outside the repo; adjust the import if you re-run this.
import { chromium } from "file:///E:/%E6%99%BA%E8%B0%B1/hackson-pilot/node_modules/playwright/index.mjs";

const OUT = "demo/raw";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  recordVideo: { dir: OUT, size: { width: 1600, height: 900 } },
});
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGE EXC:", String(e).slice(0, 160)));

await page.goto("http://localhost:5178", { waitUntil: "networkidle" });
await sleep(1200);

// caption strip + title card, injected into the page so they land in the recording
await page.evaluate(() => {
  const s = document.createElement("style");
  s.textContent = `
    #demoCap{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);z-index:9999;
      max-width:1180px;padding:11px 22px;border-radius:999px;background:rgba(8,14,18,.88);
      border:1px solid rgba(226,177,90,.35);color:#f0e6d6;font:500 19px/1.35 ui-sans-serif,system-ui;
      letter-spacing:.01em;opacity:0;transition:opacity .35s ease;backdrop-filter:blur(6px);
      box-shadow:0 12px 40px rgba(0,0,0,.5);text-align:center}
    #demoCap.on{opacity:1}
    #demoTitle{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:18px;background:#080d11;transition:opacity .7s ease}
    #demoTitle h1{margin:0;font:700 54px/1.1 ui-serif,Georgia;color:#f3e7d0;letter-spacing:.01em}
    #demoTitle p{margin:0;color:#9fb0bd;font:400 21px/1.5 ui-sans-serif,system-ui}
    #demoTitle small{color:#6d7d89;font:400 15px/1.6 ui-sans-serif;letter-spacing:.14em;text-transform:uppercase}
  `;
  document.head.appendChild(s);
  const cap = document.createElement("div");
  cap.id = "demoCap";
  document.body.appendChild(cap);
  const t = document.createElement("div");
  t.id = "demoTitle";
  t.innerHTML = `<small>Relate by Neo4j Hackathon</small>
    <h1>Sage Garden Graph</h1>
    <p>“Who should I read?” — answered with a path you can check,<br>and quotes the graph can prove.</p>`;
  document.body.appendChild(t);
});

const cap = async (text) => {
  await page.evaluate((x) => {
    const el = document.getElementById("demoCap");
    el.textContent = x;
    el.classList.add("on");
  }, text);
};
const capOff = () => page.evaluate(() => document.getElementById("demoCap").classList.remove("on"));
const scrollTo = (label) => page.evaluate((l) => {
  const sec = [...document.querySelectorAll(".col-answer .section, .col-answer section")]
    .find((s) => s.textContent.trim().startsWith(l));
  sec?.scrollIntoView({ block: "start", behavior: "smooth" });
}, label);

await sleep(4200);
await page.evaluate(() => {
  const t = document.getElementById("demoTitle");
  t.style.opacity = "0";
  setTimeout(() => t.remove(), 800);
});
await sleep(900);

await cap("36 thinkers, 45 documented edges — one embedded graph file. No server, no vector index.");
await sleep(5200);

await cap("Describe the situation you are stuck in. Nothing else.");
await page.click("#q");
await page.type("#q", "I keep comparing myself to classmates and freeze when they get ahead", { delay: 26 });
await sleep(900);

await cap("Locator: themes first, then at most two sages per tradition — so it never returns three Daoists.");
await page.click("#ask");
await sleep(5200);

await cap("Bridge: shortestPath over influence and dialogue edges, cross-tradition links first.");
await sleep(5200);

await cap("Every hop carries its evidence. Not “these texts are similar” — “these two are connected, and here is why.”");
await scrollTo("Proof of connection");
await sleep(6200);

await cap("And every quote is substring-verified against the sage record it claims to come from.");
await scrollTo("Citation gate");
await sleep(5400);

await cap("Watch: take a real Socrates line, change one word.");
await page.click("#tamper");
await sleep(3600);
await page.evaluate(() => {
  const t = [...document.querySelectorAll(".col-answer *")].find((n) => n.textContent.trim().startsWith("genuine quote of"));
  t?.scrollIntoView({ block: "center", behavior: "smooth" });
});
await sleep(2600);
await cap("The real quote passes. The altered one never reaches the reader.");
await sleep(4200);

await cap("Each question is written back into the graph — theme edges, sage edges. So the second time, it remembers.");
await page.fill("#q", "I got rejected once and still can't get over it");
await page.click("#ask");
await sleep(4600);
await page.evaluate(() => document.querySelector("#memList")?.scrollIntoView({ block: "center" }));
await sleep(4400);
await cap("Different problem, different sages — but one of them is the same. The graph says so.");
await sleep(4200);

await capOff();
await page.evaluate(() => {
  const t = document.createElement("div");
  t.id = "demoEnd";
  t.style.cssText = "position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#080d11;color:#f3e7d0;font-family:ui-serif,Georgia";
  t.innerHTML = `<div style="font:700 46px/1.15 ui-serif,Georgia">Sage Garden Graph</div>
    <div style="color:#9fb0bd;font:400 20px/1.6 ui-sans-serif">npm install && npm start</div>
    <div style="color:#c8a15f;font:400 18px/1.6 ui-monospace">github.com/誉恩/sage-garden-graph</div>
    <div style="color:#5e6e7a;font:400 14px/1.6 ui-sans-serif;letter-spacing:.16em;text-transform:uppercase">Context, Connected</div>`;
  document.body.appendChild(t);
});
await sleep(6000);

const video = page.video();
await ctx.close();
await browser.close();
console.log("saved:", await video.path());
