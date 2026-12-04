import "./record-browser.js";
import { adminWorkspace, adminHeading } from "./admin-navigation.js";
import {today, deliveryDesk, editablePolicies, campaignSettings, staffSettings, saleMode, reviewForm, orderWork, channelHistory} from "./desk.js";
export { setupAdminNavigation } from "./admin-navigation.js";
import { paymentAmounts } from "./customer-services.js";
import { claimRecord } from "./returns.js";
import {
  db,
  esc,
  stageText,
  customerStage,
  money,
  date,
  icon,
  link,
  input,
  select,
  submit,
  pair,
  fold,
  statusbox,
  saleUnit,
  productPhoto,
  waybill,
} from "./shared.js";
import {
  proposalSummary,
  proposalEditor,
  cutoffTime,
  cutoffDesk,
  farmDocuments,
  dispatchHeading,
} from "./fulfillment.js";
import { packedNote } from "./storefront.js";
export function packingNote(o) {
  const brand = esc(db.catalog.themes[o.brand][0]);
  return `<article class="wrap reading packnote admin-sheet" data-version="${esc(o.version)}"><div class="notetools">${link("farm", "농가 발주서", "btn")}<button class="btn primary" data-print-note>노트 인쇄</button></div><img class="wordmark" src="/assets/${esc(o.brand)}.png" alt="${brand}"><h1>동봉 선별 노트</h1><p>${esc(o.id)} · 모의 포장용</p>${packedNote(o.lines, o.brand, o)}</article>`;
}
const num = (label, key, value, min = 0, max = 10000000, limitField = "") =>
  input(label, key, "number", value, `required min="${min}" max="${max}" step="1"${limitField ? ' data-limit-field="' + limitField + '"' : ""}`);
const form = (op, body, label, attrs = "") =>
  '<form class="adminform" data-op="' +
  op +
  '" ' +
  attrs +
  ">" +
  body +
  submit(label) +
  "</form>";
const fieldGroup = (heading, fields) =>
  `<fieldset class="admin-field-group"><legend>${esc(heading)}</legend><div class="fields two">${fields.join("")}</div></fieldset>`;
const hidden = (k, v) =>
  '<input type="hidden" name="' + k + '" value="' + esc(v) + '">';
function pgSettlement(o) {
  if (!o.virtualPayment) return "";
  const entries = o.pgStatement || [];
  const received = entries.filter(row => row.source).length;
  const recovered = entries.filter(row => row.source === "statement").length;
  const repeats = entries.reduce((sum, row) => sum + row.duplicates, 0);
  const pending = entries.length - received;
  const notices = `<p data-webhook-count>거래 알림 ${received}/${entries.length}건 확인 · 명세로 복구 ${recovered}건 · 중복 수신 ${repeats}건</p>`;
  const retry = pending ? form("pg-reconcile", hidden("id", o.id), "누락 알림 명세로 확인") : "";
  if (o.paymentFeeBps == null)
    return "<h3>가상 PG 입금 명세</h3><p>승인 당시 수수료율이 기록되기 전의 주문입니다. 수수료는 기존 명세에서 확인하세요.</p>" + notices + retry;

  const gross = o.total - o.refunds.reduce((sum, row) => sum + row.amount, 0);
  const expected = [o.costs.fee, gross - o.costs.fee];
  const pg = o.virtualLedger;
  const keys = [o.virtualPayment.approvalKey, ...o.refunds.map(row => row.transactionKey)];
  const amounts = [o.total, ...o.refunds.map(row => -row.amount)];
  const feeAt = balance => Math.round(balance * o.paymentFeeBps / 10000);
  let balance = 0;
  const statementMatches = entries.length === keys.length && entries.every((entry, i) => {
    const previous = balance;
    balance += amounts[i];
    return entry.sequence === i + 1 && entry.paymentKey === o.virtualPayment.paymentKey
      && entry.event === keys[i] && entry.gross === amounts[i]
      && entry.fee === feeAt(balance) - feeAt(previous) && entry.deposit === entry.gross - entry.fee;
  });
  const complete = pg && pg.currency === "KRW" && o.virtualPayment.transactionKey === keys.at(-1)
    && pg.order === o.id && pg.brand === o.brand && pg.paymentKey === o.virtualPayment.paymentKey
    && pg.paid === o.total && pg.refunded === o.total - gross && pg.balance === gross
    && pg.status === (gross === o.total ? "DONE" : gross ? "PARTIAL_CANCELED" : "CANCELED")
    && pg.transactions?.length === keys.length && pg.transactions.every((tx, i) =>
      tx.key === keys[i] && tx.amount === Math.abs(amounts[i]) && tx.kind === (i ? "환불" : "승인"))
    && pg.feeBps === o.paymentFeeBps && statementMatches;
  const present = entries.length > 0 && entries.every(row => Number.isInteger(row.fee) && Number.isInteger(row.deposit));
  const actual = present ? [entries.reduce((sum, row) => sum + row.fee, 0), entries.reduce((sum, row) => sum + row.deposit, 0)] : [null, null];
  const matches = complete && actual.every((value, i) => value === expected[i]);
  const display = value => value === null ? "미확인" : money(value);
  const line = (label, values, source) => `<tr><th scope="row">${label}</th><td data-fee="${source}">${display(values[0])}</td><td data-payout="${source}">${display(values[1])}</td></tr>`;
  const result = !matches ? "주문과 명세 확인 필요" : pending ? "금액 일치 · 알림 수신 대기" : "거래·정산 일치";
  return `<section class="pg-settlement"><h3>가상 PG 입금 명세</h3><p data-pg-result>${result}</p>
    <table><caption>승인 시 수수료율 ${esc(String(o.paymentFeeBps / 100))}% · 원 단위 반올림</caption>
    <thead><tr><th scope="col">구분</th><th scope="col">수수료</th><th scope="col">정산 예정액</th></tr></thead>
    <tbody>${line("운영 센터", expected, "order")}${line("PG 입금 명세", actual, "statement")}</tbody></table>
    ${notices}${retry}</section>`;
}

