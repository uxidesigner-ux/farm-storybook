const { chooseAdminMenu } = require("./admin-menu.cjs");
const assert = require("node:assert/strict");

const pairs = {
  gounbat: ["pepper", "basil"],
  onari: ["celery", "pakchoi"],
  hecale: ["romaine", "spinach"],
  ersa: ["cucumber", "kale"],
};

async function verifyReceipt(root, quantities, brand) {
  const lines = root.locator("[data-purchase-sku]");
  await lines.first().waitFor();
  assert.equal(await lines.count(), Object.keys(quantities).length);
  for (const [id, qty] of Object.entries(quantities)) {
    const line = root.locator('[data-purchase-sku="' + id + '"]');
    const count = line.locator("output");
    if (await count.count()) assert.equal(await count.innerText(), String(qty));
    else
      assert.equal(
        await line.locator(".line-quantity").first().innerText(),
        "주문 수량 " + qty + (id === "tablebox" ? "상자" : "팩"),
      );
    if (id === "tablebox") {
      const contents = await line.locator(".line-composition").innerText();
      assert(
        contents.includes("대추방울토마토 1.5 kg × 1팩") &&
          contents.includes("루꼴라 50 g × 1팩"),
      );
    }
    const src = await line.locator("img").first().getAttribute("src");
    assert(src.includes("/pack-" + brand + "-" + id + "-"), src);
  }
}

async function checkout({ o, shot }) {
  const { p, k, start } = o;
  const [source, target] = pairs[k];
  const cart = { [source]: 2, [target]: 1, tablebox: 1 };
  await p.goto(start);
  const cards = p.locator(".tileadd[data-add]");
  await cards.first().waitFor();
  assert.equal(await cards.count(), 12);
  for (const [id, n] of Object.entries(cart)) {
    for (let i = 0; i < n; i++)
      await p.locator('.tileadd[data-add="' + id + '"]').click();
  }
  await p.locator('.mast a[href="#cart"]').click();
  await verifyReceipt(p.locator(".basketitems"), cart, k);
  await shot(o, "장바구니", p, p.locator(".purchase-heading").first());
  await p.locator("[data-go-checkout]").click();
  await verifyReceipt(p.locator("#checkout"), cart, k);
  await shot(o, "주문서", p, p.locator("#checkout .purchase-heading").first());
  for (const [key, value] of Object.entries({
    zip: "04524",
    name: "시험 고객",
    phone: "01000000000",
    address: "가상 수령지 101호",
  }))
    await p.locator('#checkout [name="' + key + '"]').fill(value);
  await p.locator("#checkout [name=agree]").check();
  await p.locator("#checkout [type=submit]").click();
  await verifyReceipt(p.locator(".receipt-products"), cart, k);
  o.id = await p.locator(".receipt h2").innerText();
  assert.match(o.id, /^GB-/);
  o.items = { [target]: 3, tablebox: 1 };
  o.source = source;
  o.target = target;
  await shot(o, "주문완료", p, p.locator(".receipt"));
}

async function substitute({
  o,
  staff,
  staffRow,
  api,
  shot,
  visit,
  base,
  compareManifest,
}) {
  const { id, p, start, source, target } = o;
  await api(staff, "admin/sku", { id: source, paused: true });
  const row = await staffRow(o);
  await row.getByText("대체 구성 제안", { exact: true }).click();
  const form = row.locator("[data-op=propose]");
  await form.locator("[name=source]").selectOption(source);
  await form
    .getByLabel("변경 사유")
    .fill("선별 후 수확량이 부족해 주문하신 2팩을 준비하기 어렵습니다.");
  await form.locator("[name=candidate1]").selectOption(target);
  await form.locator("[name=count1]").fill("2");
  await form.locator("[type=submit]").click();
  await row
    .getByText("고객 선택 대기", { exact: true })
    .waitFor({ state: "attached" });
  await visit(staff, base + "/admin", ".adminbody");
  await chooseAdminMenu(staff, "마감 발주");
  await staff.locator("[data-view-order]").filter({ hasText: id }).waitFor();
  assert.equal(
    await staff.locator(".podoc .packorder").filter({ hasText: id }).count(),
    0,
  );
  const desk = await api(staff, "admin/data");
  assert(desk.holds.some((h) => h.id === id));
  assert(!desk.cutoffs.some((group) => group.rows.some((r) => r.id === id)));
  await visit(p, start + "#orders", ".orderrow");
  assert((await p.locator(".order-band").innerText()).includes("발주 보류"));
  await p.locator(".orderrow").click();
  const note = p
    .locator("details")
    .filter({ has: p.locator("summary", { hasText: "동봉 선별 노트" }) });
  await note.locator("summary").click();
  assert.equal(await note.locator("[data-note-sku]").count(), 0);
  assert((await note.innerText()).includes("대체 구성을 승인하면"));
  await note.locator("summary").click();
  const decision = p.locator("#proposalDecision");
  assert(await decision.locator("button[type=submit]").isDisabled());
  await decision.locator('input[value="0"]').focus();
  await p.keyboard.press("Space");
  assert((await decision.innerText()).includes("합쳐 총 3팩"));
  await shot(o, "대체선택", p, p.locator(".decisionbox"));
  await decision.getByRole("button", { name: /2팩으로 변경 승인$/ }).click();
  await p.locator(".decisionstatus").waitFor();
  await verifyReceipt(p.locator(".receipt-products"), o.items, o.k);
  await note.locator("summary").click();
  await compareManifest(note, o);
  await note.locator("summary").click();
  await shot(o, "승인내역", p, p.locator(".decisionstatus"));
  await visit(p, start + "#orders", ".orderrow");
  await verifyReceipt(p.locator(".orderrow"), o.items, o.k);
}

async function verifyFarm(row, o) {
  const lines = row.locator(".packlines li");
  assert.equal(await lines.count(), Object.keys(o.items).length);
  for (const [id, n] of Object.entries(o.items)) {
    const line = lines.filter({ hasText: "SKU " + id + " ·" });
    assert.equal(
      await line.locator("strong").innerText(),
      n + (id === "tablebox" ? "상자" : "팩"),
    );
    assert(
      (await line.locator("img").first().getAttribute("src")).includes(
        "/pack-" + o.k + "-" + id + "-",
      ),
    );
  }
}
module.exports = { checkout, substitute, verifyReceipt, verifyFarm };
