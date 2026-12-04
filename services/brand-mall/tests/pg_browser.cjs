/* A private, disposable store for two orders per brand. --toss pairs those same
   orders with test payments authenticated in the provider's own card window. */
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { chooseAdminMenu } = require("./admin-menu.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash, randomUUID } = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");

const brands = { gounbat: "pepper", onari: "celery", hecale: "romaine", ersa: "cucumber" };
const external = process.argv.includes("--toss");
const fault = process.argv.find(arg => arg.startsWith("--webhooks="))?.split("=")[1];
assert(!fault || (!external && ["duplicate", "delayed", "missing"].includes(fault)), "웹훅 검수 모드를 확인하세요.");
const won = value => value.toLocaleString("ko-KR") + "원";
function config(brand, name) {
  return process.env["TOSS_TEST_" + name + "_" + brand.toUpperCase()] || process.env["TOSS_TEST_" + name] || "";
}

function provider(dir, id, action, body) {
  const output = execFileSync("python3", [path.join(__dirname, "toss_sandbox.py"), dir, id, action], {
    input: body ? JSON.stringify(body) : "", encoding: "utf8", stdio: ["pipe", "pipe", "inherit"],
  });
  return JSON.parse(output);
}

async function authenticate(browser, base, brand, id, amount) {
  const page = await browser.newPage();
  try {
    const start = base + "/qa-pg/start";
    const successUrl = base + "/qa-pg/success", failUrl = base + "/qa-pg/fail";
    await page.route(base + "/qa-pg/**", route => route.fulfill({
      contentType: "text/html; charset=utf-8", body: "<title>PG 테스트 인증</title><button>테스트 카드 결제</button>",
    }));
    await page.goto(start);
    await page.addScriptTag({ url: "https://js.tosspayments.com/v2/standard" });
    await page.evaluate(({ client, brand, id, amount, successUrl, failUrl }) => {
      const sdk = window.TossPayments(client);
      const payment = sdk.payment({ customerKey: window.TossPayments.ANONYMOUS });
      document.querySelector("button").onclick = () => payment.requestPayment({
        method: "CARD", amount: { currency: "KRW", value: amount }, orderId: id,
        orderName: brand + " 채소 주문", successUrl, failUrl, windowTarget: "self",
        card: { useInternationalCardOnly: true },
      }).catch(e => { location.href = failUrl + "?code=" + encodeURIComponent(e.code || "SDK_ERROR"); });
    }, { client: config(brand, "CLIENT_KEY"), brand, id, amount, successUrl, failUrl });
    await page.getByRole("button").click();
    console.log(brand, id, "열린 결제창에서 결제사가 제공한 테스트 카드로 인증하세요.");
    await page.waitForURL(u => u.origin === base && ["/qa-pg/success", "/qa-pg/fail"].includes(u.pathname), { timeout: 300000 });
    const url = new URL(page.url());
    assert.equal(url.pathname, "/qa-pg/success", "결제창 인증 실패 또는 취소");
    return { orderId: url.searchParams.get("orderId"), amount: Number(url.searchParams.get("amount")), paymentKey: url.searchParams.get("paymentKey") };
  } finally { await page.close(); }
}

function save(file, data) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function databaseIdentity(dir) {
  const stat = fs.lstatSync(path.join(dir, "store.sqlite"), { bigint: true });
  assert(stat.isFile() && stat.nlink === 1n, "검수 DB 연결 불일치");
  return { folder: dir, dev: String(stat.dev), ino: String(stat.ino) };
}

async function lockRun(dir) {
  const lock = spawn("python3", ["-u", "-c",
    'import fcntl,sys; f=open(sys.argv[1],"a"); fcntl.flock(f, fcntl.LOCK_EX|fcntl.LOCK_NB); print("ready"); sys.stdin.read()',
    path.join(dir, "run.lock")], { stdio: ["pipe", "pipe", "ignore"] });
  await Promise.race([once(lock.stdout, "data"), once(lock, "exit").then(() => { throw Error("이 검수 실행을 이미 사용 중입니다."); })]);
  return lock;
}

