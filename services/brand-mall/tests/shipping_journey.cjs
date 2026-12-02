const { chooseAdminMenu, openFarmDocument } = require("./admin-menu.cjs");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { spawn } = require("node:child_process");
const app = process.env.QA_APP || path.resolve(__dirname, ".."),
  dest = process.env.QA_OUTPUT,
  baseline = !!process.env.QA_BASELINE;
const seasonal =
  process.env.QA_SEASONAL === "1" ? require("./seasonal_purchase.cjs") : null;
const stores = ["gounbat", "onari", "hecale", "ersa"],
  brandNames = ["고운밭", "오나리", "헤칼레", "에르사"];
if (seasonal && baseline)
  throw new Error(
    "QA_SEASONAL and QA_BASELINE select different verification scenarios",
  );
async function exercise(browser, width) {
  const height = width === 390 ? 844 : 960,
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "farm-shipping-")),
    clock = (t) => fs.writeFileSync(path.join(dir, "time"), t);
  clock("13:50");
  const server = spawn("python3", [
    "-u",
    path.join(app, "tests", "clock_server.py"),
    dir,
  ]);
  const contexts = [],
    issues = [],
    screens = [],
    comparisons = [];
  try {
    const base = await new Promise((r, j) => {
      server.stdout.once("data", (d) => r(d.toString().trim()));
      server.once("exit", (code) => j(Error("Server stopped " + code)));
    });
    const page = async () => {
      const ctx = await browser.newContext({
        viewport: { width, height },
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
    };
    const api = async (p, route, data = {}) => {
      const r = await p.request.post(base + "/api/" + route, { data });
      const v = await r.json();
      assert(r.ok(), JSON.stringify(v));
      return v;
    };
    const staff = await page(),
      farm = await page(),
      key = fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim();
    for (const [p, role, password] of [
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
    ])
      await api(p, "auth", { mode: role, password });
    const visit = async (p, url, selector) => {
      await p.goto(url);
      await p.reload();
      await p.locator(selector).first().waitFor();
    };
    const shot = async (o, stage, p, el) => {
      await p.bringToFront();
      await el.waitFor();
      await el.scrollIntoViewIfNeeded();
      await p.evaluate(() => document.fonts.ready);
      await p.locator("#toast.show").waitFor({ state: "hidden" });
      await el.evaluate((n) =>
        window.scrollTo(
          0,
          Math.max(0, scrollY + n.getBoundingClientRect().top - (document.querySelector(".admin-toolbar")?.offsetHeight || 0) - 16),
        ),
      );
      await p.evaluate(async () => {
        await Promise.all(
          [...document.images]
            .filter(
              (i) =>
                i.getBoundingClientRect().top < innerHeight &&
                i.getBoundingClientRect().bottom > 0,
            )
            .map((i) => i.decode()),
        );
      });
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
          quality: 88,
          mask: [p.locator(".key:visible")],
        });
      }
      screens.push([o.k, stage]);
      if (process.env.QA_AXE && !baseline && o.k === "onari") {
        await p.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
        const v = await p.evaluate(async () =>
          (
            await axe.run(document, {
              runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
            })
          ).violations.map((f) => [f.id, f.nodes.map((n) => n.target)]),
        );
        assert.deepEqual(v, [], stage);
      }
    };
    const stored = [];
    const week = (await api(staff, "catalog")).config.week;
    for (const comp of ["T", "R", "B"])
      await api(staff, "admin/cap", {
        week,
        comp,
        cap: 200,
        confirmed: 200,
        brand: 150,
        smart: 50,
        safety: 0,
      });
    if (!seasonal)
      await api(staff, "admin/sku", {
        id: "tablebox",
        components: { T: 0, R: 1, B: 2 },
      });
    const staffRow = async (o) => {
      await visit(staff, base + "/admin", ".adminbody");
      await chooseAdminMenu(staff, "주문");
      const s = staff
        .locator("#orderlist>details>summary")
        .filter({ hasText: o.id });
      await s.click();
      return s.locator("..");
    };
    const compareManifest = async (el, o) => {
      const rows = el.locator("[data-note-sku]");
      assert.equal(await rows.count(), Object.keys(o.items).length);
      for (const [id, n] of Object.entries(o.items)) {
        const r = el.locator('[data-note-sku="' + id + '"]');
        assert.equal(
          await r.locator("[data-note-qty]").innerText(),
          n + (id === "tablebox" ? "상자" : "팩"),
        );
        if (id === "tablebox") {
          const t = await r.innerText();
          assert(
            t.includes("루꼴라 50 g × 1팩") &&
              t.includes(
                seasonal
                  ? "대추방울토마토 1.5 kg × 1팩"
                  : "버터헤드레터스 100 g × 2팩",
              ),
          );
        }
      }
      return (await rows.allTextContents()).map((t) => t.replace(/\s+/g, " "));
    };
    for (const [i, k] of stores.entries()) {
      const p = await page(),
        start = base + "/stores/" + k + "/",
        cart = { tomato: i === 3 ? 3 : 2, rocket: 1 };
      if (seasonal) {
        const o = {
          i,
          k,
          p,
          start,
          track: "00" + width + (i + 1) + "12345678",
        };
        await seasonal.checkout({ o, shot });
        await seasonal.substitute({
          o,
          staff,
          staffRow,
          api,
          shot,
          visit,
          base,
          compareManifest,
        });
        stored.push(o);
        continue;
      }
      const q = await api(p, "quote", { storefront: k, cart });
      const { id } = await api(p, "checkout", {
        storefront: k,
        cart,
        expected: q.total,
        review: q.review,
        agree: true,
        name: "시험 고객",
        address: "가상 수령지 101호",
        phone: "01000000000",
        zip: "04524",
        method: "mock",
        attempt: crypto.randomUUID(),
      });
      const take = i === 0 || i === 3 ? 2 : 1;
      await api(staff, "admin/propose", {
        id,
        source: "tomato",
        reason: "토마토 선별 수량 부족",
        options: [{ id: i < 2 ? "rocket" : "tablebox", qty: take }],
      });
      await visit(p, start + "#order/" + id, "#proposalDecision");
      await p.locator('#proposalDecision [value="0"]').check();
      await p.locator("#proposalDecision [type=submit]").click();
      await p.locator(".decisionstatus").waitFor();
      stored.push({
        i,
        k,
        p,
        start,
        id,
        track: "00" + String(width) + String(i + 1) + "12345678",
        items: i < 2 ? { rocket: take + 1 } : { tablebox: take, rocket: 1 },
      });
    }
    clock("14:01");
    const group = (await api(staff, "admin/data")).cutoffs[0];
    let po;
    if (seasonal) {
      await visit(staff, base + "/admin", ".adminbody");
      await chooseAdminMenu(staff, "마감 발주");
      const form = staff.locator("[data-op=issue-cutoff]");
      const [issued] = await Promise.all([
        staff.waitForResponse((r) =>
          r.url().endsWith("/api/admin/issue-cutoff"),
        ),
        form.getByRole("button", { name: "4건 일괄 발주 전달" }).click(),
      ]);
      assert(issued.ok());
      po = (await issued.json()).po;
    } else
      ({ po } = await api(staff, "admin/issue-cutoff", {
        cutoff: group.cutoff,
        version: group.version,
      }));
    await visit(farm, base + "/farm", ".farm-workbench, .podoc");
    if (!baseline) await openFarmDocument(farm, po);
    if (seasonal) {
      const current = farm.locator('[data-fold-key="current-' + po + '"]');
      await current.locator("summary").click();
      const totals = current.locator(".packlines > li");
      assert.equal(await totals.count(), 5);
      for (const [id, n] of Object.entries({
        tablebox: 4,
        ...Object.fromEntries(stored.map((o) => [o.target, 3])),
      })) {
        const row = totals.filter({ hasText: "SKU " + id + " ·" });
        assert.equal(
          await row.locator("strong").innerText(),
          n + (id === "tablebox" ? "상자" : "팩"),
        );
      }
    }
    await farm.getByRole("button", { name: "4건 일괄 수신 확인" }).click();
    await farm.getByText(/농가 수신 완료 · 4건/).waitFor();
    const farmRow = async (o) => {
      await visit(farm, base + "/farm", ".farm-workbench, .podoc");
    if (!baseline) await openFarmDocument(farm, po);
      const doc = farm.locator(".podoc").filter({ hasText: po });
      if (baseline) await doc.getByText("주문별 포장·수령 정보", { exact: true }).click();
      return doc.locator(".packorder").filter({ hasText: o.id });
    };
    const compareDispatch = async (o, operator, grower, stage, tracking) => {
      const panel = operator.locator(".dispatch-panel");
      const read = async (el, selector, skuAttribute) => {
        const items = await el.locator(selector).evaluateAll((nodes, attr) =>
          Object.fromEntries(nodes.map((n) => [n.getAttribute(attr), {
            name: n.querySelector("b").innerText.trim(),
            quantity: n.querySelector("strong").innerText.trim(),
          }])), skuAttribute);
        return {
          items,
          stage: await el.locator(".dispatch-head b").innerText(),
          tracking: (await el.locator(".waybill b").allInnerTexts())[0] || null,
        };
      };
      assert((await panel.innerText()).includes(o.id));
      assert((await grower.innerText()).includes(o.id));
      const operatorView = await read(panel, "[data-order-sku]", "data-order-sku");
      const farmView = await read(grower, "[data-pack-sku]", "data-pack-sku");
      assert.deepEqual(operatorView, farmView);
      assert.equal(farmView.stage, stage);
      assert.equal(farmView.tracking, tracking);
      assert.equal(Object.keys(farmView.items).length, Object.keys(o.items).length);
      for (const [sku, count] of Object.entries(o.items))
        assert.equal(farmView.items[sku].quantity, count + (sku === "tablebox" ? "상자" : "팩"));
      comparisons.push({ brand: o.k, order: o.id, po, operator: operatorView, farm: farmView });
    };
    for (const o of stored) {
      const bump = (m) =>
        clock("14:" + String(3 + o.i * 10 + m).padStart(2, "0"));
      bump(0);
      let op = await staffRow(o);
      if (seasonal) {
        const received = await farmRow(o);
        assert((await received.innerText()).includes("농가 수신 완료"));
        await seasonal.verifyFarm(received, o);
        await compareDispatch(o, op, received, "농가 수신 완료", null);
        await shot(o, "농가발주서", farm, received);
      }
      await op.getByRole("button", { name: "포장 시작", exact: true }).click();
      await op.getByLabel("송장 번호", { exact: true }).waitFor();
      assert(
        (await op.locator(":scope > summary").innerText()).includes("포장"),
      );
      let fr = await farmRow(o);
      assert((await fr.innerText()).includes("포장"));
      if (seasonal) await compareDispatch(o, op, fr, "포장 중", null);
      await visit(o.p, o.start + "#orders", ".orderrow");
      assert((await o.p.locator(".order-band").innerText()).includes("포장"));
      await op.getByLabel("송장 번호", { exact: true }).fill("12");
      await op.getByRole("button", { name: "송장 등록·출고" }).click();
      assert.equal(
        await op
          .getByLabel("송장 번호", { exact: true })
          .evaluate((i) => i.validity.valid),
        false,
      );
      await op.getByLabel("송장 번호", { exact: true }).fill(o.track);
      await shot(
        o,
        "포장",
        staff,
        baseline
          ? op.locator("[name=tracking]").locator("xpath=ancestor::form")
          : op.locator(".dispatch-panel"),
      );
      await fr.getByRole("link", { name: "동봉 노트 보기" }).click();
      const note = farm.locator(".packnote");
      await note.waitFor();
      let manifest;
      if (!baseline) manifest = await compareManifest(note, o);
      if (seasonal) {
        assert(
          (await note.locator(".packing-manifest").innerText()).includes(
            o.id + " · 포장 중",
          ),
        );
        assert.equal(await note.locator(".waybill").count(), 0);
      }
      assert(!(await note.innerText()).includes("가상 수령지"));
      for (const [id, n] of Object.entries(o.items))
        assert(
          (await note.innerText()).includes(
            n + (id === "tablebox" ? "상자" : "팩"),
          ),
        );
      await shot(o, "농가동봉노트", farm, note);
      await farm.emulateMedia({ media: "print" });
      assert(
        !(await note.getByRole("button", { name: "노트 인쇄" }).isVisible()),
      );
      if (!baseline) await compareManifest(note, o);
      await farm.emulateMedia({ media: "screen" });
      bump(1);
      await op.getByRole("button", { name: "송장 등록·출고" }).click();
      await op
        .getByRole("button", { name: "배송 완료", exact: true })
        .waitFor();
      for (const [status, label] of [
        ["출고", "출고"],
        ["배송 완료", "완료"],
      ]) {
        if (status === "배송 완료") {
          bump(3);
          await op
            .getByRole("button", { name: "배송 완료", exact: true })
            .click();
          await op.locator(baseline ? ":scope > summary" : ".dispatch-head b").filter({ hasText: "배송 완료" }).waitFor();
        }
        const expectedStage = status === "출고" ? "출고 완료" : "배송 완료";
        if (seasonal) {
          assert.equal(
            await op.locator(".dispatch-head b").innerText(),
            expectedStage,
          );
          assert.equal(await op.locator(".waybill b").innerText(), o.track);
        }
        assert((await op.innerText()).includes(o.track));
        await shot(
          o,
          "운영" + label,
          staff,
          baseline ? op : op.locator(".dispatch-panel"),
        );
        fr = await farmRow(o);
        if (seasonal) {
          await compareDispatch(o, op, fr, expectedStage, o.track);
          assert.equal(await fr.locator(".waybill b").innerText(), o.track);
          await seasonal.verifyFarm(fr, o);
        }
        assert((await fr.innerText()).includes(status));
        assert(!(await fr.innerText()).includes("가상 수령지"));
        if (!baseline) {
          assert((await fr.innerText()).includes(o.track));
          assert.equal(
            await fr.getByRole("link", { name: "동봉 노트 보기" }).count(),
            0,
          );
          for (const [id, n] of Object.entries(o.items)) {
            const line = fr
              .locator("li")
              .filter({ hasText: "SKU " + id + " ·" });
            assert(
              (await line.innerText()).includes(
                n + (id === "tablebox" ? "상자" : "팩"),
              ),
            );
          }
        }
        await shot(o, "농가" + label, farm, fr);
        await visit(o.p, o.start + "#orders", ".orderrow");
        const list = o.p.locator(".orderrow");
        assert((await list.innerText()).includes(status));
        if (!baseline) assert((await list.innerText()).includes(o.track));
        if (seasonal) {
          assert.equal(
            await list.locator(".order-band b").innerText(),
            expectedStage,
          );
          assert.equal(await list.locator(".waybill b").innerText(), o.track);
          await seasonal.verifyReceipt(list, o.items, o.k);
        }
        await shot(o, "고객" + label, o.p, list);
        await list.click();
        await o.p.locator(".receipt").waitFor();
        assert((await o.p.locator("main").innerText()).includes(o.track));
        if (seasonal || status === "배송 완료") {
          await o.p.getByText("동봉 선별 노트", { exact: true }).click();
          const customerNote = o.p
            .locator("details")
            .filter({
              has: o.p.locator("summary", { hasText: "동봉 선별 노트" }),
            })
            .first();
          if (!baseline)
            assert.deepEqual(await compareManifest(customerNote, o), manifest);
          if (seasonal) {
            assert(
              (await customerNote.innerText()).includes(
                o.id + " · " + expectedStage,
              ),
            );
            assert.equal(
              await customerNote.locator(".waybill b").innerText(),
              o.track,
            );
          }
          if (status === "배송 완료")
            await shot(o, "고객동봉노트", o.p, customerNote);
        }
      }
    }
    assert.deepEqual(issues, []);
    if (seasonal) {
      assert.equal(comparisons.length, 16);
      if (dest) fs.writeFileSync(path.join(dest, "단계별대조-" + width + ".json"), JSON.stringify(comparisons, null, 2));
    }
    if (seasonal && dest)
      fs.writeFileSync(
        path.join(dest, "대조-" + width + ".json"),
        JSON.stringify(
          stored.map(({ k, id, track, items, source, target }) => ({
            brand: k,
            order: id,
            po,
            source,
            target,
            items,
            tracking: track,
            status: "배송 완료",
          })),
          null,
          2,
        ),
      );
    if (dest)
      fs.writeFileSync(
        path.join(dest, "검증-" + width + ".json"),
        JSON.stringify(screens),
      );
    console.log(
      "PASS",
      width,
      screens.length,
      baseline
        ? "baseline screens captured"
        : "screens, 4 approved manifests and four shipment transitions per order",
    );
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    server.kill();
    fs.rmSync(dir, { force: true, recursive: true });
  }
}
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    for (const w of [390, 1440]) await exercise(b, w);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
