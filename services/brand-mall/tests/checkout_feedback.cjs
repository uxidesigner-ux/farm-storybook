// Exercise real storefront inputs against an isolated instance. Hold the real
// checkout response until the pending state and physical double input are observed.
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const app = process.env.QA_APP || path.resolve(__dirname, "..");
const baseline = Boolean(process.env.QA_BASELINE);
const output = process.env.QA_OUTPUT;
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "checkout-feedback-"));
const server = spawn(
  "python3",
  ["-u", "server.py", "--port", "0", "--data", folder],
  { cwd: app },
);
const products = {
  gounbat: "butterhead",
  onari: "tomato",
  hecale: "tablebox",
  ersa: "rocket",
};
const viewports = {
  desktop: { width: 1440, height: 960 },
  mobile: { width: 390, height: 844 },
};

async function journey(browser, base, brand, device) {
  const mobile = device === "mobile",
    sku = products[brand],
    unit = sku === "tablebox" ? "상자" : "팩";
  const context = await browser.newContext({
    viewport: viewports[device],
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const act = (el) => (mobile ? el.tap() : el.click());
  const dir = output && path.join(output, brand, device);
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const shot = async (el, name) => {
    if (!dir) return;
    await el.screenshot({ path: path.join(dir, name + ".png") });
    await page.screenshot({
      path: path.join(dir, name + "-screen.jpg"),
      quality: 83,
      mask: [page.locator(".key:visible")],
    });
  };
  let release;
  try {
    await page.goto(base + "/stores/" + brand + "/");
    const add = page.locator('.tileadd[data-add="' + sku + '"]');
    const card = add.locator("xpath=ancestor::article"),
      image = card.locator(".cardphoto img").first();
    const frame = card.locator(".cardphoto");
    await image.scrollIntoViewIfNeeded();
    await image.evaluate((img) => img.decode());
    const bounds = await frame.boundingBox();
    if (!mobile) {
      await frame.hover();
      if (!baseline)
        await page.waitForFunction(
          (el) => +getComputedStyle(el).scale === 1.09,
          await image.elementHandle(),
        );
    }
    const scale = await image.evaluate(
      (el) => Number.parseFloat(getComputedStyle(el).scale) || 1,
    );
    assert.equal(scale, baseline || mobile ? 1 : 1.09);
    assert.deepEqual(await frame.boundingBox(), bounds);
    await shot(card, "image");
    if (!mobile && !baseline) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(
        await image.evaluate((el) => getComputedStyle(el).scale),
        "none",
      );
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
    const name = await card.locator("h3").innerText();
    for (let qty = 1; qty <= 2; qty++) {
      await act(add);
      assert.equal(await page.locator(".basket em").innerText(), String(qty));
      assert(
        (await page.locator("#toast").innerText()).includes("총 " + qty + unit),
      );
      if (!baseline) {
        for (const mirror of await page
          .locator('.quick-cart[data-add="' + sku + '"]')
          .all()) {
          assert.equal(
            await mirror.locator(".in-cart-count").innerText(),
            String(qty),
          );
          assert(
            (await mirror.getAttribute("aria-label")).includes(qty + unit),
          );
        }
      }
    }
    if (!mobile) await page.mouse.move(0, 0);
    await shot(card, "added");
    await page.reload();
    if (!baseline)
      assert.equal(await add.locator(".in-cart-count").innerText(), "2");
    await act(page.locator('.mast a[href="#cart"]'));
    const line = page.locator('[data-purchase-sku="' + sku + '"]');
    assert.equal(await line.locator("output").innerText(), "2");
    await shot(page.locator(".basketitems"), "cart");
    await act(page.locator("[data-go-checkout]"));
    const form = page.locator("#checkout"),
      pay = form.locator('[type="submit"]');
    assert.equal(
      await form.locator(".line-quantity").innerText(),
      "주문 수량 2" + unit,
    );
    if (!baseline && brand === "onari") {
      await page.goto(base + "/stores/onari/#checkout/");
      await page.reload();
    }
    const label = await pay.innerText(),
      amount = label.split(" ")[0];
    for (const [key, value] of Object.entries({
      zip: "04524",
      name: "검증 고객",
      phone: "01000000000",
      address: "시험 주소 101호",
    })) {
      await form.locator('[name="' + key + '"]').fill(value);
    }
    await act(form.locator("[name=agree]"));
    const orders = async () => {
      const r = await context.request.post(base + "/api/orders", {
        data: { storefront: brand },
      });
      assert(r.ok());
      return (await r.json()).orders;
    };
    if (!baseline && brand === "ersa") {
      await form.locator("[name=method]").selectOption("fail");
      await act(pay);
      await form.locator(".feedback").filter({ hasText: "거절" }).waitFor();
      assert.equal((await orders()).length, 0);
      assert.equal(await pay.innerText(), label);
      assert.equal(
        await form.locator("[name=address]").inputValue(),
        "시험 주소 101호",
      );
      await form.locator("[name=method]").selectOption("mock");
    }
    const hold = new Promise((resolve) => {
      release = resolve;
    });
    let committed;
    const ready = new Promise((resolve) => {
      committed = resolve;
    });
    const lostConfirmation = !baseline && brand === "hecale";
    const addWhilePending = !baseline && brand === "onari";
    let submitted = 0,
      body;
    await page.route("**/api/checkout", async (route) => {
      submitted++;
      const requestBody = route.request().postDataJSON();
      if (body) assert.equal(body.attempt, requestBody.attempt);
      body = requestBody;
      const response = await route.fetch();
      committed();
      await hold;
      if (lostConfirmation && submitted === 1)
        await route.abort("connectionreset");
      else await route.fulfill({ response });
    });
    await pay.scrollIntoViewIfNeeded();
    const r = await pay.boundingBox();
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2;
    if (mobile) {
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y);
    } else await page.mouse.dblclick(x, y, { delay: 35 });
    await pay.locator("xpath=self::*[@disabled]").waitFor();
    const pending = await pay.innerText();
    if (!baseline) {
      assert.equal(pending, amount + " 결제 승인 중…");
      assert.equal(await pay.getAttribute("aria-busy"), "true");
      assert(await form.locator("[name=address]").isDisabled());
      assert(await form.locator("[name=agree]").isDisabled());
      assert(
        await form
          .getByRole("status")
          .filter({ hasText: "승인 결과" })
          .isVisible(),
      );
    }
    await ready;
    const placed = await orders();
    assert.equal(placed.length, 1);
    assert.equal(submitted, 1);
    await shot(page.locator("#checkoutSummary"), "pending");
    if (addWhilePending) {
      await act(page.locator(".mast .logo"));
      await act(page.locator('.tileadd[data-add="basil"]'));
      await act(page.locator('.mast a[href="#cart"]'));
      await act(page.locator("[data-go-checkout]"));
      await page.getByRole("heading", { name: "결제 승인 중" }).waitFor();
      assert.equal(await page.locator("#checkout").count(), 0);
    }
    release();
    if (lostConfirmation) {
      await form.locator(".feedback").filter({ hasText: "연결" }).waitFor();
      assert.equal(await pay.innerText(), label);
      assert.equal(
        await form.locator("[name=address]").inputValue(),
        "시험 주소 101호",
      );
      await act(page.locator(".mast .logo"));
      await act(page.locator('.tileadd[data-add="basil"]').first());
      await act(page.locator('.mast a[href="#cart"]'));
      if (!mobile) {
        await act(page.locator('[data-remove="basil"]'));
        await page.locator('[data-purchase-sku="basil"]').waitFor({ state: "detached" });
      }
      await act(page.locator("[data-go-checkout]"));
      await page.locator(".receipt").waitFor();
      assert.equal(submitted, 1, "retry recovers the already approved order");
    }
    const receipt = page.locator(".receipt");
    const id = await receipt.locator("h2").innerText();
    assert.equal(id, placed[0].id);
    assert.equal(
      await receipt.locator(".receipt-amount b").innerText(),
      amount,
    );
    assert.equal(
      await page.locator(".receipt-products .line-quantity").innerText(),
      "주문 수량 2" + unit,
    );
    assert((await receipt.innerText()).includes("결제 완료"));
    await shot(page.locator(".purchase-record"), "complete");
    // A lost confirmation can cause independent retries of the same payment.
    for (const retry of await Promise.all(
      [1, 2].map(() =>
        context.request.post(base + "/api/checkout", { data: body }),
      ),
    )) {
      assert(retry.ok());
      assert.equal((await retry.json()).id, id);
    }
    await act(page.locator('.mast a[href="#orders"]'));
    await page.locator(".purchase-order").first().waitFor();
    assert.equal(await page.locator(".purchase-order").count(), 1);
    assert((await page.locator(".purchase-order").innerText()).includes(id));
    assert.equal((await orders()).length, 1);
    assert.equal(
      await page.locator(".basket em").innerText(),
      (addWhilePending || (lostConfirmation && mobile)) ? "1" : "0",
    );
    if (addWhilePending) {
      await act(page.locator('.mast a[href="#cart"]'));
      assert.equal(
        await page.locator('[data-purchase-sku="basil"] output').innerText(),
        "1",
      );
      assert.equal(
        await page.locator('[data-purchase-sku="tomato"]').count(),
        0,
      );
    }
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (!baseline && brand === "gounbat") {
      await act(page.locator(".mast .logo"));
      let count = 0;
      while ((await add.isEnabled()) && count < 100) {
        await act(add);
        count++;
      }
      assert(await add.isDisabled());
      assert.equal(
        await add.locator(".in-cart-count").innerText(),
        String(count),
      );
      assert.equal(
        await add.evaluate((el) => getComputedStyle(el).opacity),
        "1",
      );
    }
    assert.deepEqual(errors, []);
    return {
      brand,
      device,
      sku,
      name,
      quantity: 2,
      unit,
      amount,
      scale,
      pending,
      id,
      doubleInputRequests: 1,
      confirmationRetry: lostConfirmation,
      orders: 1,
    };
  } finally {
    release?.();
    await context.close();
  }
}

(async () => {
  let browser;
  try {
    const base = await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.stdout.once("data", (data) =>
        resolve(data.toString().split("\n")[0]),
      );
    });
    browser = await chromium.launch({ channel: "chrome" });
    const results = [];
    for (const brand of Object.keys(products)) {
      results.push(
        ...(await Promise.all(
          Object.keys(viewports).map((device) =>
            journey(browser, base, brand, device),
          ),
        )),
      );
      console.log(brand, "desktop and mobile passed");
    }
    const sql = "select key from records where kind='order' order by key";
    const script =
      "import sqlite3,sys,json; print(json.dumps([r[0] for r in sqlite3.connect(sys.argv[1]).execute(sys.argv[2])]))";
    const stored = JSON.parse(
      execFileSync(
        "python3",
        ["-c", script, path.join(folder, "store.sqlite"), sql],
        { encoding: "utf8" },
      ),
    );
    assert.deepEqual(stored, results.map((row) => row.id).sort());
    if (output)
      fs.writeFileSync(
        path.join(output, "results.json"),
        JSON.stringify(results, null, 2),
      );
    console.log("Verified all", stored.length, "distinct SQLite orders.");
  } finally {
    await browser?.close();
    server.kill();
    fs.rmSync(folder, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
