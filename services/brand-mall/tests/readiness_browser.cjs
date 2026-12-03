const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chooseAdminMenu } = require("./admin-menu.cjs");
const brands = ["gounbat", "onari", "hecale", "ersa"];

async function verify(browser, width) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shop-readiness-"));
  fs.writeFileSync(path.join(dir, "time"), "13:45");
  const server = spawn("python3", [
    "-u",
    path.join(__dirname, "clock_server.py"),
    dir,
  ]);
  const contexts = [],
    errors = [];
  async function page() {
    const context = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 960 },
      hasTouch: width === 390,
      reducedMotion: "reduce",
    });
    contexts.push(context);
    const p = await context.newPage();
    p.setDefaultTimeout(6000);
    p.on("pageerror", (err) => errors.push(err.message));
    return p;
  }
  async function check(p, name) {
    await p.waitForFunction(
      () =>
        document.querySelector("#main")?.getAttribute("aria-busy") === "false",
    );
    assert(
      !(await p.getByText("화면을 열 수 없습니다", { exact: true }).count()),
      name,
    );
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      name + " overflow",
    );
    if (process.env.QA_AXE) {
      await p.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
      const violations = await p.evaluate(async () =>
        (
          await axe.run(document, {
            runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
          })
        ).violations.map((v) => [v.id, v.nodes[0].target]),
      );
      assert.deepEqual(violations, [], name);
    }
    if (process.env.QA_OUTPUT) {
      await p.locator("#toast.show").waitFor({ state: "hidden" });
      fs.mkdirSync(process.env.QA_OUTPUT, { recursive: true });
      await p.screenshot({
        path: path.join(process.env.QA_OUTPUT, name + "-" + width + ".png"),
      });
    }
  }
  try {
    const [line] = await once(server.stdout, "data");
    const base = line.toString().trim();
    const admin = await page();
    await admin.goto(base + "/admin");
    await admin
      .getByLabel("접근 키")
      .fill(fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim());
    await admin.getByRole("button", { name: "로그인", exact: true }).click();
    await admin.getByRole("heading", { name: "오늘 처리할 일" }).waitFor();
    for (const brand of brands) {
      const p = await page(),
        fresh = await page(),
        root = base + "/stores/" + brand + "/";
      await p.goto(root + "#shop");
      await p.locator("#shopSearch [name=query]").fill("바질");
      await p.locator("#shopSearch button").click();
      await p.waitForFunction(
        () => document.querySelectorAll(".grid-products .product").length === 1,
      );
      await check(p, brand + "-search");
      const direct = await p.request.get(root + "item/basil");
      assert.match(await direct.text(), /property="og:image"/);
      await p.goto(root + "#item/basil");
      await p.locator("[data-favorite]").click();
      await p.goto(root + "#favorites");
      await p.locator(".product").first().waitFor();
      assert.equal(await p.locator(".product").count(), 1);
      await p.locator(".tileadd").click();
      await p.goto(root + "#cart");
      await p.locator("[data-go-checkout]").click();
      for (const [k, v] of Object.entries({
        zip: "04524",
        name: "시험 구매자",
        phone: "01000000000",
        address: "시험 주소 101",
        buyerEmail: "buyer@example.invalid",
      }))
        await p.locator('#checkout [name="' + k + '"]').fill(v);
      const [terms] = await Promise.all([
        p.waitForEvent("popup"),
        p.locator('#checkout a[href^="#agreement/"]').click(),
      ]);
      await terms
        .getByRole("heading", { name: "판매자와 구매 조건" })
        .waitFor();
      await terms.close();
      await p.locator("#checkout [name=agree]").check();
      await p.locator("#checkout [type=submit]").click();
      const receipt = p.locator(".receipt h2");
      await receipt.waitFor();
      const id = await receipt.innerText();
      await p.getByRole("link", { name: "이 주문에 대해 문의하기" }).click();
      await p.locator("#help-detail").fill("주문한 바질 보관 문의");
      await p.locator("#inquiry [type=submit]").click();
      await p
        .locator("#help-history")
        .getByText(/바질 보관 문의/)
        .first()
        .waitFor();
      await fresh.goto(root + "#recover/order");
      await fresh.locator("#recoveryRequest [name=identity]").fill(id);
      await fresh.locator("#recoveryRequest button").click();
      await fresh
        .locator("#recoveryRequest .feedback")
        .filter({ hasText: "접수 정보" })
        .waitFor();
      await admin.reload();
      await admin.locator("#admin-title").waitFor();
      const task = admin
        .locator(".work-queue li")
        .filter({ hasText: "복구 접수 · " + id });
      await task.getByRole("button").click();
      const issue = admin
        .locator('details[open] > .fold > form[data-op="recovery-issue"]')
        .first();
      await issue.locator("[name=reference]").fill("격리 QA 구매 증빙");
      await issue.locator("[name=confirmed]").check();
      await issue.locator("button[type=submit]").click();
      const dialog = admin.locator("dialog[open]");
      const secret = await dialog.locator("input").inputValue();
      await dialog.locator("button").click();
      await fresh.getByText("확인 코드 입력", { exact: true }).click();
      await fresh.locator("#recoveryRedeem [name=code]").fill(secret);
      await fresh.locator("#recoveryRedeem button").click();
      await fresh.getByRole("heading", { name: id, exact: true }).waitFor();
      await fresh.getByRole("link", { name: "결제·환불 내역" }).click();
      await fresh.getByRole("heading", { name: "모의 결제 내역" }).waitFor();
      assert.match(await fresh.locator("#main").innerText(), /LOCAL-GB-/);
      await fresh.getByRole("link", { name: "주문 상세", exact: true }).click();
      await fresh.reload();
      await fresh.locator(".receipt h2").waitFor();
      await check(fresh, brand + "-recovered-order");
      await fresh
        .getByRole("link", { name: "이 주문에 대해 문의하기" })
        .click();
      await fresh
        .locator("#help-history")
        .getByText(/바질 보관 문의/)
        .first()
        .waitFor();
      await chooseAdminMenu(admin, "오늘 처리할 일");
      await check(admin, brand + "-tasks");
    }
    await chooseAdminMenu(admin, "운영 설정");
    await admin.getByText("판매자와 구매 조건 게시", { exact: true }).click();
    const policy = admin.locator('form[data-op="publish-policy"]');
    for (const [key, value] of Object.entries({
      seller: "시험 판매자",
      registration: "QA",
      address: "시험 반품 주소",
      contact: "qa@example.invalid",
      terms: "구매 조건 검증",
      returns: "반품 조건 검증",
      privacy: "개인정보 문서 검증",
    }))
      await policy.locator('[name="' + key + '"]').fill(value);
    await policy.locator("[name=confirmed]").check();
    await policy.locator("button[type=submit]").click();
    await admin.waitForFunction(
      () =>
        document.querySelector('form[data-op="publish-policy"] [name=previous]')
          .value !== "local-1",
    );
    const shopper = await page();
    await shopper.goto(base + "/stores/ersa/#policy/returns");
    await shopper.getByText("반품 조건 검증", { exact: true }).waitFor();
    await check(shopper, "published-terms");
    await chooseAdminMenu(admin, "상품");
    await admin.getByText("판매 허용 기준", { exact: true }).click();
    const sale = admin.locator('form[data-op="sale-mode"]');
    await sale.locator("select").selectOption("approved");
    await sale.locator("button[type=submit]").click();
    await admin.waitForResponse((r) => r.url().endsWith("/api/admin/data"));
    await shopper.goto(base + "/stores/ersa/#shop");
    await shopper.locator(".tileadd").first().waitFor();
    assert.equal(await shopper.locator(".tileadd:disabled").count(), 12);
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      width,
      brands.join(","),
      "search, favorites, checkout consent, purchase, order inquiry, assisted recovery, persisted access, operations task navigation",
    );
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    server.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [390, 1440]) await verify(browser, width);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