async function checkoutInStore(page, root, sku, expected) {
  await page.goto(root + "#shop");
  const add = page.locator('.tileadd[data-add="' + sku + '"]').first();
  await add.click();
  await add.click();
  await page.locator('.mast a[href="#cart"]').click();
  await page.locator("[data-go-checkout]").click();
  const form = page.locator("#checkout");
  for (const [key, value] of Object.entries({
    zip: "04524", name: "검수 고객", phone: "01000000000", address: "시험 수령지 101",
  })) await form.locator('[name="' + key + '"]').fill(value);
  await form.locator("[name=agree]").check();
  const pay = form.locator("[type=submit]");
  assert((await pay.innerText()).includes(won(expected)), "결제 버튼 금액");
  if (page.viewportSize().width < 600) await pay.tap();
  else await pay.click();
  return page.locator(".receipt h2").innerText();
}

async function operatorOrder(page, base, id) {
  await page.goto(base + "/admin");
  await page.reload();
  await chooseAdminMenu(page, "주문");
  const row = page.locator('#orderlist > details[data-fold-key="' + id + '"]');
  await row.locator(":scope > summary").click();
  return row;
}

async function submitAndCheck(form, path) {
  const [res] = await Promise.all([
    form.page().waitForResponse(r => r.url().endsWith("/api/" + path)),
    form.locator("[type=submit]").click(),
  ]);
  assert(res.ok(), path + " " + (res.ok() ? "" : await res.text()));
}

