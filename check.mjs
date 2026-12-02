import { chromium } from "file:///E:/%E6%99%BA%E8%B0%B1/hackson-pilot/node_modules/playwright/index.mjs";
import fs from "node:fs";

const url = "http://localhost:5178/_demo.webm";

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.setContent(`<body style="margin:0;background:#000">
  <video id="v" src="${url}" style="width:1600px;height:900px" preload="auto"></video></body>`);

await page.waitForFunction(() => {
  const v = document.getElementById("v");
  return v.readyState >= 1 && v.duration > 1;
}, { timeout: 30000 });

const duration = await page.evaluate(() => document.getElementById("v").duration);
console.log("duration:", duration.toFixed(1), "s");

for (const t of [3, 11, 24, 33, 44, 50, 60, 72, 82]) {
  if (t > duration - 1) continue;
  await page.evaluate(async (tt) => {
    const v = document.getElementById("v");
    await new Promise((r) => {
      v.addEventListener("seeked", r, { once: true });
      v.currentTime = tt;
    });
  }, t);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `demo/raw/frame-${String(t).padStart(2, "0")}.png` });
}
await browser.close();
console.log("frames written");

