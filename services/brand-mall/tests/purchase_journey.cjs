const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { spawn } = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const stage = process.env.QA_BASELINE ? "before" : "after",
  proof = process.env.QA_OUTPUT,
  app = process.env.QA_APP || path.resolve(__dirname, ".."),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "purchase-path-"));
const server = spawn(
  "python3",
  ["-u", "server.py", "--port", "0", "--data", dir],
  { cwd: app },
);
let browser;
const checks = [],
  issues = [];
async function changedBoxRequiresReview(base) {
  const admin = await browser.newContext(),
    buyer = await browser.newContext({ viewport: { width: 320, height: 760 } });
  const api = async (route, data) => {
    const response = await admin.request.post(base + "/api/" + route, { data });
    assert(response.ok(), await response.text());
  };
  const page = await buyer.newPage();
  page.setDefaultTimeout(6500);
  try {
    await api("auth", {
      mode: "operator",
      password: fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim(),
    });
    await page.goto(base + "/stores/hecale/#shop");
    await page.locator('[data-add="tablebox"]').click();
    await page.locator('.mast a[href="#cart"]').click();
    await page.locator("[data-go-checkout]").click();
    for (const [name, value] of Object.entries({
      zip: "04524",
      name: "검증 고객",
      phone: "01000000000",
      address: "시험 주소 102호",
    }))
      await page.locator('#checkout [name="' + name + '"]').fill(value);
    await page.locator("#checkout [name=agree]").check();
    await api("admin/sku", {
      id: "tablebox",
      components: { T: 0, R: 2, B: 1 },
    });
    await page.locator("#checkout [type=submit]").click();
    await page.locator(".checkout-notice:not([hidden])").waitFor();
    assert.equal(
      await page.locator("#checkout [name=agree]").isChecked(),
      false,
    );
    assert.equal(
      await page.locator("#checkout [name=address]").inputValue(),
      "시험 주소 102호",
    );
    assert.equal(
      (
        await (
          await buyer.request.post(base + "/api/orders", {
            data: { storefront: "hecale" },
          })
        ).json()
      ).orders.length,
      0,
    );
    assert(
      (await page.locator(".purchase-line").innerText()).includes(
        "루꼴라 50 g × 2팩",
      ),
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.locator("#checkout [name=agree]").check();
    await page.locator("#checkout [type=submit]").click();
    await page.locator(".receipt").waitFor();
    await api("admin/sku", {
      id: "tablebox",
      components: { T: 1, R: 1, B: 0 },
    });
    await page.locator('.mast a[href="#orders"]').click();
    await page.locator(".orderrow").waitFor();
    await page.locator(".orderrow").click();
    await page.locator(".receipt").waitFor();
    const line = page.locator(".receipt-products .purchase-line");
    assert((await line.innerText()).includes("버터헤드레터스 100 g × 1팩"));
    assert.equal(await line.locator(".live-packs img").count(), 2);
    await page.goto(base + "/stores/onari/#shop");
    for (let i = 0; i < 3; i++)
      await page.locator('[data-add="tomato"]').click();
    await page.locator('.mast a[href="#cart"]').click();
    const plus = page.locator('[data-id="tomato"][data-qty="1"]');
    await plus.waitFor();
    let releaseQuote, signalQuote;
    const release = new Promise((r) => {
      releaseQuote = r;
    });
    const started = new Promise((r) => {
      signalQuote = r;
    });
    await page.route(
      "**/api/quote",
      async (route) => {
        signalQuote();
        await release;
        await route.continue();
      },
      { times: 1 },
    );
    await plus.evaluate((b) => {
      b.click();
      b.click();
    });
    await started;
    await page.locator('[data-remove="tomato"]').focus();
    releaseQuote();
    await page.locator('[data-id="tomato"][data-qty="1"]:disabled').waitFor();
    assert.equal(await page.locator(".cartrow .qty output").innerText(), "4");
    assert.equal(
      await page.locator(":focus").getAttribute("data-remove"),
      "tomato",
    );
    await page.locator("[data-go-checkout]").click();
    for (const [name, value] of Object.entries({
      zip: "04524",
      name: "검증 고객",
      phone: "01000000000",
      address: "시험 주소 102호",
    }))
      await page.locator('#checkout [name="' + name + '"]').fill(value);
    await page.locator("#checkout [name=agree]").check();
    await api("admin/sku", { id: "tomato", paused: true });
    await page.locator("#checkout [type=submit]").click();
    await page.getByRole("link", { name: "장바구니 조정" }).click();
    await page.locator("[data-go-checkout]:disabled").waitFor();
    assert.equal(await page.locator(".cartrow").count(), 1);
    console.log(
      "PASS changed pack, renewed consent, retained address and historical composition",
    );
  } finally {
    await buyer.close();
    await admin.close();
  }
}
(async () => {
  const base = await new Promise((r, j) => {
    server.once("error", j);
    server.once("exit", (code) => j(new Error("Test server stopped: " + code)));
    server.stdout.once("data", (d) => r(d.toString().split("\n")[0]));
  });
  browser = await chromium.launch({ channel: "chrome" });
  if (proof) fs.mkdirSync(proof, { recursive: true });
  for (const width of [390, 1440])
    for (const brand of ["gounbat", "onari", "hecale", "ersa"]) {
      const ctx = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 960 },
        reducedMotion: "reduce",
      });
      const p = await ctx.newPage();
      p.setDefaultTimeout(6500);
      p.on("pageerror", (e) => issues.push(e.message));
      p.on("response", (r) => {
        if (r.status() >= 400) issues.push(r.status() + " " + r.url());
      });
      const target = (route) => base + "/stores/" + brand + "/#" + route;
      const shown = async (pageType) => {
        await p
          .locator(
            'html[data-page="' + pageType + '"] #main[aria-busy="false"] h1',
          )
          .waitFor();
        await p.evaluate(() => document.fonts.ready);
      };
      const capture = async (pageType, label) => {
        await shown(pageType);
        await p.locator("#toast.show").waitFor({ state: "hidden" });
        await p.evaluate(async () => {
          await Promise.all(
            [...document.querySelectorAll("main img")].map((i) => i.decode()),
          );
          window.scrollTo(0, 0);
        });
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        if (proof) {
          const filename = brand + "-" + width + "-" + label + ".jpg";
          const options = {
            quality: 87,
            mask: [p.locator(".key:visible")],
            maskColor: "#d8d3c8",
          };
          await p.screenshot({ ...options, path: path.join(proof, filename) });
          const full = path.join(proof, "전체");
          fs.mkdirSync(full, { recursive: true });
          await p.screenshot({
            ...options,
            fullPage: true,
            path: path.join(full, filename),
          });
        }
        if (stage === "after" && brand === "onari" && process.env.QA_AXE) {
          await p.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
          const findings = await p.evaluate(async () =>
            (
              await axe.run(document, {
                runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
              })
            ).violations.map((v) => v.id),
          );
          assert.deepEqual(findings, [], brand + " " + width + " " + label);
        }
        checks.push([brand, width, label]);
      };
      const verify = async (root, cart = false) => {
        if (stage === "before") return;
        const group = p.locator(root);
        for (const [id, num, amount] of [
          ["tomato", 2, "25,800원"],
          ["tablebox", 1, "17,890원"],
        ]) {
          const line = group.locator('[data-purchase-sku="' + id + '"]');
          assert.equal(await line.count(), 1, root + " " + id);
          assert(
            (await line.locator("img").first().getAttribute("src")).includes(
              "pack-" + brand + "-" + id + "-",
            ),
          );
          const t = await line.innerText();
          assert(t.includes(amount), t);
          assert(t.includes("1.5 kg"), t);
          if (id === "tablebox") assert(t.includes("루꼴라 50 g"), t);
          if (cart)
            assert.equal(await line.locator("output").innerText(), String(num));
          else assert(t.includes(num + (id === "tablebox" ? "상자" : "팩")), t);
        }
      };
      await p.goto(target("shop"));
      await shown("shop");
      await p.locator('.tileadd[data-add="tomato"]').click();
      await p.locator('.tileadd[data-add="tablebox"]').click();
      await p.locator('.mast a[href="#cart"]').click();
      await shown("cart");
      assert((await p.locator(".basketgrid").innerText()).includes("3,500원"));
      await p.locator('[data-qty="1"][data-id="tomato"]').click();
      await p
        .locator(".basketgrid .bill dl")
        .getByText("43,690원", { exact: true })
        .last()
        .waitFor();
      assert((await p.locator(".basketgrid").innerText()).includes("43,690원"));
      if (stage === "after" && width === 390) {
        const action = p.locator(".cart-action");
        assert((await action.innerText()).includes("43,690원"));
        await p.evaluate(() => window.scrollTo(0, 0));
        const bounds = await action.boundingBox();
        assert(bounds && Math.abs(bounds.y + bounds.height - 844) <= 1);
      }
      await verify(".basketitems", true);
      await capture("cart", "장바구니");
      await p.locator("[data-go-checkout]").click();
      await shown("checkout");
      await verify("#checkout");
      await capture("checkout", "주문서");
      for (const [key, val] of Object.entries({
        zip: "04524",
        name: "예시 고객",
        phone: "01000000000",
        address: "시험용 주소 101호",
      }))
        await p.locator('#checkout [name="' + key + '"]').fill(val);
      await p.locator("#checkout [name=agree]").check();
      assert(
        (await p.locator('#checkout [type="submit"]').innerText()).includes(
          "43,690원",
        ),
      );
      await p.locator('#checkout [type="submit"]').click();
      await shown("complete");
      await verify("main");
      await capture("complete", "주문완료");
      const id = await p.locator(".receipt h2").innerText(),
        key = await p.locator(".key").textContent();
      assert(id.startsWith("GB-") && key);
      await p.locator('.mast a[href="#orders"]').click();
      await shown("orders");
      await verify(".orderrow");
      await capture("orders", "주문조회");
      await p.locator(".orderrow").click();
      await shown("order");
      await verify("main");
      await capture("order", "주문상세");
      assert.equal(await p.locator(".receipt h2").innerText(), id);
      assert((await p.locator("main").innerText()).includes("43,690원"));
      const fresh = await browser.newContext({
        viewport: { width, height: 844 },
      });
      const lookup = await fresh.newPage();
      await lookup.goto(target("orders"));
      await lookup.locator("#lookup [name=id]").fill(id);
      await lookup.locator("#lookup [name=lookup]").fill(key);
      await lookup.locator("#lookup button[type=submit]").click();
      await lookup.locator(".receipt h2").waitFor();
      assert.equal(await lookup.locator(".receipt h2").innerText(), id);
      await fresh.close();
      await ctx.close();
      console.log("PASS", brand, width);
    }
  if (stage === "after") await changedBoxRequiresReview(base);
  assert.deepEqual(issues, []);
  if (proof)
    fs.writeFileSync(
      path.join(proof, "검증.json"),
      JSON.stringify({ checks, issues, guestLookup: 8 }, null, 2),
    );
  console.log("PASS", checks.length, "screens and 8 guest lookups");
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    server.kill();
    fs.rmSync(dir, { force: true, recursive: true });
  });
