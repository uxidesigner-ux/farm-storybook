import { db, esc, fold, input, money, select, submit } from "./shared.js";

const hidden = (name, value) =>
  '<input type="hidden" name="' + name + '" value="' + esc(value) + '">';
const required = (label, name, value = "") =>
  input(label, name, "text", value, "required");
const amount = (label, name, value = 0) =>
  input(label, name, "number", value, 'min="0" step="1" required');
const confirm = (label) =>
  '<label class="check"><input type="checkbox" name="confirmed" value="yes" required>' +
  label +
  "</label>";
const form = (op, body, action) =>
  '<form class="adminform" data-op="' +
  op +
  '">' +
  body +
  submit(action) +
  "</form>";
const timestamp = (value) =>
  new Date(value).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour12: false,
  });
const goOrder = (o) =>
  '<button type="button" class="btn" data-view-order="' +
  esc(o.id) +
  '">' +
  esc(o.id) +
  " 상세</button>";

export function today(a) {
  const tasks = [];
  const localDay = a.asOf.slice(0, 10);
  for (const o of a.orders) {
    const reasons = [];
    if (o.proposal?.state === "pending") reasons.push("대체 구성 응답 대기");
    if (
      o.packingHold ||
      (o.hold &&
        !["회수 완료", "폐기 확인", "취소·환불 확인"].includes(
          o.recallOutcome?.state,
        ))
    )
      reasons.push("포장·회수 보류");
    if (o.status === "발주전달") reasons.push("농가 수신 대기");
    if (
      ["결제완료", "발주전달", "농가수신", "포장"].includes(o.status) &&
      o.ship <= localDay
    )
      reasons.push(o.ship === localDay ? "오늘 출고 예정" : "출고 예정일 경과");
    if (o.claims.some((c) => !c.resolved))
      reasons.push("취소·반품 등 고객 요청");
    const l = a.ledgers[o.id];
    if (
      l &&
      [
        l.depositDiff,
        l.feeDiff,
        l.freightDiff,
        l.farmCostDiff,
        l.farmDiff,
      ].some(Boolean)
    )
      reasons.push("정산 차이");
    if (reasons.length)
      tasks.push(
        "<li><div><strong>" +
          esc(reasons.join(" · ")) +
          "</strong><p>" +
          esc(db.catalog.themes[o.brand]?.[0] || o.brand) +
          " · 예정 출고일 " +
          esc(o.ship) +
          "</p></div>" +
          goOrder(o) +
          "</li>",
      );
  }
  const jump = (label, tab, key) =>
    tasks.push(
      "<li><strong>" +
        esc(label) +
        '</strong><button type="button" class="btn" data-desk-tab="' +
        tab +
        '" data-record="' +
        esc(key) +
        '">처리하기</button></li>',
    );
  a.cutoffs
    .filter((g) => g.closed)
    .forEach((g) =>
      jump(
        "마감 발주 전달 · " + timestamp(g.cutoff),
        "마감 발주",
        "doc-" + g.cutoff,
      ),
    );
  a.inquiries
    .filter((r) => !r.answer)
    .forEach((r) => jump("답변 대기 · " + r.id, "문의", "inquiry-" + r.id));
  a.notices
    .filter((r) => ["전달 대기", "전달 실패"].includes(r.state))
    .forEach((r) =>
      jump(
        r.state + " · " + r.event + " · " + r.order,
        "고객 안내",
        "notice-" + r.id,
      ),
    );
  a.recoveries
    .filter((r) => r.state === "접수")
    .forEach((r) =>
      jump("복구 접수 · " + r.identity, "고객 안내", "recovery-" + r.id),
    );
  a.checks
    .filter((r) => !r.same)
    .forEach((r) =>
      jump("채널 주문 대조 · " + r.id, "채널", "channel-" + r.id),
    );
  return (
    '<p class="lead">확인할 업무 ' +
    tasks.length +
    "건</p>" +
    (tasks.length
      ? '<ul class="work-queue">' + tasks.join("") + "</ul>"
      : '<p class="notice">현재 처리할 업무가 없습니다.</p>')
  );
}

