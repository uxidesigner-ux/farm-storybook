import {
  db,
  esc,
  shipmentStage,
  fold,
  select,
  input,
  submit,
  money,
  link,
  saleUnit,
  packDescription,
  productPhoto,
  waybill,
} from "./shared.js";
const hidden = (k, v) => `<input type="hidden" name="${k}" value="${esc(v)}">`;
const brandName = (key) => db.catalog.themes[key]?.[0] || "브랜드몰";
export const cutoffTime = (value) => value.slice(0, 16).replace("T", " ");
const units = (p) =>
  esc(p.name) + " · " + esc(p.weight) + " × " + p.qty + saleUnit(p.id);
const stateName = {
  pending: "고객 선택 대기",
  accepted: "고객 승인 완료",
  declined: "거절 · 취소 요청",
  cancelled: "취소 요청으로 종료",
  replaced: "새 제안으로 교체",
};
export function proposalSummary(p) {
  if (!p) return "";
  const chosen = p.state === "accepted" ? p.options[p.selection] : null;
  return `<aside class="decisionstatus" tabindex="-1"><strong>${stateName[p.state]}</strong><p>${chosen ? "대체 승인 " + units(chosen) : units(p.source)}</p>${chosen ? `<small>기존 ${units(p.source)} · ${chosen.refund ? "차액 " + money(chosen.refund) + " 모의 환불" : "차액 없음"}</small>` : ""}</aside>`;
}
export function proposalEditor(o, items) {
  if (
    o.channel !== "brand" ||
    o.status !== "결제완료" ||
    o.hold ||
    o.farmPo ||
    o.refunds.some((r) => r.kind !== "대체 차액")
  )
    return "";
  const choices = [
    ["", "선택 안 함"],
    ...items
      .filter((p) => !p.paused)
      .map((p) => [
        p.id,
        p.name +
          " · " +
          p.weight +
          " / " +
          saleUnit(p.id) +
          " · " +
          money(p.price),
      ]),
  ];
  return fold(
    o.proposal?.state === "pending" ? "대체 제안 수정" : "대체 구성 제안",
    `<form class="adminform" data-op="propose">${hidden("id", o.id)}${hidden("revision", o.proposal ? o.proposal.id + "." + o.proposal.state : "")}${select(
      "바꿀 주문 상품",
      "source",
      o.lines.map((p) => [p.id, p.name + " × " + p.qty + saleUnit(p.id)]),
    )}${input("변경 사유", "reason", "text", "", "required maxlength=350")}<p>기존 상품 금액 이내의 후보를 최대 세 가지 제시하세요. 고객 승인 전에는 발주가 보류됩니다.</p>${[1, 2, 3].map((i) => `<div class="candidate">${select("후보 " + i, "candidate" + i, choices)}${input("대체 수량 " + i, "count" + i, "number", 1, 'min="1" max="99" step="1" required')}</div>`).join("")}${submit("고객에게 대체 제안")}</form>`,
  );
}
export function decisionBox(o) {
  const p = o.proposal;
  if (!p || p.state !== "pending") return proposalSummary(p);
  const options = p.options
    .map((v, i) => {
      const combined = o.lines.find((line) => line.id === v.id);
      const merged = combined
        ? `<small>기존 ${combined.qty}${saleUnit(v.id)}와 합쳐 총 ${combined.qty + v.qty}${saleUnit(v.id)} 수령</small>`
        : "";
      return `<label class="decisionoption"><input type="radio" name="choice" data-confirm-label="${esc(v.name)} ${v.qty}${saleUnit(v.id) === "팩" ? "팩으로" : "상자로"} 변경 승인" value="${i}" required ${o.hold ? "disabled" : ""}>${packThumb(v, o.brand)}<span class="option-copy"><b>${esc(v.name)} · ${v.qty}${saleUnit(v.id)}</b><span class="line-composition">${packDescription(v)}</span>${merged}<small>배치 ${esc(v.batch)}</small><strong>${money(v.price * v.qty)} · ${v.refund ? money(v.refund) + " 모의 환불" : "차액 없음"}</strong></span></label>`;
    })
    .join("");
  return `<section class="decisionbox"><h2>품절 상품 대신 받을 구성을 골라 주세요</h2><p>${esc(p.reason)}</p>${o.shipReview ? '<p class="notice">기존 출고일이 지났습니다. 운영자가 새 출고일을 확인한 뒤 발주합니다.</p>' : ""}<div class="original"><b>품절된 주문 상품</b><span>${units(p.source)} · ${money(p.source.qty * p.source.price)}</span></div><form id="proposalDecision">${hidden("id", o.id)}${hidden("proposal", p.id)}<fieldset><legend>대체 구성 또는 주문 취소</legend>${options}<label class="decisionoption"><input type="radio" name="choice" data-confirm-label="주문 전체 취소 요청" value="decline" required><span class="option-copy"><b>대체 없이 주문 전체 취소 요청</b><small>운영자가 확인 후 남은 결제액을 모의 환불합니다.</small></span></label></fieldset><p>받을 상품과 수량을 고른 뒤 승인해 주세요. 승인 전에는 농가에 발주하지 않아요. 배송비는 그대로예요.</p><button type="submit" class="btn primary" disabled>구성을 먼저 선택해 주세요</button><p class="feedback" role="status"></p></form></section>`;
}
function packThumb(p, brand) {
  if (!p.photo || !brand) return "";
  return `<span class="packing-thumb" aria-hidden="true">${productPhoto(p, { brand, decorative: true })}</span>`;
}
function lines(rows, brand) {
  return `<ul class="packlines">${rows
    .map((p) => {
      const id = p.sku,
        unit = saleUnit(id);
      const split = Object.entries(p.byBrand || {})
        .map(([k, n]) => esc(brandName(k)) + " " + n + unit)
        .join(" · ");
      return `<li>${packThumb({ ...p, id }, brand)}<div class="packing-copy"><b>${esc(p.name)}</b><span class="line-composition">${packDescription({ ...p, id })}</span><small>SKU ${esc(id)} · ${esc(p.weight)} · ${esc(p.batch)}${id === "tablebox" && p.componentBatches?.length ? " · 구성 배치 " + esc(p.componentBatches.join(" / ")) : ""}</small>${split ? `<span class="brand-split">${split}</span>` : ""}</div><strong>${p.qty}${unit}</strong></li>`;
    })
    .join("")}</ul>`;
}
const orderRows = (rows, openOrder = false) =>
  rows
    .map(
      (r) =>
        `<div class="packorder"><div class="packing-head"><b>${esc(brandName(r.brand))}</b><span>${esc(r.id)}</span></div><small>${esc(r.ship)} 출고 예정일${r.status ? " · " + esc(shipmentStage(r)) : ""}${r.hold ? " · 회수 보류" : ""}${r.substituted ? " · 대체 승인 반영" : ""}</small>${waybill(r.tracking)}${r.lines.length ? lines(r.lines, r.brand) : r.shippedLines?.length ? '<h4 class="sent-title">출고 구성</h4>' + lines(r.shippedLines, r.brand) : "<p>현재 포장할 수량이 없습니다.</p>"}${openOrder ? `<button class="textlink" data-view-order="${esc(r.id)}">현재 주문·배송 보기</button>` : ""}${r.recipient ? fold("수령 정보", `<p>${esc(r.recipient.name)} · ${esc(r.recipient.phone)}<br>${esc(r.recipient.zip)} ${esc(r.recipient.address)} ${esc(r.recipient.memo)}</p>`, false, "recipient-" + r.id) + link("farm-note/" + r.id, "동봉 노트 보기", "textlink") : ""}</div>`,
    )
    .join("");
