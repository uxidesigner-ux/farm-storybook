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
    for (const [i, r] of verified.entries()) {
      const o = original[r.id],
        line = o.lines[0],
        sku = line.id,
        accepted = o.proposal.options[o.proposal.selection];
      assert.equal(o.status, "배송완료");
      assert.equal(o.proposal.state, "accepted");
      assert.equal(o.tracking, r.tracking);
      assert.equal(line.name, r.item);
      assert.equal(accepted.id, sku);
      assert.equal(line.qty, r.qty);
      assert.equal(o.farmPo, r.po);
      assert.equal(o.claims.length, 0);
      const earlier = spent(o.refunds),
        fee = Math.max(0, o.shipping - (o.benefit || 0)),
        amount = Math.min(line.price, o.total - earlier - fee);
      const buyer = await page(),
        shop = base + "/stores/" + r.brand + "/";
      await buyer.goto(shop + "#orders");
      await buyer.locator("#lookup [name=id]").fill(r.id);
      await buyer
        .locator("#lookup [name=lookup]")
        .fill(
          crypto
            .createHmac("sha256", salt)
            .update(r.id)
            .digest("hex")
            .slice(0, 16),
        );
      await buyer.locator("#lookup button").click();
      await buyer.locator(".receipt").waitFor();
      await buyer.locator("[data-open-return]").click();
      const form = buyer.locator("#itemReturn");
      await form.locator("[name=sku]").selectOption(sku);
      await form.locator("[name=quantity]").fill("1");
      await form.locator("[name=reason]").selectOption("단순 변심");
      assert((await form.locator("output").innerText()).includes(won(amount)));
      let oldBuyer, oldStaff;
      if (phase === "after" && i === 0) {
        oldBuyer = await page(buyer.context());
        await oldBuyer.goto(shop + "#order/" + r.id);
        await oldBuyer.locator("[data-open-return]").click();
        await retryForm(form, "customer-action");
      }
      await step(r, form, "request");
      const request = await twice(r, form, "customer-action", i % 2 === 1);
      const detailsUrl = shop + "#order/" + r.id;
      async function check(panel, pending) {
        await panel
          .locator("h3")
          .filter({ hasText: pending ? "상품 반품 접수" : "부분 반품 완료" })
          .waitFor();
        assert.equal(await panel.locator("[data-claim-line]").count(), 1);
        const row = panel.locator('[data-claim-line="' + sku + '"]');
        assert((await row.locator("th").innerText()).includes(line.name));
        for (const [key, val] of Object.entries({
          requested: pending ? 1 : 0,
          returned: pending ? 0 : 1,
          cancelled: 0,
          kept: line.qty - (pending ? 0 : 1),
        }))
          assert.equal(
            await row.locator('[data-count="' + key + '"]').innerText(),
            val + "팩",
          );
        const totalRefund = earlier + (pending ? 0 : amount);
        for (const [k, v] of Object.entries({
          paid: o.total,
          refunded: totalRefund,
          balance: o.total - totalRefund,
        }))
          assert.equal(
            await panel.locator('[data-money="' + k + '"]').innerText(),
            won(v),
          );
        if (phase === "after") {
          const receipt = panel.locator(".return-receipt");
          assert((await receipt.innerText()).includes(line.name));
          assert((await receipt.innerText()).includes("1팩"));
          assert.equal(
            await receipt.locator("[data-return-amount]").innerText(),
            won(amount),
          );
        }
      }
      for (const pending of [true, false]) {
        await buyer.goto(detailsUrl);
        await buyer.reload();
        const customer = buyer.locator(".purchase-record .claim-record");
        await check(customer, pending);
        await step(r, customer, pending ? "customer-pending" : "customer-done");
        await buyer.goto(shop + "#orders");
        const list = buyer.locator(
          '.orderrow[href="#order/' + r.id + '"] .claim-record',
        );
        await check(list, pending);
        if (!pending) await step(r, list, "lookup");
        const entry = await openAdmin(staff, r.id),
          panel = entry.locator(".claim-record");
        await check(panel, pending);
        await step(r, panel, pending ? "operator-pending" : "operator-done");
        if (pending) {
          const refund = entry
            .locator("form[data-op=action]")
            .filter({ has: staff.locator("input[value=refund]") });
          assert.equal(
            Number(await refund.locator("[name=amount]").inputValue()),
            amount,
          );
          if (phase === "after" && i === 0) {
            oldStaff = await page(staff.context());
            await openAdmin(oldStaff, r.id);
            await retryForm(refund, "admin/action");
          }
          await step(r, refund, "approval");
          await twice(r, refund, "admin/action", i % 2 === 0);
          await entry
            .locator(".claim-record h3")
            .filter({ hasText: "부분 반품 완료" })
            .waitFor();
        }
      }
      // A delayed customer request arriving after settlement must not start another return.
      assert.equal(
        (
          await buyer.request.post(base + "/api/customer-action", {
            data: request,
          })
        ).status(),
        409,
      );
      if (oldBuyer) {
        for (const [p, button, endpoint] of [
          [
            oldBuyer,
            oldBuyer.locator("#itemReturn button[type=submit]"),
            "customer-action",
          ],
          [
            oldStaff,
            oldStaff
              .locator('details[data-fold-key="' + r.id + '"] form')
              .filter({ has: oldStaff.locator("input[value=refund]") })
              .locator("button[type=submit]"),
            "admin/action",
          ],
        ]) {
          const response = p.waitForResponse((x) =>
            x.url().endsWith("/api/" + endpoint),
          );
          await button.click();
          assert.equal((await response).status(), 409);
          const rec =
            p === oldBuyer
              ? p.locator(".purchase-record .claim-record")
              : p.locator(
                  'details[data-fold-key="' + r.id + '"] .claim-record',
                );
          await check(rec, false);
          await p.waitForFunction(() =>
            document.activeElement?.classList.contains("claim-record"),
          );
          await p.close();
        }
      }
      const end = orders()[r.id];
      assert.equal(end.claims.length, 1);
      assert.equal(end.claims[0].itemReturn.qty, 1);
      assert.equal(end.claims[0].itemReturn.sku, sku);
      assert(end.claims[0].resolved);
      assert.equal(end.refunds.length, o.refunds.length + 1);
      assert.equal(end.refunds.at(-1).claimId, end.claims[0].id);
      assert.deepEqual(end.refunds.at(-1).units, { [sku]: 1 });
      assert.equal(end.refunds.at(-1).amount, amount);
      assert.deepEqual(
        end.history.slice(o.history.length).map((h) => h[0]),
        ["반품요청", "배송완료"],
      );
      for (const k of [
        "lines",
        "tracking",
        "shipped",
        "delivered",
        "proposal",
        "farmPo",
        "returned",
      ])
        assert.deepEqual(end[k], o[k], k);
      results.push({
        brand: r.brand,
        id: r.id,
        sku,
        item: line.name,
        ordered: line.qty,
        returned: 1,
        kept: line.qty - 1,
        paid: o.total,
        priorRefund: earlier,
        returnRefund: amount,
        refunded: spent(end.refunds),
        balance: o.total - spent(end.refunds),
        shipping: fee,
      });
      await buyer.context().close();
      console.log(device, r.brand, "verified", r.id);
    }
    const final = orders();
    assert.deepEqual(Object.keys(final).sort(), Object.keys(original).sort());
    for (const id in original)
      if (!verified.some((r) => r.id === id))
        assert.deepEqual(original[id], final[id]);
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(proof, phase + "-" + device + ".json"),
      JSON.stringify({ device, results, inputs }, null, 2),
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
