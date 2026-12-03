// Replay a completed farm dispatch fixture in a new, isolated database.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process"),
  { once } = require("node:events");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const app = process.env.QA_APP || path.resolve(__dirname, "..");
const { chooseAdminMenu } = require("./admin-menu.cjs");
const device = process.env.QA_DEVICE,
  mobile = device === "mobile",
  phase = process.env.QA_PHASE;
const dir = fs.mkdtempSync(
    path.join(process.env.QA_DATA, phase + "-" + device + "-"),
  ),
  proof = process.env.QA_PROOF;
const fixtures = process.env.QA_FIXTURES;
const src = fs.readdirSync(fixtures).find((f) => f.includes(device));
for (const f of ["store.sqlite", "operator.key", "time"])
  fs.copyFileSync(path.join(fixtures, src, f), path.join(dir, f));
fs.writeFileSync(path.join(dir, "time"), "3|16:00");
const verified = JSON.parse(
  fs.readFileSync(process.env.QA_DISPATCH),
).comparisons.filter((r) => r.stage === "배송 완료");
assert.equal(verified.length, 4);
const read = (code) =>
  JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        "import json,sys,sqlite3\nc=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True)\ndef table(kind): return {k:json.loads(v) for k,v in c.execute('select key,value from records where kind=?',(kind,))}\n" +
          code,
        path.join(dir, "store.sqlite"),
      ],
      { encoding: "utf8" },
    ),
  );
const orders = () => read('print(json.dumps(table("order")))'),
  original = orders(),
  salt = read('print(json.dumps(table("secret")["salt"]))');
const spent = (rows) =>
  Object.values(rows).reduce((sum, r) => sum + r.amount, 0);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  won = (n) => n.toLocaleString("ko-KR") + "원";
const errors = [],
  results = [],
  inputs = [];
