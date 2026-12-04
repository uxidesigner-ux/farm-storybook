/* Each run owns a disposable server, clock and virtual provider cash feed. */
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { chooseAdminMenu } = require("./admin-menu.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const mode = process.argv[2];
assert(["delayed", "missing", "short", "excess"].includes(mode));
const goods = { gounbat: "pepper", onari: "celery", hecale: "romaine", ersa: "cucumber" };
const net = gross => gross - Math.round(gross * 29 / 1000);
const won = value => value.toLocaleString("ko-KR") + "원";

async function run() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "payout-qa-"));
  function write(name, value) {
    const file = path.join(folder, name);
    fs.writeFileSync(file + ".tmp", value);
    fs.renameSync(file + ".tmp", file);
  }
  write("time", "0|10:00"); write("payout-mode", mode);
  const server = spawn("python3", ["-u", path.join(__dirname, "clock_server.py"), folder, "--payout-faults"], { stdio: ["ignore","pipe","inherit"] });
  let browser;
  try {
    const [line] = await once(server.stdout, "data");
    const base = String(line).trim();
    browser = await chromium.launch({ channel: "chrome" });
    const desk = await browser.newPage(), mobile = await browser.newPage({viewport:{width:390,height:850},hasTouch:true});
    await desk.setViewportSize({width:1440,height:900});
    const buyer = await browser.newPage();
    const errors = [];
    for (const p of [desk, mobile]) p.on("pageerror", e => errors.push(e.message));
    async function api(p, endpoint, data = {}) {
      const res = await p.request.post(base + "/api/" + endpoint, {data});
      if (!res.ok()) throw Error(endpoint + " " + await res.text());
      return res.json();
    }
    for (const p of [desk, mobile]) {
      await api(p, "auth", {mode:"operator",password:fs.readFileSync(path.join(folder, "operator.key"),"utf8").trim()});
    }
    async function brandView(p, brand) {
      await p.goto(base + "/admin");
      await chooseAdminMenu(p, "정산·지표");
      const row = p.locator('details[data-fold-key="payout-' + brand + '"]');
      if (!(await row.locator(".pg-settlement").isVisible())) await row.locator(":scope > summary").click();
      await row.locator(".pg-settlement").waitFor();
      return row;
    }
    async function clickForm(form, action) {
      const [res] = await Promise.all([
        form.page().waitForResponse(r => r.url().endsWith("/api/admin/" + action)),
        form.getByRole("button").click(),
      ]);
      assert(res.ok(), action + " " + await res.text());
    }
    async function waitData(check) {
      const until = Date.now() + 35000;
      do {
        const {payouts} = await api(desk,"admin/data");
        if (check(payouts)) return;
        await new Promise(resolve => setTimeout(resolve, 300));
      } while (Date.now() < until);
      throw Error("가상 PG 입금 처리 시간 초과");
    }
    const orders = {}, records = [];
    async function buy(brand) {
      const sku = goods[brand], cart = {[sku]:2};
      const q = await api(buyer, "quote", {cart,storefront:brand});
      const {id} = await api(buyer,"checkout",{cart,storefront:brand,expected:q.total,review:q.review,agree:true,method:"mock",
        name:"정산 검수",phone:"01000000000",address:"시험로 10",zip:"04524",attempt:randomUUID()});
      return { id, paid:q.total, price:q.lines[0].price };
    }
    async function verify(brand, phase, status, cash, outstanding, next, index=0) {
      const {payouts} = await api(desk,"admin/data");
      const a = payouts[brand], r = a.cycles[index];
      assert.equal(a.outstanding, outstanding); assert.equal(a.pgOutstanding, outstanding);
      assert.equal(a.next.shop, next); assert.equal(a.next.pg, next);
      assert.equal(r.cash, cash); assert.equal(r.pgCash, cash); assert.equal(r.status,status);
      assert.equal(new Set(r.transfers.map(t => t.ref)).size, r.transfers.length);
      for (const p of [desk,mobile]) {
        const row = await brandView(p,brand);
        const current = row.locator('[data-cycle="' + r.id + '"]');
        assert.equal(await current.locator("[data-cycle-status]").innerText(),status);
        for (const [el,k,value] of [[row,"next",next],[row,"outstanding",outstanding],[current,"cash",cash],[current,"due",r.shop]]) {
          assert.deepEqual(await el.locator('[data-payout-metric="' + k + '"] td').allTextContents(),[won(value),won(value)]);
        }
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      }
      records.push({brand,phase,cycle:r.id,status,
        operator:{cash:r.cash, outstanding:a.outstanding, next:a.next.shop},
        provider:{cash:r.pgCash, outstanding:a.pgOutstanding, next:a.next.pg},
        transfers:r.transfers.map(({ref,amount})=>({ref,amount}))});
    }
    for (const brand of Object.keys(goods)) {
      orders[brand] = await buy(brand);
      const row = await brandView(desk,brand);
      await clickForm(row.locator('[data-op="payout-close"]'),"payout-close");
      await verify(brand,"마감","입금 예정",0,net(orders[brand].paid),0);
    }
    // A second sale and a one-pack refund both land in the following open cycle.
    write("time", "0|11:00");
    for (const brand of Object.keys(goods)) {
      const o=orders[brand], newOrder=await buy(brand);
      assert.equal(newOrder.paid,o.paid);
      await api(buyer,"customer-action",{storefront:brand,id:o.id,action:"claim",reason:"출고 전 취소"});
      await api(desk,"admin/action",{id:o.id,action:"refund",amount:o.price,units:{[goods[brand]]:1}});
      const customer = (await api(buyer,"order",{id:o.id,storefront:brand})).order;
      assert.deepEqual(customer.refunds.map(r=>r.amount),[o.price]);
      await verify(brand,"마감 후 부분 환불","입금 예정",0,net(o.paid),net(o.paid-o.price));
    }
    const day = mode==="missing" ? 2 : 1;
    write("time",day+"|12:30");
    const diff = mode==="short" ? 100 : mode==="excess" ? -100 : null;
    if (diff!==null) await waitData(data=>Object.values(data).every(a=>a.cycles[0].transfers.length===1));
    for (const brand of Object.keys(goods)) {
      const o=orders[brand], initial=net(o.paid), gap=diff ?? initial;
      const status = {delayed:"입금 지연",missing:"입금 누락 확인",short:"과소 입금",excess:"초과 입금"}[mode];
      await verify(brand,"입금 예외",status,initial-gap,gap,net(o.paid-o.price));
      if (mode!=="delayed") {
        const row=await brandView(mobile,brand);
        await clickForm(row.locator('[data-op="payout-correct"]'),"payout-correct");
      }
    }
    write("payout-mode","normal");
    await waitData(data=>Object.values(data).every(a=>a.outstanding===0));
    for (const brand of Object.keys(goods)) {
      const o=orders[brand], next=net(o.paid-o.price);
      await verify(brand,"입금 대조",diff === null ? "지연 입금 완료" : "차액 정산 완료 · 지연",net(o.paid),0,next);
      await clickForm((await brandView(desk,brand)).locator('[data-op="payout-close"]'),"payout-close");
      await verify(brand,"다음 회차 마감","입금 예정",0,next,0);
    }
    write("time",(day+1)+"|12:01");
    await waitData(data=>Object.values(data).every(a=>a.outstanding===0));
    for (const brand of Object.keys(goods)) {
      const o=orders[brand];
      await verify(brand,"다음 회차 입금","입금 완료",net(o.paid-o.price),0,0);
    }
    assert.deepEqual(errors,[]);
    if (process.env.QA_PAYOUT_REPORT) fs.writeFileSync(process.env.QA_PAYOUT_REPORT,JSON.stringify({mode,orders,records},null,2));
    console.log("PASS",mode,records.length,"brand settlement states at 390/1440px");
  } finally {
    if(browser) await browser.close();
    server.kill(); await once(server,"exit"); fs.rmSync(folder,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
