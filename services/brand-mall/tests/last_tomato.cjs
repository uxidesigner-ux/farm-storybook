/* Release independently submitted browser checkout requests together against a fresh SQLite store. */
const { chromium, devices } = require(
  process.env.QA_PLAYWRIGHT || "playwright",
);
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { spawn, execFileSync } = require("node:child_process");
const { chooseAdminMenu } = require("./admin-menu.cjs");
const brands = ["gounbat", "onari", "hecale", "ersa"];
const baseline = process.argv.includes("--baseline");
const output = process.env.QA_OUTPUT;
const settings = (mobile) =>
  mobile
    ? {
        ...devices["iPhone 13"],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
      }
    : { viewport: { width: 1440, height: 900 } };
async function api(context, base, name, data = {}) {
  const r = await context.request.post(base + "/api/" + name, { data });
  assert(r.ok(), name + " " + (await r.text()));
  return r.json();
}
async function shot(page, name) {
  if (!output) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images]
        .filter((i) => {
          const r = i.getBoundingClientRect();
          return r.bottom > 0 && r.top < innerHeight;
        })
        .map((i) => i.decode().catch(() => {})),
    );
  });
  await page.screenshot({
    path: path.join(output, name + ".jpg"),
    quality: 85,
    animations: "disabled",
  });
}
async function verifyLateApproval(buyer, base) {
  const { page, ctx, pay } = buyer;
  let original;
  await page.route("**/api/checkout", async (route) => {
    original = route.request().postDataJSON();
    await route.abort("connectionreset");
  });
  await pay.tap();
  await page
    .locator("#checkout .feedback")
    .filter({ hasText: "연결" })
    .waitFor();
  await page.unroute("**/api/checkout");
  const outcomes = [];
  page.on("response", (r) => {
    if (r.url() === base + "/api/checkout-outcome")
      outcomes.push(r.request().postDataJSON());
  });
  let receipt;
  await page.route(
    "**/api/quote",
    async (route) => {
      assert.equal(outcomes.length, 1);
      receipt = await api(ctx, base, "checkout", original);
      await route.continue();
    },
    { times: 1 },
  );
  await page.reload();
  await page.locator(".receipt h2").waitFor();
  assert.equal(await page.locator(".receipt h2").innerText(), receipt.id);
  assert.equal(outcomes.length, 2);
  assert.equal(outcomes[1].replace, true);
  assert.equal(outcomes[0].attempt, outcomes[1].attempt);
  assert.equal(
    (await api(ctx, base, "orders", { storefront: buyer.brand })).orders.length,
    1,
  );
}
async function runRound(browser, round, recoveryOnly = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "last-tomato-"));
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
  const contexts = [],
    errors = [];
  try {
    const [ready] = await once(server.stdout, "data"),
      base = String(ready).trim();
    const admin = await browser.newContext();
    contexts.push(admin);
    await api(admin, base, "auth", {
      mode: "operator",
      password: fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim(),
    });
    const config = (await api(admin, base, "admin/data")).config,
      week = config.week;
    await api(admin, base, "admin/cap", {
      week,
      comp: "T",
      cap: 2,
      confirmed: 2,
      brand: 2,
      smart: 0,
      safety: 0,
    });
    const initial = (await api(admin, base, "catalog")).componentStock;
    assert.equal(initial.tomato, 1);
    async function openInventory(mobile) {
      const ctx = await browser.newContext({
        ...settings(mobile),
        storageState: await admin.storageState(),
      });
      contexts.push(ctx);
      const page = await ctx.newPage();
      await page.goto(base + "/admin");
      await chooseAdminMenu(page, "수확·재고");
      const row = page.locator('details[data-fold-key="crop-' + week + '-T"]');
      if (!(await row.evaluate((el) => el.open)))
        await row.locator("summary").click();
      const panel = row.locator("form");
      await panel.waitFor();
      return { page, panel, mobile };
    }
    const operators = await Promise.all([true, false].map(openInventory));
    if (!baseline)
      for (const { panel } of operators) {
        assert.equal(
          await panel.locator("[data-stock-comp=T]").innerText(),
          "1팩",
        );
        await panel.locator('[name="confirmed"]').fill("3");
      }
    const buyers = [];
    for (const [i, brand] of brands.entries())
      for (const mobile of round === 3 ? [true] : [true, false]) {
        if (recoveryOnly && buyers.length) continue;
        const id =
          round === 3 || (i + Number(mobile) + round) % 2
            ? "tomato"
            : "tablebox";
        const ctx = await browser.newContext(settings(mobile));
        contexts.push(ctx);
        const page = await ctx.newPage();
        page.setDefaultTimeout(12000);
        page.on("pageerror", (e) => errors.push(e.message));
        buyers.push({
          ctx,
          page,
          brand,
          mobile,
          id,
          device: mobile ? "mobile" : "desktop",
        });
      }
    await Promise.all(
      buyers.map(async (b) => {
        const p = b.page,
          act = (el) => (b.mobile ? el.tap() : el.click());
        await p.goto(base + "/stores/" + b.brand + "/#shop");
        await act(p.locator('.tileadd[data-add="' + b.id + '"]'));
        await act(p.locator('.mast a[href="#cart"]'));
        await act(p.locator("[data-go-checkout]"));
        const f = p.locator("#checkout");
        for (const [name, v] of Object.entries({
          zip: "04524",
          name: "검수 고객",
          phone: "01000000000",
          address: "시험용 수령지 101",
        }))
          await f.locator('[name="' + name + '"]').fill(v);
        await f.locator('[name="agree"]').check();
        b.pay = f.locator('button[type="submit"]');
      }),
    );
    if (recoveryOnly) {
      await verifyLateApproval(buyers[0], base);
      return;
    }
    const routes = [];
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    for (const b of buyers)
      await b.page.route("**/api/checkout", async (route) => {
        routes.push(b.brand + "-" + b.device);
        if (routes.length === buyers.length) release();
        await gate;
        await route.continue();
      });
    const settle = buyers.map(async (b) => {
      const response = b.page.waitForResponse(
        (r) => r.url() === base + "/api/checkout",
        { timeout: 25000 },
      );
      await (b.mobile ? b.pay.tap() : b.pay.click());
      const r = await response;
      b.http = r.status();
      b.out = await r.json();
    });
    try {
      await Promise.all(settle);
    } finally {
      release();
    }
    assert.equal(routes.length, round === 3 ? 4 : 8);
    const winners = buyers.filter((b) => b.http === 200 && b.out.id);
    assert.equal(winners.length, 1);
    const winner = winners[0];
    const end = await api(admin, base, "admin/data");
    assert.equal(end.orders.length, 1);
    const order = end.orders[0];
    assert.equal(order.id, winner.out.id);
    assert.equal(order.brand, winner.brand);
    assert.deepEqual(
      order.lines.map((l) => [l.id, l.qty]),
      [[winner.id, 1]],
    );
    const used = end.config.weeks[week].T.usedBrand;
    assert.equal(used, 1);
    const ledger = JSON.parse(
      execFileSync(
        "python3",
        [
          "-c",
          "import sqlite3,json,sys; c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True); print(json.dumps([json.loads(v) for (v,) in c.execute(\"select value from records where kind='virtual-pg'\")]))",
          path.join(dir, "store.sqlite"),
        ],
        { encoding: "utf8" },
      ),
    );
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].order, order.id);
    assert.deepEqual(
      ledger[0].transactions.map((t) => [t.kind, t.amount]),
      [["승인", order.total]],
    );
    const summary = [];
    for (const b of buyers) {
      const p = b.page,
        label = b.brand + "-" + b.device,
        won = b === winner;
      const catalog = await api(b.ctx, base, "catalog", {
        storefront: b.brand,
      });
      assert.equal(catalog.componentStock.tomato, 0);
      assert.equal(
        catalog.componentStock.rocket,
        initial.rocket - Number(winner.id === "tablebox"),
      );
      for (const id of ["tomato", "tablebox"])
        assert.equal(catalog.items.find((i) => i.id === id).stock, 0);
      const owned = (await api(b.ctx, base, "orders", { storefront: b.brand }))
        .orders;
      assert.equal(owned.length, Number(won));
      if (won) {
        await p.locator(".receipt h2").waitFor();
        assert.equal(await p.locator(".receipt h2").innerText(), order.id);
      } else {
        assert.equal(b.http, 409);
        await p
          .getByRole("heading", {
            name: baseline
              ? "주문서를 열 수 없습니다"
              : "예약 수량이 바뀌었어요",
            exact: true,
          })
          .waitFor();
        if (!baseline) {
          assert.match(
            await p.locator("main").innerText(),
            /대추방울토마토.*품절/s,
          );
          assert.match(await p.locator("main").innerText(), /결제되지 않았/);
          assert.equal(
            await p.locator("#checkout button[type=submit]").count(),
            0,
          );
        }
      }
      await shot(p, "r" + round + "-" + label + "-result");
      if (!won) {
        await p.locator('main a[href="#cart"]').first().click();
        await p.locator(".cartrow").waitFor();
        assert(await p.locator("[data-go-checkout]").isDisabled());
        if (!baseline)
          assert.match(
            await p.locator(".cartrow").innerText(),
            /대추방울토마토.*품절/s,
          );
      }
      await p.goto(base + "/stores/" + b.brand + "/#shop");
      const add = p.locator('.tileadd[data-add="' + b.id + '"]');
      await add.waitFor();
      assert(await add.isDisabled());
      const card = add.locator("xpath=ancestor::article");
      if (!baseline)
        assert.match(await card.innerText(), /대추방울토마토.*품절/s);
      await card.evaluate((el) =>
        window.scrollTo(
          0,
          window.scrollY + el.getBoundingClientRect().top - 60,
        ),
      );
      if (round === 1) await shot(p, label + "-shop");
      await card.locator("h3 a").click();
      await p.locator("#buyTitle").waitFor();
      if (!baseline) {
        assert.match(
          await p.locator(".purchase-intro").innerText(),
          /대추방울토마토.*품절/s,
        );
        assert(await p.locator(".purchase-buttons .primary").isDisabled());
        if (b.mobile) {
          assert(await p.locator(".mobilebuy button").isDisabled());
          assert.equal(
            await p.locator(".mobilebuy b").innerText(),
            await p.locator(".bigprice").innerText(),
          );
        }
      }
      if (round === 1) await shot(p, label + "-detail");
      summary.push({
        brand: b.brand,
        device: b.device,
        item: b.id,
        status: b.http,
        result: won ? "승인" : "거절",
        orders: owned.length,
      });
    }
    for (const operator of operators) {
      let { page, panel, mobile } = operator;
      if (baseline) ({ page, panel } = await openInventory(mobile));
      else {
        await page.getByRole("button", { name: "재고 새로 조회" }).click();
        await page.getByText("최신 수량을 확인했습니다.").waitFor();
        assert.equal(
          await panel.locator("[data-stock-comp=T]").innerText(),
          "0팩",
        );
        assert.equal(
          await panel.locator('[name="confirmed"]').inputValue(),
          "3",
        );
        await panel.locator('[name="confirmed"]').fill("2");
        assert.equal(
          (await api(admin, base, "admin/data")).config.weeks[week].T.confirmed,
          2,
        );
      }
      assert.match(await panel.innerText(), /브랜드몰 1/);
      if (round === 1)
        await shot(page, (mobile ? "mobile" : "desktop") + "-admin");
    }
    if (round === 3 && !baseline) {
      const { page, panel } = operators[0];
      const refresh = page.getByRole("button", { name: "재고 새로 조회" });
      const confirmed = panel.locator("[name=confirmed]");
      await confirmed.fill("3");
      await api(admin, base, "admin/cap", {
        week,
        comp: "T",
        cap: 2,
        confirmed: 4,
        brand: 1,
        smart: 0,
        safety: 0,
      });
      await panel.getByRole("button", { name: "주간 배분 저장" }).click();
      await panel
        .locator(".feedback")
        .filter({ hasText: "다른 운영자" })
        .waitFor();
      await refresh.click();
      const consent = panel.locator(".allocation-conflicts input");
      await consent.waitFor();
      assert.equal(await confirmed.inputValue(), "3");
      assert.equal(await panel.locator("[name=brand]").inputValue(), "1");
      assert.equal(await panel.evaluate((f) => f.checkValidity()), false);
      assert.equal(
        (await api(admin, base, "admin/data")).config.weeks[week].T.confirmed,
        4,
      );
      await consent.check();
      await Promise.all([
        page.waitForResponse(
          (r) => r.url() === base + "/api/admin/cap" && r.ok(),
        ),
        panel.getByRole("button", { name: "주간 배분 저장" }).click(),
      ]);
      const updated = (await api(admin, base, "admin/data")).config.weeks[week]
        .T;
      assert.equal(updated.confirmed, 3);
      assert.equal(updated.brand, 1);
    }
    assert.deepEqual(errors, []);
    return {
      round,
      initial: 1,
      remaining: 0,
      used,
      approvals: ledger[0].transactions.length,
      order: order.id,
      total: order.total,
      buyers: summary,
    };
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    server.kill();
    await once(server, "exit");
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
(async () => {
  if (output) fs.mkdirSync(output, { recursive: true });
  const b = await chromium.launch({ channel: "chrome" });
  try {
    if (process.argv.includes("--late-outcome")) {
      await runRound(b, 3, true);
      console.log("Late approval recovered on reload");
      return;
    }
    const rows = [];
    const rounds = process.argv.includes("--mobile-control") ? [3] : [1, 2];
    for (const r of rounds) rows.push(await runRound(b, r));
    if (output)
      fs.writeFileSync(
        path.join(output, "results.json"),
        JSON.stringify(rows, null, 2) + "\n",
      );
    for (const r of rows)
      console.log(
        "round",
        r.round,
        r.buyers.find((b) => b.orders),
        r.approvals,
        r.remaining,
      );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
