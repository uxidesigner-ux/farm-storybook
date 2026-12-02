const { chooseAdminMenu } = require("./admin-menu.cjs");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { checkout } = require("./seasonal_purchase.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const crypto = require("node:crypto");
const baseline = process.env.QA_BASELINE === "1";
const app = process.env.QA_APP || path.resolve(__dirname, "..");
const dest = process.env.QA_OUTPUT;
const brands = ["gounbat", "onari", "hecale", "ersa"];
const won = (n) => n.toLocaleString("ko-KR") + "원";

async function scenario(browser, width) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claim-"));
  const clock = (t) => fs.writeFileSync(path.join(dir, "time"), t);
  clock("13:40");
  const server = spawn("python3", [
    "-u",
    path.join(app, "tests", "clock_server.py"),
    dir,
  ]);
  const contexts = [],
    records = [],
    issues = [];
  try {
    const [line] = await once(server.stdout, "data");
    const base = String(line).trim();
    async function page() {
      const ctx = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 960 },
        reducedMotion: "reduce",
      });
      contexts.push(ctx);
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      p.on("pageerror", (e) => issues.push(e.message));
      p.on("response", (r) => {
        if (r.status() >= 400) issues.push(r.status() + " " + r.url());
      });
      return p;
    }
    async function api(p, op, data = {}) {
      const r = await p.request.post(base + "/api/" + op, { data });
      const v = await r.json();
      assert(r.ok(), op + " " + JSON.stringify(v));
      return v;
    }
    const staff = await page(),
      farm = await page(),
      key = fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim();
    await api(staff, "auth", { mode: "operator", password: key });
    await api(farm, "auth", {
      mode: "farm",
      password: crypto
        .createHmac("sha256", key)
        .update("farm")
        .digest("hex")
        .slice(0, 24),
    });
    const catalog = await api(staff, "catalog");
    const stock = Object.fromEntries(catalog.items.map((p) => [p.id, p]));
    for (const comp of Object.keys(catalog.components))
      await api(staff, "admin/cap", {
        week: catalog.config.week,
        comp,
        cap: 200,
        confirmed: 200,
        brand: 150,
        smart: 50,
        safety: 0,
      });
    async function visit(p, url) {
      await p.goto(url);
      await p.reload();
    }
    async function staffRow(o) {
      await visit(staff, base + "/admin");
      await chooseAdminMenu(staff, "주문");
      const s = staff
        .locator("#orderlist>details>summary")
        .filter({ hasText: o.id });
      await s.click();
      return s.locator("..");
    }
    async function customer(o) {
      await visit(o.p, o.start + "#order/" + o.id);
      await o.p.locator(".receipt").waitFor();
    }
    async function saved(p, op, button) {
      const [r] = await Promise.all([
        p.waitForResponse((r) => r.url().endsWith("/api/" + op)),
        button.click(),
      ]);
      assert(r.ok(), op + " " + (await r.text()));
    }
    async function shot(o, stage, p, el) {
      await el.waitFor();
      await p.bringToFront();
      await p.evaluate(() => document.fonts.ready);
      await el.evaluate((n) =>
        scrollTo(0, Math.max(0, scrollY + n.getBoundingClientRect().top - 20)),
      );
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        stage + " overflow",
      );
      if (dest) {
        fs.mkdirSync(dest, { recursive: true });
        await p.screenshot({
          path: path.join(dest, o.k + "-" + width + "-" + stage + ".jpg"),
          quality: 87,
          mask: [p.locator(".key:visible")],
        });
      }
    }
    async function verifyPanel(el, o, pending) {
      const refunded = pending ? 0 : o.refund;
      assert.equal(
        await el.locator('[data-money="paid"]').innerText(),
        won(o.total),
      );
      assert.equal(
        await el.locator('[data-money="refunded"]').innerText(),
        won(refunded),
      );
      assert.equal(
        await el.locator('[data-money="balance"]').innerText(),
        won(o.total - refunded),
      );
      assert.equal(
        await el.locator("[data-claim-line]").count(),
        o.lines.length,
      );
      for (const line of o.lines) {
        const l = el.locator('[data-claim-line="' + line.id + '"]'),
          u = line.id === "tablebox" ? "상자" : "팩";
        assert((await l.locator("th").innerText()).includes(line.name));
        assert.equal(await l.locator("th small").innerText(), "주문 " + line.qty + u);
        const qty = o.cancel ? line.qty : line.id === o.source ? o.take : 0;
        assert.equal(
          await l.locator('[data-count="requested"]').innerText(),
          (pending ? qty : 0) + u,
        );
        assert.equal(
          await l.locator('[data-count="cancelled"]').innerText(),
          (!pending && o.cancel ? qty : 0) + u,
        );
        assert.equal(
          await l.locator('[data-count="returned"]').innerText(),
          (!pending && !o.cancel ? qty : 0) + u,
        );
        assert.equal(
          await l.locator('[data-count="kept"]').innerText(),
          line.qty - (pending ? 0 : qty) + u,
        );
      }
    }
    async function audit(p) {
      if (baseline || !process.env.QA_AXE) return;
      await p.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
      const violations = await p.evaluate(async () =>
        (
          await axe.run(document, {
            runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
          })
        ).violations.map((v) => [
          v.id,
          v.nodes.slice(0, 3).map((n) => n.target),
        ]),
      );
      assert.deepEqual(violations, []);
    }
    const returns = [];
    async function settle(o) {
      const type = o.cancel ? "취소" : "반품";
      let row = await staffRow(o);
      const form = row
        .locator("form[data-op=action]")
        .filter({ has: staff.locator('input[value="refund"]') });
      if (!baseline) {
        await verifyPanel(row.locator(".claim-record"), o, true);
        assert((await form.innerText()).includes(won(o.refund)));
      } else if (!o.cancel)
        await form.locator("[name=amount]").fill(String(o.refund));
      await shot(
        o,
        type + "승인전운영",
        staff,
        baseline ? form : row.locator(".claim-record"),
      );
      await customer(o);
      if (!baseline) await verifyPanel(o.p.locator(".claim-record"), o, true);
      await shot(
        o,
        type + "접수고객",
        o.p,
        baseline ? o.p.locator(".receipt") : o.p.locator(".claim-record"),
      );
      await saved(staff, "admin/action", form.locator("[type=submit]"));
      row = await staffRow(o);
      if (!baseline) await verifyPanel(row.locator(".claim-record"), o, false);
      if (!o.cancel) await audit(staff);
      await shot(
        o,
        type + "완료운영",
        staff,
        baseline ? row : row.locator(".claim-record"),
      );
      await customer(o);
      if (!baseline) await verifyPanel(o.p.locator(".claim-record"), o, false);
      if (!o.cancel) await audit(o.p);
      await shot(
        o,
        type + "완료고객",
        o.p,
        baseline ? o.p.locator(".receipt") : o.p.locator(".claim-record"),
      );
      await visit(o.p, o.start + "#orders");
      const list = o.p.locator(".orderrow").filter({ hasText: o.id });
      await list.waitFor();
      assert((await list.innerText()).includes(won(o.total - o.refund)));
      if (!baseline) await verifyPanel(list.locator(".claim-record"), o, false);
      const actual = (await api(o.p, "order", { id: o.id, storefront: o.k }))
        .order;
      assert.equal(
        actual.refunds.reduce((sum, r) => sum + r.amount, 0),
        o.refund,
      );
      if (!baseline && !o.cancel) {
        assert.deepEqual(actual.refunds.at(-1).units, { [o.source]: o.take });
        assert.deepEqual(
          actual.noteLines.map((l) => [l.id, l.qty]),
          o.lines.map((l) => [l.id, l.qty]),
        );
      }
      records.push({
        brand: o.k,
        width,
        scenario: type,
        order: o.id,
        paid: o.total,
        refund: o.refund,
        balance: o.total - o.refund,
        lines: o.lines.map((l) => ({
          id: l.id,
          name: l.name,
          qty: l.qty,
          requested: o.cancel ? l.qty : l.id === o.source ? o.take : 0,
        })),
        status: actual.status,
      });
    }
    for (const [index, k] of brands.entries()) {
      const p = await page(),
        start = base + "/stores/" + k + "/";
      for (const cancel of [true, false]) {
        const o = { k, p, start, cancel, take: (index % 2) + 1 };
        await checkout({ o, shot: async () => {} });
        const order = (await api(p, "order", { id: o.id, storefront: k }))
          .order;
        o.total = order.total;
        o.lines = order.lines;
        assert.equal(
          o.total,
          o.lines.reduce((n, l) => n + l.price * l.qty, 0) + order.shipping,
        );
        o.refund = cancel ? o.total : stock[o.source].price * o.take;
        if (!cancel) {
          returns.push(o);
          continue;
        }
        await api(staff, "admin/propose", {
          id: o.id,
          source: o.source,
          reason: "수확량 부족",
          options: [{ id: o.target, qty: 1 }],
        });
        await customer(o);
        const form = p.locator("#proposalDecision");
        await form.locator('[value="decline"]').check();
        await shot(o, "대체거절", p, p.locator(".decisionbox"));
        await saved(p, "proposal-decision", form.locator("[type=submit]"));
        await settle(o);
      }
    }
    clock("14:05");
    const groups = (await api(staff, "admin/data")).cutoffs;
    assert.equal(groups.length, 1);
    assert.deepEqual(
      groups[0].rows.map((r) => r.id).sort(),
      returns.map((o) => o.id).sort(),
    );
    const group = groups[0];
    await api(staff, "admin/issue-cutoff", {
      cutoff: group.cutoff,
      version: group.version,
    });
    const doc = (await api(farm, "admin/farm")).batches[0];
    await api(farm, "admin/ack-cutoff", { po: doc.id, version: doc.version });
    for (const [i, o] of returns.entries()) {
      for (const fields of [
        {},
        { tracking: "0030123456" + i },
        { expectedStatus: "출고" },
      ])
        await api(staff, "admin/action", {
          id: o.id,
          action: "advance",
          ...fields,
        });
      await customer(o);
      const { p } = o;
      const title = baseline ? "취소·반품·품질 문의" : "상품 반품 신청";
      if (baseline) await p.getByText(title, { exact: true }).first().click();
      else {
        await p.getByRole("button", { name: "반품할 상품 선택" }).focus();
        await p.keyboard.press("Enter");
        assert.equal(await p.locator(":focus").getAttribute("name"), "sku");
      }
      const form = p.locator(baseline ? "#claim" : "#itemReturn");
      if (!baseline) {
        await form.locator("[name=sku]").selectOption(o.source);
        await form.locator("[name=quantity]").fill(String(o.take));
        assert(
          (await form.locator("output").innerText()).includes(won(o.refund)),
        );
      }
      await form.locator("[name=reason]").selectOption("품질 불량");
      await form
        .locator("[name=detail]")
        .fill(stock[o.source].name + " " + o.take + "팩 반품 신청");
      await shot(o, "반품신청", p, form);
      await saved(p, "customer-action", form.locator("[type=submit]"));
      await settle(o);
    }
    assert.deepEqual(issues, []);
    assert.equal(records.length, 8);
    if (dest)
      fs.writeFileSync(
        path.join(dest, "검증-" + width + ".json"),
        JSON.stringify(records, null, 2),
      );
    console.log(
      "PASS",
      width,
      baseline ? "before" : "after",
      "4 declined orders, 4 single-SKU returns",
      baseline
        ? "original amount-only flow"
        : "customer detail, order list and operator ledger",
    );
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    const closed = once(server, "exit");
    server.kill();
    await closed;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [390, 1440]) await scenario(b, width);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
