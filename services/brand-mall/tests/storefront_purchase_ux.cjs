/* Exercise the public checkout and capture the same views on either revision. */
const { chromium, devices } = require(
  process.env.QA_PLAYWRIGHT || "playwright",
);
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const captureOnly = process.argv.includes("--capture-only");
const out = process.env.QA_OUTPUT;
const products = {
  gounbat: "butterhead",
  onari: "tomato",
  hecale: "tablebox",
  ersa: "rocket",
};
const won = (n) => n.toLocaleString("ko-KR") + "원";
async function api(page, base, name, data = {}) {
  const res = await page.request.post(base + "/api/" + name, { data });
  assert(res.ok(), name + " " + (res.ok() ? "" : await res.text()));
  return res.json();
}
async function shot(page, name) {
  if (!out) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images]
        .filter((i) => {
          const r = i.getBoundingClientRect();
          return r.top < innerHeight && r.bottom > 0;
        })
        .map((i) => i.decode().catch(() => {})),
    );
  });
  await page.screenshot({
    path: path.join(out, name + ".jpg"),
    quality: 85,
    animations: "disabled",
  });
}
async function checkSharedStock(
  browser,
  admin,
  base,
  brand,
  width = 390,
  captureBoundaries = false,
) {
  const cfg = (await api(admin, base, "admin/data")).config;
  const original = cfg.weeks[cfg.week].T;
  const p = await browser.newPage({
    ...(width === 390 ? devices["iPhone 13"] : {}),
    viewport: { width, height: width === 390 ? 844 : 900 },
    deviceScaleFactor: 1,
  });
  const shop = base + "/stores/" + brand + "/#shop";
  const increase = p.locator('[data-id="tomato"][data-qty="1"]');
  try {
    await api(admin, base, "admin/cap", {
      week: cfg.week,
      comp: "T",
      cap: 3,
      confirmed: 3,
      brand: 3,
      smart: 0,
      safety: 0,
    });
    await p.goto(shop);
    await p.locator(".tileadd[data-add=tomato]").click();
    await p.locator(".tileadd[data-add=tablebox]").click();
    assert(await p.locator(".tileadd[data-add=tomato]").isDisabled());
    await p.locator('.mast a[href="#cart"]').click();
    await increase.waitFor();
    if (captureBoundaries) {
      await shot(p, brand + "-" + width + "-stock");
      await p.locator("[data-go-checkout]").click();
      const zip = p.locator("#checkout [name=zip]");
      await zip.fill("12A45");
      await zip.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await shot(p, brand + "-" + width + "-zip");
      return;
    }
    assert(await increase.isDisabled());
    assert(
      (await p.locator(".cartrow .line-limit").first().innerText()).includes(
        "대추방울토마토",
      ),
    );
    assert(await p.locator("[data-go-checkout]").isEnabled());
    await p.locator("[data-remove=tablebox]").press("Enter");
    await p.waitForFunction(
      () => document.activeElement?.dataset.remove === "tomato",
    );
    assert(await increase.isEnabled());
    await increase.click();
    await p.waitForFunction(
      () => document.querySelector(".cartrow output")?.textContent === "2",
    );
    await api(admin, base, "admin/cap", {
      week: cfg.week,
      comp: "T",
      cap: 2,
      confirmed: 2,
      brand: 2,
      smart: 0,
      safety: 0,
    });
    await p.reload();
    await increase.waitFor();
    assert(await increase.isDisabled());
    assert(await p.locator("[data-go-checkout]").isDisabled());
    await p.locator('[data-id=tomato][data-qty="-1"]').click();
    await p.waitForFunction(
      () => document.querySelector("[data-go-checkout]")?.disabled === false,
    );
    await p.locator("[data-remove=tomato]").press("Enter");
    await p.waitForFunction(
      () => document.activeElement?.getAttribute("href") === "#shop",
    );
    await p.keyboard.press("Enter");
    await p.locator("#shopSearch").waitFor();
    await p.locator("[name=query]").fill("루꼴라");
    await p.locator("[name=sort]").selectOption("price");
    await p.locator('[data-filter="전체"]').click();
    assert.equal(await p.locator("[name=query]").inputValue(), "루꼴라");
    assert.equal(await p.locator("[name=sort]").inputValue(), "price");
    assert(
      (await p.locator(".card-heading h3").allTextContents()).every((name) =>
        name.includes("루꼴라"),
      ),
    );
  } finally {
    await api(admin, base, "admin/cap", {
      week: cfg.week,
      comp: "T",
      ...original,
    });
    await p.close();
  }
}
async function checkCatalog(browser, base, brand) {
  const page = await browser.newPage();
  const url = base + "/stores/" + brand + "/";
  const catalog = await api(page, base, "catalog", { storefront: brand });
  const counts = [];
  try {
    for (const [width, height] of [
      [360, 740],
      [390, 844],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      for (const item of catalog.items) {
        await page.goto(url + "#item/" + item.id);
        await page.waitForFunction(
          (name) =>
            document.querySelector("#buyTitle")?.textContent.includes(name),
          item.name,
        );
        await page.evaluate(() => scrollTo(0, 0));
        const metrics = await page.evaluate(() => {
          const rect = (sel) =>
            document.querySelector(sel).getBoundingClientRect();
          const t = rect("#buyTitle"),
            w = rect("#buyTitle span"),
            price = rect(".purchase-intro .bigprice");
          const bottom =
            innerWidth <= 700 ? rect(".mobilebuy").top : innerHeight;
          return {
            visible: [t, w, price].every(
              (r) => r.top >= 0 && r.bottom <= bottom && r.width > 0,
            ),
            overflow: document.documentElement.scrollWidth > innerWidth,
            weight: document.querySelector("#buyTitle span").textContent,
            price: document.querySelector(".purchase-intro .bigprice")
              .textContent,
          };
        });
        assert(
          metrics.visible && !metrics.overflow,
          brand + " " + item.id + " " + width,
        );
        assert.equal(metrics.weight, item.weight);
        assert.equal(metrics.price, won(item.price));
      }
      counts.push({ brand, width, products: catalog.items.length });
      assert.equal(catalog.items.length, 12);
    }
    return counts;
  } finally {
    await page.close();
  }
}
async function run() {
  if (out) fs.mkdirSync(out, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "store-ux-"));
  fs.writeFileSync(path.join(dir, "time"), "13:00");
  const server = spawn(
    "python3",
    [
      "-u",
      process.env.QA_FIXTURE || path.join(__dirname, "clock_server.py"),
      dir,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let browser;
  try {
    const [line] = await once(server.stdout, "data"),
      base = String(line).trim();
    browser = await chromium.launch({ channel: "chrome" });
    const admin = await browser.newPage();
    await api(admin, base, "auth", {
      mode: "operator",
      password: fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim(),
    });
    if (process.argv.includes("--capture-boundaries")) {
      for (const brand of Object.keys(products))
        for (const width of [390, 1440])
          await checkSharedStock(browser, admin, base, brand, width, true);
      return;
    }
    const orders = [],
      errors = [],
      layouts = [];
    if (!captureOnly)
      for (const brand of Object.keys(products))
        await checkSharedStock(browser, admin, base, brand);
    for (const [brand, id] of Object.entries(products))
      for (const width of [390, 1440, 360]) {
        const mobile = width < 600,
          height = width === 390 ? 844 : mobile ? 740 : 900;
        const ctx = await browser.newContext({
          ...(mobile && devices["iPhone 13"]),
          viewport: { width, height },
          deviceScaleFactor: 1,
        });
        const p = await ctx.newPage(),
          root = base + "/stores/" + brand + "/";
        p.setDefaultTimeout(8000);
        p.on("pageerror", (e) => errors.push(e.message));
        await p.goto(root + "#item/" + id);
        await p.locator("#buyTitle").waitFor();
        await p.evaluate(() => scrollTo(0, 0));
        if (!captureOnly && mobile) {
          const visible = await p.evaluate(() => {
            const bar = document
              .querySelector(".mobilebuy")
              .getBoundingClientRect();
            const title = document
              .querySelector("#buyTitle")
              .getBoundingClientRect();
            const price = document
              .querySelector(".purchase-intro .bigprice")
              .getBoundingClientRect();
            const weight = document
              .querySelector("#buyTitle span")
              .getBoundingClientRect();
            return (
              [title, price, weight].every(
                (r) => r.top >= 0 && r.bottom <= bar.top && r.width > 0,
              ) && bar.bottom <= innerHeight + 1
            );
          });
          assert(visible, brand + " 상품명과 구매 버튼 " + width);
        }
        if (width === 360) {
          await ctx.close();
          continue;
        }
        await shot(p, brand + "-" + width + "-detail");
        if (brand === "ersa") {
          await p.goto(root + "#shop");
          await p.locator(".cardphoto").first().waitFor();
          await p
            .locator(".grid-products")
            .first()
            .evaluate((el) =>
              scrollTo(0, scrollY + el.getBoundingClientRect().top - 60),
            );
          await shot(p, brand + "-" + width + "-shelf");
        } else if (brand === "gounbat") {
          const raw = p
            .locator(".gallerytabs button")
            .filter({ hasText: /원물 보기|겉잎과 속잎/ });
          await raw.click();
          await p
            .locator(".producthero")
            .evaluate((el) =>
              scrollTo(0, scrollY + el.getBoundingClientRect().top - 70),
            );
          await shot(p, brand + "-" + width + "-leaf");
        }
        if (captureOnly) {
          await ctx.close();
          continue;
        }
        await p.goto(root + "#shop");
        const add = p.locator('.tileadd[data-add="' + id + '"]').first();
        if (mobile) await add.tap();
        else await add.click();
        await p.locator('.mast a[href="#cart"]').click();
        await p.locator("[data-go-checkout]").waitFor();
        assert.equal(await p.locator("#toast.show").count(), 0);
        const line = p.locator('[data-purchase-sku="' + id + '"]');
        await line.locator('[data-qty="1"]').click();
        await p.waitForFunction(
          () => document.querySelector(".cartrow output")?.textContent === "2",
        );
        await p.locator("[data-go-checkout]").click();
        const form = p.locator("#checkout");
        await form.waitFor();
        const zip = form.locator("[name=zip]");
        await zip.fill("04");
        assert.equal(await p.locator("#zipcheck").innerText(), "");
        await zip.blur();
        assert(
          (await p.locator("#zipcheck").innerText()).includes("숫자 5자리"),
        );
        for (const [value, valid] of [
          ["12A45", false],
          ["63000", false],
          ["04524", true],
        ]) {
          await zip.fill(value);
          assert.equal(
            await zip.evaluate((el) => el.validity.valid),
            valid,
            value,
          );
          assert.equal(
            (await p.locator("#zipcheck").innerText()).includes("배송 가능한"),
            valid,
          );
        }
        for (const [name, value] of Object.entries({
          name: "구매 검수",
          phone: "01000000000",
          address: "검수로 10 시험 수령지",
        }))
          await form.locator('[name="' + name + '"]').fill(value);
        await form.locator("[name=agree]").check();
        const quote = await api(p, base, "quote", {
          cart: { [id]: 2 },
          storefront: brand,
        });
        const pay = form.locator("[type=submit]");
        assert((await pay.innerText()).includes(won(quote.total)));
        if (mobile) await pay.tap();
        else await pay.click();
        await p
          .locator(".receipt h2")
          .waitFor()
          .catch(async (error) => {
            console.error(
              brand,
              width,
              (await p.locator("#main").innerText()).slice(-900),
            );
            throw error;
          });
        const oid = await p.locator(".receipt h2").innerText();
        assert.equal(
          await p.locator(".receipt-amount b").innerText(),
          won(quote.total),
        );
        const receiptLine = p.locator(
          '[data-purchase-sku="' + id + '"] .line-quantity',
        );
        assert(
          (await receiptLine.innerText()).includes(
            "2" + (id === "tablebox" ? "상자" : "팩"),
          ),
        );
        const { order } = await api(p, base, "order", {
          id: oid,
          storefront: brand,
        });
        assert.equal(order.brand, brand);
        assert.equal(order.total, quote.total);
        assert.deepEqual(
          order.lines.map((l) => [l.id, l.qty]),
          [[id, 2]],
        );
        assert.equal(order.status, "결제완료");
        assert(order.virtualPayment.approvalKey);
        await shot(p, brand + "-" + width + "-complete");
        orders.push({
          brand,
          width,
          id,
          units: 2,
          total: quote.total,
          order: oid,
          status: order.status,
        });
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        await ctx.close();
      }
    if (!captureOnly) {
      for (const brand of Object.keys(products))
        layouts.push(...(await checkCatalog(browser, base, brand)));
      const data = await api(admin, base, "admin/data");
      assert.equal(data.orders.length, 8);
      for (const evidence of orders) {
        const row = data.orders.find((o) => o.id === evidence.order);
        assert.equal(row.brand, evidence.brand);
        assert.equal(row.total, evidence.total);
        assert.equal(row.status, evidence.status);
        assert.deepEqual(
          row.lines.map((l) => [l.id, l.qty]),
          [[evidence.id, evidence.units]],
        );
      }
      assert.equal(new Set(orders.map((o) => o.order)).size, 8);
      assert.deepEqual(errors, []);
      if (out)
        fs.writeFileSync(
          path.join(out, "layouts.json"),
          JSON.stringify(layouts, null, 2) + "\n",
        );
      if (out)
        fs.writeFileSync(
          path.join(out, "orders.json"),
          JSON.stringify(orders, null, 2) + "\n",
        );
    }
    console.log(
      "PASS",
      captureOnly ? "before capture" : orders.length + " storefront orders",
    );
  } finally {
    if (browser) await browser.close();
    server.kill();
    await once(server, "exit");
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