async function run() {
  const server = spawn(
    "python3",
    [path.join(app, "tests/clock_server.py"), dir],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  server.stderr.resume();
  let browser;
  try {
    const base = String((await once(server.stdout, "data"))[0]).trim();
    browser = await chromium.launch({ executablePath: process.env.QA_CHROME });
    const page = async (context) => {
      const ctx =
        context ||
        (await browser.newContext({
          viewport: mobile
            ? { width: 390, height: 844 }
            : { width: 1440, height: 980 },
          isMobile: mobile,
          hasTouch: mobile,
          deviceScaleFactor: 1,
        }));
      const p = await ctx.newPage();
      p.setDefaultTimeout(6500);
      p.on("pageerror", (e) => errors.push(e.message));
      return p;
    };
    const staff = await page(),
      key = fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim();
    assert(
      (
        await staff.request.post(base + "/api/auth", {
          data: { mode: "operator", password: key },
        })
      ).ok(),
    );
    const step = async (r, el, label) => {
      await el.waitFor();
      await el.scrollIntoViewIfNeeded();
      assert(
        await el
          .page()
          .evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
      );
      await el.evaluate((el) =>
        Promise.all(
          [...el.querySelectorAll("img")]
            .filter((img) => img.getClientRects().length)
            .map((img) => {
              img.loading = "eager";
              return img.decode();
            }),
        ),
      );
      await el.screenshot({
        path: path.join(
          proof,
          [phase, device, r.brand, label].join("-") + ".jpg",
        ),
        quality: 82,
        animations: "disabled",
      });
    };
    const openAdmin = async (p, id) => {
      await p.goto(base + "/admin");
      await p.locator(".adminbody").waitFor();
      await chooseAdminMenu(p, "주문");
      const row = p.locator('#orderlist>details[data-fold-key="' + id + '"]');
      if (!(await row.locator(":scope > .fold").isVisible()))
        await row.locator(":scope > summary").click();
      return row;
    };
    async function twice(r, form, endpoint, fast) {
      const b = form.locator("button[type=submit]"),
        p = form.page(),
        handle = await b.elementHandle(),
        pattern = "**/api/" + endpoint;
      let req = 0,
        body,
        release;
      const gate = new Promise((resolve) => (release = resolve));
      await p.route(pattern, async (route) => {
        req++;
        body = route.request().postDataJSON();
        if (!fast) await gate;
        await route.continue();
      });
      const res = p.waitForResponse((x) =>
        x.url().endsWith("/api/" + endpoint),
      );
      try {
        await b.scrollIntoViewIfNeeded();
        const box = await b.boundingBox(),
          x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        if (mobile) {
          await p.touchscreen.tap(x, y);
          await wait(fast ? 105 : 35);
          await p.touchscreen.tap(x, y);
        } else await p.mouse.dblclick(x, y, { delay: fast ? 95 : 25 });
        for (let t = 0; !req && t < 55; t++) await wait(20);
        assert.equal(req, 1, "repeat " + endpoint);
        if (!fast) {
          assert(await handle.isDisabled());
          if (phase === "after") {
            assert.equal(await handle.getAttribute("aria-busy"), "true");
            assert(
              (await handle.innerText()).includes(
                endpoint === "customer-action" ? "반품" : "환불",
              ),
            );
          }
        }
      } finally {
        release();
      }
      const response = await res;
      assert(response.ok(), endpoint + " " + response.status());
      await p.unroute(pattern);
      const replay = await Promise.all(
        [0, 1].map(() =>
          p.request.post(base + "/api/" + endpoint, { data: body }),
        ),
      );
      for (const res of replay) {
        assert.equal(res.status(), 409);
        assert.equal((await res.json()).code, "dispatch_changed");
      }
      inputs.push({
        order: r.id,
        brand: r.brand,
        endpoint,
        timing: fast ? "즉시 응답" : "응답 대기",
        uiRequests: req,
        rejectedReplays: replay.length,
      });
      return body;
    }
    async function retryForm(form, endpoint) {
      const p = form.page(),
        pattern = "**/api/" + endpoint;
      const before = await form.evaluate((f) =>
        Object.fromEntries(new FormData(f)),
      );
      await p.route(
        pattern,
        (route) =>
          route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: "저장소 연결을 잠시 사용할 수 없습니다.",
            }),
          }),
        { times: 1 },
      );
      await form.locator("button[type=submit]").click();
      await form
        .locator(".feedback")
        .getByText("저장소 연결을 잠시 사용할 수 없습니다.")
        .waitFor();
      assert(await form.locator("button[type=submit]").isEnabled());
      assert.deepEqual(
        await form.evaluate((f) => Object.fromEntries(new FormData(f))),
        before,
      );
    }
    const r = verified[0],
      o = original[r.id],
      sku = o.lines[0].id,
      amount = o.lines[0].price;
    const buyer = await page(),
      shop = base + "/stores/" + r.brand + "/";
    const api = async (p, route, data) => {
      const res = await p.request.post(base + "/api/" + route, { data });
      assert(res.ok(), route + " " + (await res.text()));
      return res.json();
    };
    await api(buyer, "lookup", {
      id: r.id,
      storefront: r.brand,
      lookup: crypto
        .createHmac("sha256", salt)
        .update(r.id)
        .digest("hex")
        .slice(0, 16),
    });
    await api(buyer, "customer-action", {
      id: r.id,
      storefront: r.brand,
      action: "claim",
      expectedStatus: o.status,
      expectedHistory: o.history.length,
      reason: "단순 변심",
      itemReturn: { sku, qty: 1 },
    });
    const entry = await openAdmin(staff, r.id),
      form = entry
        .locator("form[data-op=action]")
        .filter({ has: staff.locator("input[value=refund]") });
    assert.equal(
      await form.locator("[name=amount]").inputValue(),
      String(amount),
    );
    await api(staff, "admin/config", { refundLimit: 2000 });
    const submit = form.locator("[type=submit]");
    const stale = staff.waitForResponse((r) =>
      r.url().endsWith("/api/admin/action"),
    );
    await submit.click();
    assert.equal((await stale).status(), 409);
    await form
      .getByRole("button", { name: "2,000원 모의 환불 승인" })
      .waitFor();
    await submit.click();
    const check = form.getByRole("checkbox");
    await check.waitFor();
    const receipt = entry.locator(".return-receipt");
    assert.equal(
      await receipt.locator("[data-return-amount]").innerText(),
      won(amount - 2000),
    );
    assert((await receipt.innerText()).includes("중 2,000원 환불 완료"));
    await buyer.goto(shop + "#order/" + r.id);
    const buyerReceipt = buyer.locator(".return-receipt");
    assert.equal(await buyerReceipt.innerText(), await receipt.innerText());
    await submit.click();
    assert.equal(await check.evaluate((e) => e.validity.valueMissing), true);
    assert.equal(orders()[r.id].refunds.length, o.refunds.length + 1);
    await check.check();
    await submit.click();
    await entry.getByText("부분 반품 완료", { exact: true }).waitFor();
    assert.equal(
      await receipt.locator("[data-return-amount]").innerText(),
      won(amount),
    );
    const before = orders()[r.id];
    await api(buyer, "customer-action", {
      id: r.id,
      storefront: r.brand,
      reason: "배송 지연",
      action: "claim",
      expectedStatus: before.status,
      expectedHistory: before.history.length,
    });
    const now = orders()[r.id];
    await api(staff, "admin/action", {
      action: "close",
      id: r.id,
      claimId: now.claims.at(-1).id,
      expectedStatus: now.status,
      expectedHistory: now.history.length,
    });
    await buyer.reload();
    await openAdmin(staff, r.id);
    for (const box of [receipt, buyerReceipt]) {
      assert.equal(
        await box.locator("[data-return-amount]").innerText(),
        won(amount),
      );
      assert((await box.innerText()).includes("최근 반품 환불액"));
    }
    assert.deepEqual(errors, []);
    console.log(
      device,
      "OK: changed limit, split payment, explicit second approval, later inquiry",
    );
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}
run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
