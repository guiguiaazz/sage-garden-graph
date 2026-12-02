import { chromium } from "file:///E:/%E6%99%BA%E8%B0%B1/hackson-pilot/node_modules/playwright/index.mjs";

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on("pageerror", (e) => console.log("PAGE EXC:", String(e).slice(0, 200)));

await page.goto("http://localhost:5178", { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
await page.screenshot({ path: "shots/01-empty.png" });

await page.fill("#q", "I keep comparing myself to classmates and freeze when they get ahead");
await page.click("#ask");
await page.waitForFunction(() => document.getElementById("tamper"), { timeout: 30000 });
await page.waitForTimeout(1800);
await page.screenshot({ path: "shots/03-answer.png" });

// scroll the answer column to the proof + gate sections
await page.evaluate(() => {
  const col = document.querySelector(".col-answer");
  const sec = [...col.querySelectorAll(".section")].find((s) => s.textContent.includes("Proof of connection"));
  if (sec) sec.scrollIntoView({ block: "start" });
});
await page.waitForTimeout(600);
await page.screenshot({ path: "shots/04-proof.png" });

// tamper test
await page.click("#tamper");
await page.waitForTimeout(1500);
await page.evaluate(() => document.getElementById("tamperOut")?.scrollIntoView({ block: "center" }));
await page.waitForTimeout(400);
await page.screenshot({ path: "shots/05-tamper.png" });
console.log("TAMPER:", await page.textContent("#tamperOut"));
console.log("GATE:", (await page.textContent(".col-answer")).slice(0, 500));

await browser.close();