export function deliveryDesk(a) {
  const recovery = a.recoveries
    .map((r) =>
      fold(
        r.identity + " · " + r.state,
        "<p>등록된 구매자·가입 연락처 " +
          esc(r.contact) +
          " · 만료 " +
          esc(timestamp(r.until * 1000)) +
          "</p>" +
          (r.state === "접수"
            ? form(
                "recovery-issue",
                hidden("id", r.id) +
                  required("소유 확인 근거 (개인정보 제외)", "reference") +
                  confirm("구매자 또는 계정 소유를 확인했습니다"),
                "확인 코드 발급",
              )
            : "<p>발급한 코드의 입력을 기다리고 있습니다.</p>"),
        false,
        "recovery-" + r.id,
      ),
    )
    .join("");
  const notices = [...a.notices]
    .reverse()
    .map((r) =>
      fold(
        r.state + " · " + r.order + " · " + r.event,
        "<p>" +
          esc(timestamp(r.time)) +
          " · " +
          esc(r.brand) +
          "</p>" +
          ("<p>구매자 연락처 · " +
            esc(
              a.orders.find((o) => o.id === r.order)?.buyerContact || "미등록",
            ) +
            "</p>") +
          goOrder({ id: r.order }) +
          r.log
            .map(
              ([t, actor, state, note]) =>
                "<p>" +
                esc(
                  timestamp(t) + " · " + actor + " · " + state + " · " + note,
                ) +
                "</p>",
            )
            .join("") +
          form(
            "notice-state",
            hidden("id", r.id) +
              hidden("previous", r.state) +
              select("처리 결과", "state", [
                "전달 확인",
                "전달 실패",
                "전달 대기",
              ]) +
              required("사용한 전달 수단과 결과 근거", "detail"),
            "전달 기록 저장",
          ),
        false,
        "notice-" + r.id,
      ),
    )
    .join("");
  const expired = a.expired
    .map(
      (r) =>
        "<p>" +
        esc(r.brand + " · " + r.ref + " · " + timestamp(r.until * 1000)) +
        "</p>",
    )
    .join("");
  return (
    (expired ? fold("만료된 복구 접수", expired) : "") +
    "<h3>접근 복구</h3>" +
    (recovery || "<p>대기 중인 복구 요청이 없습니다.</p>") +
    "<h3>주문 안내</h3><p>담당자가 직접 전달한 결과를 기록하세요.</p>" +
    (notices || "<p>전달할 안내가 없습니다.</p>")
  );
}

export function editablePolicies(a) {
  const p = a.policy;
  const buyer = [
    ["seller", "판매자명"],
    ["registration", "사업자 등록·신고 정보"],
    ["contact", "연락처"],
    ["address", "사업장·반품 주소"],
  ]
    .map(([k, label]) => required(label, k, p[k]))
    .join("");
  const docs = [
    ["terms", "구매 약관"],
    ["returns", "배송·취소·사유별 반품 비용·절차"],
    ["privacy", "개인정보 처리방침"],
  ]
    .map(
      ([k, label]) =>
        "<label>" +
        label +
        '<textarea name="' +
        k +
        '" rows="5" maxlength="8000" required>' +
        esc(p[k]) +
        "</textarea></label>",
    )
    .join("");
  return fold(
    "판매자와 구매 조건 게시",
    form(
      "publish-policy",
      "<p>현재 문서 " +
        esc(p.version) +
        "</p>" +
        hidden("previous", p.version) +
        buyer +
        docs +
        confirm("판매자 승인 원문과 대조했습니다"),
      "새 버전 게시",
    ),
  );
}

export function campaignSettings(a) {
  return fold(
    "재구매 안내 예산",
    "<p>사용 " +
      money(a.campaign.spent) +
      " · 미사용 약속 금액 " +
      money(a.campaign.reserved) +
      "</p>" +
      form(
        "campaign",
        amount(
          "총 승인 예산",
          "budget",
          a.config.campaignBudget ?? a.campaign.spent + a.campaign.reserved,
        ) +
          select(
            "새 안내",
            "state",
            [
              ["active", "준비 허용"],
              ["paused", "중단"],
            ],
            a.config.campaignPaused ? "paused" : "active",
          ),
        "예산·안내 기준 저장",
      ),
  );
}
export function staffSettings(a) {
  if (!a.manageStaff) return "";
  const staff = a.staff
    .map((r) =>
      fold(
        r.name +
          " · " +
          (r.role === "farm" ? "농가" : "운영") +
          " · " +
          (r.enabled ? "사용 중" : "회수됨"),
        r.enabled
          ? form(
              "staff-revoke",
              hidden("id", r.id) + confirm("이 담당자의 접근을 회수합니다"),
              "접근 회수",
            )
          : "<p>접근 권한을 회수했습니다.</p>",
      ),
    )
    .join("");
  return (
    fold(
      "담당자 접근 관리",
      form(
        "staff-create",
        required("담당자 이름", "name") +
          select("권한", "role", [
            ["farm", "농가"],
            ["operator", "운영자"],
          ]),
        "개인 접근 키 발급",
      ) + staff,
    ) +
    fold(
      "최근 운영 변경",
      a.audits
        .slice()
        .reverse()
        .map(
          (r) =>
            "<p>" +
            esc(
              timestamp(r.time) +
                " · " +
                r.actor +
                " · " +
                r.action +
                " " +
                r.target,
            ) +
            "</p>",
        )
        .join("") || "<p>기록된 변경이 없습니다.</p>",
    )
  );
}

export function saleMode(a) {
  return fold(
    "판매 허용 기준",
    form(
      "sale-mode",
      select(
        "주문 가능한 상품",
        "mode",
        [
          ["preview", "모의 판매 상품"],
          ["approved", "증빙과 실물 검수를 마친 상품만"],
        ],
        a.config.approvedOnly ? "approved" : "preview",
      ),
      "판매 기준 적용",
    ),
  );
}
function brandReview(p, r, brand) {
  return fold(
    brand + " · 배치 검수 · " + (r.ready ? "승인" : "확인 필요"),
    "<p>" +
      esc(
        r.reasons.join(" · ") || "현재 배치의 증빙과 실물 검수를 완료했습니다.",
      ) +
      "</p>" +
      form(
        "sale-review",
        hidden("brand", brand) +
          hidden("id", p.id) +
          hidden("stamp", r.stamp) +
          required("실물·포장·라벨·이미지 사용권 대조 근거", "reference") +
          confirm("판매할 실물과 이 브랜드의 사진을 대조했습니다"),
        "검수 승인",
      ),
  );
}

