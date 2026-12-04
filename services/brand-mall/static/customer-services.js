import { esc, fold, input, link, money, submit, wrap } from "./shared.js";
export function policyPage(p, section) {
  const fields = [
    ["seller", "판매자"],
    ["registration", "사업자 등록·신고 정보"],
    ["contact", "문의 연락처"],
    ["address", "사업장·반품 주소"],
  ];
  const info = p.seller
    ? "<dl>" +
      fields
        .map(
          ([k, label]) =>
            '<div class="pair"><dt>' +
            label +
            "</dt><dd>" +
            esc(p[k]) +
            "</dd></div>",
        )
        .join("") +
      "</dl>"
    : "<p>현재 모의 주문만 이용할 수 있어요. 주문 관련 문의는 이용 안내에서 접수해 주세요.</p>";
  return wrap(
    "판매자와 구매 조건",
    "<p>적용 문서 " +
      esc(p.version) +
      "</p>" +
      info +
      [
        ["terms", "구매 약관"],
        ["returns", "배송·반품 조건"],
        ["privacy", "개인정보 처리방침"],
      ]
        .map(([k, title]) =>
          fold(
            title,
            '<p class="policy-text">' + esc(p[k]) + "</p>",
            !section || section === k,
          ),
        )
        .join("") +
      link("help", "문의하기", "textlink"),
  );
}
export function paymentAmounts(order) {
  const refunded = (order.refunds || []).reduce((sum, entry) => sum + entry.amount, 0);
  const fields = [
    ["reference", "상점 거래번호", order.paymentRef || order.id],
    ["paid", "최초 결제", money(order.total)],
    ["refund", "누적 환불", money(refunded)],
    ["balance", "남은 결제액", money(order.total - refunded)],
  ];
  const pg = order.pgSandbox;
  if (pg) {
    fields.push(
      ["paymentKey", "PG 테스트 결제번호", pg.paymentKey],
      ["approvalKey", "PG 승인 거래번호", pg.approvalKey],
      ["transactionKey", "PG 최근 거래번호", pg.transactionKey],
      ["providerRefund", "PG 확인 환불액", money(order.total - pg.balance)],
      ["providerBalance", "PG 확인 잔액", money(pg.balance)],
    );
  }
  if (order.virtualPayment && !pg) {
    fields.push(
      ["paymentKey", "가상 PG 결제번호", order.virtualPayment.paymentKey],
      ["approvalKey", "가상 PG 승인 거래번호", order.virtualPayment.approvalKey],
      ["transactionKey", "가상 PG 최근 거래번호", order.virtualPayment.transactionKey],
    );
  }
  return '<dl class="payment-amounts">' + fields.map(([key, label, value]) =>
    '<div class="pair"><dt>' + label + '</dt><dd data-payment="' + key + '">' + esc(value) + '</dd></div>'
  ).join("") + '</dl>' + (pg && pg.balance !== order.total - refunded
    ? '<p role="status">상점 환불 내역이 변경되어 PG 잔액을 다시 대조해야 합니다.</p>' : "");
}

export function paymentRecord(order) {
  const refunds = order.refunds || [];
  const totalRefund = refunds.reduce((sum, row) => sum + row.amount, 0);
  const state = order.pgSandbox && order.pgSandbox.balance !== order.total - totalRefund
    ? "PG 환불 확인 중"
    : totalRefund === order.total
      ? "전액 환불"
      : totalRefund
        ? "부분 환불"
        : "승인";
  const lines = refunds
    .map(
      (r) =>
        "<li>" +
        esc(r.kind || "환불") +
        " · " +
        esc(r.time) +
        " · " +
        money(r.amount) +
        "</li>",
    )
    .join("");
  return wrap(
    order.pgSandbox ? "테스트 결제 대조 내역" : "모의 결제 내역",
    "<p>" +
      esc(order.id) +
      " · " +
      state +
      "</p>" + paymentAmounts(order) +
      (lines ? "<h2>환불 기록</h2><ul>" + lines + "</ul>" : "") +
      link("order/" + order.id, "주문 상세", "btn"),
  );
}

export function recover(member) {
  const kind = member ? "member" : "order";
  const field = () =>
    '<input type="hidden" name="kind" value="' +
    kind +
    '">' +
    input(
      member ? "가입 이메일" : "주문번호",
      "identity",
      member ? "email" : "text",
      "",
      "required",
    );
  return wrap(
    member ? "비밀번호 재설정" : "주문 조회 키 복구",
    "<p>접수 후 담당자가 " +
      (member ? "가입 이메일" : "구매자 이메일") +
      "과 소유 확인 근거를 대조합니다. 확인 코드는 한 번만 쓸 수 있어요.</p>" +
      '<form id="recoveryRequest">' +
      field() +
      submit("확인 코드 요청") +
      "</form>" +
      (!member ? '<p>구매자 이메일을 남기지 않았다면 주문한 상점과 주문 날짜를 적어 문의해 주세요. ' + link("help", "주문 조회 문의하기", "textlink") + "</p>" : "") +
      fold(
        "확인 코드 입력",
        '<form id="recoveryRedeem">' +
          field() +
          input(
            "확인 코드",
            "code",
            "password",
            "",
            "required autocomplete=one-time-code",
          ) +
          (member
            ? input(
                "새 비밀번호",
                "password",
                "password",
                "",
                "required minlength=8 autocomplete=new-password",
              )
            : "") +
          submit(member ? "비밀번호 변경" : "내 주문 열기") +
          "</form>",
      ) + (member ? link("help", "계정 복구 문의하기", "textlink") : ""),
  );
}
export function showSecret(result) {
  const d = document.createElement("dialog");
  d.innerHTML =
    '<h2>한 번만 표시되는 코드</h2><p></p><label>전달할 코드<input readonly></label><button type="button" class="btn">닫기</button>';
  d.querySelector("p").textContent =
    result.destination + "에게 확인된 경로로 직접 전달하세요.";
  d.querySelector("input").value = result.secret;
  d.querySelector("button").onclick = () => d.close();
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
  d.querySelector("input").select();
}
