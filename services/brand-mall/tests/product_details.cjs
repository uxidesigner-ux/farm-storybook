// Run against a fresh temporary store. QA_OUTPUT enables evidence screenshots.
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "produce-detail-"));
const server = spawn(
  "python3",
  ["-u", "server.py", "--port", "0", "--data", dir],
  { cwd: path.join(__dirname, "..") },
);
const stores = ["gounbat", "onari", "hecale", "ersa"],
  products = ["tomato", "rocket", "butterhead", "tablebox"];
const names = [
  "대추방울토마토",
  "루꼴라",
  "버터헤드레터스",
  "토마토와 루꼴라 상자",
];
const recipes = [
  "레몬 오일 토마토 한 접시",
  "루꼴라 치즈 피자",
  "버터헤드 레몬 샐러드",
  "토마토와 루꼴라 오픈 샐러드",
];
const leads = {
  gounbat: "butterhead",
  onari: "tomato",
  hecale: "tablebox",
  ersa: "rocket",
};
let browser;
(async () => {
  const base = await new Promise((resolve, reject) => {
    server.stdout.once("data", (bytes) =>
      resolve(bytes.toString().split("\n")[0]),
    );
    server.once("error", reject);
  });
  browser = await chromium.launch({ channel: "chrome" });
  const issues = [],
    results = [],
    a11y = [],
    out = process.env.QA_OUTPUT;
  if (out) fs.mkdirSync(out, { recursive: true });
  const layout = await browser.newPage();
  for (const width of [320, 390, 768, 1024, 1440, 2659]) {
    await layout.setViewportSize({ width, height: 960 });
    for (const store of stores) {
      await layout.goto(base + "/stores/" + store + "/item/rocket");
      await layout.locator(".buybox").waitFor();
      const boxes = await layout.evaluate(() => {
        const box = (s) => {
          const b = document.querySelector(s).getBoundingClientRect();
          return [b.x, b.width];
        };
        return {
          shell: box(".detail"),
          photo: box(".producthero"),
          article: box(".pd-opening figure"),
          table: box(".pd-contents table"),
          panels: [
            "#record",
            "#conditions",
            "#feedbackBlock",
            "#inquiryBlock",
            ".detailnav." + (innerWidth <= 700 ? "mobilenav" : "desktopnav"),
          ].map(box),
          heading: box("#feedbackBlock > h2"),
          why: box("#brandWhy"),
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      const mobile = width <= 700,
        shell = mobile ? width : Math.min(1050, width - 32),
        left = (width - shell) / 2,
        body = Math.min(shell, 1010);
      const check = (pair, x, w) => {
        assert(
          Math.abs(pair[0] - x) < 1 && Math.abs(pair[1] - w) < 1,
          store + " " + width + " " + JSON.stringify({ pair, x, w }),
        );
      };
      assert.equal(boxes.overflow, false, store + " " + width);
      check(boxes.shell, left, shell);
      for (const panel of boxes.panels) check(panel, left, body);
      check(boxes.why, left + (mobile ? 26 : 0), body - (mobile ? 52 : 0));
      for (const inner of [boxes.heading, boxes.article, boxes.table])
        check(inner, left + (mobile ? 16 : 0), body - (mobile ? 32 : 0));
      if (mobile || width >= 1440)
        check(boxes.photo, left, mobile ? width : 430);
    }
    console.log("PASS width", width, "four brands");
  }
  await layout.close();

  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 960 },
      reducedMotion: "reduce",
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    page.on("pageerror", (e) => issues.push(e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) issues.push(r.status() + " " + r.url());
    });
    const shot = async (label) => {
      if (out) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: path.join(out, label + ".jpg"),
          quality: 86,
        });
      }
    };
    for (const brand of stores)
      for (const [i, id] of products.entries()) {
        await page.goto(
          base + "/stores/" + brand + "/item/" + id + "?section=description",
        );
        await page.locator(".pd-opening").waitFor();
        const photoLabels = page.locator(".producthero figcaption, .pd-article figcaption")
          .filter({ hasText: /^(채소의 생김새|포장과 구성|상자에 담기는 재료|완성한 요리|판매 구성|상자에 담기는 채소|식탁에 담아낸 모습|상품 포장)$/ });
        assert.equal(await photoLabels.count(), 0);
        assert(
          (await page.locator(".buybox h1").textContent()).startsWith(
            names[i] + " ",
          ),
        );
        const packSelector = "img.ph-pack-" + brand + "-" + id;
        assert.equal(
          await page.locator(".producthero " + packSelector).count(),
          1,
        );
        assert.equal(
          await page.locator(".pd-parcel " + packSelector).count(),
          1,
        );
        assert.equal(await page.locator(":focus").getAttribute("id"), "record");
        assert.equal(
          await page.locator(".pd-recipe h2").textContent(),
          recipes[i],
        );
        assert.equal(await page.locator(".pd-care dl>div").count(), 3);
        assert.equal(
          await page.locator(".pd-contents tbody tr").count(),
          id === "tablebox" ? 2 : 1,
        );
        assert.equal(await page.locator(".pd-questions details").count(), 3);
        const heading = await page.locator(".pd-note h3").innerText();
        assert(
          heading.includes(
            ["고운밭", "오나리", "헤칼레", "에르사"][stores.indexOf(brand)],
          ),
        );
        const capture =
          leads[brand] === id || (brand === "onari" && id === "rocket");
        if (capture) await shot(brand + "-" + id + "-" + width + "-본문");
        await page.getByRole("button", { name: "레시피", exact: true }).click();
        assert.equal(await page.locator(":focus").getAttribute("id"), "recipe");
        if (capture) await shot(brand + "-" + id + "-" + width + "-레시피");
        await page.locator(".pd-questions summary").first().focus();
        await page.keyboard.press("Enter");
        assert(
          await page
            .locator(".pd-questions details[open] .fold")
            .first()
            .isVisible(),
        );
        await page
          .locator('.detailnav:visible [data-jump="conditions"]')
          .click();
        assert(
          await page
            .getByText("원산지와 생산자를 아직 확인하지 못했습니다.", { exact: true })
            .isVisible(),
        );
        await page
          .locator("#conditions summary")
          .filter({ hasText: "배송 지역과 출고 일정" })
          .click();
        await page
          .locator('.detailnav:visible [data-jump="feedbackBlock"]')
          .click();
        await page
          .getByText("아직 공개된 사용 기록이 없습니다.", { exact: true })
          .waitFor();
        assert(
          await page
            .getByRole("link", { name: "전체 이용 안내와 문의 내역" })
            .isVisible(),
        );
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        const bad = await page
          .locator(".pd-article img")
          .evaluateAll(async (imgs) => {
            await Promise.all(imgs.map((img) => img.decode()));
            return imgs
              .filter((img) => !img.naturalWidth || !img.alt)
              .map((img) => img.src);
          });
        assert.deepEqual(bad, []);
        if (process.env.QA_AXE && leads[brand] === id) {
          await page.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
          const violations = await page.evaluate(async () =>
            (
              await axe.run(document, {
                runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
              })
            ).violations.map(
              (v) => v.id + " " + v.nodes.map((n) => n.target).join("; "),
            ),
          );
          a11y.push({ brand, width, violations });
          assert.deepEqual(violations, [], brand);
        }
        await page
          .locator(
            width === 390
              ? ".mobilebuy [data-detail]"
              : ".buyactions [data-detail]",
          )
          .click();
        if (width === 390) await page.locator("[data-sheet-add]").click();
        await page.locator(".cartrow").first().waitFor();
        assert(
          (await page.locator(".cartrow").allInnerTexts()).some((t) =>
            t.includes(names[i]),
          ),
        );
        results.push({ brand, id, width });
      }
    await ctx.close();
  }
  const ctx = await browser.newContext({
    viewport: { width: 320, height: 760 },
  });
  const api = async (route, data = {}) => {
    const r = await ctx.request.post(base + "/api/" + route, { data });
    assert(r.ok(), await r.text());
    return r.json();
  };
  await api("catalog");
  await api("auth", {
    mode: "operator",
    password: fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim(),
  });
  const customer = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const buyer = await customer.newPage();
  await buyer.goto(base + "/stores/onari/item/rocket");
  await buyer.locator('.detailnav:visible [data-jump="inquiryBlock"]').click();
  // Return a list requested before submission after the refreshed list arrives.
  let releaseOldList, signalOldList;
  const holdOldList = new Promise((resolve) => {
    releaseOldList = resolve;
  });
  const oldListReady = new Promise((resolve) => {
    signalOldList = resolve;
  });
  let delayed = false;
  await buyer.route("**/api/inquiries", async (route) => {
    if (delayed) return route.continue();
    delayed = true;
    const response = await route.fetch();
    signalOldList();
    await holdOldList;
    await route.fulfill({ response });
  });
  await buyer.getByText("내 문의와 답변", { exact: true }).click();
  await oldListReady;
  await buyer.getByText("이 상품에 문의 남기기", { exact: true }).click();
  await buyer
    .locator("#productInquiry textarea")
    .fill("이번 루꼴라 구성의 보관 방법을 알려주세요.");
  await buyer.getByRole("button", { name: "상품 문의 접수" }).click();
  await buyer.locator(".pd-answer").waitFor();
  const staleResponse = buyer.waitForResponse((response) =>
    response.url().endsWith("/api/inquiries"),
  );
  releaseOldList();
  await (await staleResponse).finished();
  await buyer.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  assert.equal(await buyer.locator(".pd-answer").count(), 1);

  const listed = async (brand, sku) =>
    (
      await (
        await customer.request.post(base + "/api/inquiries", {
          data: { storefront: brand, sku },
        })
      ).json()
    ).rows;
  const [question] = await listed("onari", "rocket");
  assert.equal(question.productName, "루꼴라");
  assert.equal((await listed("gounbat", "rocket")).length, 0);
  assert.equal((await listed("onari", "tomato")).length, 0);
  assert.equal(
    (await api("inquiries", { storefront: "onari", sku: "rocket" })).rows
      .length,
    0,
  );
  await api("admin/reply", {
    id: question.id,
    answer: "물기를 가볍게 제거한 뒤 냉장 보관하세요.",
  });
  await buyer.getByRole("button", { name: "다시 조회", exact: true }).click();
  await buyer
    .locator(".pd-answer")
    .getByText(/물기를 가볍게 제거한 뒤 냉장 보관하세요/)
    .waitFor();
  await buyer.getByRole("button", { name: "포장 보기" }).click();
  await buyer.locator('.choice [data-qty="1"]').click();
  assert.equal(
    await buyer.locator('.gallery [aria-pressed="true"]').innerText(),
    "포장 보기",
  );
  assert((await buyer.locator(".pd-answer").innerText()).includes("답변 완료"));
  await api("admin/sku", { id: "rocket", portion: "10 g씩 5회" });
  await buyer.reload();
  await buyer.locator(".pd-contents").waitFor();
  assert((await buyer.locator(".buybox").innerText()).includes("10 g씩 5회"));
  assert(
    (await buyer.locator(".pd-contents").innerText()).includes("10 g씩 5회"),
  );
  await api("admin/sku", {
    id: "rocket",
    weight: "20 g",
    portion: "10 g씩 2회",
  });
  await buyer.goto(base + "/stores/hecale/item/tablebox");
  await buyer.locator(".pd-recipe").waitFor();
  assert.equal(
    await buyer.locator(".gallery .producthero .live-packs small").count(),
    2,
  );
  assert((await buyer.locator(".pd-recipe .story-components").innerText()).includes("루꼴라 · 20 g × 1팩"));
  const ingredients = await buyer.locator(".pd-recipe dd").allTextContents();
  assert(ingredients[0].includes("루꼴라 20 g"));
  assert(ingredients[1].includes("루꼴라 30 g"));
  await api("admin/sku", { id: "rocket", weight: "50 g" });
  await customer.close();
  await api("admin/sku", { id: "tablebox", components: { T: 0, R: 2, B: 1 } });
  const p = await ctx.newPage();
  await p.goto(base + "/stores/hecale/item/tablebox");
  await p.locator(".pd-contents tbody tr").first().waitFor();
  assert.deepEqual(
    await p.locator(".pd-contents tbody tr td:last-child").allTextContents(),
    ["2팩", "1팩"],
  );
  assert.equal(await p.locator(".pd-contents tfoot td").textContent(), "200 g");
  for (const section of [".pd-opening", ".pd-recipe"]) {
    const raw = p.locator(section + " .story-components");
    assert.deepEqual(await raw.locator("small").allTextContents(), [
      "루꼴라 · 50 g × 2팩", "버터헤드레터스 · 100 g × 1팩",
    ]);
    assert.deepEqual(await raw.locator("img").evaluateAll(imgs => imgs.map(i => i.getAttribute("src"))), [
      "/assets/story-hecale-rocket-raw-400.webp", "/assets/story-hecale-butterhead-raw-400.webp",
    ]);
  }
  assert(!(await p.locator(".pd-article").innerText()).includes("토마토"));
  assert.equal(
    await p.locator(".pd-recipe h2").textContent(),
    "구성 채소 오일 샐러드",
  );
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.deepEqual(
    await p.locator(".producthero .live-packs small").allTextContents(),
    ["루꼴라 · 50 g × 2", "버터헤드레터스 · 100 g × 1"],
  );
  assert.deepEqual(await p.locator(".gallerytabs button").allInnerTexts(), [
    "상품 구성",
    "구성 원물",
  ]);
  await p.getByRole("button", { name: "구성 원물", exact: true }).click();
  assert.equal(await p.locator(".producthero .compositephoto img").count(), 2);
  assert.equal(await p.locator(".review-strip button").count(), 1);
  const samples = p.locator("#feedbackBlock");
  assert((await samples.innerText()).includes("루꼴라"));
  assert(!(await samples.innerText()).includes("토마토"));
  assert.equal(await samples.locator('img[src*="review-hecale-tablebox"]').count(), 0);
  await p.locator(".sample-inquiry summary").first().click();
  assert((await p.locator(".sample-inquiry[open] .sample-answer").innerText()).includes("버터헤드"));

  await p.locator(".mobilebuy [data-detail]").click();
  assert.deepEqual(
    await p.locator("dialog .sheet-parts .line-part").allTextContents(),
    ["루꼴라 50 g × 2팩", "버터헤드레터스 100 g × 1팩"],
  );
  await p.locator("[data-sheet-add]").click();
  await p.locator("[data-go-checkout]").click();
  await p.locator(".billitem .live-packs").waitFor();
  assert.equal(
    await p.locator(".billitem .live-packs small:visible").count(),
    0,
  );
  await p.goto(base + "/stores/hecale/");
  await p.locator(".coverphoto .live-packs").waitFor();
  assert.equal(
    await p.locator('.cardlink[href="#item/tablebox"] .live-packs img').count(),
    2,
  );
  await p.goto(base + "/stores/hecale/#notes");
  await p.locator(".readingphoto .live-packs").waitFor();
  assert.equal(await p.locator(".readingphoto .live-packs img").count(), 2);
  assert.equal(await p.locator(".table-journal, .ph-story-hecale-tablescape").count(), 0);
  for (const brand of ["hecale", "onari"]) {
    await p.goto(base + "/stores/" + brand + "/");
    const editorial = p.locator(".editorial");
    await editorial.locator(".live-packs img").first().waitFor();
    assert.equal(await editorial.locator(".live-packs img").count(), 2);
    assert.equal(await editorial.locator(".ph-" + brand + "-unboxing").count(), 0);
    assert(!(await editorial.locator("p").innerText()).includes("대추방울토마토"));
  }
  await p.goto(base + "/stores/gounbat/item/tablebox");
  await p.locator(".pd-note").waitFor();
  assert(!(await p.locator(".pd-note").innerText()).includes("열매"));
  const week = (await api("catalog")).config.week;
  await api("admin/sku", { id: "tablebox", components: { T: 1, R: 1, B: 0 } });
  await api("admin/cap", {
    week,
    comp: "T",
    brand: 1,
    confirmed: 100,
    cap: 100,
    smart: 50,
    safety: 0,
  });
  await p.goto(base + "/stores/ersa/item/tomato");
  await p.locator(".buyactions [data-add]").click();
  await p.locator(".cartrow").waitFor();
  await p.goto(base + "/stores/ersa/item/tablebox");
  await p.locator(".buyactions [data-sheet-cart]").waitFor();
  assert.match(
    await p.locator(".option-caption").innerText(),
    /토마토.*모두 담았습니다/,
  );
  assert.equal(await p.locator(".choice output").innerText(), "0");
  await p.locator(".mobilebuy button").click();
  assert.match(
    await p.locator("dialog[open]").innerText(),
    /토마토.*모두 담았습니다/,
  );
  await p.locator("dialog [data-sheet-cart]").click();
  await p.locator(".cartrow").waitFor();
  await p.goto(base + "/stores/ersa/item/rocket");
  await p.locator(".mobilebuy button").click();
  await p.locator('[data-sheet-step="1"]').click({ clickCount: 2 });
  await p.locator("[data-sheet-add]").click();
  await p.locator(".cartrow").first().waitFor();
  await p.goto(base + "/stores/ersa/item/rocket");
  await p.locator(".choice").waitFor();
  assert(await p.locator('.choice [data-qty="1"]').isDisabled());
  await p.locator(".mobilebuy button").click();
  assert(await p.locator('[data-sheet-step="1"]').isDisabled());
  await p.keyboard.press("Escape");
  await p.locator("[data-favorite]").click();
  assert.equal(
    await p.locator("[data-favorite]").getAttribute("aria-pressed"),
    "true",
  );
  await p.reload();
  await p.locator("[data-favorite]").waitFor();
  assert.equal(
    await p.locator("[data-favorite]").getAttribute("aria-pressed"),
    "true",
  );
  await p.locator("[data-shipping-info]").click();
  assert(await p.locator("#shippingFacts details[open]").isVisible());
  await p.locator(".product-kicker [data-jump]").click();
  await p.locator("[data-review-sort]").selectOption("helpful");
  const vote = p.locator(".sample-review [data-helpful]").first();
  assert.equal(await vote.getAttribute("data-helpful"), "1");
  await vote.click();
  assert.equal(await vote.getAttribute("aria-pressed"), "true");
  await p.locator("[data-inquiry-open]").click();
  assert.equal(await p.locator(":focus").getAttribute("name"), "detail");
  await ctx.close();
  assert.deepEqual(issues, []);
  const report = {
    pages: results.length,
    results,
    a11y,
    issues,
    customPack: true,
    recipeShortfall: true,
    catalogPortion: true,
    inquiryReplyAndIsolation: true,
    quantityPreservesReading: true,
  };
  if (out)
    fs.writeFileSync(
      path.join(out, "checks.json"),
      JSON.stringify(report, null, 2),
    );
  console.log(
    "PASS " +
      results.length +
      " catalog pages, keyboard FAQ, recipe jumps, reviews, cart, image loading and updated mixed pack. Axe audits " +
      a11y.length,
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    server.kill();
    fs.rmSync(dir, { force: true, recursive: true });
  });
