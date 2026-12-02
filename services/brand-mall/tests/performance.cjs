const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harvest-perf-"));
const server = spawn(
  "python3",
  ["-u", "server.py", "--port", "0", "--data", dir],
  { cwd: path.resolve(__dirname, "..") },
);
let browser;
(async () => {
  const base = await new Promise((r) =>
    server.stdout.once("data", (b) => r(b.toString().split("\n")[0])),
  );
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const result = [];
  const products = [
    ["gounbat", "butterhead"],
    ["onari", "tomato"],
    ["hecale", "tablebox"],
    ["ersa", "rocket"],
  ];
  for (const [store, sku] of products) {
    for (let i = 0; i < 3; i++) {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const p = await ctx.newPage();
      const c = await ctx.newCDPSession(p);
      await c.send("Network.enable");
      await c.send("Network.setCacheDisabled", { cacheDisabled: true });
      await c.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 150,
        downloadThroughput: 1600000 / 8,
        uploadThroughput: 750000 / 8,
        connectionType: "cellular4g",
      });
      await c.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await p.addInitScript(() => {
        window.paint = [];
        new PerformanceObserver((list) => {
          for (const e of list.getEntries())
            window.paint.push({
              ms: Math.round(e.startTime),
              element: e.element?.tagName,
              asset: e.url?.split("/").pop(),
            });
        }).observe({ type: "largest-contentful-paint", buffered: true });
      });
      await p.goto(base + "/stores/" + store + "/item/" + sku);
      await p.locator(".buybox h1").waitFor();
      await p.waitForLoadState("networkidle");
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(500);
      result.push({
        store,
        sku,
        ...(await p.evaluate(() => window.paint.at(-1))),
      });
      await ctx.close();
    }
  }
  const out = {
    device: "Chrome 390x844 @2x",
    network: "1.6 Mbps down / 750 Kbps up / 150 ms latency",
    cpu: "4x slowdown",
    cache: "cold each run",
    runs: result,
  };
  console.log(JSON.stringify(out, null, 2));
  if (result.some((x) => !x.ms || x.ms > 2500)) process.exitCode = 2;
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    server.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
