// Screenshot helper: launches headless Chromium and captures the given routes.
// Usage: node scripts/shoot.mjs <baseUrl> <route> [route...]
//   node scripts/shoot.mjs http://localhost:3000 / /reservations /properties
// Writes PNGs to /tmp/mn-shots/<slug>.png and prints each path.

import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const [baseUrl, ...routes] = process.argv.slice(2);
if (!baseUrl || routes.length === 0) {
  console.error("usage: node scripts/shoot.mjs <baseUrl> <route> [route...]");
  process.exit(1);
}

const outDir = "/tmp/mn-shots";
mkdirSync(outDir, { recursive: true });

const slug = (r) =>
  r === "/" ? "home" : r.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-");

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});

for (const route of routes) {
  const url = `${baseUrl}${route}`;
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
  } catch {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  }
  await page.waitForTimeout(600); // let fonts/transitions settle
  const file = `${outDir}/${slug(route)}.png`;
  await page.screenshot({ path: file, fullPage: true });
  console.log(file);
}

await browser.close();
