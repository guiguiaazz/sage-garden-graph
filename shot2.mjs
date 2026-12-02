import { chromium } from "file:///E:/%E6%99%BA%E8%B0%B1/hackson-pilot/node_modules/playwright/index.mjs";

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on("pageerror", (e) => console.log("PAGE EXC:", String(e).slice(0, 200)));

await page.goto("http://localhost:5178", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

// point the router at the mock endpoint, exactly as a judge would with their own key
await page.click(".router summary");
await page.fill("#llmBase", "http://localhost:5199/v1");
await page.fill("#llmModel", "mock-gate-demo");
await page.fill("#llmKey", "mock");

await page.fill("#q", "I keep comparing myself to classmates and freeze when they get ahead");
await page.click("#ask");
await page.waitForFunction(() => document.getElementById("tamper"), { timeout: 40000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: "shots/06-llm.png" });

await page.evaluate(() => {
  const sec = [...document.querySelectorAll(".col-answer .section")].find((s) => s.textContent.includes("Citation gate"));
  sec?.scrollIntoView({ block: "start" });
});
await page.waitForTimeout(500);
await page.screenshot({ path: "shots/07-llm-gate.png" });

console.log("PANEL:\n" + (await page.textContent(".col-answer")).slice(0, 1400));
await browser.close();
