import { claimRecord, itemReturnForm } from "./returns.js";
import {
  db,
  esc,
  customerStage,
  shipmentStage,
  stageText,
  money,
  date,
  icon,
  link,
  input,
  select,
  submit,
  pair,
  fold,
  wrap,
  purchaseLine,
  purchaseHeading,
  waybill,
} from "./shared.js";
import { packedNote, flowSteps } from "./storefront.js";
import { decisionBox, cutoffTime } from "./fulfillment.js";
export function auth(mode = "login") {
  const ops = ["admin", "farm"].includes(mode),
    join = mode === "join";
  return wrap(
    ops
      ? mode === "farm"
        ? "농가 발주서"
        : "운영자 로그인"
      : join
        ? "회원 가입"
        : "회원 로그인",
    '<form id="auth" data-mode="' +
      (mode === "admin" ? "operator" : mode) +
      '">' +
      (ops
        ? "<p>로컬 실행 시 발급된 " +
          (mode === "farm" ? "농가" : "운영") +
          " 키를 입력하세요.</p>"
        : input(
            "이메일",
            "email",
            "email",
            "",
            'required autocomplete="username"',
          )) +
      input(
        ops ? "접근 키" : "비밀번호 (8자 이상)",
        "password",
        "password",
        "",
        'required autocomplete="' +
          (join ? "new-password" : "current-password") +
          '"',
      ) +
      submit(join ? "가입하고 계속하기" : "로그인") +
      "</form>" +
      (!ops && !join ? link("join", "회원 가입", "textlink") : ""),
  );
}
export function orders(rows) {
  const list = rows
    .map((o) => {
      const brand = o.brand || db.catalog.config.theme;
      const status = customerStage(o);
      const record = claimRecord(o);
      const refunded = o.refunds.reduce((sum, r) => sum + r.amount, 0);
      return `<a class="orderrow purchase-order" href="#order/${esc(o.id)}"><div class="order-band"><span>${esc(date(o.created))} · ${esc(o.id)}</span><b>${esc(status)}</b></div>${waybill(o.tracking)}${record || `${purchaseHeading(o.proposal?.state === "accepted" ? "대체 승인을 반영한 상품" : "주문 상품", o.lines, brand)}${o.lines.map((p) => purchaseLine(p, { brand, returned: o.returned?.[p.id] || 0 })).join("")}`}<div class="order-bottom"><b>${refunded ? "남은 결제액" : "결제 금액"} ${money(o.total - refunded)}</b><span>주문 상세 ${icon("next", 16)}</span></div></a>`;
    })
    .join("");
  return wrap(
    "주문 조회",
    (list ||
      '<p class="notice">아직 이 브라우저에 연결된 주문이 없어요. 주문번호와 조회 키가 있으면 아래에서 주문을 찾을 수 있어요.</p>') +
      fold(
        "비회원 주문 찾기",
        '<form id="lookup">' +
          input("주문번호", "id", "text", "", 'required placeholder="GB-…"') +
          input("주문 조회 키", "lookup", "password", "", "required") +
          submit("내 주문 찾기") +
          "</form>",
        !rows.length,
      ) +
      (db.catalog.signed
        ? '<button class="textlink" data-logout>로그아웃</button>'
        : link("login", "회원 로그인", "textlink")),
  );
}
export function order(o, key, complete = false) {
  const returnForm = itemReturnForm(o);
  const unresolved = o.claims.some((a) => !a.resolved);
  const timeline = o.history
    .map(
      ([v, t, a]) =>
        "<li><b>" +
        esc(stageText(v)) +
        "</b><span>" +
        esc(t.slice(0, 16).replace("T", " ")) +
        " · " +
        esc(a) +
        "</span></li>",
    )
    .join("");
  const shipCaption =
    o.status === "환불완료"
      ? "환불 완료"
      : o.status === "취소요청"
        ? "취소 처리 중"
        : o.status === "재발송"
          ? "재발송 출고"
          : o.delivered
            ? "배송 완료"
            : o.shipped
              ? "출고 완료"
              : o.shipReview
                ? "출고일 재확인 중"
                : date(o.ship) + " 출고 예정";
  const brand = o.brand || db.catalog.config.theme;
  const rows =
    '<section class="receipt-products">' +
    purchaseHeading(
      o.claims.length
        ? "취소·반품 처리 전 주문 구성"
        : o.proposal?.state === "accepted"
          ? "대체 승인을 반영한 상품"
          : "주문 상품",
      o.lines,
      brand,
    ) +
    o.lines
      .map((p) =>
        purchaseLine(p, {
          brand,
          variant: "summaryrow",
          returned: o.settlement.unknown
            ? 0
            : p.qty - o.settlement.lines.find((line) => line.id === p.id).kept,
        }),
      )
      .join("") +
    "</section>";
  const diary = o.delivered
    ? [3, 7]
        .map((day) => {
          const due = new Date(Date.parse(o.delivered) + day * 86400000);
          const row = o.diary?.[String(day)];
          return fold(
            "도착 " + day + "일 사용 기록 · " + date(due.toISOString()),
            row
              ? esc(row.body)
              : Date.now() >= due.getTime()
                ? '<form id="diary" data-day="' +
                  day +
                  '"><label>먹은 양과 남은 상태<textarea name="detail" required></textarea></label>' +
                  submit("사용 기록 저장") +
                  "</form>"
                : "기록일이 되면 이 주문에서 작성할 수 있습니다.",
          );
        })
        .join("")
    : "";
  const messages = (o.messages || [])
    .map((m) => '<p class="notice">' + esc(m) + "</p>")
    .join("");
  return wrap(
    complete ? "모의 주문이 완료되었습니다" : "주문 상세",
    (complete ? flowSteps(2) : "") +
      `<div class="purchase-record"><div class="receipt"><div><small>${esc(db.catalog.themes[brand]?.[0] || "")} · ${esc(customerStage(o))}</small><h2>${esc(o.id)}</h2></div><div class="receipt-amount"><b>${money(o.total - o.refunds.reduce((sum, r) => sum + r.amount, 0))}</b><small>${esc(shipCaption)}</small></div></div>` +
      waybill(o.tracking) +
      (["pending", "accepted"].includes(o.proposal?.state)
        ? decisionBox(o)
        : "") +
      (o.farmPo && o.cutoffAt
        ? `<p class="po-reference">농가 발주서 ${esc(o.farmPo)} · ${esc(cutoffTime(o.cutoffAt))} 마감</p>`
        : "") +
      (returnForm
        ? '<button class="btn" data-open-return>반품할 상품 선택</button>'
        : "") +
      claimRecord(o) +
      rows +
      (complete
        ? '<div class="receipt-next">' +
          link("order/" + o.id, "주문·배송 조회", "btn primary") +
          "</div>"
        : "") +
      "</div>" +
      (["pending", "accepted"].includes(o.proposal?.state)
        ? ""
        : decisionBox(o)) +
      fold(
        "다른 기기에서 조회할 때",
        '주문번호와 조회 키를 함께 보관하세요.<p class="key">' +
          esc(key) +
          "</p>",
        complete && !db.catalog.signed,
      ) +
      messages +
      "<dl>" +
      pair(
        "배송 상태",
        esc(shipmentStage(o)) +
          (o.tracking
            ? " · 모의 송장번호 " + esc(o.tracking)
            : " · 송장 등록 전"),
      ) +
      pair("판매 상점", esc(db.catalog.themes[o.brand]?.[0] || "")) +
      pair("주문 당시 상품 합계", money(o.subtotal)) +
      pair("배송비", money(o.shipping)) +
      (o.benefit ? pair("배송 혜택", "−" + money(o.benefit)) : "") +
      pair("결제 금액", money(o.total)) +
      (o.refunds.length
        ? pair(
            "누적 환불",
            money(o.refunds.reduce((sum, r) => sum + r.amount, 0)),
          ) +
          pair(
            "남은 결제액",
            money(o.total - o.refunds.reduce((sum, r) => sum + r.amount, 0)),
          )
        : "") +
      "</dl>" +
      (o.tracking
        ? fold(
            "모의 배송 조회",
            "<p>송장 " +
              esc(o.tracking) +
              '</p><ul class="timeline">' +
              o.history
                .filter(([v]) => ["출고", "배송완료", "재발송"].includes(v))
                .map(
                  ([v, t]) =>
                    "<li><b>" +
                    esc(stageText(v)) +
                    "</b><span>" +
                    esc(t.slice(0, 16).replace("T", " ")) +
                    "</span></li>",
                )
                .join("") +
              '</ul><p class="sample">로컬 출고 기록 기준 · 택배사 실조회 연동 전</p>',
          )
        : "") +
      fold(
        "처리 이력과 수령 정보",
        '<ul class="timeline">' +
          timeline +
          "</ul><p>" +
          esc(o.name) +
          " · " +
          esc(o.zip) +
          " " +
          esc(o.address) +
          "</p>",
      ) +
      fold(
        "동봉 선별 노트",
        o.proposal?.state === "pending"
          ? '<p class="notice">대체 구성을 승인하면 이곳에서 동봉할 품목과 수량을 확인할 수 있어요.</p>'
          : packedNote(o.noteLines, brand, o),
      ) +
      (o.status === "배송완료" && !o.arrived
        ? '<button data-orderact="arrive" class="btn">도착 확인</button>'
        : "") +
      (o.delivered && !o.reviews.length
        ? fold(
            "첫 상자 사용 기록 남기기",
            '<form id="review">' +
              select(
                "기록할 상품",
                "sku",
                o.lines.map((p) => [p.id, p.name]),
              ) +
              '<label>사용 경험<textarea name="detail" required minlength="2"></textarea></label><p>좋았던 점과 아쉬웠던 점을 자유롭게 적어 주세요. 제공되는 대가는 없습니다.</p><label class="check"><input name="share" type="checkbox"> [선택] 운영 검토 후 상품 상세에 익명으로 공개합니다.</label>' +
              submit("사용 기록 저장") +
              "</form>",
          )
        : "") +
      o.reviews
        .map((r) => '<p class="notice">내 사용 기록 · ' + esc(r.body) + "</p>")
        .join("") +
      (o.claims.length
        ? fold(
            "문의 처리 이력",
            o.claims
              .map(
                (a) =>
                  "<p>" +
                  esc(a.reason) +
                  " · " +
                  (a.resolved ? "처리 완료" : "접수됨") +
                  "<br>" +
                  esc(a.detail) +
                  "</p>",
              )
              .join(""),
            unresolved,
          )
        : "") +
      returnForm +
      (!unresolved && o.status !== "환불완료"
        ? fold(
            o.delivered ? "품질·배송 문의" : "취소·반품·품질 문의",
            '<form id="claim">' +
              select(
                "요청 사유",
                "reason",
                o.shipped
                  ? ["품질 불량", "오배송", "누락", "단순 변심", "배송 지연"]
                  : ["출고 전 취소", "구성 변경 거절", "배송 지연"],
              ) +
              '<label>요청 내용 (선택)<textarea name="detail"></textarea></label>' +
              submit("요청 접수") +
              "</form>",
          )
        : "") +
      diary +
      (o.marketing
        ? '<button class="textlink" data-orderact="unsubscribe">두 번째 식탁 안내 수신 거부</button>'
        : "") +
      (o.offer && o.marketing
        ? '<p class="notice">' +
          esc(o.offer.group) +
          " · 배송 혜택 최대 " +
          money(o.offer.limit) +
          "</p>"
        : "") +
      '<div class="actionrow"><button data-rebuy class="btn primary">같은 구성 다시 담기</button>' +
      link("orders", "주문 목록", "btn") +
      "</div>",
    "orders",
    "주문 조회",
  );
}
export function help(rows) {
  return wrap(
    "이용 안내",
    '<p class="lead">주문부터 상자를 받는 날까지.</p><div class="help-layout"><section class="help-faq"><h2>자주 묻는 질문</h2><p class="notice">' +
      esc(db.catalog.config.notice) +
      "</p>" +
      fold(
        "언제 출고되나요?",
        "각 상품과 주문서의 예상 출고일을 확인하세요. 도착 시점은 출고 후 택배 이동에 따라 달라집니다. 마감 시각은 영업일 " +
          esc(db.catalog.config.cutoff) +
          "입니다.",
        true,
      ) +
      fold(
        "받은 채소는 어떻게 보관하나요?",
        "상자를 열어 눌림이나 물기를 확인한 뒤 상품 상세의 보관법을 따라 주세요. 주문 상세에서도 같은 선별 노트를 읽을 수 있습니다.",
      ) +
      fold(
        "구성이 달라지거나 품질에 문제가 있으면요?",
        "임의로 대체 발송하지 않습니다. 주문 조회에서 품질·누락·오배송을 접수하거나 변경 거절과 환불을 요청하세요.",
      ) +
      '</section><section class="help-inquiry"><h2>문의 남기기</h2><p>응대 시간 ' +
      esc(db.catalog.config.replyHours) +
      ' · 답변은 이 화면에서 확인하세요.</p><form id="inquiry"><label>문의 내용<textarea name="detail" required minlength="3" maxlength="500" placeholder="개인정보는 적지 마세요."></textarea></label>' +
      submit("문의 접수") +
      "</form>" +
      rows
        .map((a) =>
          fold(
            a.id +
              " · " +
              (a.productName ? a.productName + " · " : "") +
              (a.answer ? "답변 완료" : "접수"),
            "<p>" +
              esc(a.body) +
              "</p><b>" +
              esc(a.answer || "답변을 기다리고 있습니다.") +
              "</b>",
          ),
        )
        .join("") +
      "</section></div>",
  );
}
export function alertPage() {
  return wrap(
    "출시 알림 신청",
    '<p class="lead">첫 상자의 구성이 정해지면<br>이메일로 안내받으세요.</p><p class="notice">로컬 모의 신청입니다. 실제 안내 발송은 준비 중입니다.</p><form id="alert">' +
      input("이메일", "email", "email", "", 'required autocomplete="email"') +
      '<label class="check"><input name="agree" type="checkbox" required> [필수] 출시 안내 1회를 위한 이메일 이용에 동의합니다.</label><label class="check"><input name="marketing" type="checkbox"> [선택] 후속 수확 소식 수신에 동의합니다.</label>' +
      submit("출시 알림 신청") +
      "</form>",
  );
}
