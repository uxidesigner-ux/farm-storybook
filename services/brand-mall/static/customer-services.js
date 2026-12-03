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
export function paymentRecord(order) {
  const refunds = order.refunds || [];
  const totalRefund = refunds.reduce((sum, row) => sum + row.amount, 0);
  const state =
    totalRefund === order.total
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
    "모의 결제 내역",
    "<p>" +
      esc(order.id) +
      " · " +
      state +
      "</p><dl>" +
      [
        ["거래 참조", order.paymentRef || order.id],
        ["최초 결제", money(order.total)],
        ["누적 환불", money(totalRefund)],
        ["남은 결제액", money(order.total - totalRefund)],
      ]
        .map(
          ([k, v]) =>
            '<div class="pair"><dt>' + k + "</dt><dd>" + esc(v) + "</dd></div>",
        )
        .join("") +
      "</dl>" +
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
      ) +
      link("help", "구매자 이메일을 남기지 않으셨나요? 문의하기", "textlink"),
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
