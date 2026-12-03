import {
  esc,
  input,
  money,
  saleUnit,
  select,
  submit,
  fold,
  productPhoto,
} from "./shared.js";

function returnReceipt(order) {
  const claim = [...order.claims].reverse().find(c => c.itemReturn &&
    (!c.resolved || (c.id && order.refunds.some(r => r.claimId === c.id))));
  const selected = claim?.itemReturn;
  if (!selected) return "";
  const product = order.lines.find(p => p.id === selected.sku);
  if (!product) return "";
  const installments = claim.id ? order.refunds.filter(r => r.claimId === claim.id) : [];
  const issued = installments.reduce((sum, r) => sum + r.amount, 0);
  if (claim.resolved && !issued) return "";
  const amount = claim.resolved ? issued : Math.max(0, selected.amount - issued);
  const label = claim.resolved ? (claim === order.claims.at(-1) ? "이번 반품 환불액" : "최근 반품 환불액") : issued ? "남은 환불 예정액" : "이번 반품 예상 환불액";
  const approved = order.proposal?.state === "accepted"
    && order.proposal.options[order.proposal.selection]?.id === product.id;
  const partial = !claim.resolved && issued > 0
    ? `<small class="return-paid">신청액 ${money(selected.amount)} 중 ${money(issued)} 환불 완료</small>` : "";
  return `<div class="return-receipt"><div><small>${approved ? "대체 승인 품목" : "반품 품목"}</small><strong>${esc(product.name)} · ${selected.qty}${saleUnit(product.id)}</strong></div>
    <div><small>${label} · 모의 환불</small><strong data-return-amount>${money(amount)}</strong></div>${partial}</div>`;
}

export function claimRecord(o) {
  const s = o.settlement,
    active = o.claims.find((c) => !c.resolved);
  if (!s || (!o.claims.length && !s.unknown)) return "";
  const anyReturn = s.lines.some((p) => p.returned);
  const cancelled = s.lines.some((p) => p.cancelled);
  const declined = ["declined", "cancelled"].includes(o.proposal?.state);
  let title = active ? "요청 접수" : "처리 내역";
  if (active?.itemReturn) title = "상품 반품 접수";
  else if (active && declined) title = "전체 취소 접수";
  else if (!active && cancelled && !o.shipped && !s.balance)
    title = "전체 취소 완료";
  else if (!active && anyReturn)
    title = s.lines.every((p) => p.kept === 0)
      ? "상품 반품 완료"
      : "부분 반품 완료";
  else if (!active && cancelled) title = "부분 취소 완료";
  else if (!active && s.refunded) title = "환불 처리 내역";
  const receipt = returnReceipt(o);
  const substitutionRefund = o.refunds.filter(r => r.kind === "대체 차액").reduce((sum, r) => sum + r.amount, 0);
  const rows = s.lines
    .map((p, i) => {
      const unit = saleUnit(p.id),
        picture = productPhoto(o.lines[i], {
          brand: o.brand,
          decorative: true,
        });
      const cells = ["requested", "cancelled", "returned", "kept"]
        .map(
          (k) =>
            `<td data-count="${k}">${s.unknown && ["returned", "kept"].includes(k) ? "미기록" : p[k] + unit}</td>`,
        )
        .join("");
      return `<tr data-claim-line="${esc(p.id)}"><th scope="row"><span class="claim-product"><span class="claim-photo">${picture}</span><span>${esc(p.name)}<small>주문 ${p.ordered}${unit}</small></span></span></th>${cells}</tr>`;
    })
    .join("");
  return `<section class="claim-record" tabindex="-1" aria-label="취소·반품 정산"><header><h3>${title}</h3><small>${esc(o.id)}</small></header>${receipt}<table aria-label="품목별 신청 및 확정 수량"><thead><tr><th scope="col">주문 상품</th><th scope="col">신청 중</th><th scope="col">취소</th><th scope="col">반품</th><th scope="col">남음</th></tr></thead><tbody>${rows}</tbody></table>${s.unknown ? "<p>이전 환불의 품목별 반품 수량은 기록되지 않았습니다.</p>" : ""}<dl><div><dt>최초 결제액</dt><dd data-money="paid">${money(s.paid)}</dd></div>${receipt && substitutionRefund ? `<div><dt>대체 시 환불한 차액</dt><dd>${money(substitutionRefund)}</dd></div>` : ""}<div><dt>누적 환불액</dt><dd data-money="refunded">${money(s.refunded)}</dd></div><div><dt>남은 결제액</dt><dd data-money="balance">${money(s.balance)}</dd></div></dl>${active && declined ? `<p>취소 처리가 끝나면 남은 결제액 ${money(s.balance)}을 모의 환불합니다.</p>` : ""}</section>`;
}

function returnQuote(settlement, price, qty) {
  const amount = Math.min(settlement.refundableGoods, price * qty);
  return `<strong>예상 환불액 ${money(amount)}</strong><span>환불 후 남은 결제액 ${money(settlement.balance - amount)}</span>`;
}

export function itemReturnForm(o) {
  const s = o.settlement;
  if (
    o.status !== "배송완료" ||
    !s.refundableGoods ||
    s.unknown ||
    o.claims.some((c) => !c.resolved)
  )
    return "";
  const options = s.lines.filter((p) => p.kept > 0);
  if (!options.length) return "";
  const first = options[0],
    price = o.lines.find((p) => p.id === first.id).price;
  return fold(
    "상품 반품 신청",
    `<form id="itemReturn" class="item-return"><p>반품할 상품 한 가지와 수량을 선택해 주세요.</p>${select(
      "반품할 상품",
      "sku",
      options.map((p) => [
        p.id,
        p.name + " · 반품 가능 " + p.kept + saleUnit(p.id),
      ]),
    )}${input("반품 수량", "quantity", "number", 1, `min="1" max="${first.kept}" step="1" required`)}${select("반품 사유", "reason", ["품질 불량", "오배송", "단순 변심"])}<label>요청 내용 (선택)<textarea name="detail" maxlength="500"></textarea></label><output aria-live="polite">${returnQuote(s, price, 1)}</output><small>최초 배송비는 유지됩니다. 운영자가 확인하면 선택한 상품 금액을 남은 상품 결제액 범위에서 모의 환불합니다.</small>${submit("선택한 상품 반품 신청")}</form>`,
  );
}

export function updateReturnQuote(form, o, reset) {
  const p = o.settlement.lines.find(
    (line) => line.id === form.elements.sku.value,
  );
  const field = form.elements.quantity;
  field.max = p.kept;
  if (reset) field.value = 1;
  const price = o.lines.find((line) => line.id === p.id).price;
  const output = form.querySelector("output");
  if (field.validity.valid)
    output.innerHTML = returnQuote(o.settlement, price, field.valueAsNumber);
  else
    output.textContent = "1~" + p.kept + saleUnit(p.id) + " 사이의 수량을 입력해 주세요.";
}