async function verify() {
  const ready = Object.entries(brands).filter(([brand]) => !external || (
    config(brand, "CLIENT_KEY").startsWith("test_ck_") &&
    config(brand, "SECRET_KEY").startsWith("test_sk_") && config(brand, "MID")
  ));
  if (external) {
    const missing = Object.keys(brands).filter(brand => !ready.some(([key]) => key === brand));
    if (missing.length) console.error("테스트 가맹점 키·MID 설정 대기", missing.join(", "));
    if (!ready.length) throw Error("실행할 PG 테스트 가맹점이 없습니다.");
  }
  const runId = process.env.QA_PG_RUN_ID || "current";
  assert(/^[a-zA-Z0-9_-]{1,64}$/.test(runId), "검수 실행 이름을 확인하세요.");
  const home = external ? path.join(os.homedir(), ".cache", "farm-storybook-pg", runId)
    : fs.mkdtempSync(path.join(os.tmpdir(), "brand-pg-"));
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const dir = fs.realpathSync(home);
  const manifest = path.join(dir, "run.json"), marker = path.join(dir, "pg-audit");
  const lock = external ? await lockRun(dir) : null;
  let browser, server;
  try {
    const state = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest)) : { nonce: randomUUID(), records: [], sessions: {} };
    const hasDB = fs.existsSync(path.join(dir, "store.sqlite"));
    if (external && hasDB) {
      assert(fs.existsSync(manifest) && fs.existsSync(marker), "기존 DB의 검수 식별 정보가 없습니다.");
      assert.deepEqual(JSON.parse(fs.readFileSync(marker)), databaseIdentity(dir));
    }
    if (external && !hasDB) {
      assert(!fs.existsSync(manifest) && !fs.existsSync(marker), "검수 DB 복구가 필요합니다.");
      save(manifest, state);
    }
    fs.writeFileSync(path.join(dir, "time"), "13:45");
    if (external) console.log("테스트 거래·재개 폴더", dir);
    server = spawn("python3", ["-u", path.join(__dirname, "clock_server.py"), dir, ...(fault ? ["--hold-webhooks"] : [])], { stdio: ["ignore", "pipe", "inherit"] });
    const [line] = await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("검수 서버 시작 실패"); })]);
    const base = String(line).trim();
    if (fault) fs.writeFileSync(path.join(dir, "webhook-qa"), base);
    function deliver(id, ...sequence) {
      execFileSync("python3", [path.join(__dirname, "webhook_delivery.py"), dir, base, id, ...sequence.map(String)]);
    }
    if (external && !hasDB) save(marker, databaseIdentity(dir));
    browser = await chromium.launch({ channel: "chrome", headless: !external });
    const records = state.records;
    const errors = [];
    async function api(page, op, data) {
      const res = await page.request.post(base + "/api/" + op, { data });
      assert(res.ok(), op + " " + (res.ok() ? "" : await res.text()));
      return res.json();
    }
    const admin = await browser.newPage();
    admin.on("pageerror", e => errors.push(e.message));
    await api(admin, "auth", { mode: "operator", password: fs.readFileSync(path.join(dir, "operator.key"), "utf8").trim() });
    for (const [brand, sku] of ready) {
      const customer = await browser.newPage({ storageState: state.sessions[brand], hasTouch: true });
      customer.on("pageerror", e => errors.push(e.message));
      for (const kind of ["full", "partial"]) {
        await customer.setViewportSize({ width: kind === "full" ? 390 : 1440, height: 900 });
        const cart = { [sku]: 2 };
        const q = await api(customer, "quote", { cart, storefront: brand });
        if (external && !state.sessions[brand]) {
          state.sessions[brand] = await customer.context().storageState();
          save(manifest, state);
        }
        const paid = q.total;
        const root = base + "/stores/" + brand + "/";
        const id = !external ? await checkoutInStore(customer, root, sku, paid) : (await api(customer, "checkout", {
          cart, expected: paid, review: q.review, storefront: brand, agree: true, method: "mock",
          attempt: state.nonce + "-" + brand + "-" + kind, name: "검수 고객", phone: "01000000000", zip: "04524", address: "시험 수령지 101",
        })).id;
        const order = (await api(customer, "order", { id, storefront: brand })).order;
        assert(order.brand === brand && order.total === paid, "주문 금액 또는 브랜드가 변경되었습니다.");
        let pg;
        if (external && !order.pgSandbox) {
          const file = path.join(dir, "auth-" + id + ".json");
          const auth = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : await authenticate(browser, base, brand, id, paid);
          save(file, auth);
          provider(dir, id, "confirm", auth);
        }
        async function checkViews(refund, stage) {
          const expected = { reference: "LOCAL-" + id, paid: won(paid), refund: won(refund), balance: won(paid - refund) };
          if (external) {
            assert.deepEqual(pg.amounts, refund ? [refund] : []);
            assert.equal(pg.balance, paid - refund);
            Object.assign(expected, { paymentKey: pg.paymentKey, approvalKey: pg.approvalKey, transactionKey: pg.transactionKey,
              providerRefund: won(paid - pg.balance), providerBalance: won(pg.balance) });
          }
          let ledger, settlement;
          if (!external) {
            const response = await api(admin, "admin/data", {});
            const merchant = response.orders.find(o => o.id === id);
            ledger = merchant.virtualLedger;
            if (fault) {
              const entries = merchant.pgStatement;
              const fee = Math.round((paid - refund) * 29 / 1000);
              const deposit = paid - refund - fee;
              const received = refund ? 2 : fault === "duplicate" ? 1 : 0;
              const recovered = fault === "missing" && refund ? 2 : 0;
              const duplicates = fault === "duplicate" ? (refund ? 3 : 1) : fault === "missing" && refund ? 1 : 0;
              assert.equal(merchant.costs.fee, fee);
              assert.equal(merchant.refunds.length, refund ? 1 : 0);
              assert.deepEqual(entries.map(e => e.event), ledger.transactions.map(tx => tx.key));
              assert.equal(entries.filter(e => e.source).length, received);
              assert.equal(entries.filter(e => e.source === "statement").length, recovered);
              assert.equal(entries.reduce((a, e) => a + e.duplicates, 0), duplicates);
              assert.equal(entries.reduce((a, e) => a + e.fee, 0), fee);
              assert.equal(entries.reduce((a, e) => a + e.deposit, 0), deposit);
              settlement = { fee, deposit, received, recovered, duplicates, entries: entries.length };
            }
            assert.equal(ledger.order, id);
            assert.equal(ledger.brand, brand);
            assert.equal(ledger.currency, "KRW");
            assert.equal(ledger.paid, paid);
            assert.equal(ledger.refunded, refund);
            assert.equal(ledger.balance, paid - refund);
            assert.equal(ledger.status, refund === 0 ? "DONE" : refund === paid ? "CANCELED" : "PARTIAL_CANCELED");
            assert.deepEqual(ledger.transactions.map(t => [t.kind, t.amount]),
              refund ? [["승인", paid], ["환불", refund]] : [["승인", paid]]);
            assert.equal(new Set(ledger.transactions.map(tx => tx.key)).size, ledger.transactions.length);
            Object.assign(expected, { paymentKey: ledger.paymentKey, approvalKey: ledger.transactions[0].key,
              transactionKey: ledger.transactions.at(-1).key });
            if (refund) {
              const approved = records.find(r => r.order === id && r.stage === "approved").provider;
              assert.equal(approved.paymentKey, ledger.paymentKey);
              assert.equal(approved.approvalKey, ledger.transactions[0].key);
            }
          }
          async function checkSettlement(row) {
            for (const source of ["order", "statement"]) {
              assert.equal(await row.locator('[data-fee="' + source + '"]').innerText(), won(settlement.fee));
              assert.equal(await row.locator('[data-payout="' + source + '"]').innerText(), won(settlement.deposit));
            }
            const { entries, received, recovered, duplicates } = settlement;
            assert.equal(await row.locator("[data-pg-result]").innerText(), received < entries ? "금액 일치 · 알림 수신 대기" : "거래·정산 일치");
            assert.equal(await row.locator("[data-webhook-count]").innerText(), `거래 알림 ${received}/${entries}건 확인 · 명세로 복구 ${recovered}건 · 중복 수신 ${duplicates}건`);
          }
          for (const width of [390, 1440]) {
            for (const page of [customer, admin]) {
              await page.setViewportSize({ width, height: 900 });
              let panel;
              if (page === customer) {
                await page.goto(base + "/stores/" + brand + "/#order/" + id);
                await page.getByRole("link", { name: "결제·환불 내역", exact: true }).click();
                panel = page.locator(".payment-amounts");
              } else {
                const row = await operatorOrder(page, base, id);
                if (!external) {
                  await row.getByText("가상 PG 원장", { exact: true }).click();
                  assert.match(await row.locator("[data-ledger-match]").innerText(), /일치합니다/);
                  if (fault) await checkSettlement(row);
                  const pgPanel = row.locator(".pg-ledger");
                  for (const [key, value] of Object.entries({ order: id, paymentKey: ledger.paymentKey,
                    paid: won(paid), refund: won(refund), balance: won(paid - refund) })) {
                    assert.equal(await pgPanel.locator('[data-ledger="' + key + '"]').innerText(), value);
                  }
                  assert.deepEqual(await row.locator(".pg-transactions li span").allTextContents(), ledger.transactions.map(t => t.key));
                }
                await row.getByText("결제·환불 내역", { exact: true }).click();
                panel = row.locator(".payment-amounts:not(.pg-ledger)");
              }
              await panel.waitFor();
              const fields = await panel.locator("[data-payment]").evaluateAll(rows =>
                Object.fromEntries(rows.map(n => [n.dataset.payment, n.textContent])));
              assert.deepEqual(fields, expected, brand + " " + stage + " " + width);
              assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "가로 스크롤 발생");
            }
            if (fault) {
              await chooseAdminMenu(admin, "정산·지표");
              const row = admin.locator('details[data-fold-key="cost-' + id + '"]');
              if (!(await row.locator(".pg-settlement").isVisible())) await row.locator(":scope > summary").click();
              await checkSettlement(row);
              assert(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
            }
          }
          const fingerprint = value => createHash("sha256").update(value).digest("hex");
          const providerEvidence = external ? {
            source: "Toss test API", status: pg.status, balance: pg.balance, refunds: pg.amounts,
            paymentKeyHash: fingerprint(pg.paymentKey), approvalKeyHash: fingerprint(pg.approvalKey),
            transactionKeyHash: fingerprint(pg.transactionKey),
          } : { source: "가상 PG", paymentKey: ledger.paymentKey, approvalKey: ledger.transactions[0].key,
            transactionKey: ledger.transactions.at(-1).key, status: ledger.status, balance: ledger.balance,
            refunded: ledger.refunded };
          const existing = records.findIndex(r => r.order === id && r.stage === stage);
          if (existing >= 0) records.splice(existing, 1);
          records.push({ brand, order: id, scenario: kind, stage, paid, refund, balance: paid - refund,
            reference: expected.reference, provider: providerEvidence, ...(fault ? { fault, settlement } : {}), checkedWidths: [390, 1440] });
          if (external) save(manifest, state);
          if (process.env.QA_PG_REPORT) {
            fs.writeFileSync(process.env.QA_PG_REPORT, JSON.stringify(records, null, 2) + "\n", { mode: 0o600 });
          }
        }
        if (!order.refunds.length) {
          if (external) pg = provider(dir, id, "read");
          if (fault === "duplicate") deliver(id, 1, 1);
          if (fault === "missing") deliver(id, "drop");
          await checkViews(0, "approved");
        } else {
          assert(records.some(r => r.order === id && r.stage === "approved"), "승인 시점의 화면 검수 기록이 없습니다.");
        }
        const amount = kind === "full" ? paid : q.lines[0].price;
        if (!order.refunds.length) {
          if (!order.claims.some(r => !r.resolved)) {
            await customer.goto(root + "#order/" + id);
            await customer.getByText("출고 전 주문 취소 요청", { exact: true }).click();
            await submitAndCheck(customer.locator("#claim"), "customer-action");
          }
          const row = await operatorOrder(admin, base, id);
          const form = row.locator('form[data-op="action"]').filter({ has: admin.locator('input[value="refund"]') });
          await form.locator("[name=amount]").fill(String(amount));
          await form.locator('[name="unit_' + sku + '"]').fill(kind === "full" ? "2" : "1");
          await submitAndCheck(form, "admin/action");
        } else {
          assert.deepEqual(order.refunds.map(r => r.amount), [amount], "검수 주문의 기존 환불 금액 불일치");
        }
        if (external) {
          provider(dir, id, "refund");
          pg = provider(dir, id, "read");
        }
        if (fault === "duplicate") deliver(id, 2, 2, 1);
        if (fault === "delayed") {
          deliver(id, 2);
          const saved = (await api(admin, "admin/data", {})).orders.find(o => o.id === id);
          assert.deepEqual(saved.pgStatement.map(e => e.source), [null, "webhook"]);
          assert.equal(saved.virtualLedger.balance, paid - amount);
          deliver(id, 1);
        }
        if (fault === "missing") {
          deliver(id, "drop");
          const row = await operatorOrder(admin, base, id);
          await row.getByText("가상 PG 원장", { exact: true }).click();
          assert.match(await row.locator("[data-webhook-count]").innerText(), /0\/2건/);
          await submitAndCheck(row.locator('form[data-op="pg-reconcile"]'), "admin/pg-reconcile");
          const repeat = await api(admin, "admin/pg-reconcile", { id });
          assert.match(repeat.reconciliation, /누락 알림 0건/);
          deliver(id, 1);
        }
        await checkViews(amount, kind);
        if (fault === "missing" && brand === "gounbat" && kind === "partial") {
          for (const issue of ["offsetting fees", "currency", "latest reference"]) {
            const endpoint = "**/api/admin/data";
            await admin.route(endpoint, async route => {
              const response = await route.fetch();
              const data = await response.json();
              const o = data.orders.find(order => order.id === id);
              if (issue === "currency") o.virtualLedger.currency = "USD";
              else if (issue === "latest reference") o.virtualPayment.transactionKey = o.virtualPayment.approvalKey;
              else {
                for (const [i, delta] of [100, -100].entries()) {
                  o.pgStatement[i].fee += delta;
                  o.pgStatement[i].deposit -= delta;
                }
              }
              await route.fulfill({ response, json: data });
            });
            try {
              const row = await operatorOrder(admin, base, id);
              await row.getByText("가상 PG 원장", { exact: true }).click();
              assert.equal(await row.locator("[data-pg-result]").innerText(), "주문과 명세 확인 필요", issue);
            } finally {
              await admin.unroute(endpoint);
            }
          }
        }
      }
      await customer.close();
    }
    assert.deepEqual(errors, []);
    assert.equal(ready.length, Object.keys(brands).length, "일부 브랜드의 PG 검수가 대기 중입니다.");
    console.log(external ? "PASS Toss test API + customer + operator" : "PASS virtual PG + customer + operator", records.length, "order states");
  } finally {
    if (browser) await browser.close();
    if (server) server.kill();
    if (lock) lock.stdin.end();
    if (!external) fs.rmSync(dir, { recursive: true, force: true });
  }
}
verify().catch(e => { console.error(e.message); process.exitCode = 1; });