function heldOrders(held) {
  if (!held.length) return "";
  const waiting = held.filter((o) =>
    o.reasons.includes("고객 선택 대기"),
  ).length;
  return fold(
    "발주 보류 " + held.length + "건 · 고객 선택 대기 " + waiting + "건",
    held
      .map(
        (o) =>
          `<div class="packorder"><span>${cutoffTime(o.cutoff)} 마감 · ${brandName(o.brand)} · ${esc(o.reasons.join(" / "))}</span> <button class="textlink" data-view-order="${esc(o.id)}">${esc(o.id)} 주문 열기</button></div>`,
      )
      .join(""),
    true,
  );
}
export function cutoffDesk(a) {
  return `${heldOrders(a.holds)}<h3 class="cutoff-label">발주 대기 <span>${a.cutoffs.reduce((n, g) => n + g.rows.length, 0)}건</span></h3><p class="cutoff-help">결제가 완료된 주문을 한국 시간 기준 마감별로 모읍니다. 고객 승인 대기·취소 요청·회수 중인 주문은 제외됩니다.</p>${a.cutoffs.map((g) => `<section class="podoc"><header><div><small>${g.closed ? "전달 가능" : "마감 전"}</small><h3>${cutoffTime(g.cutoff)} 마감</h3></div><b>${g.rows.length}건</b></header>${lines(g.lines)}${fold("주문별 구성과 출고일", orderRows(g.rows), false, "cutoff-" + g.cutoff)}${g.closed ? `<form class="adminform" data-op="issue-cutoff">${hidden("cutoff", g.cutoff)}${hidden("version", g.version)}${submit(g.rows.length + "건 일괄 발주 전달")}</form>` : "<p>마감 후 이 화면에서 전달할 수 있습니다.</p>"}</section>`).join("") || '<p class="cutoff-empty"><svg class="admin-icon" aria-hidden="true"><use href="/assets/admin-icons.svg#inbox"></use></svg>전달할 주문이 없습니다.</p>'}<h3 class="cutoff-label issued-label">전달한 발주서 <span>${a.farmPos.length}건</span></h3>${a.farmPos.map((p) => fold(p.id + " · " + cutoffTime(p.cutoff) + " · " + p.rows.length + "건", lines(p.lines) + orderRows(p.rows, true) + (p.acknowledgments.length ? "<p>농가 수신 기록 " + p.acknowledgments.reduce((n, a) => n + a.orders.length, 0) + "건</p>" : "<p>농가 수신 전</p>"))).join("") || "<p>아직 전달한 발주서가 없습니다.</p>"}`;
}
export function farmDocuments(docs) {
  return docs
    .map(
      (p) =>
        `<section class="podoc"><header><div><small>마감 ${cutoffTime(p.cutoff)} · 한국 시간</small><h2>${esc(p.id)}</h2></div><b>${p.rows.length}건</b></header><h3>현재 포장할 수량</h3>${p.currentLines.length ? lines(p.currentLines) : "<p>현재 포장할 수량이 없습니다.</p>"}${fold("주문별 포장·수령 정보", orderRows(p.rows), false, "packing-" + p.id)}${fold("전달 시 원본 수량", lines(p.lines), false, "original-" + p.id)}${p.waiting.length && db.catalog.role === "farm" ? `<form class="adminform" data-op="ack-cutoff">${hidden("po", p.id)}${hidden("version", p.version)}${submit(p.waiting.length + "건 일괄 수신 확인")}</form>` : "<p class='notice'>수신 대기 " + p.waiting.length + "건</p>"}${p.acknowledgments.map((a) => `<p>농가 수신 완료 · ${a.orders.length}건 · ${cutoffTime(a.time)}</p>`).join("")}</section>`,
    )
    .join("");
}