function virtualLedger(o) {
  const pg = o.virtualLedger;
  if (!o.virtualPayment && !pg) return "";
  if (!o.virtualPayment || !pg?.transactions?.length)
    return fold("가상 PG 원장", "<p>승인 기록이 누락되어 주문과 가상 PG 원장을 대조할 수 없습니다.</p>");
  const rows = pg.transactions.map(tx =>
    `<li><b>${esc(tx.kind)} · ${money(tx.amount)}</b><br><span>${esc(tx.key)}</span></li>`
  ).join("");
  const summary = [
    ["order", "주문번호", pg.order], ["paymentKey", "결제번호", pg.paymentKey],
    ["paid", "승인액", money(pg.paid)], ["refund", "누적 환불", money(pg.refunded)],
    ["balance", "잔액", money(pg.balance)],
  ].map(([key, label, value]) =>
    `<div class="pair"><dt>${label}</dt><dd data-ledger="${key}">${esc(value)}</dd></div>`
  ).join("");
  const refund = o.refunds.reduce((sum, r) => sum + r.amount, 0);
  const matches = pg.order === o.id && pg.brand === o.brand && pg.currency === "KRW"
    && pg.transactions[0]?.amount === o.total && pg.transactions[0].kind === "승인"
    && pg.paid === o.total && pg.refunded === refund && pg.balance === o.total - refund
    && pg.paymentKey === o.virtualPayment.paymentKey && pg.transactions[0]?.key === o.virtualPayment.approvalKey
    && pg.transactions.at(-1)?.key === o.virtualPayment.transactionKey && pg.transactions.length === o.refunds.length + 1
    && o.refunds.every((r, i) => pg.transactions[i + 1].key === r.transactionKey && pg.transactions[i + 1].amount === r.amount);
  return fold("가상 PG 원장", `<p data-ledger-match>${matches ? "주문과 원장의 거래번호·금액이 일치합니다." : "거래 내역이 다릅니다. 주문과 원장을 확인해 주세요."}</p><dl class="payment-amounts pg-ledger">${summary}</dl><ol class="pg-transactions">${rows}</ol>` + pgSettlement(o));
}
function oneOrder(o, cfg, items, ledger) {
  const record = claimRecord(o);
  const row = o.lines
    .map((p) => {
      const net = p.qty - (o.returned?.[p.id] || 0),
        unit = saleUnit(p.id);
      return `<li data-order-sku="${esc(p.id)}"><span><b>${esc(p.name)}</b><small>${esc(p.batch)}${net !== p.qty ? " · 주문 " + p.qty + unit : ""}</small></span><strong>${net}${unit}</strong></li>`;
    })
    .join("");
  const next = {
    결제완료: "농가에 발주 전달",
    발주전달: "농가 수신 확인",
    농가수신: "포장 시작",
    포장: "송장 등록·출고",
    출고: "배송 완료",
    재발송: "재발송 배송 완료",
  }[o.status];
  const pre = hidden("id", o.id);
  let dispatchAction = "";
  let actions = "";
  if (
    next &&
    (!["농가수신", "포장"].includes(o.status) ||
      o.lines.some((p) => p.qty > (o.returned?.[p.id] || 0))) &&
    !o.hold &&
    o.proposal?.state !== "pending" &&
    !(o.cutoffRequired && o.status === "결제완료") &&
    !(o.farmPo && o.status === "발주전달")
  )
    dispatchAction = form(
      "action",
      pre +
        hidden("expectedStatus", o.status) +
        hidden("expectedHistory", o.history.length) +
        hidden(
          "action",
          o.status === "재발송" ? "reship_delivered" : "advance",
        ) +
        (o.status === "포장"
          ? input(
              "송장 번호",
              "tracking",
              "text",
              "",
              `required inputmode="numeric" pattern="[0-9]{8,18}" aria-describedby="tracking-help-${esc(o.id)}"`,
            ) + `<small id="tracking-help-${esc(o.id)}">숫자 8~18자리를 입력하세요. 출고하면 고객과 농가에 송장번호가 표시됩니다.</small>`
          : ""),
      next,
    );
  if (o.claims.some((a) => !a.resolved)) {
    const a = o.claims.at(-1),
      remaining = o.total - o.refunds.reduce((n, r) => n + r.amount, 0);
    const declined = ["declined", "cancelled"].includes(o.proposal?.state);
    const exact = a.itemReturn || declined || a.balanceOnly;
    const amount = Math.min(
      cfg.refundLimit,
      a.itemReturn ? a.itemReturn.amount - (a.refundedAmount || 0) : remaining,
    );
    const revision =
      hidden("expectedStatus", o.status) +
      hidden("expectedHistory", o.history.length) +
      (a.id ? hidden("claimId", a.id) : "");
    const manual =
      num(
        "환불할 금액 (잔액 " + money(remaining) + ")",
        "amount",
        Math.min(remaining, cfg.refundLimit), 1, Math.min(remaining, cfg.refundLimit),
      ) +
      (!o.shipped
        ? o.lines
            .map((p) =>
              num(
                p.name + " 복원 수량 (차액 보상은 0)",
                "unit_" + p.id,
                0,
              ),
            )
            .join("")
        : "");
    actions +=
      '<p class="notice">' +
      esc(a.reason) +
      (a.detail ? " · " + esc(a.detail) : "") +
      "</p>";
    if (!amount) {
      actions += "<p>건당 환불 한도를 확인해 주세요.</p>";
    } else {
      actions += form(
        "action",
        pre +
          revision +
          hidden("action", "refund") +
          hidden("expectedRefundLimit", cfg.refundLimit) +
          (exact
            ? hidden("amount", amount) +
              `<p>이번 환불액 <b>${money(amount)}</b> · 처리 후 남은 결제액 ${money(remaining - amount)}</p>`
            : manual) +
          select("비용 부담", "burden", ["브랜드", "농가", "택배사"]) +
          (a.itemReturn && a.refundedAmount ? '<label class="farm-confirm"><input type="checkbox" required> 다음 분할 환불 금액을 확인했습니다</label>' : ""),
        a.itemReturn ? money(amount) + " 모의 환불 승인" : "모의 환불 처리",
      );
    }
    if (
      o.shipped &&
      !a.itemReturn &&
      !o.settlement.unknown &&
      o.settlement.lines.some((p) => p.kept) &&
      ["품질 불량", "누락", "오배송"].includes(a.reason)
    )
      actions += form(
        "action",
        pre +
          revision +
          hidden("action", "reship") +
          input(
            "재발송 송장",
            "tracking",
            "text",
            "",
            'required pattern="[0-9]{8,18}"',
          ) +
          num("재발송 총원가", "cost", cfg.freight),
        "재발송 등록",
      );
    if (!declined && !a.balanceOnly && !a.refundedAmount)
      actions += form(
        "action",
        pre + revision + hidden("action", "close"),
        "안내 후 요청 종결",
      );
  }
  const dispatchActive =
    ["농가수신", "포장", "출고", "배송완료", "재발송"].includes(o.status) ||
    Boolean(o.tracking);
  const currentItems = `<ul class="order-lines" aria-label="현재 주문 구성">${row}</ul>`;
  const dispatchPanel = dispatchActive
    ? `<section class="dispatch-panel">${dispatchHeading("출고·배송", o)}<small>${esc(db.catalog.themes[o.brand]?.[0] || "브랜드몰")} · ${esc(o.id)}</small>${record ? "" : currentItems}${waybill(o.tracking)}${dispatchAction}</section>`
    : "";
  const amount = o.refunds.length ? "남은 결제액 " + money(o.settlement.balance) : money(o.total);
  const summary = `<summary class="admin-order-summary">
    <span class="order-identity"><span class="admin-status">${esc(customerStage(o))}</span>
      <b>${esc(o.id)}</b><small>${esc(db.catalog.themes[o.brand]?.[0] || "브랜드몰")} · ${esc(date(o.created))}</small></span>
    <strong>${esc(amount)}</strong></summary>`;
  const body = record + fold("결제·환불 내역", paymentAmounts(o)) + virtualLedger(o) + orderWork(o,ledger) +
      actions +
      dispatchPanel +
      (record
        ? fold(
            "주문 당시 구성·배치",
            o.lines
              .map(
                (p) =>
                  esc(p.name) +
                  " × " +
                  p.qty +
                  saleUnit(p.id) +
                  " · " +
                  esc(p.batch),
              )
              .join("<br>"),
          )
        : dispatchActive ? "" : currentItems) +
      "<dl>" +
      pair(
        "수령 정보",
        esc(o.name) +
          " · " +
          esc(o.phone) +
          "<br>" +
          esc(o.zip) +
          " " +
          esc(o.address),
      ) +
      pair("판매 상점", esc(db.catalog.themes[o.brand]?.[0] || "")) +
      pair("발주 마감", cutoffTime(o.cutoffAt)) +
      pair("출고 약속", date(o.ship)) +
      pair("채널", o.channel === "brand" ? "브랜드몰" : "스마트스토어 예시") +
      (dispatchActive ? "" : pair("송장", esc(o.tracking || "미등록"))) +
      "</dl>" +
      (o.shipReview
        ? form(
            "reschedule",
            pre +
              hidden("previous", o.ship) +
              "<p>기존 예상 출고일이 지났습니다. 출고 가능한 날을 확인하면 고객 주문에도 변경일이 표시됩니다.</p>" +
              input("새 예상 출고일", "ship", "date", "", "required"),
            "출고일 확정",
          )
        : "") +
      proposalSummary(o) +
      proposalEditor(o, items) +
      (dispatchActive ? "" : dispatchAction) +
      (o.reviews[0]?.share
        ? fold(
            "공개 동의 사용 기록",
            form(
              "review",
              pre +
                "<p>" +
                esc(o.reviews[0].body) +
                "</p>" +
                select(
                  "공개 상태",
                  "approve",
                  [
                    ["no", "보류"],
                    ["yes", "공개"],
                  ],
                  o.reviews[0].approved ? "yes" : "no",
                ),
              "후기 상태 저장",
            ),
          )
        : "") +
      fold(
        "배송 예외·고객 안내 기록",
        form(
          "action",
          pre +
            hidden("action", "exception") +
            input("담당자", "owner", "text", "", "required") +
            input("고객에게 표시할 안내", "detail", "text", "", "required"),
          "예외 기록",
        ),
      ) +
      fold(
        "처리 기록",
        o.history
          .map(
            (h) =>
              "<p>" +
              esc(h[0]) +
              " · " +
              esc(h[1]) +
              " · " +
              esc(h[2]) +
              "</p>",
          )
          .join(""),
      );
  return `<details data-fold-key="${esc(o.id)}">${summary}<div class="fold">${body}</div></details>`;
}
function cropRecord(key, product, title, detail, body) {
  const image = product?.photo ? productPhoto(product, { decorative: true }) : icon("box", 20);
  return `<details data-fold-key="${esc(key)}"><summary class="goods-summary crop-summary"><span class="packing-thumb" aria-hidden="true">${image}</span><span><b>${esc(title)}</b>${detail ? "<small>" + esc(detail) + "</small>" : ""}</span></summary><div class="fold">${body}</div></details>`;
}
const allocationFields = ["cap", "confirmed", "brand", "smart", "safety"];
const allocationVersion = v => allocationFields.map(key => v[key]).join(",");
function syncAllocationForm(form, cap) {
  const conflicts = [];
  for (const key of allocationFields) {
    const field = form.elements[key];
    const saved = String(cap[key]);
    const dirty = field.value !== field.defaultValue;
    if (!dirty || field.value === saved) {
      field.value = saved;
      delete field.dataset.conflict;
    } else if (saved !== field.defaultValue || field.dataset.conflict) {
      field.dataset.conflict = "true";
      conflicts.push(field.labels[0].textContent + " 저장값 " + saved + " · 입력값 " + field.value);
    }
    field.defaultValue = saved;
    field.closest("number-stepper").sync();
  }
  form.elements.expectedAllocation.value = allocationVersion(cap);
  const warning = form.querySelector(".allocation-conflicts");
  warning.innerHTML = conflicts.length
    ? '<p>' + esc(conflicts.join(" / ")) + '</p><label><input type="checkbox" required> 다른 운영자의 변경을 확인했고 내 입력값으로 저장합니다.</label>' : "";
}
function inventorySummary(v, remaining) {
  return "예약 가능 " + remaining + "팩 · 상한 " + v.cap + " · 확약 " + v.confirmed + " · 사용 " + (v.usedBrand + v.usedSmart);
}
function inventoryUsage(v) {
  return "확정 사용량 · 브랜드몰 " + v.usedBrand + " / 스마트스토어 " + v.usedSmart;
}
export function updateInventoryReadouts(button, data) {
  const week = button.dataset.inventoryRefresh;
  for (const output of button.closest(".admin-sheet").querySelectorAll("[data-stock-comp]")) {
    const code = output.dataset.stockComp;
    const remaining = data.inventoryRemaining[week][code];
    const cap = data.config.weeks[week][code];
    const row = output.closest("details");
    syncAllocationForm(output.closest("form"), cap);
    output.textContent = remaining + "팩";
    row.querySelector(".stock-usage").textContent = inventoryUsage(cap);
    row.querySelector("summary small").textContent = inventorySummary(cap, remaining);
  }
}
function inventory(a) {
  const c = a.config;
  const week = c.weeks[db.capWeek] ? db.capWeek : c.week;
  const current = db.catalog.components;
  const retired = { M: "이전 온주밀감", O: "이전 오렌지", L: "이전 레몬" };
  const range = (start) => {
    const end = new Date(start + "T00:00:00Z");
    end.setUTCDate(end.getUTCDate() + 6);
    const last = end.toISOString().slice(0, 10);
    return start.replaceAll("-", ".") + " – " + (start.slice(0, 4) === last.slice(0, 4) ? last.slice(5) : last).replaceAll("-", ".");
  };
  const renderCrop = ([id, v]) => {
    const product = a.items.find((p) => p.id === current[id]);
    const name = product?.name || retired[id] || id;
    const remaining = a.inventoryRemaining[week][id];
    return cropRecord("crop-" + week + "-" + id, product, name, inventorySummary(v, remaining),
      form("cap", hidden("comp", id) + hidden("week", week) + hidden("expectedAllocation", allocationVersion(v)) +
        `<div class="inventory-balance"><span>브랜드몰 예약 가능</span> <strong data-stock-comp="${esc(id)}">${remaining}팩</strong><p class="stock-usage">${inventoryUsage(v)}</p></div>` +
        '<div class="fields two">' +
        [["주간 상한", "cap"], ["농가 확약", "confirmed"], ["브랜드몰 배분", "brand"],
         ["스마트스토어 배분", "smart"], ["안전 여유", "safety"]]
          .map(([label, key]) => num(label, key, v[key])).join("") +
        '</div><div class="allocation-conflicts" aria-live="polite"></div>',
        "주간 배분 저장"));
  };
  const rows = Object.entries(c.weeks[week]);
  const legacy = rows.filter(([id]) => !(id in current));
  return `<div class="inventory-tools"><label class="week-picker">편집할 주차<select id="capWeek">${Object.keys(c.weeks).sort().map((key) =>
    `<option value="${esc(key)}" ${key === week ? "selected" : ""}>${range(key)}</option>`).join("")}</select></label><button type="button" class="btn" data-inventory-refresh="${esc(week)}">재고 새로 조회</button><span class="stock-refresh-status" role="status"></span></div>
    ${fold("예약 수량 계산 기준", "<p>원물별로 한 주의 수확량을 배분합니다. 창립 예약 한도는 주간 상한과 농가 확약 중 작은 수량의 70%입니다. 채널 배분이나 안전 여유가 더 적은 수량만 허용하면 그 한도를 따릅니다. 혼합 상자는 구성 원물을 함께 차감합니다.</p><p>농가 발주는 주문별 마감 시각에 맞춰 별도로 모읍니다.</p>")}
    <record-browser aria-label="원물 목록">${rows.filter(([id]) => id in current).map(renderCrop).join("")}
    ${legacy.length ? fold("이전 판매 원물 " + legacy.length + "종", legacy.map(renderCrop).join("")) : ""}</record-browser>`;
}
function goods(a) {
  const c = a.config;
  const record = fold(
    "배치 선별 기록 편집",
    '<record-browser aria-label="배치 선별 목록">' + a.items
      .map((p) => {
        const n = c.notesBySku[p.id];
        return cropRecord("batch-" + p.id, p, p.name + " · " + n.batch, p.weight,
          form(
            "note",
            hidden("id", p.id) +
              input("현재 배치", "batch", "text", n.batch, "required") +
              input(
                "수확일 (선택)",
                "harvestDate",
                "date",
                n.harvestDate || "",
              ) +
              input("포장일 (선택)", "packDate", "date", n.packDate || "") +
              num("확인 수량", "checked", n.stats?.checked || 0, 1) +
              num("선택 수량", "selected", n.stats?.selected || 0, 0, 10000000, "checked") +
              input(
                "제외 기준",
                "excluded",
                "text",
                n.stats?.excluded || "",
                "required",
              ),
            "선별 기록 저장",
          ),
        );
      })
      .join("") + "</record-browser>",
  );
  const recall = fold(
    "문제 배치 판매 중단·회수 안내",
    form(
      "recall",
      select(
        "대상 상품",
        "id",
        a.recallItems.map((p) => [
          p.id,
          p.name + (p.archived ? " · 판매 종료" : ""),
        ]),
      ) +
        input(
          "대상 배치",
          "batch",
          "text",
          c.batch,
          'required list="knownBatches"',
        ) +
        '<datalist id="knownBatches">' +
        [
          ...new Set([
            ...Object.values(c.notesBySku).map((n) => n.batch),
            ...a.orders.flatMap((o) =>
              o.lines.flatMap((line) => [
                line.batch,
                ...(line.componentBatches || []),
              ]),
            ),
          ]),
        ]
          .map((batch) => '<option value="' + esc(batch) + '"></option>')
          .join("") +
        "</datalist>" +
        input("고객 주문에 남길 안내", "detail", "text", "", "required") +
        '<label class="check"><input type="checkbox" required> 해당 배치 및 구성품을 사용하는 현재 상품의 판매 중단을 확인합니다.</label>',
      "중단·회수 기록",
    ),
  );
  const proof = fold(
    "원산지·생산자 근거 등록",
    form(
      "farm-proof",
      select(
        "상품",
        "id",
        a.items.map((p) => [p.id, p.name]),
      ) +
        input("생산자명", "producer") +
        input("원산지", "origin") +
        '<label>농가 이야기 (선택)<textarea name="farmStory" maxlength="1000"></textarea></label>' +
        input("내부 증빙 참조", "reference") +
        '<label class="check"><input name="verified" type="checkbox"> 증빙과 공개 동의를 확인했습니다. 체크 해제 시 정보를 숨깁니다.</label>',
      "표시 상태 저장",
    ),
  );
  return (
    `<div class="goods-tools"><label>상품 찾기<input type="search" id="goods-search" value="${esc(db.goodsQuery || "")}" placeholder="상품명, SKU 또는 배치번호"></label><p id="goods-count" role="status">상품 ${a.items.length}개</p></div><record-browser aria-label="상품 목록" data-filter="goods-search" data-count="goods-count">` +
    a.items.map((p) => {
      const batch = c.notesBySku[p.id].batch;
      const summary = `<summary class="goods-summary"><span class="packing-thumb" aria-hidden="true">${p.photo ? productPhoto(p, { decorative: true }) : icon("box", 20)}</span>
        <span><b>${esc(p.name)}</b><small>${esc(p.weight)} · ${money(p.price)}</small><small>SKU ${esc(p.id)} · ${esc(batch)}</small></span>
        <span class="admin-status">${p.paused ? "판매 중단" : "예약 설정"}</span></summary>`;
      const body = reviewForm(p,a.reviews[p.id]) +
          "<p>SKU " +
            esc(p.id) +
            " · 구성 " +
            esc(
              Object.entries(p.parts)
                .map(([k, n]) => k + " × " + n)
                .join(" + "),
            ) +
            "</p>" +
            form(
              "sku",
              hidden("id", p.id) +
                '<div class="fields two">' +
                [
                  ["상품명", "name"],
                  ["중량", "weight"],
                  ["중량 편차", "tolerance"],
                  ["선별 기준", "criterion"],
                  ["보관 안내", "storage"],
                  ["섭취 방법", "serve"],
                  ["소진 분량 예시", "portion"],
                  ["손질 시간 예시", "prepTime"],
                  ["채널 옵션 코드", "map"],
                ]
                  .map(([l, k]) =>
                    input(
                      l,
                      k,
                      "text",
                      p[k],
                      k === "weight" && p.id === "tablebox"
                        ? "readonly"
                        : "required",
                    ),
                  )
                  .join("") +
                num("단가 (원)", "price", p.price, 1) +
                num("원물 원가", "cost", p.cost, 1) +
                num("주문당 상한", "limit", p.limit, 1) +
                (p.id === "tablebox"
                  ? Object.keys(db.catalog.components)
                      .map((k) =>
                        num(
                          (db.catalog.items.find(
                            (item) => item.id === db.catalog.components[k],
                          )?.name || k) + " 구성 팩 수",
                          "part_" + k,
                          p.parts[k] || 0, 0, 10,
                        ),
                      )
                      .join("")
                  : "") +
                "</div>",
              "상품 저장",
            ) + `<form class="sale-toggle" data-op="sku">${hidden("id", p.id)}${hidden("paused", p.paused ? "false" : "true")}
              <button type="submit" class="btn">${p.paused ? "예약 재개" : "판매 중단"}</button>${statusbox()}</form>`;
      return `<details data-goods="${esc([p.name, p.id, batch].join(" "))}" data-fold-key="sku-${esc(p.id)}">${summary}<div class="fold">${body}</div></details>`;
    }).join("") + "</record-browser>" + record + recall + proof
  );
}
function channelStatusChips(states) {
  return `<fieldset class="status-choices"><legend>채널 출고 상태</legend><div>${states.map((state, index) =>
    `<label><input type="radio" name="status" value="${esc(state)}" ${index === 0 ? "checked" : ""}><span>${esc(stageText(state))}</span></label>`).join("")}</div></fieldset>`;
}
function settings(a) {
  const c = a.config;
  return (
    form(
      "config",
      fieldGroup("예약 운영", [
        select("미리보기 브랜드", "theme", Object.entries(db.catalog.themes).map(([k, v]) => [k, v[0]]), c.theme),
        select("예약 대상 주차", "week", Object.keys(c.weeks), c.week),
        input("마감 시각", "cutoff", "time", c.cutoff, "required"),
        num("준비 영업일", "shipDays", c.shipDays, 0, 365),
        num("소진 안내까지 일수", "useDays", c.useDays ?? 7),
        input("응대 시간", "replyHours", "text", c.replyHours),
      ]) + fieldGroup("배송·환불", [
        num("배송비", "shipping", c.shipping),
        num("무료 배송 기준", "free", c.free),
        input("휴일 (YYYY-MM-DD, 쉼표 구분)", "holidays", "text", c.holidays.join(",")),
        input("제외 우편번호 앞자리 (쉼표 구분)", "blocked", "text", c.blocked.join(",")),
        num("건당 환불 승인 한도", "refundLimit", c.refundLimit),
        num("종료 후 수령 정보 보관일", "retention", c.retention, 0, 365),
      ]) + input("매장 공지", "notice", "text", c.notice),
      "운영 설정 저장",
    ) +
    fold(
      "두 번째 식탁 안내",
      form(
        "second-table",
        "<p>출시 알림 신청 " +
          a.alerts +
          "건. 선택 동의한 첫 구매 고객 중 소진 시점이 지난 주문에 안내를 기록합니다. 실제 발송은 별도 연동 전입니다.</p>",
        "모의 안내 준비",
      ) +
        "<dl>" +
        a.cohorts
          .map((v) =>
            pair(
              v.group,
              "안내 " +
                v.prepared +
                " · 재구매 " +
                v.used +
                " · 거부 " +
                v.optout,
            ),
          )
          .join("") +
        "</dl>",
    ) +
    fold(
      "보관 기간이 지난 수령 정보",
      form(
        "purge",
        '<p>보관 기한이 지난 종료 주문에서 이름·전화·주소·배송 메모를 지웁니다.</p><label class="check"><input type="checkbox" required> 삭제 범위를 확인했습니다.</label>',
        "기한 경과 정보 삭제",
      ),
    )
  );
}
function payouts(accounts) {
  const amounts = (label, shop, pg, metric) => `<tr data-payout-metric="${metric}"><th scope="row">${label}</th><td>${money(shop)}</td><td>${money(pg)}</td></tr>`;
  const table = rows => `<table><thead><tr><th scope="col">항목</th><th scope="col">운영 센터</th><th scope="col">가상 PG</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
  const stamp = value => esc(value.slice(0, 16).replace("T", " "));
  function cycleRow(brand, r) {
    const discrepancy = ["과소 입금", "초과 입금", "입금 지연", "입금 누락 확인"].includes(r.status);
    const action = discrepancy ? form("payout-correct", hidden("brand", brand) + hidden("cycle", r.id) +
      hidden("gap", r.pgOutstanding) + hidden("revision", r.revision), r.pgOutstanding < 0 ? money(-r.pgOutstanding) + " 초과 입금 회수" :
      money(r.pgOutstanding) + " 추가 입금 요청") : "";
    const receipts = r.transfers.map(t => `<li>${esc(t.reason)} · ${money(t.amount)} · ${stamp(t.posted)}<br><code>${esc(t.ref)}</code></li>`).join("");
    const disputed = r.status === "입금 거래 불일치" ? "<h5>운영 센터 수신 기록</h5><ul>" +
      r.receipts.map(t => `<li>${esc(t.ref)} · ${money(t.amount)} · ${stamp(t.posted)}</li>`).join("") + "</ul>" : "";
    return `<section class="payout-cycle" data-cycle="${r.id}"><h4>${r.id}회차 · <span data-cycle-status>${esc(r.status)}</span></h4>
      <p>마감 ${stamp(r.closed)} · 입금 예정 ${stamp(r.due)}</p>${table([
        amounts("마감액", r.shop, r.pg, "due"), amounts("입금액", r.cash, r.pgCash, "cash"),
        amounts("미정산 잔액", r.outstanding, r.pgOutstanding, "open")])}
      ${receipts ? "<ul>" + receipts + "</ul>" : "<p>입금 거래가 없습니다.</p>"}${disputed}${action}</section>`;
  }
  const brands = Object.entries(accounts).map(([brand, a]) => {
    const n = a.next;
    const close = n.count && n.matched ? form("payout-close", hidden("brand", brand) + hidden("revision", n.token), "현재 거래 " + n.count + "건 마감") : "";
    const issue = n.matched ? "" : "<p>주문 거래와 PG 명세가 다릅니다. 마감 전에 거래 내역을 확인해 주세요.</p>";
    const body = `<div class="pg-settlement">${table([amounts("마감 회차 미정산 잔액", a.outstanding, a.pgOutstanding, "outstanding"),
      amounts("다음 회차 정산 예정액", n.shop, n.pg, "next")])}
      <p>이번 회차 환불 조정 ${money(n.refunds)} · 이전 회차 이월 ${money(n.carryIn)}</p>
      ${n.carryOut ? "<p>다음 매출에서 차감할 금액 " + money(-n.carryOut) + "</p>" : ""}
      ${a.prior.length ? "<h4>별도 대조 주문</h4><ul>" + a.prior.map(i => `<li>${esc(i.order)} · 수기 입금 ${money(i.deposited)} · 잔액 ${i.outstanding === null ? "승인 시 요율 확인 필요" : money(i.outstanding)}</li>`).join("") + "</ul>" : ""}
      ${issue}${close}<h3>마감 회차별 입금</h3>
      ${a.cycles.map(r => cycleRow(brand, r)).join("") || "<p>아직 마감한 회차가 없습니다.</p>"}</div>`;
    return fold(db.catalog.themes[brand][0], body, false, "payout-" + brand);
  }).join("");
  return '<section><h3>브랜드별 정산 입금</h3><p>마감한 금액은 다음 날 낮 12시(한국 시간)에 가상 입금됩니다. 마감 뒤 환불은 다음 회차에서 차감합니다.</p>' +
    form("payout-sync", "", "입금 명세 동기화") + '<record-browser aria-label="정산 브랜드 목록">' + brands + '</record-browser></section>';
}
function kpis(a) {
  const labels = {
    raw: "원물",
    labor: "작업",
    packCost: "포장",
    freight: "운임",
    fee: "결제 수수료",
    reship: "재발송",
    waste: "폐기",
  };
  return (
    '<p>로컬 모의 주문 기준입니다. 방문은 30분 비활동 기준, 비회원 고객은 입력 연락처를 기준으로 묶습니다. 분모가 0이면 측정 대기로 표시합니다.</p><div class="metrics">' +
    a.metrics
      .map(
        (m) =>
          "<div><small>" +
          esc(m.name) +
          "</small><strong>" +
          (m.value === null
            ? "측정 대기"
            : Number(m.value).toLocaleString("ko-KR") + esc(m.unit)) +
          "</strong><span>" +
          esc(m.period) +
          " · 기준 수 " +
          m.den +
          "<br>목표 " +
          esc(m.target) +
          "</span></div>",
      )
      .join("") +
    '</div><h3>주문별 비용 대조</h3><record-browser aria-label="비용 대조 주문 목록">' +
    a.orders
      .map((o) =>
        fold(
          o.id + " · 기여이익 " + money(o.profit),
          "<dl>" +
            pair(
              "상품 / 배송비",
              money(o.subtotal) + " / " + money(o.shipping),
            ) +
            pair("환불", money(o.refunds.reduce((v, r) => v + r.amount, 0))) +
            "</dl>" + pgSettlement(o) +
            form(
              "costs",
              hidden("id", o.id) +
                '<div class="fields two">' +
                Object.entries(o.costs).filter(([k]) => k !== "fee" || o.paymentFeeBps == null)
                  .map(([k, v]) => num(labels[k], k, v))
                  .join("") +
                "</div>",
              "대조 결과 저장",
            ),
            false, "cost-" + o.id,
        ),
      )
      .join("") + "</record-browser>"
  );
}
export function admin(a) {
  return adminWorkspace(a.config.week, adminSection(a));
}
export function adminSection(a) {
  const t = db.adminTab;
  const sections = {
    "오늘 처리할 일": () => today(a),
    "고객 안내": () => deliveryDesk(a),
    주문: () =>
      input(
        "주문번호·배치 검색",
        "search",
        "search",
        db.search || "",
        'id="adminSearch" placeholder="주문번호 또는 배치 번호"',
      ) +
      '<record-browser id="orderlist" aria-label="주문 목록">' +
      orderList(a) +
      "</record-browser>",
    "마감 발주": () => cutoffDesk(a),
    "수확·재고": () => inventory(a),
    상품: () => saleMode(a)+goods(a),
    문의: () => a.inquiries.length ? '<record-browser aria-label="문의 목록">' +
      a.inquiries
        .map((r) =>
          fold(
            r.id +
              " · " +
              (r.productName ? r.productName + " · " : "") +
              (r.answer ? "답변 완료" : "접수"),
            "<p>" +
              esc(r.body) +
              "</p>" +
              form(
                "reply",
                hidden("id", r.id) +
                  input(
                    "고객에게 보일 답변",
                    "answer",
                    "text",
                    r.answer,
                    "required",
                  ),
                "답변 저장",
              ),
              false, "inquiry-" + r.id,
          ),
        )
        .join("") + "</record-browser>" :
      '<p class="notice">접수된 일반 문의가 없습니다. 주문 관련 요청은 주문 메뉴에서 확인할 수 있습니다.</p>',
    "정산·지표": () => payouts(a.payouts) + kpis(a)+"<p>CS 응답 지표는 평일 09–18시 기준으로 계산합니다. 고객에게 공지한 응대 시간은 운영 설정에서 확인하세요.</p>",
    "운영 설정": () => settings(a)+campaignSettings(a)+editablePolicies(a)+staffSettings(a),
    채널: () => channelHistory(a)+
      "<p>스마트스토어 수집 예시입니다. 동일한 외부 주문번호는 한 번만 반영합니다.</p>" +
      form(
        "import",
        fieldGroup("주문 정보", [
          input("채널 주문번호", "external", "text", "", "required"),
          select("채널 옵션", "map", a.items.map((p) => [p.map, p.map + " · " + p.name, p.limit])),
          num("수량", "qty", 1, 1, 10000000, "map"),
        ]) + fieldGroup("수령 정보", [
          input("예시 수령인", "name", "text", "시험 고객", "required"),
          input("예시 전화", "phone", "text", "01000000000", "required"),
          input("예시 우편번호", "zip", "text", "04524", "required"),
          input("예시 주소", "address", "text", "시험로 10 예시 주소", "required"),
        ]),
        "모의 주문 수집",
      ) +
      fold(
        "채널 상태 대조",
        form(
          "reconcile",
          input("대조할 채널 주문번호", "external", "text", "", "required") +
            channelStatusChips([
              "결제완료",
              "발주전달",
              "농가수신",
              "포장",
              "출고",
              "배송완료",
              "환불완료",
            ]) +
            input("채널 송장 (선택)", "tracking"),
          "상태 대조",
        ),
      ),
  };
  return adminHeading(t) + '<div class="admin-sheet">' + sections[t]() + "</div>";
}
export function orderList(a) {
  const term = (db.search || "").toLowerCase();
  return (
    a.orders
      .filter((o) =>
        [
          o.id,
          ...o.lines.flatMap((l) => [l.batch, ...(l.componentBatches || [])]),
        ].some((x) => x.toLowerCase().includes(term)),
      )
      .map((o) => oneOrder(o, a.config, a.items, a.ledgers[o.id]))
      .join("") ||
    '<div class="empty"><h3>표시할 주문이 없습니다</h3><p>모의 결제를 완료하면 여기서 발주·출고·정산을 확인할 수 있습니다.</p></div>'
  );
}
export function farm({ rows, batches }) {
  const legacy = rows
    .map((o) =>
      fold(
        o.ship + " · " + o.id,
        o.lines
          .map(
            ([n, q, b]) =>
              "<p>" + esc(n) + " × " + q + " · " + esc(b) + "</p>",
          )
          .join("") +
          "<p>" +
          esc(o.name) +
          " · " +
          esc(o.phone) +
          "<br>" +
          esc(o.address) +
          " · " +
          esc(o.memo) +
          "</p>" +
          (o.status === "발주전달"
            ? form("ack", hidden("id", o.id), "발주 수신 확인")
            : "수신 확인됨"),
      ),
    )
    .join("");
  const empty = '<div class="admin-sheet farm-empty"><h2>전달된 발주가 없습니다.</h2><p>운영 센터에서 마감 발주를 전달하면 여기에서 수신할 수 있습니다.</p></div>';
  return `<div class="farm-workbench">
    <div class="admin-pagehead"><h1>농가 발주서</h1><button class="btn" data-retry>최신 상태 확인</button></div>
    ${farmDocuments(batches)}${legacy ? `<section class="admin-sheet"><h2>개별 발주</h2><record-browser aria-label="개별 발주 목록">${legacy}</record-browser></section>` : ""}
    ${rows.length || batches.length ? "" : empty}
    </div>`;
}
