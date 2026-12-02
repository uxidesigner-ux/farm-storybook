const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { chooseAdminMenu } = require("./admin-menu.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const data = fs.mkdtempSync(path.join(os.tmpdir(), "admin-navigation-"));
const server = spawn("python3", ["-u", "server.py", "--port", "0", "--data", data],
  { cwd: path.resolve(__dirname, "..") });
const sections = ["마감 발주", "주문", "수확·재고", "상품", "문의", "정산·지표", "운영 설정", "채널"];
let browser;

(async () => {
  const base = await new Promise((resolve, reject) => {
    server.stdout.once("data", data => resolve(data.toString().split("\n")[0]));
    server.once("error", reject);
  });
  browser = await chromium.launch({ channel: "chrome" });
  const failures = [];
  for (const brand of ["gounbat", "onari", "hecale", "ersa"]) {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    page.on("pageerror", error => failures.push(error.message));
    page.on("response", res => { if (res.status() >= 400) failures.push(res.url()); });
    await page.goto(base + "/stores/" + brand + "/#admin");
    await page.getByLabel("접근 키").fill(fs.readFileSync(path.join(data, "operator.key"), "utf8").trim());
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await page.locator(".adminbody").waitFor();
    const toggle = page.locator("[data-nav-toggle]");
    const drawer = page.locator(".admin-drawer");
    const sidebar = page.locator(".admin-sidebar");
    const current = sidebar.locator('[aria-current="page"]');
    const audit = async () => {
      if (!process.env.QA_AXE) return;
      await page.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
      const violations = await page.evaluate(async () => (await axe.run()).violations.map(v => [v.id, v.nodes[0]?.target]));
      assert.deepEqual(violations, []);
    };

    for (const width of [2140, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1100 });
      for (const name of sections) {
        await chooseAdminMenu(page, name);
        assert.equal(await current.getAttribute("aria-label"), name);
        assert.equal(await page.locator("#admin-title").textContent(), name);
        assert.ok(await page.locator("#admin-title").evaluate(el => el === document.activeElement));
        const metrics = await page.locator(".adminbody").evaluate(el => {
          const parent = el.parentElement.getBoundingClientRect(), b = el.getBoundingClientRect();
          return { offset: (b.left - parent.left) - (parent.right - b.right),
            overflow: document.documentElement.scrollWidth > innerWidth };
        });
        assert.ok(Math.abs(metrics.offset) <= 1);
        assert.equal(metrics.overflow, false, brand + " " + width + " " + name);
      }
      await chooseAdminMenu(page, "채널");
      const draft = page.getByRole("textbox", { name: "채널 주문번호", exact: true });
      const form = page.locator('form[data-op="import"]');
      assert.equal(await form.getByRole("group", { name: "주문 정보" }).count(), 1);
      assert.equal(await form.getByRole("group", { name: "수령 정보" }).count(), 1);
      const box = await draft.boundingBox();
      assert.ok(box.height >= 44);
      assert.ok(await draft.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16));
      const recipient = form.getByRole("textbox", { name: "예시 수령인" });
      const phone = form.getByRole("textbox", { name: "예시 전화" });
      const one = await recipient.boundingBox(), two = await phone.boundingBox();
      if (width === 390) assert.ok(two.y > one.y && Math.abs(two.x - one.x) < 1);
      else assert.ok(two.x > one.x && Math.abs(two.y - one.y) < 1);
      assert.equal(await form.evaluate(el => el.checkValidity()), false);
      await draft.fill("LOCAL-QA");
      assert.equal(await form.evaluate(el => el.checkValidity()), true);
      await toggle.focus();
      await page.keyboard.press("Enter");
      if (width === 390) {
        await drawer.waitFor();
        await audit();
        await page.keyboard.press("Escape");
        assert.equal(await drawer.isVisible(), false);
        assert.equal(await toggle.evaluate(el => document.activeElement === el), true);
        await toggle.click();
        await page.mouse.click(375, 360);
        assert.equal(await drawer.isVisible(), false);
      } else {
        assert.equal(await toggle.getAttribute("aria-expanded"), "false");
        assert.equal(Math.round((await sidebar.boundingBox()).width), 72);
      }
      assert.equal(await draft.inputValue(), "LOCAL-QA");
      if (width === 2140) {
        await page.reload();
        await page.locator(".adminbody").waitFor();
        assert.equal(await toggle.getAttribute("aria-expanded"), "false");
        await toggle.click();
        await audit();
      }
    }
    await toggle.click();
    await page.setViewportSize({ width: 761, height: 800 });
    await page.waitForFunction(() => !document.querySelector(".admin-drawer").open);
    assert.ok(await sidebar.isVisible());
    await page.setViewportSize({ width: 320, height: 740 });
    await chooseAdminMenu(page, "수확·재고");
    const week = page.locator("#capWeek");
    await week.selectOption({ index: 1 });
    assert.ok(await week.evaluate(el => el === document.activeElement));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await toggle.click();
    await page.getByRole("button", { name: "로그아웃", exact: true }).click();
    await page.locator(".brandcover").waitFor();
    await page.goto(base + "/stores/" + brand + "/#admin");
    await page.getByLabel("접근 키").waitFor();
    await page.close();
    console.log("PASS", brand, "8 sections on desktop and mobile, preserved draft, keyboard, resizing, logout");
  }
  assert.deepEqual(failures, []);
})().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await browser?.close(); server.kill(); });
