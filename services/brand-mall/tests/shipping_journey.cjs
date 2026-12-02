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
const stores = ["gounbat", "onari", "hecale", "ersa"],
  brandNames = ["고운밭", "오나리", "헤칼레", "에르사"];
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
    screens = [];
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
      await el.waitFor();
      await p.evaluate(() => document.fonts.ready);
      await p.locator("#toast.show").waitFor({ state: "hidden" });
      await el.evaluate((n) =>
        window.scrollTo(
          0,
          Math.max(0, scrollY + n.getBoundingClientRect().top - 16),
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
    await api(staff, "admin/sku", {
      id: "tablebox",
      components: { T: 0, R: 1, B: 2 },
    });
    for (const [i, k] of stores.entries()) {
      const p = await page(),
        start = base + "/stores/" + k + "/",
        cart = { tomato: i === 3 ? 3 : 2, rocket: 1 };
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
    const { po } = await api(staff, "admin/issue-cutoff", {
      cutoff: group.cutoff,
      version: group.version,
    });
    await visit(farm, base + "/farm", ".podoc");
    await farm.getByRole("button", { name: "4건 일괄 수신 확인" }).click();
    await farm.getByText(/농가 수신 완료 · 4건/).waitFor();
    const farmRow = async (o) => {
      await visit(farm, base + "/farm", ".podoc");
      const doc = farm.locator(".podoc").filter({ hasText: po });
      await doc.getByText("주문별 포장·수령 정보", { exact: true }).click();
      return doc.locator(".packorder").filter({ hasText: o.id });
    };
    const staffRow = async (o) => {
      await visit(staff, base + "/admin", ".adminbody");
      await staff.getByRole("button", { name: "주문", exact: true }).click();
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
              t.includes("버터헤드레터스 100 g × 2팩"),
          );
        }
      }
      return (await rows.allTextContents()).map((t) => t.replace(/\s+/g, " "));
    };
    for (const o of stored) {
      const bump = (m) =>
        clock("14:" + String(3 + o.i * 10 + m).padStart(2, "0"));
      bump(0);
      let op = await staffRow(o);
      await op.getByRole("button", { name: "포장 시작", exact: true }).click();
      await op.getByLabel("송장 번호", { exact: true }).waitFor();
      assert(
        (await op.locator(":scope > summary").innerText()).includes("포장"),
      );
      let fr = await farmRow(o);
      assert((await fr.innerText()).includes("포장"));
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
        ["배송완료", "완료"],
      ]) {
        if (status === "배송완료") {
          bump(3);
          await op
            .getByRole("button", { name: "배송 완료", exact: true })
            .click();
          await op
            .locator(":scope > summary")
            .filter({ hasText: "배송완료" })
            .waitFor();
        }
        assert((await op.innerText()).includes(o.track));
        await shot(
          o,
          "운영" + label,
          staff,
          baseline ? op : op.locator(".dispatch-panel"),
        );
        fr = await farmRow(o);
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
        await shot(o, "고객" + label, o.p, list);
        await list.click();
        await o.p.locator(".receipt").waitFor();
        assert((await o.p.locator("main").innerText()).includes(o.track));
        if (status === "배송완료") {
          await o.p.getByText("동봉 선별 노트", { exact: true }).click();
          const customerNote = o.p
            .locator("details")
            .filter({
              has: o.p.locator("summary", { hasText: "동봉 선별 노트" }),
            })
            .first();
          if (!baseline)
            assert.deepEqual(await compareManifest(customerNote, o), manifest);
          await shot(o, "고객동봉노트", o.p, customerNote);
        }
      }
    }
    assert.deepEqual(issues, []);
    if (dest)
      fs.writeFileSync(
        path.join(dest, "검증-" + width + ".json"),
        JSON.stringify(screens),
      );
    console.log(
      "PASS",
      width,
      screens.length,
      "screens, 4 approved manifests and four shipment transitions per order",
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
