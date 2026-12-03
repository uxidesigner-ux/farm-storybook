// Replay an isolated copy of the previously approved order fixture, never the live store.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { chooseAdminMenu, openFarmDocument } = require("./admin-menu.cjs");
const stages = ["농가 수신 완료", "포장 중", "출고 완료", "배송 완료"];
const actions = ["포장 시작", "송장 등록·출고", "배송 완료"];
const fixtureRoot = process.env.QA_FIXTURES;
const device = process.env.QA_DEVICE;
const baseline = process.env.QA_BASELINE === "1";
const app = process.env.QA_APP || path.join(__dirname, "..");
const expected = JSON.parse(fs.readFileSync(process.env.QA_ORDERS)).filter(
  (r) => r.device === device,
);
const records = expected.filter((r) => r.branch === "accept");
const source = path.join(
  fixtureRoot,
  fs.readdirSync(fixtureRoot).find((n) => n.includes(device)),
);
const folder = fs.mkdtempSync(
  path.join(
    process.env.QA_KEEP_DATA || require("node:os").tmpdir(),
    "dispatch-" + device + "-",
  ),
);
for (const file of ["operator.key", "store.sqlite", "time"])
  fs.copyFileSync(path.join(source, file), path.join(folder, file));
const proof = process.env.QA_PROOF;
const mobile = device === "mobile";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function run() {
  const server = spawn(
    "python3",
    [path.join(app, "tests/clock_server.py"), folder],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let browser;
  try {
    const base = String((await once(server.stdout, "data"))[0]).trim();
    browser = await chromium.launch({ executablePath: process.env.QA_CHROME });
    const issues = [],
      comparisons = [],
      presses = [],
      privateKeys = {};
    const page = async () => {
      const ctx = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 980 },
        isMobile: mobile,
        hasTouch: mobile,
        deviceScaleFactor: 1,
      });
      const p = await ctx.newPage();
      p.setDefaultTimeout(5200);
      p.on("pageerror", (err) => issues.push(err.message));
      return p;
    };
    const query = (code) =>
      JSON.parse(
        execFileSync(
          "python3",
          [
            "-c",
            "import sqlite3,json,sys\nc=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True)\ndef get(k): return {key:json.loads(v) for key,v in c.execute('select key,value from records where kind=?',(k,))}\n" +
              code,
            path.join(folder, "store.sqlite"),
          ],
          { encoding: "utf8" },
        ),
      );
    const previous = query('print(json.dumps(get("order")))');
    const salt = query('print(json.dumps(get("secret")["salt"]))');
    for (const r of records)
      privateKeys[r.id] = crypto
        .createHmac("sha256", salt)
        .update(r.id)
        .digest("hex")
        .slice(0, 16);
    const staff = await page(),
      farm = await page(),
      customers = new Map();
    const key = fs
      .readFileSync(path.join(folder, "operator.key"), "utf8")
      .trim();
    for (const [p, mode, password] of [
      [staff, "operator", key],
      [
        farm,
        "farm",
        crypto
          .createHmac("sha256", key)
          .update("farm")
          .digest("hex")
          .slice(0, 24),
      ],
    ]) {
      assert(
        (
          await p.request.post(base + "/api/auth", { data: { mode, password } })
        ).ok(),
      );
    }
    for (const r of records) {
      assert.equal(previous[r.id].status, "발주전달");
      const p = await page();
      await p.goto(base + "/stores/" + r.brand + "/#orders");
      await p.locator("#lookup [name=id]").fill(r.id);
      await p.locator("#lookup [name=lookup]").fill(privateKeys[r.id]);
      await p.locator("#lookup button").click();
      await p.locator(".receipt").waitFor();
      customers.set(r.id, p);
    }
    const po = records[0].po;
    async function doc() {
      await farm.goto(base + "/farm");
      await farm.reload();
      await farm.locator(".farm-records").waitFor();
      return openFarmDocument(farm, po);
    }
    async function operator(r) {
      await staff.goto(base + "/admin");
      await staff.reload();
      await chooseAdminMenu(staff, "주문");
      const entry = staff
        .locator("#orderlist>details")
        .filter({ has: staff.locator(":scope > summary", { hasText: r.id }) });
      if (!(await entry.locator(".dispatch-panel").isVisible()))
        await entry.locator(":scope > summary").click();
      return entry.locator(".dispatch-panel");
    }
    async function shot(r, label, node) {
      await node.scrollIntoViewIfNeeded();
      const p = node.page();
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await node.evaluate((el) =>
        Promise.all(
          [...el.querySelectorAll("img")].map((i) =>
            i.decode().catch(() => {}),
          ),
        ),
      );
      await node.screenshot({
        path: path.join(
          proof,
          [baseline ? "before" : "after", device, r.brand, label].join("-") +
            ".jpg",
        ),
        quality: 80,
        animations: "disabled",
      });
    }
    async function repeat(btn, endpoint, farmRequest, instant = false) {
      const p = btn.page(),
        pattern = "**/api/" + endpoint;
      let count = 0,
        data,
        release;
      const gate = new Promise((resolve) => (release = resolve));
      await p.route(pattern, async (route) => {
        count++;
        data = route.request().postDataJSON();
        if (!instant) await gate;
        await route.continue();
      });
      const formButton = await btn.elementHandle();
      const response = p.waitForResponse((r) =>
        r.url().endsWith("/api/" + endpoint),
      );
      try {
        await btn.scrollIntoViewIfNeeded();
        const box = await btn.boundingBox(),
          x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        if (mobile) {
          await p.touchscreen.tap(x, y);
          if (instant) await wait(100);
          await p.touchscreen.tap(x, y);
        } else await p.mouse.dblclick(x, y, { delay: instant ? 90 : 25 });
        for (let i = 0; !count && i < 80; i++) await wait(20);
        assert.equal(count, 1, endpoint + " once");
        if (!instant) {
          assert(await formButton.isDisabled());
          if (!baseline && farmRequest)
            assert.equal(await formButton.getAttribute("aria-busy"), "true");
        }
      } finally {
        release();
      }
      assert((await response).ok(), endpoint);
      await p.waitForFunction(
        () =>
          !document.querySelector("button[type=submit][aria-busy=true]") &&
          !document.querySelector("#main[aria-busy=true]"),
      );
      await p.unroute(pattern);
      if (!baseline && farmRequest) {
        const replies = await Promise.all(
          [1, 2].map(() => p.request.post(base + "/api/" + endpoint, { data })),
        );
        for (const res of replies) {
          if (endpoint.endsWith("ack-cutoff"))
            assert.equal((await res.json()).duplicate, true);
          else {
            assert.equal(res.status(), 409);
            assert.equal((await res.json()).code, "dispatch_changed");
          }
        }
        presses.push({
          order: data.id || po,
          action: data.expectedStatus || "일괄 수신",
          uiRequests: count,
          replays: replies.length,
          timing: instant ? "응답 지연 없음" : "응답 대기 중",
        });
      }
    }
    const workDoc = await doc();
    await repeat(
      workDoc.getByRole("button", { name: "4건 일괄 수신 확인" }),
      "admin/ack-cutoff",
      true,
    );
    await farm.getByText(/농가 수신 완료 · 4건/).waitFor();
    for (const [i, r] of records.entries()) {
      const tracking =
        (mobile ? "00082" : "00081") + String(i + 1).padStart(7, "0");
      const buyer = customers.get(r.id),
        rowFrom = (d) => d.locator(".farm-order").filter({ hasText: r.id });
      let manifest;
      for (const [index, stage] of stages.entries()) {
        console.log(device, r.brand, stage);
        const grower = rowFrom(await doc()),
          op = await operator(r);
        await buyer.goto(base + "/stores/" + r.brand + "/#orders");
        await buyer.reload();
        const order = buyer.locator(".orderrow").filter({ hasText: r.id });
        for (const [el, heading, sku, qty, qtyValue] of [
          [grower, ".dispatch-head b", "data-pack-sku", "strong", r.qty + "팩"],
          [op, ".dispatch-head b", "data-order-sku", "strong", r.qty + "팩"],
          [
            order,
            ".order-band b",
            "data-purchase-sku",
            ".line-quantity",
            "주문 수량 " + r.qty + "팩",
          ],
        ]) {
          assert.equal(await el.locator(heading).innerText(), stage);
          const item = el.locator("[" + sku + "]");
          assert.equal(await item.count(), 1);
          assert.equal(await item.getAttribute(sku), r.target);
          assert((await item.innerText()).includes(r.targetName));
          assert.equal(await item.locator(qty).innerText(), qtyValue);
          assert.deepEqual(
            await el.locator(".waybill b").allInnerTexts(),
            index >= 2 ? [tracking] : [],
          );
        }
        comparisons.push({
          brand: r.brand,
          id: r.id,
          po,
          stage,
          item: r.targetName,
          qty: r.qty,
          tracking: index >= 2 ? tracking : null,
          views: ["농가", "고객", "운영 센터"],
        });
        const work = baseline ? op : grower;
        if (index === 1) {
          const field = work.locator("[name=tracking]");
          await field.fill("12");
          await work
            .getByRole("button", { name: actions[index], exact: true })
            .click();
          assert.equal(
            await field.evaluate((e) => e.validity.patternMismatch),
            true,
          );
          await field.fill(tracking);
          const notePage = await farm.context().newPage();
          await notePage.goto(base + "/farm#farm-note/" + r.id);
          const note = notePage.locator(".packing-manifest");
          await note.waitFor();
          const line = note.locator("[data-note-sku]");
          assert.equal(await line.count(), 1);
          assert.equal(await line.getAttribute("data-note-sku"), r.target);
          assert.equal(
            await line.locator("[data-note-qty]").innerText(),
            r.qty + "팩",
          );
          assert((await line.innerText()).includes(r.targetName));
          manifest = await line.innerText();
          await shot(r, "note", note);
          await notePage.close();
        }
        await shot(
          r,
          ["received", "packing", "sent", "delivered"][index],
          grower,
        );
        if (index === 3) {
          await shot(r, "operator", op);
          await shot(r, "customer", order);
          await order.click();
          await buyer.getByText("동봉 선별 노트", { exact: true }).click();
          const note = buyer.locator(".packing-manifest");
          assert.equal(
            await note.locator("[data-note-sku]").innerText(),
            manifest,
          );
          assert.equal(await note.locator(".waybill b").innerText(), tracking);
          continue;
        }
        if (index === 2 && !baseline) {
          const check = work.getByRole("checkbox");
          await work
            .getByRole("button", { name: "배송 완료", exact: true })
            .click();
          assert.equal(
            await check.evaluate((e) => e.validity.valueMissing),
            true,
          );
          await check.check();
        }
        await repeat(
          work.getByRole("button", { name: actions[index], exact: true }),
          baseline ? "admin/action" : "admin/farm-dispatch",
          !baseline,
          i % 2 === 1,
        );
      }
    }
    const final = query('print(json.dumps(get("order")))');
    for (const r of expected) {
      const o = final[r.id];
      assert.deepEqual(o.refunds, previous[r.id].refunds);
      if (r.branch === "decline") {
        assert.deepEqual(o, previous[r.id]);
        continue;
      }
      assert.deepEqual(o.lines, previous[r.id].lines);
      const extra = o.history.slice(previous[r.id].history.length);
      assert.deepEqual(
        extra.map((h) => h[0]),
        ["농가수신", "포장", "출고", "배송완료"],
      );
      assert.deepEqual(
        extra.map((h) => h[2]),
        ["농가 일괄수신", ...Array(3).fill(baseline ? "운영자" : "농가")],
      );
    }
    const acks = query('print(json.dumps(get("farm-po")))')[po].acknowledgments;
    assert.equal(acks.length, 1);
    assert.deepEqual(
      [...acks[0].orders].sort(),
      records.map((r) => r.id).sort(),
    );
    assert.deepEqual(issues, []);
    fs.writeFileSync(
      path.join(
        proof,
        (baseline ? "before" : "after") + "-" + device + ".json",
      ),
      JSON.stringify({ device, comparisons, presses }, null, 2),
    );
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
