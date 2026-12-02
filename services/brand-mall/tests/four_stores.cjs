const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "four-stores-")),
  out = process.env.QA_OUTPUT || path.join(os.tmpdir(), "four-stores-evidence");
fs.mkdirSync(out, { recursive: true });
const clock = (t) => fs.writeFileSync(path.join(dir, "time"), t);
clock("10:30");
const srv = spawn("python3", [
  "-u",
  path.join(__dirname, "clock_server.py"),
  dir,
]);
let browser, active;
const checks = [],
  errors = [],
  axeAudit = [];
const ok = (label, condition) => {
  assert.ok(condition, label);
  checks.push(label);
  console.log("PASS " + label);
};
const heading = (p, n) =>
  p.getByRole("heading", { name: n, exact: true }).waitFor();
const shot = async (p, n) => {
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({
    path: path.join(out, n + ".png"),
    animations: "disabled",
  });
};
const audit = async (p, n) => {
  if (!process.env.QA_AXE) return;
  await p.evaluate(fs.readFileSync(process.env.QA_AXE, "utf8"));
  const violations = await p.evaluate(async () =>
    (
      await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] })
    ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  );
  axeAudit.push({ screen: n, violations });
  if (violations.length) console.log(n, JSON.stringify(violations));
};
(async () => {
  const base = await new Promise((r, j) => {
      srv.stdout.once("data", (x) => r(x.toString().trim()));
      srv.once("error", j);
    }),
    stores = ["gounbat", "onari", "hecale", "ersa"];
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const make = async (w, h) => {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(6500);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400)
        errors.push(r.status() + " " + new URL(r.url()).pathname);
    });
    return p;
  };
  const customer = await make(390, 844),
    staff = await make(1280, 930),
    farm = await make(1000, 900);
  const brandUrl = (k) => base + "/stores/" + k + "/";
  const fresh = async (p, url, marker) => {
    await p.goto(url);
    await p.reload();
    await p.locator(marker).first().waitFor();
  };
  const login = async (p, role, key) => {
    await p.goto(base + "/" + (role === "operator" ? "admin" : "farm"));
    await p.getByLabel("접근 키").fill(key);
    await p.getByRole("button", { name: "로그인", exact: true }).click();
    await heading(p, role === "operator" ? "수확 운영 센터" : "농가 발주서");
  };
  const adminKey = fs
    .readFileSync(path.join(dir, "operator.key"), "utf8")
    .trim();
  await login(staff, "operator", adminKey);
  await login(
    farm,
    "farm",
    crypto
      .createHmac("sha256", adminKey)
      .update("farm")
      .digest("hex")
      .slice(0, 24),
  );
  active = staff;
  await staff.getByRole("button", { name: "상품", exact: true }).click();
  await staff.getByText("배치 선별 기록 편집", { exact: true }).click();
  await staff.getByText("루꼴라 · ROC-01", { exact: true }).click();
  const batchForm = staff
    .locator("form[data-op=note]")
    .filter({ has: staff.locator("input[value=rocket]") });
  await batchForm.getByLabel("수확일 (선택)").fill("2025-01-02");
  await batchForm.getByLabel("포장일 (선택)").fill("2025-01-03");
  await batchForm.getByLabel("확인 수량").fill("30");
  await batchForm.getByLabel("선택 수량").fill("28");
  await batchForm.getByLabel("제외 기준").fill("눌림");
  await batchForm.getByRole("button", { name: "선별 기록 저장" }).click();
  await staff.getByText("운영 기록에 반영했습니다.").waitFor();
  await customer.goto(base + "/stores/");
  await heading(customer, "브랜드 상점");
  ok(
    "네 상점 입구",
    (await customer.locator(".directorygrid>a").count()) === 4,
  );
  const ids = {},
    firstTitles = new Set();
  for (const key of stores) {
    active = customer;
    await customer.goto(brandUrl(key));
    await customer.locator(".hero h1").waitFor();
    firstTitles.add(await customer.locator(".hero h1").innerText());
    ok(
      key + " 고정 주소와 워드마크",
      (await customer.locator(".mast .wordmark").getAttribute("src")).endsWith(
        key + ".png",
      ),
    );
    for (const w of [1440, 320, 390]) {
      await customer.setViewportSize({
        width: w,
        height: w === 1440 ? 960 : 844,
      });
      ok(
        key + " 홈 " + w + "px",
        await customer.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      const aligned = await customer.locator(".catalog-shelf .product").evaluateAll((cards) => {
        const rows = new Map();
        return cards.every((card) => {
          const row = Math.round(card.getBoundingClientRect().top);
          const coordinates = ["h3 a", ".quick-cart", ".cardprice", ".card-description"]
            .map((selector) => card.querySelector(selector).getClientRects()[0].top);
          if (!rows.has(row)) rows.set(row, coordinates);
          return coordinates.every((y, index) => Math.abs(y - rows.get(row)[index]) <= 1);
        });
      });
      ok(key + " 상품명·담기·가격·설명 행 정렬 " + w, aligned);
      if (w !== 320) await shot(customer, key + "-home-" + w);
    }
    await audit(customer, key + " 홈");
    await customer.getByRole("link", { name: "상품 살펴보기" }).click();
    await customer.locator(".buybox h1").waitFor();
    await shot(customer, key + "-detail");
    await audit(customer, key + " 상품");
    await customer.goto(brandUrl(key) + "item/tomato");
    await customer.locator(".buybox").waitFor();
    await customer.getByRole("button", { name: "장바구니 담기" }).click();
    await customer.locator(".cartrow").waitFor();
    if (key === "gounbat") {
      await customer.goto(brandUrl("onari") + "#cart");
      await heading(customer, "장바구니");
      ok(
        "다른 상점 장바구니에 상품이 섞이지 않음",
        (await customer.locator(".cartrow").count()) === 0,
      );
      await customer.goto(brandUrl(key) + "#cart");
      await customer.locator(".cartrow").waitFor();
    }
    if (key === "ersa") clock("14:01");
    await customer.getByRole("button", { name: "주문서 작성" }).click();
    await customer.getByLabel("수령인", { exact: true }).fill("시험 고객");
    await customer.getByLabel("휴대전화").fill("01000000000");
    await customer.getByLabel("우편번호").fill("04524");
    await customer
      .getByLabel("도로명 주소와 상세 주소")
      .fill("시험로 10 예시 주소");
    await customer.getByLabel("[필수]", { exact: false }).check();
    await customer.getByRole("button", { name: /모의 결제$/ }).click();
    await heading(customer, "모의 주문이 완료되었습니다");
    ids[key] = await customer.locator(".receipt h2").innerText();
    ok(key + " 상품에서 모의 주문 완료", ids[key].startsWith("GB-"));
    await customer.goto(brandUrl(key) + "#orders");
    await customer.locator(".orderrow").waitFor();
    ok(
      key + " 내 상점 주문만 노출",
      (await customer.locator(".orderrow").count()) === 1,
    );
  }
  ok("네 상점의 서로 다른 첫 배너", firstTitles.size === 4);
  const tab = async (name) => {
    await staff.getByRole("button", { name, exact: true }).click();
    await heading(staff, name);
  };
  const openOrder = async (id) => {
    await fresh(staff, base + "/admin", ".adminbody");
    await tab("주문");
    const s = staff
      .locator("#orderlist>details>summary")
      .filter({ hasText: id });
    await s.click();
    return s.locator("..");
  };
  const propose = async (id) => {
    active = staff;
    const row = await openOrder(id);
    await row.getByText("대체 구성 제안", { exact: true }).click();
    const f = row.locator("[data-op=propose]");
    await f
      .getByLabel("변경 사유")
      .fill("예약한 대추방울토마토의 선별 수량이 부족합니다.");
    await f.getByLabel("후보 1").selectOption("rocket");
    await f.getByLabel("후보 2").selectOption("butterhead");
    await f.getByRole("button", { name: "고객에게 대체 제안" }).click();
    await row.getByText("고객 선택 대기", { exact: true }).waitFor();
    ok(
      id + " 미승인 발주 차단",
      (await row.getByRole("button", { name: "농가에 발주 전달" }).count()) ===
        0,
    );
  };
  await propose(ids.gounbat);
  await propose(ids.hecale);
  await tab("마감 발주");
  let group = staff.locator(".podoc").filter({ hasText: "전달 가능" });
  ok(
    "미응답 두 건 제외 · 마감 후 한 건만 전달 가능",
    (await group
      .getByRole("button", { name: "1건 일괄 발주 전달" })
      .count()) === 1,
  );
  ok(
    "마감 직후 주문은 다음 마감으로 분리",
    (await staff.locator(".podoc").filter({ hasText: "마감 전" }).count()) ===
      1,
  );
  ok(
    "마감 화면에 고객 선택 대기 두 건과 주문 진입 표시",
    (await staff.getByText(/발주 보류 2건 · 고객 선택 대기 2건/).isVisible()) &&
      (await staff.locator("[data-view-order]").count()) === 2,
  );
  const choose = async (k, v) => {
    active = customer;
    await fresh(
      customer,
      brandUrl(k) + "#order/" + ids[k],
      "#proposalDecision",
    );
    const f = customer.locator("#proposalDecision");
    ok(
      k + " 대체 후보 두 가지와 전체 취소",
      (await f.getByRole("radio").count()) === 3,
    );
    if (k === "gounbat") {
      await f.getByRole("radio").first().focus();
      await customer.keyboard.press("Space");
      ok(
        "키보드로 대체 구성 선택",
        await f.getByRole("radio").first().isChecked(),
      );
    } else await f.locator('input[value="' + v + '"]').check();
    if (k === "gounbat") {
      await customer.locator(".decisionbox h2").scrollIntoViewIfNeeded();
      await shot(customer, "01-고객-대체구성-선택");
      await audit(customer, "대체 선택");
    }
    await f
      .getByRole("button", {
        name: v === "decline" ? "주문 전체 취소 요청" : /변경 승인$/,
      })
      .click();
    await customer.locator(".decisionstatus").waitFor();
  };
  await choose("gounbat", "0");
  ok(
    "고객 승인 후 루꼴라 1팩 및 차액 7,910원",
    /루꼴라/.test(await customer.locator(".summaryrow").innerText()) &&
      (await customer.locator(".decisionstatus").innerText()).includes(
        "7,910원",
      ),
  );
  await customer.locator(".decisionstatus").scrollIntoViewIfNeeded();
  await shot(customer, "02-고객-승인영수증");
  await choose("hecale", "decline");
  ok(
    "거절은 취소 요청으로 접수",
    (await customer.locator(".receipt").innerText()).includes("취소 요청 접수"),
  );
  active = staff;
  let row = await openOrder(ids.hecale);
  await row.getByRole("button", { name: "모의 환불 처리" }).click();
  await staff
    .locator("#orderlist summary")
    .filter({ hasText: "환불 완료" })
    .first()
    .waitFor();
  ok("거절한 고객의 전체 모의 환불", true);
  await tab("마감 발주");
  group = staff.locator(".podoc").filter({ hasText: "전달 가능" });
  ok(
    "확정된 두 주문의 최종 SKU 집계",
    /대추방울토마토/.test(await group.innerText()) &&
      /루꼴라/.test(await group.innerText()) &&
      (await group
        .getByRole("button", { name: "2건 일괄 발주 전달" })
        .count()) === 1,
  );
  await group.locator("summary").click();
  ok(
    "발주 집계에서 취소·다음 마감 주문 제외",
    !(await group.innerText()).includes(ids.hecale) &&
      !(await group.innerText()).includes(ids.ersa),
  );
  await group.scrollIntoViewIfNeeded();
  await shot(staff, "03-운영-마감별발주");
  await audit(staff, "마감 발주");
  await group.getByRole("button", { name: "2건 일괄 발주 전달" }).click();
  await staff
    .locator(".adminbody summary")
    .filter({ hasText: /PO-/ })
    .waitFor();
  active = farm;
  await fresh(farm, base + "/farm", ".podoc");
  await farm.getByText("주문별 포장·수령 정보", { exact: true }).click();
  ok(
    "농가 발주서 확정 주문 두 건",
    (await farm.locator(".packorder").count()) === 2,
  );
  await shot(farm, "04-농가-일괄발주서");
  await audit(farm, "농가 발주서");
  await farm
    .locator(".packorder")
    .filter({ hasText: ids.gounbat })
    .getByRole("link", { name: "동봉 노트 보기" })
    .click();
  await heading(farm, "동봉 선별 노트");
  const noteText = await farm.locator(".packnote").innerText();
  ok(
    "권한별 동봉 노트에 승인 SKU와 수확·포장일, 수령인 정보 제외",
    noteText.includes("루꼴라") &&
      noteText.includes("2025-01-02") &&
      noteText.includes("2025-01-03") &&
      !noteText.includes("시험 고객"),
  );
  await farm.emulateMedia({ media: "print" });
  ok(
    "인쇄 시 화면 조작 버튼 제외",
    !(await farm.getByRole("button", { name: "노트 인쇄" }).isVisible()),
  );
  await shot(farm, "06-동봉-선별노트");
  await farm.emulateMedia({ media: "screen" });
  await farm.getByRole("link", { name: "농가 발주서", exact: true }).click();
  await farm.locator(".podoc").waitFor();
  await farm.getByRole("button", { name: "2건 일괄 수신 확인" }).click();
  await farm.getByText(/농가 수신 완료 · 2건/).waitFor();
  await shot(farm, "05-농가-수신완료");
  ok("농가 일괄 수신 완료", true);
  for (const k of ["gounbat", "onari"]) {
    await fresh(customer, brandUrl(k) + "#order/" + ids[k], ".receipt");
    ok(
      k + " 고객 주문도 농가수신 반영",
      (await customer.locator(".receipt").innerText()).includes(
        "농가 수신 완료",
      ),
    );
  }
  active = staff;
  const packed = await openOrder(ids.gounbat);
  await packed.getByRole("button", { name: "포장 시작", exact: true }).click();
  await packed.getByLabel("송장 번호").fill("123456789012");
  await packed.getByRole("button", { name: "송장 등록·출고" }).click();
  await packed
    .getByRole("button", { name: "배송 완료", exact: true })
    .waitFor();
  await fresh(
    customer,
    brandUrl("gounbat") + "#order/" + ids.gounbat,
    ".receipt",
  );
  ok(
    "일괄 수신한 주문에서 포장·출고·고객 모의 송장 조회",
    (await customer.locator(".receipt").innerText()).includes("출고") &&
      (await customer.locator("main").innerText()).includes("123456789012"),
  );
  await fresh(farm, base + "/farm", ".podoc");
  await farm.getByText("주문별 포장·수령 정보", { exact: true }).click();
  const shipped = await farm
    .locator(".packorder")
    .filter({ hasText: ids.gounbat })
    .innerText();
  ok(
    "출고 후 농가 화면에서 수령 정보와 동봉 노트 접근 종료",
    shipped.includes("출고") &&
      !shipped.includes("시험 고객") &&
      !shipped.includes("동봉 노트 보기"),
  );
  await propose(ids.ersa);
  clock("4|10:30");
  await choose("ersa", "1");
  ok(
    "기존 출고일 경과 시 고객에게 재확인 안내",
    await customer.getByText("출고일 재확인 중", { exact: true }).isVisible(),
  );
  await fresh(staff, base + "/admin", ".adminbody");
  await tab("마감 발주");
  ok(
    "출고일 재확인까지 일괄 발주 차단",
    (await staff.locator('[data-op="issue-cutoff"]').count()) === 0,
  );
  await staff.getByRole("button", { name: ids.ersa + " 주문 열기" }).click();
  const week = (await staff.locator(".admin .sectitle p").innerText()).match(
    /\d{4}-\d\d-\d\d/,
  )[0];
  const friday = new Date(Date.parse(week + "T12:00:00Z") + 4 * 86400000)
    .toISOString()
    .slice(0, 10);
  await staff.getByLabel("새 예상 출고일").fill(friday);
  await staff.getByRole("button", { name: "출고일 확정" }).click();
  await staff
    .locator("form[data-op=reschedule]")
    .waitFor({ state: "detached" });
  await tab("마감 발주");
  await staff.getByRole("button", { name: "1건 일괄 발주 전달" }).click();
  await fresh(customer, brandUrl("ersa") + "#order/" + ids.ersa, ".receipt");
  ok(
    "변경된 출고일 안내와 추가 발주 반영",
    (await customer.locator("main").innerText()).includes("→ " + friday) &&
      (await customer.locator(".receipt").innerText()).includes(
        "농가에 발주 전달",
      ),
  );
  ok("브라우저 예외 및 HTTP 오류", !errors.length);
  ok("검사 화면 axe 위반 0건", !axeAudit.some((a) => a.violations.length));
})()
  .catch(async (e) => {
    console.error(e);
    if (active) {
      console.error((await active.locator("main").innerText()).slice(-4000));
      await shot(active, "failure");
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.writeFileSync(
      path.join(out, "four-stores-results.json"),
      JSON.stringify({ checks, errors, axeAudit }, null, 2),
    );
    await browser?.close();
    srv.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
