// Create identical paid baskets for approval and rejection. Each viewport uses a
// separate shop, operator and farm session and a real SQLite transaction path.
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { spawn } = require("node:child_process"),
  { once } = require("node:events");
const crypto = require("node:crypto");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { chooseAdminMenu, openFarmDocument } = require("./admin-menu.cjs");
const app = process.env.QA_APP || path.resolve(__dirname, "..");
const before = !!process.env.QA_BASELINE,
  output = process.env.QA_OUTPUT;
const baskets = [
  ["gounbat", "butterhead", "romaine", 2, 11480],
  ["onari", "tomato", "pepper", 3, 29300],
  ["hecale", "tablebox", "cucumber", 3, 39280],
  ["ersa", "rocket", "basil", 2, 13480],
];
const won = (n) => n.toLocaleString("ko-KR") + "원";
const unit = (sku) => (sku === "tablebox" ? "상자" : "팩");
async function verify(browser, width) {
  const mobile = width === 390,
    device = mobile ? "mobile" : "desktop";
  const parent = process.env.QA_DATA_DIR || os.tmpdir();
  fs.mkdirSync(parent, { recursive: true });
  const dir = fs.mkdtempSync(path.join(parent, "decisions-" + device + "-"));
  const clock = (time) => fs.writeFileSync(path.join(dir, "time"), time);
  clock("13:40");
  const server = spawn("python3", [
    "-u",
    path.join(app, "tests/clock_server.py"),
    dir,
  ]);
  const contexts = [],
    errors = [],
    decisions = [];
  try {
    const [line] = await once(server.stdout, "data"),
      base = String(line).trim();
    async function open() {
      const ctx = await browser.newContext({
        viewport: { width, height: mobile ? 844 : 960 },
        hasTouch: mobile,
        isMobile: mobile,
        reducedMotion: "reduce",
      });
      contexts.push(ctx);
      const p = await ctx.newPage();
      p.setDefaultTimeout(6500);
      p.on("pageerror", (e) => errors.push(e.message));
      return p;
    }
    const act = (el) => (mobile ? el.tap() : el.click());
    const staff = await open(),
      farm = await open();
    const api = async (p, route, data = {}) => {
      const r = await p.request.post(base + "/api/" + route, { data });
      assert(r.ok(), route + " " + (await r.text()));
      return r.json();
    };
    const key = fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim();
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
    const sku = Object.fromEntries(catalog.items.map((p) => [p.id, p]));
    async function visit(p, url, selector) {
      await p.goto(url);
      await p.reload();
      await p.locator(selector).first().waitFor();
    }
    async function menu(name) {
      await visit(staff, base + "/admin", ".adminbody");
      await chooseAdminMenu(staff, name);
    }
    async function row(order) {
      await menu("주문");
      const entry = staff
        .locator("#orderlist>details")
        .filter({
          has: staff.locator(":scope > summary", { hasText: order.id }),
        });
      const control = entry.locator(":scope > summary");
      if (!(await entry.locator(":scope > .fold").isVisible()))
        await act(control);
      return entry;
    }
    async function postClick(p, op, btn) {
      const [r] = await Promise.all([
        p.waitForResponse((r) => r.url().endsWith("/api/" + op)),
        act(btn),
      ]);
      assert(r.ok(), op + " " + (await r.text()));
      return r.json();
    }
    async function shot(o, name, el) {
      await el.waitFor();
      await el.scrollIntoViewIfNeeded();
      assert(
        await el
          .page()
          .evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      );
      if (!output) return;
      const dest = path.join(output, o.brand, device, o.branch);
      fs.mkdirSync(dest, { recursive: true });
      await el.screenshot({
        path: path.join(dest, name + ".jpg"),
        quality: 85,
      });
    }
    for (const [brand, source, target, qty, total] of baskets) {
      const p = await open(),
        start = base + "/stores/" + brand + "/";
      for (const branch of ["accept", "decline"]) {
        await visit(p, start + "#shop", ".tileadd");
        const add = p.locator('.tileadd[data-add="' + source + '"]');
        await act(add);
        await act(add);
        await act(p.locator(".mast .basket"));
        await act(p.locator("[data-go-checkout]"));
        const f = p.locator("#checkout");
        for (const [k, v] of Object.entries({
          zip: "04524",
          name: "시험 고객",
          phone: "01000000000",
          address: "시험 주소 101호",
        }))
          await f.locator("[name=" + k + "]").fill(v);
        await act(f.locator("[name=agree]"));
        await act(f.locator("[type=submit]"));
        const id = await p.locator(".receipt h2").innerText();
        assert.equal(
          await p.locator(".receipt-amount b").innerText(),
          won(total),
        );
        decisions.push({
          p,
          start,
          id,
          brand,
          source,
          target,
          qty,
          total,
          branch,
          refund:
            branch === "decline"
              ? total
              : sku[source].price * 2 - sku[target].price * qty,
        });
      }
    }
    for (const [brand, source] of baskets) {
      await menu("상품");
      const entry = staff.locator(
          'details[data-fold-key="sku-' + source + '"]',
        ),
        form = entry.locator(".sale-toggle");
      if (!(await form.isVisible()))
        await act(entry.locator(":scope > summary"));
      await postClick(
        staff,
        "admin/sku",
        form.getByRole("button", { name: "판매 중단" }),
      );
      const p = decisions.find((o) => o.brand === brand).p;
      await visit(p, base + "/stores/" + brand + "/#shop", ".tileadd");
      assert(
        await p.locator('.tileadd[data-add="' + source + '"]').isDisabled(),
      );
    }
    // Submit proposals before issuing a cutoff so all pending rows can be checked.
    for (const o of decisions) {
      const entry = await row(o);
      await act(entry.getByText("대체 구성 제안", { exact: true }));
      const f = entry.locator('[data-op="propose"]');
      await f.locator("[name=source]").selectOption(o.source);
      await f
        .locator("[name=reason]")
        .fill("수확량이 부족해 주문하신 상품을 준비하기 어렵습니다.");
      for (const [n, id, count] of [
        [1, "pakchoi", 1],
        [2, o.target, o.qty],
      ]) {
        await f.locator("[name=candidate" + n + "]").selectOption(id);
        await f.locator("[name=count" + n + "]").fill(String(count));
      }
      await postClick(staff, "admin/propose", f.locator("[type=submit]"));
    }
    const waiting = await api(staff, "admin/data");
    assert.equal(waiting.holds.length, 8);
    assert.equal(waiting.cutoffs.length, 0);
    async function ledger(el, o, pending) {
      for (const [k, val] of [
        ["paid", o.total],
        ["refunded", pending ? 0 : o.total],
        ["balance", pending ? o.total : 0],
      ]) {
        assert.equal(
          await el.locator('[data-money="' + k + '"]').innerText(),
          won(val),
        );
      }
      const r = el.locator('[data-claim-line="' + o.source + '"]');
      assert.equal(
        await r.locator("th small").innerText(),
        "주문 2" + unit(o.source),
      );
      assert.equal(
        await r
          .locator(
            '[data-count="' + (pending ? "requested" : "cancelled") + '"]',
          )
          .innerText(),
        "2" + unit(o.source),
      );
      assert.equal(
        await r.locator('[data-count="kept"]').innerText(),
        (pending ? 2 : 0) + unit(o.source),
      );
    }
    for (const o of decisions) {
      const { p, id, start } = o,
        accept = o.branch === "accept";
      const order = () =>
        api(p, "order", { id, storefront: o.brand }).then((x) => x.order);
      await visit(p, start + "#order/" + id, ".decisionbox");
      let stale;
      if (!before && o.brand === "ersa") {
        stale = await p.context().newPage();
        await visit(stale, start + "#order/" + id, ".decisionbox");
      }
      const f = p.locator("#proposalDecision");
      const choice = f.locator(
        '[name=choice][value="' + (accept ? "1" : "decline") + '"]',
      );
      await act(choice);
      if (!before && !accept)
        assert((await choice.locator("..").innerText()).includes(won(o.total)));
      await shot(o, "choice", p.locator(".decisionbox"));
      let unblock,
        sent = 0,
        body,
        seen;
      const hold = new Promise((resolve) => {
        unblock = resolve;
      });
      const committed = new Promise((resolve) => {
        seen = resolve;
      });
      await p.route("**/api/proposal-decision", async (route) => {
        sent++;
        body = route.request().postDataJSON();
        const res = await route.fetch();
        seen(res.status());
        await hold;
        await route.fulfill({ response: res });
      });
      const btn = f.locator("[type=submit]");
      try {
        await btn.scrollIntoViewIfNeeded();
        const r = await btn.boundingBox(),
          x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        if (mobile) {
          await p.touchscreen.tap(x, y);
          await p.touchscreen.tap(x, y);
        } else await p.mouse.dblclick(x, y, { delay: 30 });
        await btn.locator("xpath=self::*[@disabled]").waitFor();
        assert.equal(await committed, 200);
        if (!before) {
          assert(await choice.isDisabled());
          assert((await btn.innerText()).includes(accept ? "승인" : "취소"));
        }
        await shot(o, "pending", p.locator(".decisionbox"));
        assert.equal(sent, 1);
      } finally {
        unblock();
      }
      await p.locator(".decisionstatus").first().waitFor();
      await p.unroute("**/api/proposal-decision");
      if (stale) {
        const old = stale.locator("#proposalDecision");
        await act(
          old.locator(
            '[name=choice][value="' + (accept ? "decline" : "1") + '"]',
          ),
        );
        await act(old.locator("[type=submit]"));
        await stale.locator(".decisionstatus").first().waitFor();
        assert.equal(await stale.locator("#proposalDecision").count(), 0);
        await stale.close();
      }
      const state = await order();
      assert.equal(state.proposal.state, accept ? "accepted" : "declined");
      for (const reply of await Promise.all(
        [1, 2].map(() => api(p, "proposal-decision", body)),
      ))
        assert(reply.duplicate);
      const conflict = await p.request.post(base + "/api/proposal-decision", {
        data: {
          ...body,
          decision: accept ? "decline" : "accept",
          selection: accept ? null : 1,
        },
      });
      assert(!conflict.ok());
      const replay = await order();
      for (const k of ["history", "claims", "refunds", "lines", "returned"])
        assert.deepEqual(replay[k], state[k]);
      assert.equal(state.claims.length, accept ? 0 : 1);
      assert.equal(state.refunds.length, accept ? 1 : 0);
      assert.equal(state.lines.length, 1);
      assert.equal(state.lines[0].id, accept ? o.target : o.source);
      assert.equal(state.lines[0].qty, accept ? o.qty : 2);
      let entry = await row(o);
      if (accept) {
        assert.equal(state.refunds[0].amount, o.refund);
        assert.equal(
          await entry
            .locator('[data-order-sku="' + o.target + '"] strong')
            .innerText(),
          o.qty + unit(o.target),
        );
        assert(
          (await entry.locator(".decisionstatus").innerText()).includes(
            won(o.refund),
          ),
        );
        assert(
          (await entry.locator(":scope >summary").textContent()).includes(
            won(o.total - o.refund),
          ),
        );
        await shot(o, "operator", entry.locator(".decisionstatus"));
      } else {
        await ledger(p.locator(".claim-record"), o, true);
        await ledger(entry.locator(".claim-record"), o, true);
        const refund = entry
          .locator('form[data-op="action"]')
          .filter({ has: staff.locator('input[value="refund"]') });
        assert((await refund.innerText()).includes(won(o.total)));
        await postClick(staff, "admin/action", refund.locator("[type=submit]"));
        entry = await row(o);
        await ledger(entry.locator(".claim-record"), o, false);
        await shot(o, "operator", entry.locator(".claim-record"));
        await visit(p, start + "#order/" + id, ".claim-record");
        await ledger(p.locator(".claim-record"), o, false);
        if (!before)
          assert(
            (await p.locator(".decisionstatus").innerText()).includes(
              "환불 완료",
            ),
          );
        await shot(o, "result", p.locator(".decisionstatus"));
      }
      await visit(p, start + "#orders", ".orderrow");
      const item = p.locator('.orderrow[href="#order/' + id + '"]');
      if (accept) {
        assert.equal(
          await item
            .locator('[data-purchase-sku="' + o.target + '"] .line-quantity')
            .innerText(),
          "주문 수량 " + o.qty + unit(o.target),
        );
        assert(
          (await item.locator(".order-refund").innerText()).includes(
            won(o.refund),
          ),
        );
        assert(
          (await item.locator(".order-bottom b").innerText()).includes(
            won(o.total - o.refund),
          ),
        );
      } else await ledger(item.locator(".claim-record"), o, false);
      await shot(o, "customer", item);
      console.log(device, o.brand, o.branch, "OK");
    }
    clock("14:05");
    await menu("마감 발주");
    const draft = staff
      .locator(".podoc")
      .filter({ has: staff.locator('[data-op="issue-cutoff"]') });
    if (!(await draft.isVisible()))
      await act(
        draft.locator(
          "xpath=ancestor::details[parent::record-browser]/summary",
        ),
      );
    const { po } = await postClick(
      staff,
      "admin/issue-cutoff",
      draft.getByRole("button", { name: "4건 일괄 발주 전달" }),
    );
    await visit(farm, base + "/farm", ".farm-workbench");
    const doc = await openFarmDocument(farm, po);
    assert.equal(await doc.locator(".farm-order").count(), 4);
    for (const o of decisions) {
      const r = doc.locator(".farm-order").filter({ hasText: o.id });
      const latest = (
        await api(o.p, "order", { storefront: o.brand, id: o.id })
      ).order;
      assert.equal(latest.refunds.length, 1);
      assert.equal(latest.refunds[0].amount, o.refund);
      if (o.branch === "decline") {
        assert.equal(latest.returned[o.source], 2);
        assert(!latest.farmPo);
        assert.equal(await r.count(), 0);
      } else {
        assert.equal(latest.farmPo, po);
        assert.equal(await r.locator(".packlines li").count(), 1);
        const line = r.locator(".packlines li");
        assert((await line.innerText()).includes("SKU " + o.target + " ·"));
        assert((await line.innerText()).includes(sku[o.target].name));
        assert.equal(
          await line.locator("strong").innerText(),
          o.qty + unit(o.target),
        );
        assert(
          (await r.locator("..").locator(":scope > h3").innerText()).includes(
            catalog.themes[o.brand][0],
          ),
        );
        await shot(o, "farm", r);
      }
    }
    assert.deepEqual(errors, []);
    return decisions.map(({ p, start, ...o }) => ({
      ...o,
      device,
      sourceName: sku[o.source].name,
      targetName: sku[o.target].name,
      po: o.branch === "accept" ? po : null,
    }));
  } finally {
    await Promise.allSettled(contexts.map((c) => c.close()));
    server.kill();
    if (!process.env.QA_DATA_DIR)
      fs.rmSync(dir, { recursive: true, force: true });
  }
}
(async () => {
  const browser = await chromium.launch(
    process.env.QA_CHROME
      ? { executablePath: process.env.QA_CHROME }
      : { channel: "chrome" },
  );
  try {
    const rows = [];
    for (const width of [1440, 390])
      rows.push(...(await verify(browser, width)));
    if (output)
      fs.writeFileSync(
        path.join(output, "results.json"),
        JSON.stringify(rows, null, 2),
      );
    console.log(rows.length, "decisions verified.");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
