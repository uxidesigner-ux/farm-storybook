import { claimRecord, itemReturnForm } from "./returns.js";
import {
  db,
  api,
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
      (!ops && !join ? link("join", "회원 가입", "textlink") + " · "+link("recover/member","비밀번호 재설정","textlink") : ""),
  );
}
export function orders(rows) {
  const list = rows
    .map((o) => {
      const brand = o.brand || db.catalog.config.theme;
      const status = customerStage(o);
      const record = claimRecord(o);
      const refunded = o.refunds.reduce((sum, r) => sum + r.amount, 0);
      const difference =
        o.proposal?.state === "accepted" && !record
          ? `<small class="order-refund">누적 환불액 ${money(refunded)}</small>`
          : "";
      return `<a class="orderrow purchase-order" href="#order/${esc(o.id)}"><div class="order-band"><span>${esc(date(o.created))} · ${esc(o.id)}</span><b>${esc(status)}</b></div>${waybill(o.tracking)}${record || `${purchaseHeading(o.proposal?.state === "accepted" ? "대체 승인을 반영한 상품" : "주문 상품", o.lines, brand)}${o.lines.map((p) => purchaseLine(p, { brand, returned: o.returned?.[p.id] || 0 })).join("")}`}<div class="order-bottom"><div>${difference}<b>${refunded ? "남은 결제액" : "결제 금액"} ${money(o.total - refunded)}</b></div><span>주문 상세 ${icon("next", 16)}</span></div></a>`;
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
      link("recover/order","주문 조회 키를 잊으셨나요?","textlink") + " · " +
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
      waybill(o.tracking) + (o.carrier ? "<p>"+esc(o.carrier)+" · "+esc(o.handoff||"모의 인계")+"</p>" : "") +
      (o.carrier === "CJ대한통운" ? '<a class="textlink" rel="noopener noreferrer" target="_blank" href="https://www.cjlogistics.com/ko/tool/parcel/tracking?gnbInvcNo='+encodeURIComponent(o.tracking)+'">택배사에서 조회 (새 창)</a>' : "") +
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
      (key ? fold(
        "다른 기기에서 조회할 때",
        '주문번호와 조회 키를 함께 보관하세요.<p class="key">' +
          esc(key) +
          "</p>",
        complete && !db.catalog.signed,
      ) : "<p>같은 회원 계정으로 로그인하면 다른 기기에서도 주문을 확인할 수 있어요.</p>") +
      messages +
      "<dl>" +
      pair(
        "배송 상태",
        esc(shipmentStage(o)) +
          (o.tracking
            ?  " · 송장번호 " + esc(o.tracking)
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
      (!unresolved && o.status !== "환불완료" && o.proposal?.state !== "pending"
        ? fold(
            o.shipped ? "배송 문제 처리 요청" : "출고 전 주문 취소 요청",
            '<form id="claim"><p>' +
              (o.shipped ? "누락·오배송 등으로 주문 처리가 필요할 때 접수하세요. 운영자가 확인하는 동안 추가 반품 신청은 보류돼요." : "접수하면 출고 준비가 보류돼요. 취소와 환불 결과는 이 주문에서 확인할 수 있어요.") +
              '</p>' +
              select(
                "요청 사유",
                "reason",
                o.shipped
                  ? ["품질 불량", "오배송", "누락", "단순 변심", "배송 지연"]
                  : ["출고 전 취소", "배송 지연"],
              ) +
              '<label>요청 내용 (선택)<textarea name="detail"></textarea></label>' +
              submit(o.shipped ? "배송 문제 처리 요청" : "주문 취소 요청") +
              "</form>",
          )
        : "") +
      link("payment/"+o.id,"결제·환불 내역","textlink")+" · " +
      (o.policyVersion ? link("agreement/"+o.policyVersion,"구매 당시 약관·반품 조건","textlink")+" · " : "") +
      o.claims.flatMap(c => (c.collection || []).map(r => "<p>반품 "+esc(r.state)+" · "+esc(r.payer||"회수")+" 비용 "+money(r.cost)+" · "+esc(r.detail)+"</p>")).join("") +
      link("help/"+o.id, "이 주문에 대해 문의하기", "textlink") +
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
const historyReads = new WeakMap();
export async function refreshHelpHistory(container) {
  const request = Symbol();
  historyReads.set(container, request);
  container.setAttribute("aria-busy", "true");
  try {
    const { rows } = await api("inquiries");
    if (historyReads.get(container) !== request) return;
    container.innerHTML = rows.length ? rows.slice().reverse().map(q => {
      const excerpt = q.body.length > 32 ? q.body.slice(0, 32) + "…" : q.body;
      return fold((q.answer ? "답변 완료" : "답변 대기") + " · " + excerpt,
        `<small>접수번호 ${esc(q.id)}${q.order ? " · "+esc(q.order) : ""}${q.productName ? " · " + esc(q.productName) : ""}</small><p>${esc(q.body)}</p><p><b>답변</b> ${esc(q.answer || "확인 중이에요.")}</p>`);
    }).join("") : "<p>현재 이 브라우저에서 확인할 수 있는 문의가 없어요.</p>";
  } catch {
    if (historyReads.get(container) === request)
      container.innerHTML = '<p>문의 내역을 불러오지 못했어요.</p><button type="button" class="btn" data-help-history>문의 내역 다시 불러오기</button>';
  } finally {
    if (historyReads.get(container) === request) container.removeAttribute("aria-busy");
  }
}

export function help(orderId = "") {
  const c = db.catalog.config;
  const deliveryFee = !c.shipping || !c.free ? "배송비는 무료예요." :
    `상품 금액이 ${money(c.free)} 이상이면 무료이고, 미만이면 ${money(c.shipping)}이에요.`;
  return wrap("이용 안내",
    '<p class="lead">주문한 상품의 배송 상태를 확인하거나 대체 구성과 반품 수량을 선택할 수 있어요.</p>' +
    link("orders", "내 주문 조회하기", "btn primary") +
    '<div class="help-layout"><section class="help-faq"><h2>자주 묻는 질문</h2>' +
    (c.notice ? `<p class="notice">${esc(c.notice)}</p>` : "") +
    fold("언제 출고되나요?", `농가 발주 마감은 영업일 ${esc(c.cutoff)}(한국 시간)예요. 마감 시각부터 다음 영업일 마감에 포함돼요. 내 주문의 출고 예정일은 주문 상세에서 확인하세요. 도착일은 확정되지 않았어요.`, true) +
    fold("배송비와 송장번호는 어디서 확인하나요?", deliveryFee + " 결제 전 주문서에서 최종 배송비를 확인하세요. 송장번호는 등록 후 주문 상세에 표시돼요.") +
    fold("주문한 상품이 품절되면 어떻게 하나요?", "대체 제안이 오면 주문 상세에서 품목·수량·차액을 확인해 주세요. 원하는 구성을 승인하면 차액은 모의 환불하고, 승인 전에는 발주를 보류해요. 대체를 원하지 않으면 주문 전체 취소를 요청할 수 있어요.") +
    fold("출고 전에 주문을 취소할 수 있나요?", "주문 상세에서 취소를 요청하세요. 운영자가 처리하면 취소 수량과 환불액을 확인할 수 있어요.") +
    fold("받은 상품 중 일부만 반품할 수 있나요?", "배송 완료 후 주문 상세에서 ‘반품할 상품 선택’을 눌러 한 품목과 반품 수량을 고르세요. 최초 배송비는 유지돼요. 승인 전에는 예상 환불액을, 처리 후에는 실제 모의 환불액과 남은 결제액을 확인할 수 있어요.") +
    fold("받은 채소는 어떻게 보관하나요?", "잎채소와 열매채소는 보관법이 달라요. 상품 상세의 ‘손질·보관’에서 품목별 보관법을 확인하세요.") +
    '</section><section class="help-inquiry"><h2>문의 남기기</h2><p>답변 시간 ' + esc(c.replyHours) +
    ' · 일반 문의는 주문 상태에 영향을 주지 않아요.</p><form id="inquiry">' + (orderId ? '<p>주문번호 '+esc(orderId)+'</p><input type="hidden" name="order" value="'+esc(orderId)+'">' : "") + '<label for="help-detail">문의 내용</label><p id="help-hint">3~500자로 적어 주세요. 연락처나 주소는 입력하지 마세요.</p><textarea id="help-detail" name="detail" aria-describedby="help-hint" required minlength="3" maxlength="500"></textarea>' +
    submit("문의 접수") + '</form><h3>내 문의와 답변</h3><p>회원 문의는 로그인 후, 주문 문의는 해당 주문을 연결한 뒤 확인할 수 있어요.</p><div id="help-history" aria-live="polite">문의 내역을 불러오는 중이에요.</div></section></div>');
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
