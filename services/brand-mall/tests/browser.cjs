// Set QA_PLAYWRIGHT and QA_AXE to installed modules, or install playwright and axe-core in a test workspace.
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { spawn } = require("node:child_process");
const root = path.resolve(__dirname, ".."),
  dir = process.env.QA_OUTPUT || path.join(os.tmpdir(), "harvest-qa"),
  state = fs.mkdtempSync(path.join(os.tmpdir(), "harvest-db-"));
fs.mkdirSync(dir, { recursive: true });
const server = spawn(
  "python3",
  ["-u", "server.py", "--port", "0", "--data", state],
  { cwd: root },
);
let browser;
(async () => {
  const url = await new Promise((resolve, reject) => {
    server.stdout.once("data", (b) => resolve(b.toString().split("\n")[0]));
    server.once("error", reject);
  });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [],
    results = [];
  const check = (name, value) => {
    results.push({ name, pass: !!value });
    if (!value) throw Error(name);
  };
  const capture = async (p, name, full = false) => {
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(dir, name + ".png"), fullPage: full });
  };
  for (const [w, h] of [
    [1440, 960],
    [390, 844],
    [320, 740],
    [768, 1024],
  ]) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    p.on("response", (r) => {
      if (r.status() >= 400)
        errors.push(r.status() + " " + new URL(r.url()).pathname);
    });
    await p.goto(url);
    await p.locator(".hero h1").waitFor();
    await p.evaluate(() => document.fonts.ready);
    check(
      "홈 가로 넘침 " + w,
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (w >= 390 && w !== 768) {
      await capture(p, w === 390 ? "모바일-홈" : "데스크톱-홈");
      if (w === 1440) await capture(p, "상점-전체", true);
    }
    if (w === 390)
      check(
        "첫 화면에 첫 두 상품 가격과 중량 노출",
        await p
          .locator(".cardprice")
          .nth(1)
          .evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight),
      );
    await p.getByRole("button", { name: "다음 배너" }).click();
    await p.getByRole("heading", { level: 1, name: /루꼴라/ }).waitFor();
    check(
      "루꼴라 배너에 밀감 선별 수치 없음 " + w,
      !(await p.locator(".herocap").innerText()).includes("86"),
    );
    await p.getByRole("button", { name: "이전 배너" }).click();
    await p.getByRole("link", { name: "상품 살펴보기" }).click();
    await p.locator(".buybox h1").waitFor();
    check(
      "상세 가로 넘침 " + w,
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (w === 390 || w === 1440)
      await capture(p, w === 390 ? "모바일-상세" : "데스크톱-상세", true);
    if (w === 390) {
      await p.getByRole("button", { name: "식탁에서", exact: true }).click();
      check(
        "상품 사진 전환",
        (await p.locator(".gallerytabs [aria-pressed=true]").innerText()) ===
          "식탁에서",
      );
      await p.getByRole("button", { name: "장바구니 담기" }).click();
      await p.getByRole("button", { name: "주문서 작성" }).click();
      await p.getByLabel("우편번호").fill("63000");
      await p
        .getByText("배송 제외 지역입니다. 다른 수령지를 입력해 주세요.")
        .waitFor();
      check("주소 입력 전 제외 지역 안내", true);
      await p.getByLabel("수령인", { exact: true }).fill("예시 고객");
      await p.getByLabel("휴대전화").fill("01000000000");
      await p.getByLabel("우편번호").fill("04524");
      await p.getByLabel("도로명 주소와 상세 주소").fill("시험로 10 예시 주소");
      await p.getByLabel("[필수]", { exact: false }).check();
      await p.getByLabel("결제수단").selectOption("fail");
      await p.getByRole("button", { name: /모의 결제$/ }).click();
      await p.getByText(/모의 결제 승인이 거절/).waitFor();
      check(
        "실패 후 수령 정보 유지",
        (await p.getByLabel("수령인", { exact: true }).inputValue()) ===
          "예시 고객",
      );
      await p.getByLabel("결제수단").selectOption("mock");
      await capture(p, "모바일-주문서", true);
      await p.getByRole("button", { name: /모의 결제$/ }).click();
      await p
        .getByRole("heading", { name: "모의 주문이 완료되었습니다" })
        .waitFor();
      const id = await p.locator(".receipt h2").textContent();
      await capture(p, "모바일-주문완료", true);
      await p.getByRole("button", { name: "같은 구성 다시 담기" }).click();
      await p.locator(".cartrow").waitFor();
      check("재구매 다시 담기", (await p.locator(".cartrow").count()) === 1);
      await p.goto(url + "/#admin");
      await p
        .getByLabel("접근 키")
        .fill(fs.readFileSync(path.join(state, "operator.key"), "utf8").trim());
      await p.getByRole("button", { name: "로그인", exact: true }).click();
      await p.getByRole("heading", { name: "수확 운영 센터" }).waitFor();
      await p.getByText(new RegExp("결제 완료.*" + id)).click();
      await p.getByRole("button", { name: "농가에 발주 전달" }).click();
      await p.getByText(new RegExp("농가에 발주 전달.*" + id)).waitFor();
      check("모바일 농가 발주 전달", true);
      await p.getByRole("button", { name: "수확·재고", exact: true }).click();
      await p.getByLabel("주간 상한", { exact: true }).first().waitFor();
      await capture(p, "모바일-운영", true);
      await p.setViewportSize({ width: 1440, height: 960 });
      await p.getByRole("button", { name: "정산·지표", exact: true }).click();
      await p.waitForTimeout(3500);
      await capture(p, "운영-정산");
      for (const name of [
        "수확·재고",
        "상품",
        "문의",
        "운영 설정",
        "채널",
        "주문",
      ]) {
        await p.getByRole("button", { name, exact: true }).click();
        await p.locator(".adminbody h2").waitFor();
        check(
          "운영 탭 " + name,
          (await p.locator(".adminbody h2").innerText()) === name,
        );
      }
      await p.goto(url + "/#item/tablebox");
      await p.locator(".boxparts").waitFor();
      check(
        "혼합 상세의 개별 중량",
        (await p.locator(".boxparts").innerText()) ===
          "대추방울토마토 1.5 kg + 루꼴라 50 g",
      );
      await p.goto(url + "/#shop");
      await p.locator(".grid-products").waitFor();
      check(
        "혼합 카드의 개별 중량",
        (
          await p.locator('.product:has([data-add="tablebox"])').innerText()
        ).includes("대추방울토마토 1.5 kg + 루꼴라 50 g"),
      );
      const granted = await p
        .context()
        .request.post(url + "/api/admin/config", { data: { theme: "onari" } });
      check("브랜드 전환 UI 설정", granted.ok());
      for (const theme of ["onari", "hecale", "ersa", "gounbat"]) {
        await p
          .context()
          .request.post(url + "/api/admin/config", { data: { theme } });
        await p.goto(url + "/#home");
        await p.reload();
        await p.locator(".hero h1").waitFor();
        await p.locator(".mast .wordmark").evaluate((img) => img.decode());
        check(
          "V15 시그니처 " + theme,
          (await p.locator(".mast .wordmark").getAttribute("src")).includes(
            theme,
          ),
        );
      }
    }
    if (w === 1440 || w === 390) {
      if (w === 390) await p.setViewportSize({ width: 390, height: 844 });
      await p.goto(url + "/#home");
      await p.locator(".hero h1").waitFor();
      await p.keyboard.press("Tab");
      check(
        "키보드 포커스",
        await p.evaluate(() => document.activeElement.matches("a,button")),
      );
      if (process.env.QA_AXE) {
        for (const page of ["home", "item/tomato", "cart", "help", "alert"]) {
          await p.goto(url + "/#" + page);
          await p.waitForFunction(
            () =>
              document.querySelector("main").getAttribute("aria-busy") ===
              "false",
          );
          await p.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
          const ax = await p.evaluate(() =>
            axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] }),
          );
          if (ax.violations.length)
            console.error(
              "axe",
              page,
              JSON.stringify(ax.violations.map((v) => v.id)),
            );
          results.push({
            name: "axe " + page,
            violations: ax.violations.map((v) => ({
              id: v.id,
              nodes: v.nodes.map((n) => n.target),
            })),
          });
        }
      }
    }
    await ctx.close();
  }
  if (errors.length) console.error(errors);
  check("콘솔·네트워크·브라우저 예외 없음", errors.length === 0);
  check(
    "axe 위반 없음",
    results.every((x) => !x.violations?.length),
  );
  fs.writeFileSync(
    path.join(dir, "browser.json"),
    JSON.stringify({ results, errors }, null, 2),
  );
  console.log(JSON.stringify({ checks: results.length, errors }));
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    server.kill();
    fs.rmSync(state, { recursive: true, force: true });
  });
