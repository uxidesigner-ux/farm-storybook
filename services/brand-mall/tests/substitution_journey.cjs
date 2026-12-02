const { chooseAdminMenu } = require("./admin-menu.cjs");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { spawn } = require("node:child_process");
const app = process.env.QA_APP || path.resolve(__dirname, ".."),
  out = process.env.QA_OUTPUT,
  baseline = !!process.env.QA_BASELINE;
const brands = ["gounbat", "onari", "hecale", "ersa"],
  names = ["고운밭", "오나리", "헤칼레", "에르사"];
async function run(browser, width) {
  const height = width === 390 ? 844 : 960,
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "replace-flow-")),
    clock = (t) => fs.writeFileSync(path.join(dir, "time"), t);
  clock("13:59");
  const srv = spawn("python3", [
    "-u",
    path.join(app, "tests", "clock_server.py"),
    dir,
  ]);
  const contexts = [],
    errors = [],
    evidence = [];
  try {
    const base = await new Promise((r, j) => {
      srv.stdout.once("data", (d) => r(d.toString().trim()));
      srv.once("error", j);
      srv.once("exit", (c) => j(Error("server exit " + c)));
    });
    const page = async () => {
      const ctx = await browser.newContext({
        viewport: { width, height },
        reducedMotion: "reduce",
      });
      contexts.push(ctx);
      const p = await ctx.newPage();
      p.setDefaultTimeout(6500);
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.status() + " " + r.url());
      });
      return p;
    };
    const staff = await page(),
      farm = await page();
    const api = async (p, route, data = {}) => {
      const r = await p.request.post(base + "/api/" + route, { data }),
        v = await r.json();
      assert(r.ok(), route + " " + JSON.stringify(v));
      return v;
    };
    const login = async (p, route, key) => {
      await p.goto(base + route);
      await p.getByLabel("접근 키").fill(key);
      await p.getByRole("button", { name: "로그인", exact: true }).click();
      await p
        .locator(route === "/admin" ? ".adminbody" : ".wrap h1, main h1")
        .first()
        .waitFor();
    };
    const key = fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim();
    await login(staff, "/admin", key);
    await login(
      farm,
      "/farm",
      crypto
        .createHmac("sha256", key)
        .update("farm")
        .digest("hex")
        .slice(0, 24),
    );
    // This alternative uses only available crops after the tomato shortage.
    await api(staff, "admin/sku", {
      id: "tablebox",
      components: { T: 0, R: 1, B: 2 },
    });
    const catalog = await api(staff, "catalog");
    const week = catalog.config.week;
    const products = Object.fromEntries(catalog.items.map(p => [p.id, p]));
    const won = n => n.toLocaleString("ko-KR") + "원";
    const totals = [];
    for (const comp of ["R", "T", "B"])
      await api(staff, "admin/cap", {
        week,
        comp,
        cap: 200,
        confirmed: 200,
        brand: 160,
        smart: 40,
        safety: 0,
      });
    const orders = [];
    const visit = async (p, url, marker) => {
      await p.goto(url);
      await p.reload();
      await p.locator(marker).first().waitFor();
    };
    const shot = async (o, label, p, focus) => {
      await p.bringToFront();
      await focus.waitFor();
      await p.evaluate(() => document.fonts.ready);
      await focus.evaluate((el) =>
        window.scrollTo(
          0,
          Math.max(0, el.getBoundingClientRect().top + scrollY - 20),
        ),
      );
      await p.locator("#toast.show").waitFor({ state: "hidden" });
      const pictures = await focus.locator("img:visible").all();
      for (const picture of pictures) {
        await picture.evaluate((img) => { img.loading = "eager"; });
        await p.waitForFunction((img) => img.complete && img.naturalWidth > 0,
          await picture.elementHandle(), { timeout: 6500 });
      }
      const overflow = await p.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      );
      if (!baseline) assert(!overflow, o.brand + label + " overflows " + width);
      if (out) {
        fs.mkdirSync(out, { recursive: true });
        await p.screenshot({
          path: path.join(out, o.brand + "-" + width + "-" + label + ".jpg"),
          quality: 88,
          mask: [p.locator(".key:visible")],
        });
      }
      if (!baseline && o.brand === "onari" && process.env.QA_AXE) {
        await p.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
        const v = await p.evaluate(async () =>
          (
            await axe.run(document, {
              runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
            })
          ).violations.map((v) => ({
            id: v.id,
            target: v.nodes.map((n) => n.target),
          })),
        );
        assert.deepEqual(v, [], label);
      }
      evidence.push([o.brand, label, overflow]);
    };
    const selectDocument = async (document) => {
      if (await document.isVisible()) return;
      const group = document.locator("xpath=ancestor::record-browser[1]");
      const back = group.locator(".record-back:visible");
      if (await back.count()) await back.click();
      await document.locator("xpath=ancestor::details[parent::record-browser][1]/summary").click();
    };
    const tab = async (name) => {
      await chooseAdminMenu(staff, name);
      await staff.getByRole("heading", { name, exact: true }).waitFor();
    };
    for (const [i, brand] of brands.entries()) {
      if (i === 2) clock("14:01");
      const p = await page(),
        start = base + "/stores/" + brand + "/";
      await p.goto(start + "#shop");
      for (let n = 0; n < (i === 3 ? 3 : 2); n++)
        await p.locator("[data-add=tomato]").click();
      await p.locator("[data-add=rocket]").click();
      await p.locator('.mast a[href="#cart"]').click();
      await p.locator("[data-go-checkout]").click();
      for (const [k, v] of Object.entries({
        name: "검증 고객",
        zip: "04524",
        phone: "01000000000",
        address: "시험용 수령지 101호",
      }))
        await p.locator("#checkout [name=" + k + "]").fill(v);
      await p.locator("#checkout [name=agree]").check();
      await p.locator("#checkout [type=submit]").click();
      await p.locator(".receipt h2").waitFor();
      orders.push({
        i,
        paid: Number((await p.locator(".receipt-amount b").innerText()).replace(/[^0-9]/g, "")),
        p,
        brand,
        start,
        id: await p.locator(".receipt h2").innerText(),
        take: i === 1 || i === 2 ? 1 : 2,
        target: i < 2 ? "rocket" : "tablebox",
      });
    }
    await api(staff, "admin/sku", { id: "tomato", paused: true });
    for (const o of orders) {
      await visit(staff, base + "/admin", ".adminbody");
      await tab("주문");
      const summary = staff
        .locator("#orderlist>details>summary")
        .filter({ hasText: o.id });
      await summary.click();
      const row = summary.locator("..");
      await row.getByText("대체 구성 제안", { exact: true }).click();
      const f = row.locator("[data-op=propose]");
      await f.locator("[name=source]").selectOption("tomato");
      await f
        .getByLabel("변경 사유")
        .fill(
          "선별 후 대추방울토마토가 부족해 주문 수량을 준비할 수 없습니다.",
        );
      for (const [n, id, count] of [
        [1, "rocket", o.i === 1 ? 1 : 2],
        [2, "tablebox", o.i === 3 ? 2 : 1],
      ]) {
        await f.locator("[name=candidate" + n + "]").selectOption(id);
        await f.locator("[name=count" + n + "]").fill(String(count));
      }
      const [response] = await Promise.all([
        staff.waitForResponse((r) => r.url().endsWith("/api/admin/propose")),
        f.locator("[type=submit]").click(),
      ]);
      assert(response.ok(), o.brand + " " + (await response.text()));
      await row
        .getByText("고객 선택 대기", { exact: true })
        .waitFor({ state: "attached" });
    }
    await tab("마감 발주");
    assert.equal(await staff.locator("[data-op=issue-cutoff]").count(), 0);
    assert.equal(await staff.locator("[data-view-order]").count(), 4);
    for (const o of orders) {
      const { p } = o;
      await visit(p, o.start + "#orders", ".orderrow");
      await p.locator(".orderrow").click();
      const f = p.locator("#proposalDecision");
      const radio = f.locator('[value="' + (o.i < 2 ? 0 : 1) + '"]');
      await radio.focus();
      await p.keyboard.press("Space");
      assert(await radio.isChecked());
      if (!baseline) {
        const candidate = await radio.locator("..").innerText();
        assert(
          candidate.includes(
            o.take + (o.target === "tablebox" ? "상자" : "팩"),
          ),
        );
        if (o.target === "rocket")
          assert(candidate.includes("합쳐 총 " + (o.take + 1) + "팩"));
      }
      await shot(o, "대체선택", p, p.locator(".decisionbox"));
      await f.locator("[type=submit]").click();
      await p.locator(".decisionstatus").waitFor();
      await shot(o, "승인내역", p, p.locator(".purchase-record"));
      const checkCustomer = async (group) => {
        const expected =
          o.target === "rocket"
            ? { rocket: o.take + 1 }
            : { rocket: 1, tablebox: o.take };
        const lines = group.locator("[data-purchase-sku]");
        const values = {};
        for (const l of await lines.all()) {
          const id = await l.getAttribute("data-purchase-sku");
          values[id] = Number(
            (await l.locator(".line-quantity").innerText()).match(/\d+/)[0],
          );
        }
        assert.deepEqual(values, expected);
        return expected;
      };
      o.expected = await checkCustomer(p.locator(".receipt-products"));
      await p.locator('.mast a[href="#orders"]').click();
      await p.locator(".orderrow").waitFor();
      await checkCustomer(p.locator(".orderrow"));
      o.descriptions = {};
      for (const line of await p
        .locator(".orderrow [data-purchase-sku]")
        .all()) {
        o.descriptions[await line.getAttribute("data-purchase-sku")] = (
          await line.locator(".line-composition").innerText()
        )
          .replace(/\s+/g, " ")
          .trim();
      }
      await shot(o, "주문조회", p, p.locator(".orderrow"));
      if (!baseline) {
        const refund = products.tomato.price * (o.i === 3 ? 3 : 2) - products[o.target].price * o.take;
        const balance = o.paid - refund;
        const customer = p.locator('.orderrow[href="#order/' + o.id + '"]');
        assert.equal(await customer.locator(".order-refund").innerText(), "누적 환불액 " + won(refund));
        assert.equal(await customer.locator(".order-bottom b").innerText(), "남은 결제액 " + won(balance));
        await visit(staff, base + "/admin", ".adminbody");
        await tab("주문");
        const entry = staff.locator("#orderlist>details").filter({ has: staff.locator("summary").filter({ hasText: o.id }) });
        const summary = entry.locator(":scope > summary");
        await summary.click();
        const manifest = {};
        for (const line of await entry.locator("[data-order-sku]").all()) {
          const sku = await line.getAttribute("data-order-sku");
          assert((await line.innerText()).includes(products[sku].name));
          manifest[sku] = parseInt(await line.locator("strong").innerText(), 10);
        }
        assert.deepEqual(manifest, o.expected);
        assert((await entry.locator(".decisionstatus small").innerText()).includes("차액 " + won(refund)));
        assert((await summary.innerText()).includes("남은 결제액 " + won(balance)));
        await shot(o, "승인운영", staff, entry.locator(":scope > .fold"));
        totals.push({brand: o.brand, width, order: o.id, lines: manifest, paid: o.paid, refund, balance});
      }
    }
    for (let day = 0; day < 2; day++) {
      const pair = orders.slice(day * 2, day * 2 + 2);
      clock(day + "|14:02");
      await visit(staff, base + "/admin", ".adminbody");
      await tab("마감 발주");
      const group = staff
        .locator(".podoc")
        .filter({ has: staff.locator("[data-op=issue-cutoff]") });
      assert.equal(await group.count(), 1);
      await selectDocument(group);
      await group.locator("summary").first().click();
      for (const o of pair) {
        const r = group.locator(".packorder").filter({ hasText: o.id });
        await r.waitFor();
        await shot(o, "마감집계", staff, group);
      }
      for (const o of orders.filter((o) => !pair.includes(o)))
        assert(!(await group.innerText()).includes(o.id));
      await group.getByRole("button", { name: "2건 일괄 발주 전달" }).click();
      await staff
        .locator(".adminbody summary")
        .filter({ hasText: "PO-" })
        .first()
        .waitFor();
      await visit(farm, base + "/farm", ".farm-workbench, .podoc");
      const doc = farm
        .locator(".podoc")
        .filter({ has: farm.locator("[data-op=ack-cutoff]") });
      await selectDocument(doc);
      await doc.waitFor();
      const po = await doc.locator("h2").innerText();
      if (baseline) await doc.getByText("주문별 포장·수령 정보", { exact: true }).click();
      else await doc.getByText("현재 포장할 수량", { exact: true }).click();
      for (const o of pair) {
        const r = doc.locator(".packorder").filter({ hasText: o.id });
        const rows = r.locator(".packlines li");
        assert.equal(await rows.count(), Object.keys(o.expected).length);
        for (const [id, num] of Object.entries(o.expected)) {
          const line = rows.filter({ hasText: "SKU " + id + " ·" });
          await line.waitFor();
          const t = await line.innerText();
          assert(
            t.includes(
              String(num) +
                (baseline ? "상자" : id === "tablebox" ? "상자" : "팩"),
            ),
            t,
          );
          if (!baseline) {
            assert.equal(
              (await line.locator(".line-composition").innerText())
                .replace(/\s+/g, " ")
                .trim(),
              o.descriptions[id],
            );
            const brandSplit = doc
              .locator('[data-fold-key^="current-"] .packlines')
              .locator("li")
              .filter({ hasText: "SKU " + id + " ·" });
            assert(
              (await brandSplit.innerText()).includes(
                names[o.i] + " " + num + (id === "tablebox" ? "상자" : "팩"),
              ),
            );
            const img = await line
              .locator(".packing-thumb img")
              .first()
              .getAttribute("src");
            assert(img.includes("pack-" + o.brand + "-"));
          }
          if (!baseline && id === "tablebox") {
            assert(t.includes("버터헤드레터스 100 g × 2팩"), t);
            assert(t.includes("루꼴라 50 g × 1팩"), t);
          }
        }
        if (!baseline) {
          assert((await r.innerText()).includes("대체 승인 반영"));
          assert(
            (await doc.locator('[data-fold-key^="current-"] .packlines').innerText()).includes(
              names[o.i],
            ),
          );
        }
        await shot(o, "농가발주서", farm, r);
      }
      if (!baseline) {
        await doc
          .locator(".packorder")
          .filter({ hasText: pair[0].id })
          .getByText("수령 정보", { exact: true })
          .click();
      }
      await doc.getByRole("button", { name: "2건 일괄 수신 확인" }).click();
      await farm
        .locator(".podoc")
        .filter({ hasText: po })
        .getByText(/농가 수신 완료 · 2건/)
        .waitFor();
      if (!baseline) {
        const rows = farm
          .locator(".podoc")
          .filter({ hasText: po })
          .locator(".packorder");
        assert(
          (await rows
            .filter({ hasText: pair[0].id })
            .locator("details[open]")
            .count()) === 1,
        );
        assert(
          (await rows
            .filter({ hasText: pair[1].id })
            .locator("details[open]")
            .count()) === 0,
        );
      }
      for (const o of pair) {
        await visit(o.p, o.start + "#order/" + o.id, ".receipt");
        assert(
          (await o.p.locator(".receipt").innerText()).includes(
            "농가 수신 완료",
          ),
        );
        if (!baseline)
          assert((await o.p.locator(".po-reference").innerText()).includes(po));
        await shot(o, "수신완료", o.p, o.p.locator(".purchase-record"));
      }
    }
    assert.deepEqual(errors, []);
    if (out && !baseline) fs.writeFileSync(path.join(out, "승인대조-" + width + ".json"), JSON.stringify(totals, null, 2));
    if (out)
      fs.writeFileSync(
        path.join(out, "검증-" + width + ".json"),
        JSON.stringify(evidence, null, 2),
      );
    console.log(
      "PASS",
      width,
      evidence.length,
      "screens, four approved orders and two cutoff POs",
    );
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    srv.kill();
    fs.rmSync(dir, { force: true, recursive: true });
  }
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [390, 1440]) await run(browser, width);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