export function reviewForm(p, brands) {
  return fold(
    "브랜드별 판매 승인",
    Object.entries(brands)
      .map(([brand, r]) => brandReview(p, r, brand))
      .join(""),
  );
}

export function orderWork(o, l = {}) {
  const held = o.packingHold
    ? fold(
        "포장 보류 · " + o.packingHold,
        form(
          "resolve-hold",
          hidden("id", o.id) +
            hidden("po", o.farmPo) +
            hidden("expectedHistory", o.history.length) +
            required("해제 근거", "detail"),
          "보류 해제",
        ),
        true,
      )
    : "";
  const returns = o.claims
    .map((claim, index) =>
      claim.itemReturn
        ? fold(
            "반품 회수 · " + (claim.collection?.at(-1)?.state || "미확인"),
            (claim.collection || [])
              .map(
                (r) =>
                  "<p>" +
                  esc(r.state + " · " + r.detail) +
                  " · " +
                  money(r.cost) +
                  "</p>",
              )
              .join("") +
              form(
                "collection",
                hidden("id", o.id) +
                  hidden("index", index) +
                  hidden("revision", claim.collection?.length || 0) +
                  select("회수 상태", "state", [
                    "회수 예정",
                    "수거 완료",
                    "회수 불필요",
                    "폐기 확인",
                  ]) +
                  select("회수 비용 부담", "payer", [
                    "판매자",
                    "고객 직접 지급",
                  ]) +
                  amount("회수 비용", "cost") +
                  required("고객에게 안내할 처리 근거", "detail"),
                "회수 기록 저장",
              ),
          )
        : "",
    )
    .join("");
  const labels = [
    ["deposit", "수수료 차감 후 입금"],
    ["fee", "결제 수수료"],
    ["freight", "청구 운임"],
    ["farmDue", "농가 지급 예정"],
    ["farmPaid", "농가 지급액"],
  ];
  const recall = o.hold
    ? fold(
        "회수 처리 · " + (o.recallOutcome?.state || "대기"),
        form(
          "recall-outcome",
          hidden("id", o.id) +
            hidden("expectedHistory", o.history.length) +
            select("처리 상태", "state", [
              "고객 연락 중",
              "회수 완료",
              "폐기 확인",
              "취소·환불 확인",
            ]) +
            required("고객에게 보일 확인 근거", "detail"),
          "회수 결과 기록",
        ),
      )
    : "";
  return (
    recall +
    (o.carrier
      ? "<p>택배사 인계 · " +
        esc(o.carrier) +
        " · " +
        esc(o.handoff || "모의 인계") +
        "</p>"
      : "") +
    held +
    returns +
    fold(
      "입금·농가 정산 대조",
      (l.id
        ? "<p>" +
          esc(l.owner) +
          " · 입금 차이 " +
          money(l.depositDiff) +
          " · 수수료 차이 " +
          money(l.feeDiff) +
          " · 운임 차이 " +
          money(l.freightDiff) +
          " · 농가 지급 차이 " +
          money(l.farmDiff) +
          " · 원물 원가 대비 지급 예정 차이 " +
          money(l.farmCostDiff) +
          "</p>"
        : "") +
        form(
          "ledger",
          hidden("id", o.id) +
            hidden("revision", l.revision || "") +
            input(
              "대조할 거래번호",
              "statementPayment",
              "text",
              l.statementPayment || o.paymentRef || o.id,
            ) +
            labels.map(([k, label]) => amount(label, k, l[k] || 0)).join("") +
            required(
              "명세서 번호·차이 해소 근거",
              "reference",
              l.reference || "",
            ),
          "대조 기록 저장",
        ),
    )
  );
}

export function channelHistory(a) {
  return a.checks
    .map((r) =>
      r.job === "import"
        ? fold(
            r.id + " · " + r.message,
            r.same
              ? "<p>채널 주문을 수집했습니다.</p>"
              : "<p>" +
                  esc(r.map) +
                  " · " +
                  esc(r.qty) +
                  '개</p><button type="button" class="btn" data-retry-import="' +
                  esc(r.id) +
                  '">수집 정보 다시 입력</button>',
            false,
            "channel-" + r.id,
          )
        : fold(
            r.id + " · " + (r.same ? "일치" : r.message),
            "<p>" +
              esc(r.time) +
              " · " +
              esc(r.status) +
              " · " +
              esc(r.tracking || "송장 미등록") +
              "</p>" +
              form(
                "reconcile",
                hidden("external", r.id) +
                  hidden("status", r.status) +
                  hidden("tracking", r.tracking),
                "기록된 채널 원본으로 다시 대조",
              ),
            false,
            "channel-" + r.id,
          ),
    )
    .join("");
}
